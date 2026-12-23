import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { syncAccount } from './account.mjs';
import { ROOT, required } from './env.mjs';

const STATE_DIR = resolve(ROOT, '.state');
const STATE_FILE = resolve(STATE_DIR, 'blueprint-session.json');

// Errors raised before a connection exists, so the server cannot have received the request.
const NOT_SENT = new Set(['UND_ERR_CONNECT_TIMEOUT', 'ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN']);

/** Retry only requests that were never sent: a punch must not be sent twice. */
async function fetchWithRetry(url, options, attempts = 3) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fetch(url, { ...options, signal: AbortSignal.timeout(20_000) });
    } catch (error) {
      if (attempt === attempts || !NOT_SENT.has(error.cause?.code)) throw error;
      await new Promise((done) => setTimeout(done, 1000));
    }
  }
}

/** Minimal HTTP client that keeps cookies per host and follows redirects itself. */
export class BlueprintSession {
  constructor(cookies = {}) {
    this.baseUrl = required('BLUEPRINT_BASE_URL').replace(/\/$/, '');
    this.cookies = cookies;
  }

  static load() {
    syncAccount();
    try {
      return new BlueprintSession(JSON.parse(readFileSync(STATE_FILE, 'utf8')));
    } catch (error) {
      if (error.code === 'ENOENT' || error instanceof SyntaxError) return new BlueprintSession();
      throw error;
    }
  }

  save() {
    mkdirSync(STATE_DIR, { recursive: true });
    writeFileSync(STATE_FILE, JSON.stringify(this.cookies), { mode: 0o600 });
  }

  /** One request, no redirect following. */
  async send(url, options = {}) {
    const target = new URL(url, this.baseUrl);
    const jar = (this.cookies[target.host] ??= {});
    const headers = { Accept: 'application/json, text/plain, */*', ...options.headers };
    const cookie = Object.entries(jar).map(([name, value]) => `${name}=${value}`).join('; ');
    if (cookie) headers.Cookie = cookie;
    const response = await fetchWithRetry(target, { ...options, headers, redirect: 'manual' });
    for (const line of response.headers.getSetCookie()) {
      const [pair, ...attributes] = line.split(';');
      const at = pair.indexOf('=');
      const name = pair.slice(0, at).trim();
      const value = pair.slice(at + 1).trim();
      if (!value || attributes.some((a) => /^\s*max-age=0\s*$/i.test(a))) delete jar[name];
      else jar[name] = value;
    }
    return response;
  }

  /** Follow redirects with GET, as a browser does after a form post. */
  async navigate(url, options = {}) {
    let target = new URL(url, this.baseUrl);
    let response = await this.send(target, options);
    for (let hop = 0; response.status >= 300 && response.status < 400; hop++) {
      if (hop === 10) throw new Error('Too many redirects');
      target = new URL(response.headers.get('location'), target);
      response = await this.send(target);
    }
    return { response, url: target, body: await response.text() };
  }
}
