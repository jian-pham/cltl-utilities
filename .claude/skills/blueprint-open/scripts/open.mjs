// Open the Blueprint attendance page in a browser window that is already logged in.
// Opens a new tab next to the report, using the session saved by blueprint-login. Never punches.
// Exit codes: 0 done, 1 failed, 2 not logged in.
import { BlueprintSession } from '../../../../lib/blueprint-session.mjs';
import { showPage } from '../../../../lib/browser.mjs';

const PAGE = '/UI_TAT_028';

async function main() {
  const session = BlueprintSession.load();
  const base = new URL(session.baseUrl);
  const cookies = Object.entries(session.cookies[base.host] ?? {})
    .map(([name, value]) => ({ name, value, domain: base.host, path: '/', secure: true, httpOnly: true }));
  if (!cookies.length) {
    console.error('Not logged in to Blueprint. Run the blueprint-login skill, then try again.');
    return 2;
  }
  let sentToLogin = false;
  const { url, program } = await showPage(new URL(PAGE, base).href, {
    cookies,
    // A Blueprint tab restored by the browser is stuck on the login page: use it instead of leaving it there.
    reuse: (tabUrl) => tabUrl.includes('/openid-connect/auth?') && tabUrl.includes(encodeURIComponent(base.origin)),
    isDone: (page) => {
      const current = URL.parse(page.url);
      sentToLogin = current?.protocol === 'https:' && current.host !== base.host;
      // Until the page answers, the title is empty or the address itself.
      return sentToLogin || (current?.host === base.host && current.pathname === PAGE
        && Boolean(page.title) && !page.title.includes(base.host));
    },
  });
  if (sentToLogin) {
    console.error('Blueprint asked for a login in the browser. Run the blueprint-login skill with --force, then try again.');
    return 2;
  }
  console.log(`Opened ${url} in ${program}.`);
  return 0;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(`Open failed: ${error.message}`);
  process.exitCode = 1;
}
