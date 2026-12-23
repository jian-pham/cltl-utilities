// Log in to Blueprint through Keycloak and save the session. Never punches.
// Usage: node login.mjs [--force | --test]   --test: a full login that saves nothing
import { required } from '../../../../lib/env.mjs';
import { freshTotp } from '../../../../lib/totp.mjs';
import { BlueprintSession } from '../../../../lib/blueprint-session.mjs';

const PAGE = '/UI_TAT_028';
const isTest = process.argv.includes('--test');

const decode = (text) => text.replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const attribute = (tag, name) => decode(tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1] ?? '');

function parseForm(html) {
  const form = html.match(/<form\b[^>]*>[\s\S]*?<\/form>/i)?.[0];
  if (!form) return null;
  const fields = {};
  for (const [tag] of form.matchAll(/<input\b[^>]*>/gi)) {
    const type = attribute(tag, 'type');
    if (type === 'checkbox' || (type === 'radio' && !/\bchecked\b/.test(tag))) continue;
    if (attribute(tag, 'name')) fields[attribute(tag, 'name')] = attribute(tag, 'value');
  }
  return { action: attribute(form.match(/<form\b[^>]*>/i)[0], 'action'), fields };
}

const pageError = (html) =>
  decode((html.match(/class="[^"]*(?:kc-invalid-credential|alert-error|kc-feedback-text|input-error)[^"]*"[^>]*>([\s\S]*?)<\/(?:p|div|span)>/i)?.[1] ?? '')
    .replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

const submit = (session, page, form) =>
  session.navigate(new URL(form.action, page.url), { method: 'POST', body: new URLSearchParams(form.fields) });

async function main() {
  const session = isTest || process.argv.includes('--force') ? new BlueprintSession() : BlueprintSession.load();
  const appHost = new URL(session.baseUrl).host;
  let page = await session.navigate(PAGE);

  if (page.url.host === appHost && page.response.ok) {
    session.save();
    console.log('Already logged in: the saved session is still valid.');
    return;
  }

  let form = parseForm(page.body);
  if (form && 'password' in form.fields) {
    form.fields.username = required('BLUEPRINT_USERNAME');
    form.fields.password = required('BLUEPRINT_PASSWORD');
    page = await submit(session, page, form);
    form = parseForm(page.body);
    // Stop here: repeated bad passwords can lock the account.
    if (form && 'password' in form.fields) throw new Error(`Password rejected: ${pageError(page.body) || 'no message'}`);
  }

  const otpField = ['otp', 'totp'].find((name) => form && name in form.fields);
  if (otpField) {
    form.fields[otpField] = await freshTotp(required('BLUEPRINT_TOTP_SECRET'));
    page = await submit(session, page, form);
    form = parseForm(page.body);
    if (form && otpField in form.fields) throw new Error(`OTP rejected: ${pageError(page.body) || 'no message'}`);
  }

  if (page.url.host !== appHost || !page.response.ok) {
    throw new Error(`Unexpected page after login: HTTP ${page.response.status} ${page.url.origin}${page.url.pathname}`
      + ` fields=[${Object.keys(form?.fields ?? {})}] ${pageError(page.body)}`);
  }
  if (isTest) {
    console.log('Login works.');
    return;
  }
  session.save();
  console.log(`Logged in to Blueprint as ${required('BLUEPRINT_USERNAME')}.`);
}

main().catch((error) => {
  console.error(`Login failed: ${error.message}${error.cause ? ` (${error.cause.code ?? error.cause.message})` : ''}`);
  process.exitCode = 1;
});
