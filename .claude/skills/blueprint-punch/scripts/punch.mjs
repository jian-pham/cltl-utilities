// Read today's attendance, or punch in/out on Blueprint.
// Usage: node punch.mjs [status|in|out|auto] [--dry-run] [--today-only]
// --today-only: skip the coming months shown in the schedule tab.
// auto: punch in when there is no in time today, otherwise punch out.
// The attendance it reads is saved in .state/ for the clv report.
// Exit codes: 0 done, 1 failed, 2 not logged in, 3 refused by a safety check.
import { MONTHS_AHEAD, loadAttendance, saveAttendance, saveMonths } from '../../../../lib/attendance-store.mjs';
import { BlueprintSession } from '../../../../lib/blueprint-session.mjs';

const TIME_ZONE = 'Asia/Ho_Chi_Minh';
const API = '/api/checkInOut';
// Meanings come from the site's own message table.
const REJECTIONS = {
  2: 'This function is only available when you are in office.',
  3: 'Your user profile is missing "Location" data. Contact the HR team.',
  4: 'You are not allowed to use this function.',
};

class Stop extends Error {
  constructor(message, exitCode) { super(message); this.exitCode = exitCode; }
}

const session = BlueprintSession.load();

async function call(path, options) {
  const response = await session.send(`${API}/${path}`, options);
  const isJson = response.headers.get('content-type')?.includes('json');
  if ([301, 302, 303, 401].includes(response.status) || (response.ok && !isJson)) {
    throw new Stop('Not logged in to Blueprint. Run the blueprint-login skill, then try again.', 2);
  }
  if (!response.ok) throw new Stop(`${path} returned HTTP ${response.status}`, 1);
  return response.json();
}

/** Attendance and leave requests of one month. `firstDay` is YYYYMM01. */
async function readMonth(firstDay) {
  const { data } = await call('searchDailyAttendanceCheckInOut', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ wrkDt: firstDay, fmtD: '', wrkT: '', timeZone: 420, checkMonthFlg: 'Y' }),
  });
  return { days: data?.listDailyAttendance ?? [], leaves: data?.listLeaveRequest ?? [] };
}

/**
 * Read the coming months for the schedule tab, each at most once a day.
 * Only for display: a failure or a slow network leaves the rest for the next run.
 */
async function readComingMonths() {
  const now = new Date(Date.now() + 7 * 3_600_000);
  const readOn = now.toISOString().slice(0, 10);
  const saved = loadAttendance()?.months ?? {};
  const months = {};
  const deadline = Date.now() + 30_000;
  let problem;
  for (let offset = 1; offset <= MONTHS_AHEAD; offset++) {
    const key = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1))
      .toISOString().slice(0, 7).replace('-', '');
    if (saved[key]) months[key] = saved[key];
    if (saved[key]?.readOn === readOn || problem || Date.now() > deadline) continue;
    try {
      // Reading twice is harmless, so any network error gets a second try.
      months[key] = { readOn, ...await readMonth(`${key}01`).catch(() => readMonth(`${key}01`)) };
    } catch (error) {
      problem = error;
    }
  }
  saveMonths(months);
  if (problem) console.error(`Some calendar months not updated: ${problem.cause?.code ?? problem.message}`);
}

async function readToday() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date()).map(({ type, value }) => [type, value]));
  const date = `${parts.month}/${parts.day}/${parts.year}`;
  const { days, leaves } = await readMonth(`${parts.year}${parts.month}01`);
  const day = days.find((item) => item.wrkDt === date);
  if (!day) throw new Stop(`No attendance row for ${date}`, 1);
  saveAttendance({ days, leaves, today: date });
  return day;
}

const clock = (value) => (value ? `${value.slice(0, 2)}:${value.slice(2, 4)}` : '--:--');
const describe = (day) =>
  `${day.wrkDt} (${day.dyTpNm}, shift ${day.wrkShft ?? 'none'}): in ${clock(day.atndTms)}, out ${clock(day.lveTms)}`;

async function punch(requested, dryRun) {
  const before = await readToday();
  const direction = requested === 'auto' ? (before.atndTms ? 'out' : 'in') : requested;
  console.log(`Before: ${describe(before)}`);
  // The server has one endpoint for both directions, so check the direction here.
  if (direction === 'in' && before.atndTms) throw new Stop('Already punched in today. Nothing sent.', 3);
  if (direction === 'out' && !before.atndTms) throw new Stop('Not punched in yet today. Nothing sent.', 3);

  const permission = await call('checkPunchWebAllowed');
  if (permission.allowed !== true) throw new Stop('Web punch is not allowed for this account. Nothing sent.', 3);
  if (dryRun) return console.log(`Dry run: would punch ${direction}. Nothing sent.`);

  let code;
  try {
    code = await call('insert', { method: 'POST' });
  } catch (error) {
    if (error instanceof Stop) throw error;
    // Never resend: the server may have recorded the punch before the connection dropped.
    throw new Stop(`Punch result unknown (${error.cause?.code ?? error.message}). Run "status" before trying again.`, 1);
  }
  if (code !== 1) throw new Stop(`Punch rejected (code ${JSON.stringify(code)}): ${REJECTIONS[code] ?? 'Unsuccessful.'}`, 1);
  console.log(`Punch ${direction} accepted.`);
  console.log(`After:  ${describe(await readToday())}`);
}

const command = process.argv[2] ?? 'status';
try {
  if (command === 'status') console.log(describe(await readToday()));
  else if (['in', 'out', 'auto'].includes(command)) await punch(command, process.argv.includes('--dry-run'));
  else throw new Stop('Usage: node punch.mjs [status|in|out|auto] [--dry-run]', 1);
  if (!process.argv.includes('--today-only')) await readComingMonths();
} catch (error) {
  console.error(error instanceof Stop ? error.message : `Failed: ${error.cause?.code ?? error.message}`);
  process.exitCode = error.exitCode ?? 1;
}
