// What is running now, and what happens next, in words for the page.
import { halfDay, isCorrection, isoDate, WEEKDAYS } from './attendance-view.mjs';
import { isHoliday } from './auto.mjs';

const STEPS = {
  'vpn-connect': 'Kết nối VPN', 'blueprint-login': 'Đăng nhập Blueprint', 'blueprint-punch': 'Đọc giờ, chấm công', 'blueprint-open': 'Mở Blueprint',
};
const toMinutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

function left(from, to) {
  const total = toMinutes(to) - toMinutes(from);
  const hours = Math.floor(total / 60);
  return `còn ${[hours && `${hours} giờ`, total % 60 && `${total % 60} phút`].filter(Boolean).join(' ') || 'dưới 1 phút'}`;
}

/** First day after `date` with an automatic punch, or null. Leave is known only for the months already read. */
function nextWorkday(date, attendance) {
  const leaves = [attendance, ...Object.values(attendance?.months ?? {})].flatMap((month) => month?.leaves ?? []);
  for (let offset = 1; offset <= 31; offset++) {
    const day = new Date(Date.parse(date) + offset * 86_400_000);
    const iso = day.toISOString().slice(0, 10);
    const isOff = leaves.some((leave) => isoDate(leave.lveDt) === iso && !isCorrection(leave) && !halfDay(leave));
    if (day.getUTCDay() % 6 && !isHoliday(iso) && !isOff) return { iso, name: WEEKDAYS[day.getUTCDay()], isHalf: leaves.some((leave) => isoDate(leave.lveDt) === iso && halfDay(leave)) };
  }
  return null;
}

/** { now, next, detail }. `plan` comes from todayPlan(); `time` is HH:MM. */
export function nextAction({ status, connection, attendance, date, time, plan }) {
  const { running, following = [] } = connection;
  if (running) return { now: STEPS[running] ?? running, next: following.map((skill) => STEPS[skill] ?? skill).join(' → ') || 'Cập nhật trang' };
  const { inFrom, inTarget, outFrom, outUntil } = status.hours;
  const isInDone = plan.punchIn?.[0] === 'ok' || plan.isLateIn;
  const isOutDone = plan.punchOut?.[0] === 'ok';
  const direction = plan.off || isOutDone || time > outUntil ? null : isInDone ? 'out' : time < outFrom ? 'in' : null;
  const label = direction === 'in' ? 'chấm vào' : 'chấm ra';
  if (status.state !== 'on') return { next: direction ? `Bạn tự tay ${label}` : 'Không có', detail: 'tự chấm đang tắt' };
  if (status.isBlocked) return { next: 'Sửa thông tin đăng nhập', detail: 'tự chấm đã dừng' };
  if (!direction) {
    const day = nextWorkday(date, attendance);
    if (!day) return { next: 'Không có' };
    return { next: day.isHalf ? 'Bạn tự tay chấm công' : `Tự chấm vào từ ${inFrom}`, detail: `${day.name}, ${day.iso.slice(8)}/${day.iso.slice(5, 7)}${day.isHalf ? ', nghỉ nửa buổi' : ''}` };
  }
  const from = direction === 'in' ? inFrom : outFrom;
  if (time < from) return { next: `Tự ${label} lúc ${from}`, detail: left(time, from) };
  const retryAt = status.retryAt?.[direction];
  if (['failed', 'waiting'].includes(status.lastCheck?.outcome) && retryAt > time) return { next: `Thử ${label} lại lúc ${retryAt}`, detail: 'lần trước bị lỗi' };
  const until = direction === 'in' ? inTarget : outUntil;
  return { next: `Tự ${label} khi bạn dùng máy`, detail: time <= until ? `hạn ${until}, ${left(time, until)}` : `đã quá ${until}, vẫn chấm theo giờ thật` };
}
