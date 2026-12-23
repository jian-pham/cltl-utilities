// One browser window, with its own profile, shared by the report and the Blueprint page.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { ROOT } from './env.mjs';

// The login is handed over through DevTools, which only these browsers support.
const SUPPORTED = /\\(msedge|chrome|brave|vivaldi)\.exe$/i;
const FALLBACKS = ['Google\\Chrome\\Application\\chrome.exe', 'Microsoft\\Edge\\Application\\msedge.exe']
  .flatMap((path) => [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]
    .filter(Boolean).map((base) => resolve(base, path)));

function registryValue(key, ...name) {
  const { stdout } = spawnSync('reg.exe', ['query', key, ...name], { encoding: 'utf8', windowsHide: true });
  return stdout?.match(/REG_\w+\s+(.*)/)?.[1].trim() ?? '';
}

/** The Windows default browser when it is supported, otherwise Chrome or Edge. */
function findProgram() {
  const choice = 'HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https';
  // Newer Windows 11 builds use UserChoiceLatest and can leave an outdated UserChoice behind.
  const id = registryValue(`${choice}\\UserChoiceLatest\\ProgId`, '/v', 'ProgId')
    || registryValue(`${choice}\\UserChoice`, '/v', 'ProgId');
  const program = id && registryValue(`HKCR\\${id}\\shell\\open\\command`, '/ve').match(/^"([^"]+)"/)?.[1];
  if (program && SUPPORTED.test(program) && existsSync(program)) return program;
  return FALLBACKS.find(existsSync);
}

const PROGRAM = findProgram();
// A separate profile per browser: the user's own profile, tabs and passwords are not touched.
const PROFILE = resolve(ROOT, '.state', `browser-${basename(PROGRAM ?? 'none', '.exe').toLowerCase()}`);
const PORT_FILE = resolve(PROFILE, 'DevToolsActivePort');

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** DevTools address of the running window for this profile, or null. */
async function findBrowser() {
  try {
    const port = readFileSync(PORT_FILE, 'utf8').split('\n')[0].trim();
    const response = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(2000) });
    return (await response.json()).webSocketDebuggerUrl;
  } catch {
    return null;
  }
}

async function startBrowser() {
  if (!PROGRAM) throw new Error('Chrome or Edge not found');
  rmSync(PORT_FILE, { force: true });
  spawn(PROGRAM, [`--user-data-dir=${PROFILE}`, '--remote-debugging-port=0', '--no-first-run',
    '--no-default-browser-check', 'about:blank'], { detached: true, stdio: 'ignore' }).unref();
  for (let i = 0; i < 40; i++) {
    await sleep(500);
    const address = await findBrowser();
    if (address) return address;
  }
  throw new Error('The browser did not start within 20 seconds');
}

/** Minimal DevTools protocol client. */
async function connect(address) {
  const socket = new WebSocket(address);
  await new Promise((done, fail) => {
    socket.onopen = done;
    socket.onerror = () => fail(new Error('Cannot connect to the browser'));
  });
  const pending = new Map();
  socket.onmessage = ({ data }) => {
    const { id, result, error } = JSON.parse(data);
    const waiting = pending.get(id);
    pending.delete(id);
    if (error) waiting?.fail(new Error(error.message));
    else waiting?.done(result);
  };
  socket.onclose = () => {
    for (const { fail } of pending.values()) fail(new Error('The browser was closed'));
    pending.clear();
  };
  let lastId = 0;
  return {
    send: (method, params = {}, sessionId = undefined) => new Promise((done, fail) => {
      pending.set(++lastId, { done, fail });
      socket.send(JSON.stringify({ id: lastId, method, params, sessionId }));
    }),
    close: () => socket.close(),
  };
}

/** Run a script in every open tab matching `match(url)`. Returns their results; empty when there is none. Never opens anything. */
export async function evaluateIn(match, expression) {
  const address = await findBrowser();
  if (!address) return [];
  const browser = await connect(address);
  // Closing also ends a request that a frozen tab never answers.
  const timer = setTimeout(browser.close, 5000);
  try {
    const { targetInfos } = await browser.send('Target.getTargets');
    const results = [];
    for (const { targetId } of targetInfos.filter(({ type, url }) => type === 'page' && match(url))) {
      const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
      results.push((await browser.send('Runtime.evaluate', { expression }, sessionId)).result.value);
    }
    return results;
  } finally {
    clearTimeout(timer);
    browser.close();
  }
}

const isBlank = (url) => url === 'about:blank' || /^(chrome|brave|edge|vivaldi):\/\/(newtab|new-tab-page)/.test(url);

/**
 * Show an address in that window and wait until `isDone({ url, title })` is true.
 * Goes to the tab matching `reuse(url)` when there is one, then to a blank tab, else to a new tab.
 */
export async function showPage(address, { cookies = [], reuse = () => false, isDone }) {
  const browser = await connect(await findBrowser() ?? await startBrowser());
  const goTo = async () => {
    const { targetInfos } = await browser.send('Target.getTargets');
    const tabs = targetInfos.filter((target) => target.type === 'page');
    const tab = tabs.find((target) => reuse(target.url)) ?? tabs.find((target) => isBlank(target.url));
    if (!tab) return (await browser.send('Target.createTarget', { url: address })).targetId;
    const { sessionId } = await browser.send('Target.attachToTarget', { targetId: tab.targetId, flatten: true });
    await browser.send('Page.navigate', { url: address }, sessionId);
    await browser.send('Page.bringToFront', {}, sessionId);
    return tab.targetId;
  };
  try {
    if (cookies.length) await browser.send('Storage.setCookies', { cookies });
    let targetId = await goTo();
    let retried = false;
    let page = {};
    for (let i = 0; i < 40; i++) {
      await sleep(500);
      try {
        page = (await browser.send('Target.getTargetInfo', { targetId })).targetInfo;
      } catch (error) {
        // A brand-new profile can replace its first tabs while starting up.
        if (retried) throw error;
        retried = true;
        targetId = await goTo();
        continue;
      }
      if (isDone(page)) return { url: page.url, program: basename(PROGRAM) };
    }
    throw new Error(`The page did not finish loading (${page.url ?? 'no address'})`);
  } finally {
    browser.close();
  }
}
