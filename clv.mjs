// One command for all the skills. It runs their scripts, logs each run by day, and exports a page.
import { spawn, spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { syncAccount } from './lib/account.mjs';
import { REPORT_FILE, REPORT_URL, isReportUrl, saveRun, writeReport } from './lib/attendance-report.mjs';
import { loadAttendance } from './lib/attendance-store.mjs';
import { showPage } from './lib/browser.mjs';
import * as auto from './lib/auto.mjs';
import { saveLogin, saveRunning } from './lib/connection.mjs';
import { appendLog, clearLog, localNow } from './lib/day-log.mjs';
import { ROOT } from './lib/env.mjs';
import { refreshPublicHolidays } from './lib/holidays.mjs';
import { startLive, watch } from './lib/live.mjs';
import { commandFromUrl, installButtons, uninstallButtons } from './lib/page-buttons.mjs';
import { installShortcut, uninstallShortcut } from './lib/shortcut.mjs';

const NOT_LOGGED_IN = 2; // punch.mjs: Blueprint no longer accepts the saved session
const REFUSED = 3; // punch.mjs: a safety check stopped it, nothing was sent
const USAGE = `Usage: clv <command> [--no-open]
  all [--dry-run]   connect VPN, log in, then punch (in if not yet in today, else out)
  open              connect VPN, log in, and open the Blueprint page in a browser
  retry             connect VPN, log in and read today's times; does not punch
  status            show VPN, login and today's in and out times
  in | out          punch in or out
  login [--force]   log in to Blueprint
  vpn [status|connect|disconnect]
  clear-log         delete today's log
  auto on | off | status   punch by itself while you use the computer; starts with Windows
  install | uninstall      auto punch, page buttons and the desktop shortcut, all at once
Every run is added to logs/<date>.log and exported to report/status.html.
That page opens by itself, except after "open" or with --no-open.`;

const vpn = (...args) => ({ skill: 'vpn-connect', script: 'vpn.mjs', args });
const login = (...args) => ({ skill: 'blueprint-login', script: 'login.mjs', args });
const punch = (...args) => ({ skill: 'blueprint-punch', script: 'punch.mjs', args });
const openSite = () => ({ skill: 'blueprint-open', script: 'open.mjs', args: [] });

function plan(command, args) {
  switch (command) {
    case 'all': return [vpn('connect'), login(), punch('auto', ...args)];
    case 'retry': return [vpn('connect'), login(), punch('status')];
    case 'open': return [vpn('connect'), login(), openSite()];
    case 'status': case 'in': case 'out': return [vpn('status'), login(), punch(command, ...args)];
    case 'login': return [login(...args)];
    case 'vpn': return [vpn(...args)];
    default: return null;
  }
}

/** Show the report in the shared window, updating its tab when it is already open. */
async function openReport() {
  try {
    await showPage(REPORT_URL, { reuse: isReportUrl, isDone: ({ url, title }) => isReportUrl(url) && Boolean(title) });
  } catch {
    spawnSync('explorer.exe', [REPORT_FILE], { stdio: 'ignore' });
  }
  startLive();
}

/** Run one skill script, showing its output live and keeping a copy. */
function run({ skill, script, args }) {
  return new Promise((done) => {
    let output = '';
    const child = spawn(process.execPath, [resolve(ROOT, '.claude/skills', skill, 'scripts', script), ...args],
      // Without a console of its own, each step would open a window.
      { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    for (const [from, to] of [[child.stdout, process.stdout], [child.stderr, process.stderr]]) {
      from.setEncoding('utf8').on('data', (text) => { output += text; to.write(text); });
    }
    child.on('error', (error) => done({ code: 1, output: error.message }));
    child.on('close', (code) => done({ code: code ?? 1, output: output.trim() }));
  });
}

/** Run the steps in order. After a failure the rest are listed as skipped, so nothing is punched. */
async function runAll(planned) {
  const steps = [];
  let exitCode = 0;
  for (const step of planned) {
    if (exitCode) {
      steps.push({ skill: step.skill, state: 'skipped', output: '' });
      continue;
    }
    saveRunning(step.skill, planned.slice(planned.indexOf(step) + 1).map(({ skill }) => skill));
    const { code, output } = await run(step);
    exitCode = code;
    if (step.skill === 'blueprint-login') saveLogin(code === 0, code ? output : '');
    else if (step.skill === 'blueprint-punch' && code === NOT_LOGGED_IN) saveLogin(false, output);
    if (step.skill === 'blueprint-login' && code === 0) auto.unblock(localNow().date);
    // Auto punch must not repeat a login that was rejected here.
    if (code) auto.blockIfPermanent(localNow().date, output);
    steps.push({ skill: step.skill, state: code === 0 ? 'ok' : code === REFUSED ? 'refused' : 'failed', output });
  }
  saveRunning(null);
  return { steps, exitCode };
}

/** Add a run to the daily log and export the page. Must not change the outcome: the punch is already settled. */
async function record(title, steps, open) {
  try {
    appendLog([`clv ${title}`, ...steps.flatMap(({ skill, state, output }) =>
      (output || '-').split(/\r?\n/).map((line) => `  ${skill} ${state}: ${line}`))].join('\n'));
    saveRun(title, steps);
    await refreshPublicHolidays(localNow().date);
    writeReport();
    console.log(`Report: ${REPORT_FILE}`);
    if (open) await openReport();
  } catch (error) {
    console.error(`Log or report not written: ${error.message}`);
  }
}

/** One scheduled check. Stays silent and offline unless a punch is due and the user is active. */
async function autoRun(dryRun) {
  const { date, time } = localNow();
  const finish = (outcome) => {
    console.log(`${auto.OUTCOMES[outcome][0]}.`);
    if (dryRun) return;
    auto.saveCheck(date, time, outcome);
    writeReport();
  };
  const direction = auto.windowAt(time);
  if (!direction) return finish('outside');
  const settled = auto.settledOutcome(date, direction);
  if (settled) return finish(settled);
  await refreshPublicHolidays(date);
  if (auto.isHoliday(date)) {
    if (!dryRun && auto.isUserActive() && auto.isUnconfirmedHoliday(date)) {
      auto.notify('Hôm nay không tự chấm', 'Lịch nhà nước nghỉ lễ nhưng Blueprint chưa ghi. Nếu đi làm thì mở clt-daily để chấm.');
    }
    return finish('holiday');
  }
  const label = direction === 'in' ? 'vào' : 'ra';
  const remind = () => {
    if (!dryRun && auto.shouldRemind(date, time, direction)) {
      auto.notify(`Chưa tự chấm ${label}`, 'Mở clt-daily để chấm. Nếu đã chấm tay thì bỏ qua.');
    }
  };
  if (auto.isBlocked(date)) {
    remind();
    return finish('blocked');
  }
  if (!auto.isUserActive()) {
    remind();
    return finish('idle');
  }
  if (auto.isWaiting(date, time, direction)) {
    remind();
    return finish('waiting');
  }

  let { steps, exitCode } = await runAll([vpn('connect'), login(), punch('status', '--today-only')]);
  if (!exitCode) {
    const problem = dryRun ? null : auto.previousDayProblem(date, loadAttendance());
    if (problem) auto.notify('Ngày làm việc trước bị thiếu', `${problem}. Kiểm tra và làm đơn nếu cần.`);
    const decision = auto.decide(direction, loadAttendance());
    if (decision.skip) {
      if (!dryRun) auto.settle(date, direction, decision.skip);
      if (!dryRun && decision.half) {
        auto.notify(`Hôm nay nghỉ buổi ${decision.half}`, `Không tự chấm ${label}. Nhớ mở clt-daily để chấm tay.`);
      }
      return finish(decision.skip);
    }
    const result = await runAll([punch(decision.punch, '--today-only', ...(dryRun ? ['--dry-run'] : []))]);
    steps = [...steps.slice(0, -1), ...result.steps];
    exitCode = result.exitCode;
  }
  await record(`auto ${direction}${dryRun ? ' --dry-run' : ''}`, steps, false);
  if (dryRun) return;
  if (!exitCode) {
    auto.settle(date, direction, 'punched');
    finish('punched');
    auto.notify(`Đã tự chấm ${label}`, `Lúc ${localNow().time.slice(0, 5)}`);
  } else {
    process.exitCode = exitCode;
    const failed = steps.find(({ state }) => state === 'failed' || state === 'refused');
    const { outcome, warn } = auto.recordFailure(date, direction, failed.output);
    finish(outcome);
    if (warn) {
      const next = outcome === 'blocked' ? 'Đã dừng, cần sửa .env.' : 'Vẫn đang thử lại.';
      auto.notify(`Chưa tự chấm ${label} được`, `${failed.skill}: ${failed.output.split('\n').at(-1)} ${next}`);
    }
  }
}

// Started from VS Code, the debugger would also attach to every child, add its own lines to the log, and freeze
// the background process that keeps the page live.
delete process.env.NODE_OPTIONS;
delete process.env.VSCODE_INSPECTOR_OPTIONS;

syncAccount();
let [command, ...rest] = process.argv.slice(2);
if (command === 'url') {
  // A button on the exported page was clicked.
  [command, ...rest] = (commandFromUrl(rest[0]) ?? 'invalid-link').replace('auto-', 'auto ').split(' ');
}
const args = rest.filter((arg) => arg !== '--no-open');
const planned = plan(command, args);

if (command === 'auto' && ['on', 'off', 'status'].includes(args[0])) {
  if (args[0] === 'on') auto.turnOn();
  if (args[0] === 'off') auto.turnOff();
  const { state, next } = auto.readStatus(localNow().date);
  console.log(`Auto punch: ${state}${state === 'on' && next ? `, next check ${next}` : ''}.`);
  writeReport();
  // Show the new state in the open page.
  if (args[0] !== 'status' && !rest.includes('--no-open')) await openReport();
} else if (command === 'auto' && args[0] === 'run') {
  await autoRun(args.includes('--dry-run'));
} else if (command === 'clear-log') {
  clearLog(localNow().date);
  writeReport();
  console.log("Today's log was deleted.");
  if (!rest.includes('--no-open')) await openReport();
} else if (command === 'live') {
  // Internal: started together with the page.
  await watch();
} else if (command === 'install') {
  auto.turnOn();
  installButtons();
  installShortcut();
  await refreshPublicHolidays(localNow().date);
  writeReport();
  console.log('Installed: auto punch (starts with Windows), page buttons, desktop shortcut clt-daily.');
  if (!rest.includes('--no-open')) await openReport();
} else if (command === 'uninstall') {
  auto.uninstall();
  uninstallButtons();
  uninstallShortcut();
  writeReport();
  console.log('Uninstalled: auto punch, page buttons, desktop shortcut. Your .env, logs and this folder are kept.');
} else if (!planned) {
  console.log(USAGE);
  process.exitCode = command ? 1 : 0;
} else {
  const { steps, exitCode } = await runAll(planned);
  process.exitCode = exitCode;
  await record([command, ...args].join(' '), steps, (command !== 'open' || exitCode) && !rest.includes('--no-open'));
}
