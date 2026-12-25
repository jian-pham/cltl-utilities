// What is due today, what comes next, and when to remind. The rules themselves are shared with the desktop tool.
import { clock, halfDay, isCorrection, isoDate, violations, WEEKDAYS } from '../../lib/attendance-view.mjs';
import { decide, IN_FROM, IN_UNTIL, OUT_FROM, OUT_UNTIL, windowAt } from '../../lib/punch-rules.mjs';
import { companyHolidays, mergeHolidays } from '../../lib/holiday-rules.mjs';
import { localNow } from './blueprint.mjs';
import manual from '../../holidays.json';

/** When the app punches by itself, unless the user picked other times. */
export const TIMES = { in: '08:12', out: '17:33' };
const WINDOWS = { in: [IN_FROM, IN_UNTIL], out: [OUT_FROM, OUT_UNTIL] };
const isAllowed = (direction, time) => /^\d\d:\d\d$/.test(time ?? '') && time >= WINDOWS[direction][0] && time <= WINDOWS[direction][1];
/** The times in use: the user's, where they are within the punch hours. */
export const punchTimes = ({ autoTimes } = {}) => Object.fromEntries(Object.entries(TIMES).map(([direction, time]) => (
  [direction, isAllowed(direction, autoTimes?.[direction]) ? autoTimes[direction] : time])));
/** `time` moved by some minutes, kept within the punch hours. */
export function movedTime(direction, time, by) {
  const total = Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) + by;
  const moved = total < 0 ? '00:00' : `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
  const [from, until] = WINDOWS[direction];
  return moved < from ? from : moved > until ? until : moved;
}
/** The desktop tool checks every 5 minutes, at IN_TARGET and at OUT_FROM. A minute before is too close: connecting takes a while. */
export const isDesktopTime = (time) => Number(time.slice(3)) % 5 === 0 || Number(time.slice(3)) % 5 === 4 || time === OUT_FROM;
const REMIND_DAYS = 14;
const DAY = 86_400_000;

export const holidaysFrom = (attendance, publicDays = {}) => mergeHolidays({
  company: companyHolidays([...Object.values(attendance?.months ?? {}).flatMap((month) => month.days), ...(attendance?.days ?? [])]),
  publicDays, manual,
});

/** Saved data without broken attendance: every screen needs its days and today's date. */
export const usableData = ({ attendance, ...data }) => (attendance?.today && attendance.days && attendance.leaves ? { ...data, attendance } : data);

/** What an automatic punch should do now: { punch: 'in' | 'out' } or { skip: outcome }. */
export function autoDecision({ attendance, holidays, date, time }) {
  const direction = windowAt(time);
  if (!direction) return { skip: 'outside' };
  if (new Date(date).getUTCDay() % 6 === 0 || holidays[date]) return { skip: 'holiday' };
  return decide(direction, attendance);
}

/** Today's punches as [tone, text], or { off } when nothing is due. */
export function todayPlan({ attendance, holidays, isOn, date, time }) {
  if (new Date(date).getUTCDay() % 6 === 0 || holidays[date]) return { off: 'Ngày nghỉ' };
  if (!attendance) return { punchIn: ['idle', 'Chưa đọc'], punchOut: ['idle', 'Chưa đọc'] };
  const day = attendance.days.find((entry) => entry.wrkDt === attendance.today);
  const off = { holiday: 'Ngày nghỉ', leave: 'Có đơn nghỉ', halfDay: 'Nghỉ nửa buổi, chấm tay' }[decide('in', attendance).skip];
  if (off) return { off };
  const wrong = violations(day, attendance.leaves);
  const open = (from, until) => {
    if (time > until) return ['bad', 'Quá hạn'];
    if (time < from) return ['idle', `Chờ ${from}`];
    return isOn ? ['running', 'Chờ tự chấm'] : ['warn', 'Cần chấm tay'];
  };
  return {
    punchIn: day.atndTms ? [wrong.lateIn ? 'warn' : 'ok', clock(day.atndTms)] : open(IN_FROM, IN_UNTIL),
    punchOut: day.lveTms && !wrong.earlyOut ? ['ok', clock(day.lveTms)]
      : !day.atndTms && time >= OUT_FROM ? ['bad', 'Thiếu giờ vào'] : open(OUT_FROM, OUT_UNTIL),
  };
}

/** Reminders for the coming days off the list of holidays and leave: [{ at, date, direction }]. */
export function reminders({ attendance, holidays, times = TIMES, now = Date.now() }) {
  const today = new Date(now + 7 * 3_600_000).toISOString().slice(0, 10);
  const leaves = [attendance, ...Object.values(attendance?.months ?? {})].flatMap((month) => month?.leaves ?? []);
  const current = attendance?.days.find((day) => isoDate(day.wrkDt) === today);
  const list = [];
  for (let offset = 0; offset < REMIND_DAYS; offset++) {
    const date = new Date(Date.parse(today) + offset * DAY);
    const iso = date.toISOString().slice(0, 10);
    if (date.getUTCDay() % 6 === 0 || holidays[iso]) continue;
    const timeOff = leaves.filter((leave) => leave.lveDt && isoDate(leave.lveDt) === iso && !isCorrection(leave));
    if (timeOff.length > 1 || (timeOff.length && !halfDay(timeOff[0]))) continue;
    for (const [direction, time] of Object.entries(times)) {
      const at = Date.parse(`${iso}T${time}:00+07:00`);
      const isDone = offset === 0 && (direction === 'in' ? current?.atndTms : current?.lveTms && !violations(current, attendance.leaves).earlyOut);
      if (at > now && !isDone) list.push({ at, date: iso, direction });
    }
  }
  return list;
}

/** The next step in words. */
export function nextStep({ plan, isOn, coming, date, time, times = TIMES }) {
  const first = coming[0];
  const isOpen = ([tone]) => ['running', 'warn'].includes(tone);
  if (!plan.off && plan.punchIn[0] !== 'ok' && windowAt(time) === 'in' && isOpen(plan.punchIn) && !/^\d/.test(plan.punchIn[1])) {
    return !isOn ? 'Bấm Chấm vào' : time < times.in ? `Tự chấm vào lúc ${times.in}` : 'Mở lại app để chấm vào ngay';
  }
  if (!plan.off && windowAt(time) === 'out' && isOpen(plan.punchOut)) return !isOn ? 'Bấm Chấm ra' : time < times.out ? `Tự chấm ra lúc ${times.out}` : 'Mở lại app để chấm ra ngay';
  if (!first) return 'Không có';
  const day = first.date === date ? 'hôm nay' : `${WEEKDAYS[new Date(first.date).getUTCDay()]}, ${first.date.slice(8)}/${first.date.slice(5, 7)}`;
  const label = first.direction === 'in' ? 'chấm vào' : 'chấm ra';
  return isOn ? `Tự ${label} lúc ${times[first.direction]} ${day}` : `Tự tay ${label} ${day}`;
}

/**
 * What must be switched on in the phone. 'missing' is known to be off, 'unknown' cannot be checked.
 * `autoStart` is 'none' on phones without that permission.
 */
export function setupItems({ hasVpnApp, isVpnLinked, hasNotifications, isBatteryFree, autoStart }) {
  const state = (isOn) => (isOn ? 'ok' : 'missing');
  return [
    { key: 'vpnApp', title: 'App OpenVPN for Android', state: state(hasVpnApp), label: 'Mở CH Play để cài', why: 'Để app tự bật VPN công ty.', how: 'Cài xong quay lại đây, không cần chỉnh gì trong đó. Đừng nhầm với OpenVPN Connect.' },
    { key: 'vpnLink', title: 'Cho phép bật VPN', state: state(isVpnLinked), label: 'Cấp quyền bật VPN', why: 'Để app được phép bật và tắt VPN.', how: 'Máy hỏi gì thì chọn đồng ý. Không hỏi gì nghĩa là đã cho phép rồi.' },
    { key: 'notifications', title: 'Thông báo', state: state(hasNotifications), label: 'Bật thông báo', why: 'Để báo kết quả tự chấm và hiện trạng thái trên thanh thông báo.', how: 'Chọn Cho phép.' },
    ...(autoStart === 'none' ? [] : [
      { key: 'autoStart', title: 'Tự khởi chạy (Autostart)', state: state(autoStart === 'allowed'), label: 'Mở trang Tự khởi chạy', why: 'Máy Xiaomi tắt hẳn app khi vuốt đi nếu thiếu quyền này.', how: 'Tìm clt-daily trong danh sách rồi bật.' },
    ]),
    { key: 'battery', title: 'Pin: không giới hạn', state: state(isBatteryFree), label: 'Cho phép chạy ngầm', why: 'Để máy không tắt app khi màn hình khóa lâu.', how: 'Máy hỏi thì chọn Cho phép.' },
  ];
}

/** The punch that is still open today: 'in', 'out' or ''. Leaving early can be punched again. */
export function duePunch(attendance) {
  const day = attendance?.days.find((entry) => entry.wrkDt === attendance.today);
  if (!day) return '';
  if (!day.atndTms) return 'in';
  return !day.lveTms || violations(day, attendance.leaves).earlyOut ? 'out' : '';
}

const STATUS = { ok: '#0a6b4c', warn: '#a8430a', bad: '#a01c1c', running: '#1f56c4', idle: '#5c6b64' };
/**
 * What the notification bar shows, now and later: [{ at, text, detail, color, punch, isAuto, isBusy, until, canSkip }] in order of time.
 * `until` is the next time to punch, for a countdown while automatic punching is on; 0 is none. The later ones are planned ahead,
 * because the app sleeps in the background. `busy` and `failure` are texts. `attendance` is null when today was not read.
 */
export function statusStates({ attendance, saved, holidays, times = TIMES, isAuto = false, busy, failure, now = Date.now() }) {
  const coming = reminders({ attendance: attendance ?? saved, holidays, times, now });
  const next = (from) => coming.find(({ at }) => at > Math.max(from, now) && at - Math.max(from, now) < DAY)?.at ?? 0;
  const state = (at, tone, text, detail, punch = '') => ({
    at, text, detail, color: STATUS[tone], punch, isAuto, isBusy: tone === 'running', until: isAuto && tone !== 'running' ? next(at) : 0,
    canSkip: isAuto && tone !== 'running' && localNow(next(at)).date === localNow(Math.max(at, now)).date,
  });
  const day = attendance?.days.find((entry) => entry.wrkDt === attendance.today);
  const wrong = day ? violations(day, attendance.leaves) : {};
  const readAt = attendance?.readAt ? ` · đọc lúc ${localNow(attendance.readAt).time}` : '';
  const current = busy ? ['running', '…', `${busy}…`]
    : failure ? ['bad', 'Lỗi', failure]
      : day?.lveTms ? [wrong.earlyOut ? 'bad' : 'ok', `Ra ${clock(day.lveTms)}`, `Vào ${clock(day.atndTms)}, ra ${clock(day.lveTms)}${wrong.earlyOut ? ' (ra sớm)' : ''}${readAt}`]
        : day?.atndTms ? [wrong.lateIn ? 'warn' : 'ok', `Vào ${clock(day.atndTms)}`, `Đã chấm vào ${clock(day.atndTms)}, chưa chấm ra${readAt}`]
          : ['idle', 'clt', day ? `Hôm nay chưa chấm${readAt}` : 'Hôm nay chưa đọc giờ'];
  const today = new Date(now + 7 * 3_600_000).toISOString().slice(0, 10);
  const mornings = Array.from({ length: REMIND_DAYS }, (_, index) => Date.parse(`${today}T00:00:00+07:00`) + (index + 1) * DAY);
  return [
    state(0, ...current, day && !busy ? duePunch(attendance) : ''),
    ...mornings.map((at) => state(at, 'idle', 'clt', 'Hôm nay chưa đọc giờ')),
    ...coming.map(({ at, direction }) => state(at, 'warn', direction === 'in' ? 'Chấm vào' : 'Chấm ra', direction === 'in' ? 'Tới giờ chấm vào' : 'Tới giờ chấm ra', direction)),
  ].sort((a, b) => a.at - b.at);
}
