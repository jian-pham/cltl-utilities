import { mkdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadAttendance } from './attendance-store.mjs';
import {
  EARLIEST_OUT, LATEST_IN, clock, duration, escape, isoDate, notes, renderNotes, shortDate, time, violations, weekday,
} from './attendance-view.mjs';
import { readStatus } from './auto.mjs';
import { readConnection } from './connection.mjs';
import { localNow, readLog } from './day-log.mjs';
import { ROOT } from './env.mjs';
import { buttonUrl } from './page-buttons.mjs';
import { renderSchedule } from './schedule-view.mjs';
import { findProblem } from './problem.mjs';
import { SETTINGS_CSS, SETTINGS_SCRIPT, renderSettings } from './settings-dialog.mjs';
import { missingFields } from './settings.mjs';
import { renderHeader } from './status-header.mjs';

export const REPORT_FILE = resolve(ROOT, 'report', 'status.html');
export const REPORT_URL = pathToFileURL(REPORT_FILE).href;
const LAST_RUN_FILE = resolve(ROOT, '.state', 'last-run.json');
// Drive letters can differ in case.
export const isReportUrl = (url) => url.toLowerCase() === REPORT_URL.toLowerCase();

function headline(day) {
  if (!day.atndTms) return 'Chưa chấm vào';
  if (!day.lveTms) return 'Đã chấm vào, chưa chấm ra';
  return 'Đã có giờ vào và giờ ra';
}

const STATES = { ok: 'Thành công', refused: 'Không chấm', failed: 'Lỗi', skipped: 'Chưa chạy' };

const badge = (state) => `<span class="badge ${state}">${STATES[state]}</span>`;

/** Turn the lines written by clv.mjs into rows, newest run first; any other line is shown as it is. */
function renderLog(text) {
  const runs = [[]];
  for (const line of text.split('\n').filter(Boolean)) {
    if (/^\[[\d:]+\] clv /.test(line)) runs.push([]);
    runs.at(-1).push(line);
  }
  // The steps inside a run keep their order.
  const lines = runs.reverse().flat().map((line) => {
    const [, time, command] = line.match(/^\[([\d:]+)\] (clv .*)$/) ?? [];
    if (command) return `<div class="run"><time>${time}</time> <strong>${escape(command)}</strong></div>`;
    const [, skill, state, detail] = line.match(/^\[[\d:]+\]   (\S+) (ok|refused|failed|skipped): (.*)$/) ?? [];
    if (!skill) return `<div>${escape(line)}</div>`;
    return `<div class="entry"><span>${escape(skill)}</span><span>${badge(state)}</span><span${state === 'failed' ? ' class="bad"' : ''}>${escape(detail)}</span></div>`;
  });
  return `<div class="log">${lines.join('\n')}</div>`;
}

function renderLogSection(text) {
  const url = text && buttonUrl('clear-log');
  return `<div class="section-head"><h2>Log hôm nay</h2>${url
    ? `<a class="button small" data-command="clear-log" data-confirm="Xóa hết log hôm nay? Giờ chấm công không bị ảnh hưởng." data-progress="Đang xóa log." href="${url}">Xóa log</a>` : ''}</div>
${text ? renderLog(text) : '<p class="muted">Chưa có log.</p>'}`;
}

// Runs in the page. A finished punch run reloads the page, which clears the loading state.
const BUTTON_SCRIPT = `
// Looked up each time: the header, with its button, is updated while live.
const allButtons = () => document.querySelectorAll('a.button');
const progressLines = document.querySelectorAll('.progress');
const setProgress = (text) => progressLines.forEach((line) => { line.textContent = text; });
let timer;
let hasRun = false;
function finish(message) {
  hasRun = false;
  clearTimeout(timer);
  allButtons().forEach((button) => { button.classList.remove('busy'); button.removeAttribute('aria-disabled'); });
  setProgress(message);
  document.querySelectorAll('[data-connection] [data-before]').forEach((item) => {
    [item.className, item.innerHTML] = item.dataset.before.split('|');
  });
}
document.addEventListener('click', (event) => {
  const button = event.target.closest('a.button');
  if (!button) return;
  // One run at a time: a second click would punch again.
  if (button.hasAttribute('aria-disabled') || (button.dataset.confirm && !confirm(button.dataset.confirm))) { event.preventDefault(); return; }
  allButtons().forEach((other) => other.setAttribute('aria-disabled', 'true'));
  button.classList.add('busy');
  setProgress(button.dataset.progress);
  if (['all', 'open', 'retry'].includes(button.dataset.command)) document.querySelectorAll('[data-connection] .value').forEach((item) => {
    item.dataset.before = item.className + '|' + item.innerHTML;
    item.className = 'value running';
    item.textContent = 'Đang kiểm tra';
  });
  timer = setTimeout(() => finish('Chưa thấy kết quả. Xem log hoặc chạy .\\\\clv status trước khi bấm lại.'), 120000);
});
const tabs = [...document.querySelectorAll('[role="tab"]')];
function showTab(id) {
  for (const tab of tabs) {
    tab.setAttribute('aria-selected', String(tab.id === id));
    document.getElementById(tab.getAttribute('aria-controls')).hidden = tab.id !== id;
  }
  sessionStorage.setItem('tab', id);
}
tabs.forEach((tab) => tab.addEventListener('click', () => showTab(tab.id)));
if (sessionStorage.getItem('tab') === 'tab-schedule') showTab('tab-schedule');
const months = [...document.querySelectorAll('.month')];
const steps = [...document.querySelectorAll('.month-nav [data-step]')];
const thisMonth = document.querySelector('.this-month');
const indexOf = (name) => months.findIndex((month) => month.dataset.month === name);
let shown = 0;
function showMonth(index) {
  shown = Math.min(Math.max(index, 0), months.length - 1);
  months.forEach((month, position) => { month.hidden = position !== shown; });
  document.querySelector('.month-nav h2').textContent = 'Tháng ' + months[shown].dataset.month;
  steps.forEach((step) => { step.disabled = !months[shown + Number(step.dataset.step)]; });
  thisMonth.disabled = months[shown].dataset.month === thisMonth.dataset.month;
  // Only another month is remembered, so the page follows the calendar by itself.
  sessionStorage.setItem('month-shown', thisMonth.disabled ? '' : months[shown].dataset.month);
}
if (months.length) {
  steps.forEach((step) => step.addEventListener('click', () => showMonth(shown + Number(step.dataset.step))));
  thisMonth.addEventListener('click', () => showMonth(indexOf(thisMonth.dataset.month)));
  const remembered = indexOf(sessionStorage.getItem('month-shown'));
  showMonth(remembered >= 0 ? remembered : indexOf(thisMonth.dataset.month));
}
// On a phone the calendar cells are too small for text: tap one to read it below.
document.querySelectorAll('.calendar td:not(.blank)').forEach((cell) => cell.addEventListener('click', () => {
  document.querySelectorAll('.calendar .picked').forEach((other) => other.classList.remove('picked'));
  cell.classList.add('picked');
  const month = cell.closest('.month').dataset.month;
  const text = (selector) => cell.querySelector(selector)?.textContent;
  document.querySelector('.day-detail').textContent = ['Ngày ' + parseInt(text('b'), 10) + '/' + month, text('.times-cell'), text('.request'), text('.reason'), text('.badge')].filter(Boolean).join(' · ');
}));
// Warn when the background checks have stopped. Judged here, since a dead task cannot update the page.
function checkStale() {
  const line = document.querySelector('.stale');
  const now = new Date();
  const minutes = now.getHours() * 60 + now.getMinutes();
  const [hour, minute] = (line.dataset.last || '06:00').split(':').map(Number);
  const isWorkTime = now.getDay() % 6 !== 0 && minutes >= 6 * 60 + 20 && minutes <= 22 * 60 + 30;
  line.hidden = !(line.dataset.on === 'true' && isWorkTime && minutes - hour * 60 - minute > 20);
}
checkStale();
setInterval(checkStale, 30000);
// Called every 2 seconds by lib/live.mjs. After a click, wait for that run instead of showing the state before it.
let liveAt = 0;
const isLive = () => Date.now() - liveAt < 15000;
function applyStatus(html, running, reportVersion) {
  liveAt = Date.now();
  // A newer page was written. Tried again on every call while something keeps this one open.
  if (reportVersion !== Number(document.documentElement.dataset.version)) reload();
  hasRun ||= running;
  if (document.querySelector('.busy') && !hasRun) return;
  const template = document.createElement('template');
  template.innerHTML = html;
  morph(document.querySelector('.status'), template.content.firstElementChild);
}
/** Change only what differs, so the moving icons are not restarted every 2 seconds. */
function morph(from, to) {
  // A clicked button keeps its loading state.
  if (from.isEqualNode(to) || (from.nodeName === 'A' && from.hasAttribute('aria-disabled'))) return;
  if (from.nodeName !== to.nodeName || from.nodeType !== 1 || from.childNodes.length !== to.childNodes.length) {
    from.replaceWith(to);
    return;
  }
  [...from.attributes].forEach(({ name }) => { if (!to.hasAttribute(name)) from.removeAttribute(name); });
  [...to.attributes].forEach(({ name, value }) => { if (from.getAttribute(name) !== value) from.setAttribute(name, value); });
  const children = [...to.childNodes];
  [...from.childNodes].forEach((child, index) => morph(child, children[index]));
}
setInterval(() => {
  const line = document.querySelector('.status .live');
  if (!line || isLive()) return;
  line.classList.replace('live', 'lost');
  line.textContent = 'Ngừng cập nhật từ ' + line.dataset.at + '. Mở lại bằng clt-daily.';
  line.hidden = false;
}, 5000);
// Pick up what the background checks write. Never while a button is running.
// With the popup open it waits until that is closed.
let isReloadDue = false;
const reload = () => {
  isReloadDue = Boolean(document.querySelector('dialog[open]'));
  if (!isReloadDue && !document.querySelector('.busy')) location.reload();
};
setInterval(() => { if (!document.hidden && !isLive()) reload(); }, 60000);
const details = document.querySelector('details');
if (details) {
  details.open = sessionStorage.getItem('month') === 'open';
  details.addEventListener('toggle', () => sessionStorage.setItem('month', details.open ? 'open' : ''));
}
// Blueprint opens in a new tab, which hides this one.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && !isLive()) reload();
  else if (document.querySelector('.busy[data-command="open"]')) finish('');
});`;

function renderButtons() {
  if (!buttonUrl('all')) return '';
  return `<p class="buttons"><a class="button primary" data-command="all" data-progress="Đang bật VPN, đăng nhập và chấm công. Trang sẽ tự cập nhật khi xong." href="${buttonUrl('all')}">Chạy lại tất cả và chấm công</a>
<a class="button" data-command="open" data-progress="Đang bật VPN, đăng nhập và mở Blueprint ở tab mới." href="${buttonUrl('open')}">Mở Blueprint</a></p>
<p class="progress muted" role="status"></p>`;
}

function renderSteps({ steps, time, title }) {
  const rows = steps.map(({ skill, state, output }) =>
    `<tr><th scope="row">${escape(skill)}</th>`
    + `<td>${badge(state)}</td>`
    + `<td class="notes output${state === 'failed' ? ' bad' : ''}">${escape(output || '–')}</td></tr>`).join('\n');
  return `<h2>Lần chạy gần nhất</h2>\n<p class="muted">${escape(time)} · clv ${escape(title)}</p>
<div class="table"><table class="steps">
<thead><tr><th>Skill</th><th>Kết quả</th><th>Chi tiết</th></tr></thead>
<tbody>
${rows}
</tbody>
</table></div>`;
}

function renderDays(days, leaves, today) {
  const rows = days.map((day) => {
    const { lateIn, earlyOut } = violations(day, leaves);
    const kind = [day.wrkDt === today && 'today', day.dyTpCd !== 'B' && 'off'].filter(Boolean).join(' ');
    return `<tr class="${kind}"><th scope="row">${shortDate(day.wrkDt)} <span class="muted">${weekday(day.wrkDt)}</span></th>`
      + `<td>${time(day.atndTms, lateIn)}</td><td>${time(day.lveTms, earlyOut)}</td><td>${duration(day)}</td>`
      + `<td class="notes">${renderNotes(notes(day, leaves, today))}</td></tr>`;
  }).join('\n');
  return `<div class="table"><table class="days">
<thead><tr><th>Ngày</th><th>Vào</th><th>Ra</th><th>Từ vào đến ra</th><th>Ghi chú</th></tr></thead>
<tbody>
${rows}
</tbody>
</table></div>`;
}

/** Today's times, with the whole month folded below. `today` is MM/DD/YYYY, as Blueprint sends it. */
function renderAttendance({ days, leaves, today, readAt }) {
  const current = days.find((day) => day.wrkDt === today);
  const { lateIn, earlyOut } = violations(current, leaves);
  return `<h1>${headline(current)}</h1>
<p class="muted">${weekday(today)}, ${shortDate(today)}/${today.slice(6)} · Ca ${escape(current.wrkShft ?? 'không có')}</p>
<dl class="times">
<div><dt>Giờ vào</dt><dd>${time(current.atndTms, lateIn)}</dd></div>
<div><dt>Giờ ra</dt><dd>${time(current.lveTms, earlyOut)}</dd></div>
</dl>
${renderButtons()}
<h2>Hôm nay</h2>
${renderDays([current], leaves, today)}
<details>
<summary><span class="when-closed">Xem cả tháng ${today.slice(0, 2)}/${today.slice(6)}</span><span class="when-open">Thu gọn</span></summary>
${renderDays(days, leaves, today)}
</details>
<p class="muted">Đọc lúc ${localNow(readAt).time}. Giờ in đỏ: vào sau ${LATEST_IN} hoặc ra trước ${EARLIEST_OUT}.</p>`;
}

// Last in the page, so it wins over the rules above. Tables become stacked rows instead of scrolling sideways.
const MOBILE_CSS = `
.day-detail { display: none; }
@media (max-width: 680px) {
  body { padding: 12px 12px 32px; }
  h1 { font-size: 21px; }
  h2 { margin: 24px 0 10px; font-size: 17px; }
  .status .group { flex-basis: 100%; padding: 10px 0; }
  .status .group + .group { border-left: 0; border-top: 1px solid var(--line); }
  .status .account { padding-right: 8px; }
  .status .settings-open:not(.setup, .problem) { width: 44px; height: 44px; margin: -6px 0; }
  .status .next { padding: 10px 14px; }
  .tabs { margin-bottom: 20px; }
  .tabs button { flex: 1; min-height: 46px; padding: 8px; white-space: nowrap; }
  .times { gap: 12px; margin: 16px 0 8px; }
  .times > div { flex: 1; padding: 10px 14px; border: 1px solid var(--line); border-radius: 10px; background: var(--card); }
  .times dd { font-size: 36px; }
  .buttons { gap: 10px; }
  .button.small { padding: 9px 14px; }
  .button:not(.small) { width: 100%; margin-top: 0; padding: 12px 16px; text-align: center; }
  :is(.days, .steps, .facts, .holidays) :is(th, td) { padding: 0; border: 0; white-space: normal; }
  :is(.days, .steps, .facts, .holidays) tbody tr { display: grid; gap: 2px 10px; align-items: center; padding: 10px 14px; border-top: 1px solid var(--line); }
  :is(.days, .steps, .facts, .holidays) tbody tr:first-child { border-top: 0; }
  :is(.steps, .facts, .holidays) thead { display: none; }
  .days thead tr, .days tbody tr { display: grid; grid-template-columns: 1.7fr 1fr 1fr 1fr; gap: 2px 8px; }
  .days thead tr { padding: 8px 14px; border-bottom: 1px solid var(--line); }
  .days thead th { font-size: 12px; }
  .days thead th:last-child, .days .notes:empty { display: none; }
  .days .notes { grid-column: 1 / -1; }
  .steps tbody tr { grid-template-columns: 1fr auto; }
  .steps .notes { grid-column: 1 / -1; font-size: 14px; }
  .steps th { font-weight: 600; }
  .facts tbody tr { grid-template-columns: 1fr; }
  .facts th { width: auto; color: var(--muted); font-size: 13px; }
  .holidays tbody tr { grid-template-columns: 1fr auto auto; }
  .holidays th { grid-column: 1; }
  .holidays td:nth-child(2) { grid-column: 1 / -1; grid-row: 2; }
  .holidays td:nth-child(5) { grid-column: 1 / -1; grid-row: 3; }
  summary { display: flex; align-items: center; min-height: 44px; margin-bottom: 4px; }
  .log { max-height: 360px; padding: 4px 12px 10px; }
  .month-nav { gap: 8px; margin-top: 24px; }
  .month-nav h2 { flex: 1; min-width: 0; }
  .month-nav button { height: 42px; width: 42px; }
  .calendar { min-width: 0; }
  .calendar th { padding: 6px 0; font-size: 11px; text-align: center; }
  .calendar td { height: 62px; padding: 4px 1px; text-align: center; cursor: pointer; }
  .calendar i { float: none; margin-left: 2px; font-size: 11px; }
  .calendar b { font-size: 14px; }
  .calendar .times-cell { font-size: 10px; font-weight: 500; line-height: 1.25; white-space: normal; }
  .calendar .times-cell small { display: block; height: 0; overflow: hidden; }
  .calendar .request, .calendar .reason { display: none; }
  .calendar .badge { max-width: 100%; padding: 0; font-size: 0; background: none; }
  .calendar .badge.running::before { margin: 0; }
  .calendar .picked { outline: 2px solid var(--text); outline-offset: -2px; }
  .day-detail { display: block; min-height: 48px; margin-top: 8px; color: var(--muted); font-size: 14px; }
  dialog { width: 100vw; max-width: none; height: 100dvh; max-height: none; margin: 0; padding: 16px 16px 0; border: 0; border-radius: 0; }
  .field :is(input:not(.file-input), select, .file-box) { height: 44px; font-size: 16px; }
  .secret button { min-width: 52px; }
  .settings-actions { position: sticky; bottom: 0; margin: 12px -16px 0; padding: 12px 16px; border-top: 1px solid var(--line); background: var(--card); }
  .settings-actions .button { flex: 1; width: auto; }
}`;

/** Remember a run, so that later refreshes can still show it. */
export function saveRun(title, steps) {
  const { date, time } = localNow();
  mkdirSync(resolve(LAST_RUN_FILE, '..'), { recursive: true });
  writeFileSync(LAST_RUN_FILE, JSON.stringify({ title, steps, date, time }));
}

function loadRun(date) {
  try {
    const run = JSON.parse(readFileSync(LAST_RUN_FILE, 'utf8'));
    return run.date === date ? run : null;
  } catch {
    return null;
  }
}

/** The status line. `task` saves asking Windows again when it is already known. */
export function buildHeader({ connection = readConnection(), task } = {}) {
  const { date, time } = localNow();
  const attendance = loadAttendance();
  return renderHeader({
    connection, date, time: time.slice(0, 5), status: readStatus(date, task), user: process.env.BLUEPRINT_USERNAME, missing: missingFields(),
    problem: findProblem(connection, loadRun(date), process.env.BLUEPRINT_USERNAME),
    attendance: attendance && isoDate(attendance.today) === date ? attendance : null,
  });
}

/** Write one self-contained page: today, auto punching, the latest run, today's log. Asking Windows is slow: pass `connection` and `task` when known. */
export function writeReport({ connection = readConnection(), task } = {}) {
  const { date } = localNow();
  const attendance = loadAttendance();
  const lastRun = loadRun(date);
  const status = readStatus(date, task);
  const version = Date.now();
  const problem = missingFields().length ? null : findProblem(connection, lastRun, process.env.BLUEPRINT_USERNAME);
  // Yesterday's data must not be shown as today's.
  const isCurrent = attendance && isoDate(attendance.today) === date;
  const summary = isCurrent ? renderAttendance(attendance)
    : `<h1>Chưa đọc được giờ chấm công hôm nay</h1>\n${problem ? `<p class="bad">${escape(problem.name)}: ${escape(problem.text)}</p>\n` : ''}${renderButtons()}`;

  mkdirSync(resolve(REPORT_FILE, '..'), { recursive: true });
  writeFileSync(REPORT_FILE, `<!DOCTYPE html>
<html lang="vi" data-version="${version}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="../assets/clt-daily.ico">
<title>Chấm công ${date}</title>
<style>
:root { color-scheme: light dark; --bg: #f5f7f6; --card: #fff; --text: #17211d; --muted: #5c6b64; --line: #dde4e0;
  --accent: #0b6b4f; --warn: #9a3d00; --warn-bg: #fdebdc;
  --ok: #0a5c43; --ok-bg: #d5efe3; --bad: #a01c1c; --bad-bg: #fbdfdd; --idle-bg: #e6ebe8;
  --action: #1f56c4; --action-text: #fff; --action-bg: #dfe9fd;
  --caution: #6f4e00; --caution-bg: #fff0b8;
  --festive: #5a2ca8; --festive-bg: #ebe2fc; }
@media (prefers-color-scheme: dark) { :root { --bg: #111715; --card: #1a2220; --text: #e6ece9; --muted: #9aa8a2;
  --line: #2c3733; --accent: #6fd0ad; --warn: #ffb783; --warn-bg: #43270f;
  --ok: #86e0bd; --ok-bg: #173d2f; --bad: #ffaaa3; --bad-bg: #4a1c1a; --idle-bg: #2a3431;
  --action: #9dbdff; --action-text: #0d1c3d; --action-bg: #1c2e55;
  --caution: #f7db7c; --caution-bg: #453909;
  --festive: #d0b8ff; --festive-bg: #35245f; } }
* { box-sizing: border-box; }
body { margin: 0; padding: 32px 16px; background: var(--bg); color: var(--text); font: 16px/1.5 "Segoe UI", system-ui, sans-serif; }
main { max-width: 760px; margin: auto; }
h1 { margin: 0; font-size: 24px; }
h2 { margin: 32px 0 12px; font-size: 18px; }
p { margin: 4px 0; }
.muted { color: var(--muted); }
.badge { display: inline-block; padding: 2px 10px; border-radius: 999px; font-size: 13px; font-weight: 600; }
.badge.ok { background: var(--ok-bg); color: var(--ok); }
.badge.refused { background: var(--warn-bg); color: var(--warn); }
.badge.failed { background: var(--bad-bg); color: var(--bad); }
.badge.skipped { background: var(--idle-bg); color: var(--muted); }
.buttons { display: flex; flex-wrap: wrap; gap: 12px; margin: 16px 0 0; }
.button { display: inline-block; margin-top: 8px; padding: 9px 18px; border: 1px solid var(--line); border-radius: 8px; background: var(--card); color: var(--text); font-weight: 600; text-decoration: none; }
.button.primary { border-color: var(--action); background: var(--action); color: var(--action-text); }
.button:hover { border-color: var(--action); }
.button.primary:hover { filter: brightness(1.12); }
.button:focus-visible, summary:focus-visible { outline: 3px solid var(--action); outline-offset: 2px; }
.button[aria-disabled] { opacity: .55; cursor: progress; }
.button.busy { opacity: 1; }
.badge.running { margin-right: 6px; background: var(--action-bg); color: var(--action); }
.badge.running::before { width: 11px; height: 11px; margin-right: 6px; vertical-align: -1px; }
.button.busy::before { width: 14px; height: 14px; margin-right: 8px; vertical-align: -2px; }
.button.busy::before, .badge.running::before { content: ""; display: inline-block;
  border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%; animation: spin .8s linear infinite; }
@keyframes spin { to { transform: rotate(1turn); } }
@media (prefers-reduced-motion: reduce) { .button.busy::before, .badge.running::before { animation-duration: 4s; } }
.section-head { display: flex; align-items: center; justify-content: space-between; margin: 32px 0 12px; }
.section-head h2 { margin: 0; }
.button.small { width: auto; margin: 0; padding: 5px 14px; font-size: 14px; }
.progress { margin-top: 10px; }
.progress:empty { display: none; }
.status { display: flex; flex-wrap: wrap; margin-bottom: 20px; background: var(--card); border: 1px solid var(--line); border-radius: 10px; }
.status .group { display: flex; flex: 2 1 0; align-items: center; min-width: 0; padding: 12px 0; }
.status .group + .group { border-left: 1px solid var(--line); }
.status .account { flex: 1.1 1 0; padding-right: 12px; }
.status .item { flex: 1; min-width: 0; padding: 0 0 0 14px; }
.status .label { display: flex; align-items: center; gap: 5px; color: var(--muted); font-size: 12px; white-space: nowrap; }
.status .label .icon { flex: none; width: 15px; height: 15px; }
.status .value { display: inline-flex; align-items: center; gap: 5px; max-width: 100%; margin-top: 5px; padding: 3px 10px 3px 7px; border-radius: 999px; background: var(--idle-bg); color: var(--text); font-size: 13px; font-weight: 600; line-height: 18px; white-space: nowrap; font-variant-numeric: tabular-nums; }
.status .value > span { overflow: hidden; text-overflow: ellipsis; }
.status .value .icon { flex: none; width: 14px; height: 14px; stroke-width: 2.6; }
.status .value.plain { padding-left: 10px; }
.status .value.ok { background: var(--ok-bg); color: var(--ok); }
.status .value.idle { color: var(--muted); }
.status .value.warn { background: var(--caution-bg); color: var(--caution); }
.status .value.bad { background: var(--bad-bg); color: var(--bad); }
.status .value.running { background: var(--action-bg); color: var(--action); }
.status .value.running::before { content: ""; flex: none; width: 11px; height: 11px; margin: 0 1px; border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%; animation: spin .8s linear infinite; }
.status .next { display: flex; flex-wrap: wrap; flex-basis: 100%; align-items: center; gap: 6px 10px; margin: 0; padding: 9px 14px; border-top: 1px solid var(--line); font-size: 14px; }
.status .next .value { margin-top: 0; }
.status .next.bad { font-weight: 400; }
.status .lost { flex-basis: 100%; margin: 0; padding: 6px 16px; border-top: 1px solid var(--line); color: var(--bad); font-size: 13px; }
.status .value.ok .icon path { stroke-dasharray: 24; animation: draw 4s ease-out infinite; }
.status .value.bad .icon { animation: shake 2.4s ease-in-out infinite; }
.status .value.warn .icon { animation: blink 1.6s ease-in-out infinite; }
.status .value .hand { transform-origin: 12px 12px; animation: spin 6s linear infinite; }
.status .retry { margin: 0 0 0 auto; padding: 4px 12px; font-size: 13px; }
.status .retry .icon { width: 14px; height: 14px; margin-right: 5px; vertical-align: -2px; stroke-width: 2.4; }
.status .retry.busy .icon { display: none; }
.status .nudge { display: flex; animation: nudge 1.6s ease-in-out infinite; }
@keyframes draw { 0% { stroke-dashoffset: 24; } 15%, 100% { stroke-dashoffset: 0; } }
@keyframes shake { 0%, 24%, 100% { transform: none; } 4%, 12%, 20% { transform: translateX(-1.5px); } 8%, 16% { transform: translateX(1.5px); } }
@keyframes blink { 50% { opacity: .3; } }
@keyframes nudge { 50% { transform: translateX(3px); } }
@media (prefers-reduced-motion: reduce) { .status .value.running::before { animation-duration: 4s; } .status :is(.icon, .icon path, .hand, .nudge) { animation: none !important; } }
.tabs { display: flex; gap: 4px; margin-bottom: 28px; border-bottom: 1px solid var(--line); }
.tabs button { margin-bottom: -1px; padding: 10px 16px; border: 0; border-bottom: 3px solid transparent; background: none; color: var(--muted); font: inherit; font-weight: 600; cursor: pointer; }
.tabs button[aria-selected="true"] { border-color: var(--action); color: var(--text); }
.tabs button:focus-visible { outline: 3px solid var(--action); outline-offset: -3px; }
#panel-schedule h2:first-child { margin-top: 0; }
.stale { margin: 0 0 12px; padding: 10px 14px; border-radius: 8px; background: var(--bad-bg); color: var(--bad); }
.month-nav { display: flex; align-items: center; gap: 6px; margin: 32px 0 12px; }
.month-nav h2 { min-width: 140px; margin: 0; }
.month-nav button { width: 36px; height: 36px; border: 1px solid var(--line); border-radius: 8px; background: var(--card); color: var(--text); font-size: 20px; line-height: 1; cursor: pointer; }
.month-nav .this-month { width: auto; padding: 0 12px; font: inherit; font-size: 14px; }
.month-nav button:hover:enabled { border-color: var(--action); }
.month-nav button:disabled { opacity: .4; cursor: default; }
.month-nav button:focus-visible { outline: 3px solid var(--action); outline-offset: 2px; }
.calendar { table-layout: fixed; min-width: 700px; }
.calendar th, .calendar td { padding: 8px 10px; border-left: 1px solid var(--line); white-space: normal; }
.calendar tr > :first-child { border-left: 0; }
.calendar td { height: 112px; vertical-align: top; font-size: 13px; }
.calendar b { display: block; font-size: 15px; font-weight: 600; }
.calendar .badge { margin: 4px 0 0; padding: 1px 8px; font-size: 12px; font-style: normal; white-space: nowrap; }
.calendar .weekend, .calendar .blank { background: var(--bg); color: var(--muted); }
.calendar td > .times-cell { display: block; }
.calendar i { float: right; font-style: normal; }
.calendar .times-cell { margin: 2px 0; color: var(--text); font-size: 14px; font-weight: 600; letter-spacing: -.01em; white-space: nowrap; }
.calendar .times-cell small { margin: 0 2px; color: var(--muted); font-size: 11px; font-weight: 400; }
.calendar .times-cell .bad { font-weight: 700; }
.calendar .request, .calendar .reason { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
.calendar .request { font-weight: 600; }
.calendar .times-cell ~ .request { -webkit-line-clamp: 1; }
.calendar .request ~ .reason { -webkit-line-clamp: 1; }
.calendar :is(.success, .warning, .error, .holiday) .reason { width: fit-content; margin-top: 4px; padding: 1px 8px; border-radius: 6px; color: var(--card); font-size: 12px; font-weight: 600; }
.calendar .success .reason { background: var(--ok); }
.calendar .warning .reason { background: var(--caution); }
.calendar .holiday .reason { background: var(--festive); }
.calendar .error .reason { background: var(--bad); }
.calendar .planned .reason { color: var(--action); }
.calendar .holiday, .legend .holiday { background: var(--festive-bg); color: var(--festive); }
.holiday-name { display: inline-block; padding: 2px 10px; border-radius: 6px; background: var(--festive-bg); color: var(--festive); font-weight: 600; }
.holidays th small { display: block; color: var(--muted); }
.holidays .next { background: var(--festive-bg); }
.holidays .next .holiday-name { background: var(--festive); color: var(--card); }
.calendar .leave { background: var(--action-bg); color: var(--action); }
.calendar .success, .legend .success { background: var(--ok-bg); color: var(--ok); }
.calendar .warning, .legend .warning { background: var(--caution-bg); color: var(--caution); }
.calendar .error, .legend .error { background: var(--bad-bg); color: var(--bad); }
.legend { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; font-size: 13px; }
.legend span { padding: 2px 10px; border-radius: 4px; }
.calendar .current { box-shadow: inset 0 0 0 2px var(--action); }
.facts th { width: 320px; }
.facts tr:first-child > * { border-top: 0; }
h2 .badge { margin-left: 6px; vertical-align: 2px; }
details { margin-top: 12px; }
summary { width: fit-content; margin-bottom: 12px; padding: 4px 0; color: var(--accent); font-weight: 600; cursor: pointer; }
details[open] .when-closed, details:not([open]) .when-open { display: none; }
.off { color: var(--muted); }
details .today { background: var(--ok-bg); }
.notes.output { white-space: pre-line; overflow-wrap: anywhere; }
.log { padding: 4px 14px 12px; max-height: 420px; overflow: auto; background: var(--card); border: 1px solid var(--line);
  border-radius: 8px; font-size: 14px; }
.log .run { margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--line); }
.log .run:first-child { margin-top: 0; border-top: 0; }
.log time { margin-right: 8px; color: var(--muted); font-variant-numeric: tabular-nums; }
.log .entry { display: grid; grid-template-columns: 120px 104px 1fr; gap: 12px; align-items: baseline; padding: 3px 0; overflow-wrap: anywhere; }
@media (max-width: 560px) { .log .entry { grid-template-columns: 1fr auto; } .log .entry span:last-child { grid-column: 1 / -1; } }
.times { display: flex; flex-wrap: wrap; gap: 16px 48px; margin: 20px 0 12px; }
.times dt { color: var(--muted); }
.times dd { margin: 0; font-size: 44px; font-weight: 600; line-height: 1.1; color: var(--accent); font-variant-numeric: tabular-nums; }
.table { overflow-x: auto; background: var(--card); border: 1px solid var(--line); border-radius: 8px; }
table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
th, td { padding: 8px 14px; text-align: left; white-space: nowrap; border-top: 1px solid var(--line); font-weight: 400; }
thead th { border-top: 0; color: var(--muted); font-size: 14px; }
.notes { white-space: normal; }
.note.warn { display: inline-block; padding: 0 8px; border-radius: 4px; background: var(--bad-bg); color: var(--bad); }
.bad { color: var(--bad); font-weight: 600; }${SETTINGS_CSS}${MOBILE_CSS}
</style>
</head>
<body>
<main>
${buildHeader({ connection, task: { state: status.state, next: status.next } })}
<div class="tabs" role="tablist">
<button type="button" role="tab" id="tab-today" aria-controls="panel-today" aria-selected="true">Hôm nay</button>
<button type="button" role="tab" id="tab-schedule" aria-controls="panel-schedule" aria-selected="false">Lịch tự chấm <span class="badge ${status.state === 'on' ? 'ok' : 'skipped'}">${status.state === 'on' ? 'Bật' : 'Tắt'}</span></button>
</div>
<section id="panel-today" role="tabpanel" aria-labelledby="tab-today">
${summary}
${lastRun ? renderSteps(lastRun) : ''}
${renderLogSection(readLog(date))}
</section>
<section id="panel-schedule" role="tabpanel" aria-labelledby="tab-schedule" hidden>
${renderSchedule({ status, attendance: isCurrent ? attendance : null, date })}
</section>
</main>
${renderSettings()}
<script>${BUTTON_SCRIPT}${SETTINGS_SCRIPT}</script>
</body>
</html>
`);
  // The page knows its own version, so lib/live.mjs can tell an open page that a newer one exists.
  utimesSync(REPORT_FILE, new Date(version), new Date(version));
  return REPORT_FILE;
}
