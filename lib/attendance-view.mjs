// Formatting and rules shared by the parts of the exported page.

// Punch in by LATEST_IN and out from EARLIEST_OUT; anything else is shown in red.
export const LATEST_IN = '08:30';
export const EARLIEST_OUT = '17:30';

export const WEEKDAYS = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
export const escape = (text) => String(text ?? '').replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
export const clock = (value) => (value ? `${value.slice(0, 2)}:${value.slice(2, 4)}` : '–');
export const minutes = (value) => Number(value.slice(0, 2)) * 60 + Number(value.slice(-2));
export const isoDate = (date) => `${date.slice(6)}-${date.slice(0, 2)}-${date.slice(3, 5)}`;
export const shortDate = (date) => `${date.slice(3, 5)}/${date.slice(0, 2)}`;
export const weekday = (date) => WEEKDAYS[new Date(`${isoDate(date)}T00:00:00Z`).getUTCDay()];

export function duration(day) {
  if (!day.atndTms || !day.lveTms) return '–';
  const total = minutes(day.lveTms) - minutes(day.atndTms);
  return total < 0 ? '–' : `${Math.floor(total / 60)}h${String(total % 60).padStart(2, '0')}`;
}

export const leavesOn = (day, leaves) => leaves.filter((leave) => leave.lveDt === day.wrkDt);

/** A request that explains a wrong punch, as opposed to time off. */
export const isCorrection = (leave) => ['Miss Punch', 'Late In / Early Out'].includes(leave.lveTpNm);
/** 'sáng' or 'chiều' for a half-day request, otherwise undefined. */
export const halfDay = (leave) => ({ MO: 'sáng', AF: 'chiều' })[leave.hafDyCd];
export const isApproved = (leave) => leave.stsNm === 'Approved';

/** Which punches break the limits. Days off, time off and approved corrections are not checked. */
export function violations(day, leaves) {
  const checked = day.dyTpCd === 'B'
    && !leavesOn(day, leaves).some((leave) => !isCorrection(leave) || isApproved(leave));
  return {
    checked,
    lateIn: checked && Boolean(day.atndTms) && minutes(day.atndTms) > minutes(LATEST_IN),
    earlyOut: checked && Boolean(day.lveTms) && minutes(day.lveTms) < minutes(EARLIEST_OUT),
  };
}

export function notes(day, leaves, today) {
  const list = leavesOn(day, leaves)
    .map((leave) => ({ text: [leave.lveTpNm, leave.hafDyCd, leave.stsNm].filter(Boolean).join(' · ') }));
  if (day.dyTpCd !== 'B') list.push({ text: day.vacDesc || day.dyTpNm });
  const { checked, lateIn, earlyOut } = violations(day, leaves);
  const isPast = isoDate(day.wrkDt) < isoDate(today);
  if (checked && isPast && !day.atndTms) list.push({ text: 'Thiếu giờ vào', warn: true });
  if (checked && isPast && !day.lveTms) list.push({ text: 'Thiếu giờ ra', warn: true });
  if (lateIn) list.push({ text: `Vào sau ${LATEST_IN}`, warn: true });
  if (earlyOut) list.push({ text: `Ra trước ${EARLIEST_OUT}`, warn: true });
  return list;
}

export const time = (value, isBad) => (isBad ? `<span class="bad">${clock(value)}</span>` : clock(value));

export const renderNotes = (list) =>
  list.map(({ text, warn }) => `<span class="note${warn ? ' warn' : ''}">${escape(text)}</span>`).join(' ');

/** How far ahead the calendar and the holidays go. */
export const MONTHS_AHEAD = 3;

/** Last day of that range. Dates are YYYY-MM-DD. */
export function lastShownDay(date) {
  const [year, month] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month + MONTHS_AHEAD, 0)).toISOString().slice(0, 10);
}
