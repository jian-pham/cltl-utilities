// Hands-free punching. A scheduled task runs "clv auto run" every 5 minutes on weekdays.
// It punches only while the user is really at the computer, so the record stays true.
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { EARLIEST_OUT, halfDay, isCorrection, isoDate, leavesOn, notes, shortDate } from './attendance-view.mjs';
import { localNow } from './day-log.mjs';
import { ROOT } from './env.mjs';
import { loadHolidays } from './holidays.mjs';
import { powershell } from './powershell.mjs';

// Both ends are included. After changing them, run "clv auto on" to update the scheduled task.
const IN_FROM = '06:00';
// Punch in at the first active moment, with one more check at IN_TARGET, just before the shift starts.
// A late arrival is still punched, at its real time.
const IN_TARGET = '08:29';
const IN_UNTIL = '17:29';
const OUT_FROM = '17:31';
const OUT_UNTIL = '22:00';
const MAX_IDLE_SECONDS = 300;
// Other failures are retried until the punch hours end, waiting longer each time.
const RETRY_MINUTES = [5, 10, 15];
const WARN_AFTER_FAILURES = 3;
// Repeating these cannot help, and repeating a rejected login can lock the account.
const PERMANENT = /(password|otp) rejected|rejected the login|not allowed|missing "Location"/i;
const REMIND_IN = '08:20';
const REMIND_OUT = '17:45';

/** Why a check did not punch, or how it ended: console text and page text. */
export const OUTCOMES = {
  outside: ['Outside the punch hours', 'Ngoài khung giờ chấm'],
  idle: ['You are not at the computer', 'Bạn không dùng máy, chưa chấm'],
  holiday: ['Not a business day', 'Không phải ngày làm việc'],
  leave: ['There is a leave request today', 'Hôm nay có đơn nghỉ, cần thì chấm tay'],
  halfDay: ['Half-day leave today', 'Hôm nay nghỉ nửa buổi, phải chấm tay'],
  alreadyIn: ['Already punched in', 'Đã có giờ vào'],
  alreadyOut: ['Already punched out', 'Đã có giờ ra'],
  noIn: ['Not punched in today', 'Chưa có giờ vào nên không chấm ra'],
  punched: ['Punched', 'Đã tự chấm'],
  failed: ['Failed, will try again', 'Lỗi, sẽ thử lại'],
  waiting: ['Waiting before the next try', 'Vừa lỗi, đang chờ để thử lại'],
  blocked: ['Stopped until .env is changed', 'Đã dừng: sai đăng nhập hoặc không có quyền. Sửa .env để chạy lại'],
};

const TASK = 'clt-daily-auto';
const STATE_FILE = resolve(ROOT, '.state', 'auto.json');

/** Which punch this time of day is for: 'in', 'out' or null. `time` is HH:MM[:SS]. */
export function windowAt(time) {
  const now = time.slice(0, 5);
  if (now >= IN_FROM && now <= IN_UNTIL) return 'in';
  if (now >= OUT_FROM && now <= OUT_UNTIL) return 'out';
  return null;
}

export const isHoliday = (date) => Object.hasOwn(loadHolidays(), date);

/** True once, on a public holiday that Blueprint does not list: the user may have to work that day. */
export const isUnconfirmedHoliday = (date) => loadHolidays()[date]?.source === 'public'
  && new Date(date).getUTCDay() % 6 !== 0 && once(date, 'unconfirmed-holiday');

/** What to do with today's attendance: { punch: 'in' | 'out' } or { skip: outcome, half? }. */
export function decide(direction, { days, leaves, today }) {
  const day = days.find((item) => item.wrkDt === today);
  if (day.dyTpCd !== 'B') return { skip: 'holiday' };
  const timeOff = leaves.filter((leave) => leave.lveDt === today && !isCorrection(leave));
  // Two half days make a full day off.
  if (timeOff.length === 1 && halfDay(timeOff[0])) return { skip: 'halfDay', half: halfDay(timeOff[0]) };
  if (timeOff.length) return { skip: 'leave' };
  if (direction === 'in') return day.atndTms ? { skip: 'alreadyIn' } : { punch: 'in' };
  if (!day.atndTms) return { skip: 'noIn' };
  if (day.lveTms && day.lveTms >= EARLIEST_OUT.replace(':', '')) return { skip: 'alreadyOut' };
  return { punch: 'out' };
}

/** True when the screen is unlocked and there was keyboard or mouse input recently. */
export function isUserActive() {
  const idle = Number(powershell(`
Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public static class Idle {
  [StructLayout(LayoutKind.Sequential)] struct Info { public uint Size; public uint Time; }
  [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref Info info);
  public static uint Seconds() { Info i = new Info(); i.Size = 8; GetLastInputInfo(ref i); return unchecked((uint)Environment.TickCount - i.Time) / 1000; } }'
if (Get-Process LogonUI -ErrorAction SilentlyContinue) { 999999 } else { [Idle]::Seconds() }`));
  return idle <= MAX_IDLE_SECONDS;
}

function readState(date) {
  let state = {};
  try {
    state = JSON.parse(readFileSync(STATE_FILE, 'utf8'));
  } catch { /* first run, or an unreadable file: start again */ }
  if (state.date === date) return state;
  // A new day starts clean, but a rejected login stays blocked.
  return { date, done: {}, failures: {}, blocked: state.blocked };
}

function saveState(state) {
  mkdirSync(dirname(STATE_FILE), { recursive: true });
  writeFileSync(STATE_FILE, JSON.stringify(state));
}

/** Outcome that ends this punch for today, or undefined while it is still open. */
export const settledOutcome = (date, direction) => readState(date).done[direction];

/** Remember the latest check for the page. */
export function saveCheck(date, time, outcome) {
  saveState({ ...readState(date), lastCheck: { time, outcome } });
}

export function settle(date, direction, reason) {
  const state = readState(date);
  state.done[direction] = reason;
  saveState(state);
}

const envVersion = () => statSync(resolve(ROOT, '.env'), { throwIfNoEntry: false })?.mtimeMs ?? 0;

/** After a permanent failure nothing is sent, on any day, until .env is edited or a login works. */
export const isBlocked = (date) => readState(date).blocked === envVersion();

/** A login that works again ends the stop, even without a change in .env. */
export function unblock(date) {
  if (isBlocked(date)) saveState({ ...readState(date), blocked: undefined });
}

/** Stop auto punching when repeating this failure cannot help. */
export function blockIfPermanent(date, output) {
  const isPermanent = PERMANENT.test(output);
  if (isPermanent) saveState({ ...readState(date), blocked: envVersion() });
  return isPermanent;
}

/** True while a failed punch waits for its next try. The exact checks at IN_TARGET and OUT_FROM never wait. */
export function isWaiting(date, time, direction, now = Date.now()) {
  if ([IN_TARGET, OUT_FROM].includes(time.slice(0, 5))) return false;
  return now < (readState(date).retryAt?.[direction] ?? 0);
}

/** Record a failure. Returns { outcome, warn }: what to show, and whether to notify the user now. */
export function recordFailure(date, direction, output, now = Date.now()) {
  if (blockIfPermanent(date, output)) return { outcome: 'blocked', warn: true };
  const state = readState(date);
  const count = (state.failures[direction] ?? 0) + 1;
  state.failures[direction] = count;
  const minutes = RETRY_MINUTES[Math.min(count, RETRY_MINUTES.length) - 1];
  // Slightly less than the interval, so the scheduled check at that minute is not missed.
  state.retryAt = { ...state.retryAt, [direction]: now + minutes * 60_000 - 30_000 };
  saveState(state);
  return { outcome: 'failed', warn: count === WARN_AFTER_FAILURES };
}

/** True once per day and kind, when the user should hear that a punch is still missing. */
export function shouldRemind(date, time, direction) {
  if (time.slice(0, 5) < (direction === 'in' ? REMIND_IN : REMIND_OUT)) return false;
  return once(date, `missing-${direction}`);
}

function once(date, key) {
  const state = readState(date);
  if (state.reminded?.[key]) return false;
  saveState({ ...state, reminded: { ...state.reminded, [key]: true } });
  return true;
}

/** Problem of the last working day before today, once per day, or null. Looks at this month only. */
export function previousDayProblem(date, { days, leaves, today }) {
  const day = days.filter((item) => isoDate(item.wrkDt) < isoDate(today) && item.dyTpCd === 'B' && !isHoliday(isoDate(item.wrkDt))).at(-1);
  // With a request already sent there is nothing left to remind about.
  const problems = day && !leavesOn(day, leaves).length ? notes(day, leaves, today).filter(({ warn }) => warn).map(({ text }) => text) : [];
  return problems.length && once(date, 'previous-day') ? `${shortDate(day.wrkDt)}: ${problems.join(', ')}` : null;
}

/** Windows notification. A failure here must never affect the punch. */
export function notify(title, message) {
  try {
    powershell(`
[void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
$xml = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
$text = $xml.GetElementsByTagName('text')
[void]$text.Item(0).AppendChild($xml.CreateTextNode($env:CLV_TITLE)); [void]$text.Item(1).AppendChild($xml.CreateTextNode($env:CLV_MESSAGE))
$app = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe'
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($app).Show([Windows.UI.Notifications.ToastNotification]::new($xml))`,
    { CLV_TITLE: title, CLV_MESSAGE: message });
  } catch (error) {
    console.error(`Notification not shown: ${error.message}`);
  }
}

/** Register the task and switch it on. It starts with Windows (at sign-in) and repeats through the day. */
export function turnOn() {
  powershell(`
$me = "$env:USERDOMAIN\\$env:USERNAME"
$action = New-ScheduledTaskAction -Execute "$env:SystemRoot\\System32\\conhost.exe" -Argument $env:CLV_ARGS -WorkingDirectory $env:CLV_ROOT
$daily = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Monday,Tuesday,Wednesday,Thursday,Friday -At '${IN_FROM}'
$daily.Repetition = (New-ScheduledTaskTrigger -Once -At '${IN_FROM}' -RepetitionInterval (New-TimeSpan -Minutes 5) -RepetitionDuration (New-TimeSpan -Hours ${Number(OUT_UNTIL.slice(0, 2)) + 1 - Number(IN_FROM.slice(0, 2))})).Repetition
$exact = '${IN_TARGET}','${OUT_FROM}' | ForEach-Object { New-ScheduledTaskTrigger -Weekly -DaysOfWeek Monday,Tuesday,Wednesday,Thursday,Friday -At $_ }
$logon = New-ScheduledTaskTrigger -AtLogOn -User $me
$logon.Delay = 'PT1M'
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 5)
$principal = New-ScheduledTaskPrincipal -UserId $me -LogonType Interactive -RunLevel Limited
[void](Register-ScheduledTask -TaskName '${TASK}' -Action $action -Trigger (@($daily) + $exact + $logon) -Settings $settings -Principal $principal -Description 'Punch in and out on Blueprint while the user is at the computer.' -Force)`,
  { CLV_ROOT: ROOT, CLV_ARGS: `--headless "${process.execPath}" "${resolve(ROOT, 'clv.mjs')}" auto run` });
}

const onTask = (command) => powershell(
  `$t = Get-ScheduledTask | Where-Object TaskName -eq '${TASK}'; if ($t) { [void]($t | ${command}) }`);

/** Switch off but keep it installed. */
export const turnOff = () => onTask('Disable-ScheduledTask');
export const uninstall = () => onTask('Unregister-ScheduledTask -Confirm:$false');

/** The scheduled task: { state: 'on' | 'off' | 'missing', next }. */
export function readTask() {
  const [state, next] = powershell(`$t = Get-ScheduledTask | Where-Object TaskName -eq '${TASK}'
if ($t) { $n = ($t | Get-ScheduledTaskInfo).NextRunTime; "$($t.State)|$(if ($n) { $n.ToString('yyyy-MM-dd HH:mm') })" }`).split('|');
  return { state: !state ? 'missing' : state === 'Disabled' ? 'off' : 'on', next: next || null };
}

/** Everything the page and "clv auto status" show about auto punching. */
export function readStatus(date, task = readTask()) {
  const { done, lastCheck, retryAt = {} } = readState(date);
  return {
    ...task, lastCheck, done, isBlocked: isBlocked(date),
    // HH:MM in Vietnam. retryAt is kept 30 seconds early, see recordFailure().
    retryAt: Object.fromEntries(Object.entries(retryAt).map(([direction, at]) => [direction, localNow(at + 30_000).time.slice(0, 5)])),
    hours: { inFrom: IN_FROM, inTarget: IN_TARGET, inUntil: IN_UNTIL, outFrom: OUT_FROM, outUntil: OUT_UNTIL },
  };
}
