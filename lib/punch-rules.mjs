// When and whether to punch. No Node or Windows calls here: the Android app in mobile/ uses these rules too.
import { EARLIEST_OUT, halfDay, isCorrection } from './attendance-view.mjs';

// Both ends are included. After changing them, run "clv auto on" to update the scheduled task.
export const IN_FROM = '06:00';
// Punch in at the first active moment, with one more check at IN_TARGET, just before the shift starts.
// A late arrival is still punched, at its real time.
export const IN_TARGET = '08:29';
export const IN_UNTIL = '17:29';
export const OUT_FROM = '17:31';
export const OUT_UNTIL = '22:00';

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

/** Which punch this time of day is for: 'in', 'out' or null. `time` is HH:MM[:SS]. */
export function windowAt(time) {
  const now = time.slice(0, 5);
  if (now >= IN_FROM && now <= IN_UNTIL) return 'in';
  if (now >= OUT_FROM && now <= OUT_UNTIL) return 'out';
  return null;
}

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
