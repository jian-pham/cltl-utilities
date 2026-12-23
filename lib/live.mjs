// Keeps the page header live. A small background process, started with the page, pushes the state into the
// open page through DevTools, and ends by itself soon after the page is closed. It also saves and tests
// the settings typed in that page. It never punches.
import { spawn } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:net';
import { networkInterfaces } from 'node:os';
import { resolve } from 'node:path';
import { syncAccount } from './account.mjs';
import { REPORT_FILE, buildHeader, isReportUrl, writeReport } from './attendance-report.mjs';
import { readTask } from './auto.mjs';
import { BlueprintSession } from './blueprint-session.mjs';
import { evaluateIn } from './browser.mjs';
import { LOGIN_FILE, readLogin, readRunning, readVpn } from './connection.mjs';
import { localNow } from './day-log.mjs';
import { ROOT } from './env.mjs';
import { describeSettings } from './settings-dialog.mjs';
import { applySettings, envChangedAt, mergeSettings, revealSecrets, saveSettings } from './settings.mjs';
import { testSettings } from './settings-test.mjs';

const TICK_MS = 2000;
// While the settings popup is open, so its buttons answer quickly.
const POPUP_TICK_MS = 400;
const LOGIN_CHECK_MS = 60_000;
const TASK_CHECK_MS = 60_000;
const CLOSED_LIMIT_MS = 60_000;
// Held while running, so there is only one. Windows releases it even after a crash.
const LOCK = '\\\\.\\pipe\\clt-daily-live';

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const changedAt = (file) => statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0;

const startInBackground = (...args) => {
  spawn(process.execPath, [resolve(ROOT, 'clv.mjs'), ...args], { cwd: ROOT, detached: true, stdio: 'ignore', windowsHide: true }).unref();
};

/** Start it in the background. A second one ends at once. */
export const startLive = () => startInBackground('live');

const lock = () => new Promise((done) => {
  const server = createServer((socket) => socket.destroy());
  server.once('error', () => done(null));
  server.listen(LOCK, () => done(server));
});

/** Changes when any of the code does, for example after an update. */
const codeVersion = () => Math.max(...readdirSync(resolve(ROOT, 'lib')).map((name) => changedAt(resolve(ROOT, 'lib', name))));

/** Save or test what was typed in the popup. The values are never logged. */
async function handleSettings({ action, values: input, file, keys }) {
  const reply = (message) => evaluateIn(isReportUrl, `onSettings(${JSON.stringify(message)})`).catch(() => {});
  try {
    if (action === 'reveal') {
      await reply({ revealed: revealSecrets(keys) });
      return;
    }
    const values = mergeSettings(input, file);
    if (action === 'test') {
      const results = await testSettings(values, file, (progress) => reply({ results: progress }));
      await reply({ results, isDone: true });
    } else {
      const changed = saveSettings(values, file);
      applySettings();
      syncAccount();
      writeReport();
      await reply({ isSaved: true });
      // Log in and read today's times at once, so a wrong value shows its error now.
      if (changed.length) startInBackground('status', '--no-open');
    }
  } catch (error) {
    await reply({ error: error.message });
  }
}

/** Does Blueprint still accept the saved session? Reads one page; nothing is saved. */
async function checkLogin() {
  try {
    const session = BlueprintSession.load();
    const { response, url } = await session.navigate('/UI_TAT_028');
    if (response.status >= 500) return { state: 'unreachable', ...localNow() };
    return { state: url.host === new URL(session.baseUrl).host && response.ok ? 'ok' : 'expired', ...localNow() };
  } catch {
    return { state: 'unreachable', ...localNow() };
  }
}

export async function watch() {
  const server = await lock();
  if (!server) return;
  const version = codeVersion();
  let env = envChangedAt();
  let settingsRun = null;
  let isPopupOpen = false;
  let vpn;
  let adapters;
  let login = readLogin();
  let loginFile = changedAt(LOGIN_FILE);
  let loginDue = 0;
  let isChecking = false;
  let task;
  let taskDue = 0;
  let report = changedAt(REPORT_FILE);
  let isVisible = true;
  let hasReloaded = false;
  let seenAt = Date.now();

  while (Date.now() - seenAt < CLOSED_LIMIT_MS) {
    try {
      if (!settingsRun && codeVersion() !== version) {
        // Hand over to the new code.
        await new Promise((done) => server.close(done));
        startLive();
        break;
      }
      if (envChangedAt() !== env) {
        // Edited by hand: bring the page and an open popup up to date.
        env = envChangedAt();
        applySettings();
        syncAccount();
        await evaluateIn(isReportUrl, `typeof updateSettings === 'function' && updateSettings(${JSON.stringify(describeSettings())})`);
        if (vpn && task) {
          login = readLogin();
          writeReport({ connection: { vpn, login, checkedAt: localNow().time }, task });
          // Written here, so there is nothing new to ask Windows about.
          report = changedAt(REPORT_FILE);
        }
      }
      // Asking Windows about the VPN is slow, so do it only when an adapter or address changed.
      const current = JSON.stringify(networkInterfaces());
      if (current !== adapters || vpn.state === 'unknown') {
        vpn = readVpn();
        adapters = current;
        loginDue = 0;
      }
      const newReport = changedAt(REPORT_FILE);
      const isNewReport = newReport !== report;
      report = newReport;
      if (isNewReport || Date.now() > taskDue) {
        task = readTask();
        taskDue = Date.now() + TASK_CHECK_MS;
      }
      const newLogin = changedAt(LOGIN_FILE);
      if (newLogin !== loginFile) {
        loginFile = newLogin;
        login = readLogin();
        loginDue = Date.now() + LOGIN_CHECK_MS;
      }
      const { running, following } = readRunning();
      if (isVisible && !running && !isChecking && Date.now() > loginDue) {
        isChecking = true;
        // Not awaited: a slow network must not stop the other updates.
        checkLogin().then((result) => {
          // A login that ran meanwhile knows better.
          // A rejected login stays shown until the next one: this check cannot tell why.
          if (changedAt(LOGIN_FILE) === loginFile && (result.state === 'ok' || (login && login.state !== 'failed'))) login = result;
          loginDue = Date.now() + LOGIN_CHECK_MS;
          isChecking = false;
        });
      }

      const html = buildHeader({ connection: { vpn, login, running, following, checkedAt: localNow().time, live: true }, task });
      const views = await evaluateIn(isReportUrl, `typeof applyStatus === 'function' ? (applyStatus(${JSON.stringify(html)}, ${Boolean(running)}, ${Math.round(report)}), document.visibilityState) : 'old'`);
      if (views.length) seenAt = Date.now();
      isVisible = views.includes('visible');
      if (views.includes('old') && !hasReloaded) {
        hasReloaded = true;
        await evaluateIn(isReportUrl, 'location.reload()');
      }
      if (!settingsRun) {
        // Taken out of the page in the same step, so it is handled once.
        const pages = (await evaluateIn(isReportUrl, "typeof takeSettingsRequest === 'function' ? JSON.stringify({ isOpen: settings.open, request: takeSettingsRequest() }) : '{}'"))
          .map((text) => JSON.parse(text));
        isPopupOpen = pages.some(({ isOpen }) => isOpen);
        const request = pages.find((page) => page.request)?.request;
        if (request) settingsRun = handleSettings(request).finally(() => { settingsRun = null; });
      }
    } catch { /* the page shows that updates stopped; try again on the next tick */ }
    await sleep(isPopupOpen ? POPUP_TICK_MS : TICK_MS);
  }
  process.exit();
}
