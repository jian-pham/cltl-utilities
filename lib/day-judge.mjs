// How calendar days and holidays are labelled. No Node or Windows calls here: the Android app in mobile/ uses these rules too.
import { halfDay, isApproved, isCorrection, isoDate, lastShownDay, leavesOn, violations } from './attendance-view.mjs';
import { OUTCOMES } from './punch-rules.mjs';

const PENDING = { Submitted: 'Chờ duyệt', 'In Processing': 'Đang duyệt', 'Cancel Request': 'Đang xin hủy' };
// Marks a day off in lieu, in holidays.json and in Blueprint's own names.
const BRIDGE = / *\((nghỉ bù|compensation day)\)$/i;

/** How a day went or what will happen: { kind, text }, an optional note above the text, plus a badge for today while it is still open. */
export function judge(day, { leaves, holidays, date, status }) {
  const iso = isoDate(day.wrkDt);
  const requests = leavesOn(day, leaves);
  const timeOff = requests.find((leave) => !isCorrection(leave));
  const correction = requests.find((leave) => isCorrection(leave) && isApproved(leave)) ?? requests.find(isCorrection);
  const holiday = holidays[iso]?.name ?? (day.dyTpCd !== 'B' && day.dyTpCd !== 'W' ? day.vacDesc || day.dyTpNm : null);
  if (holiday) return { kind: 'holiday', note: holiday.replace(BRIDGE, ''), text: BRIDGE.test(holiday) ? 'Nghỉ bù' : 'Nghỉ lễ' };
  if (day.dyTpCd === 'W') return { kind: 'weekend', text: 'Nghỉ' };
  if (timeOff) return { kind: 'leave', text: halfDay(timeOff) ? `${timeOff.lveTpNm} (${halfDay(timeOff)})` : timeOff.lveTpNm };

  const { lateIn, earlyOut } = violations(day, leaves);
  const isOn = status.state === 'on';
  if (iso > date) return isOn ? { kind: 'planned', text: 'Tự chấm' } : { kind: 'work', text: 'Chấm tay' };
  if (iso === date && !(day.atndTms && day.lveTms && !earlyOut)) {
    // Today is not over: only a failing auto punch is an error.
    const outcome = status.lastCheck?.outcome;
    if (isOn && ['failed', 'waiting', 'blocked'].includes(outcome)) return { kind: 'error', text: OUTCOMES[outcome][1] };
    return { kind: 'work', text: '', badge: isOn ? ['running', 'Đang chạy'] : ['refused', '⚠ Đang tắt'] };
  }
  if (correction) {
    return isApproved(correction)
      ? { kind: 'success', note: correction.lveTpNm, text: 'Đã duyệt' }
      : { kind: 'warning', note: correction.lveTpNm, text: PENDING[correction.stsNm] ?? correction.stsNm ?? 'Chưa duyệt' };
  }
  const missing = [!day.atndTms && 'vào', !day.lveTms && 'ra'].filter(Boolean);
  if (missing.length) return { kind: 'error', text: `Thiếu giờ ${missing.join(' và ')}` };
  const wrong = [lateIn && 'Vào trễ', earlyOut && 'Ra sớm'].filter(Boolean);
  return wrong.length ? { kind: 'warning', text: wrong.join(', ') } : { kind: 'success', text: 'Đúng giờ' };
}

/** Coming holidays. Neighbouring days with the same base name are one group. */
export function groupHolidays(holidays, date) {
  const last = lastShownDay(date);
  const groups = [];
  for (const [iso, { name, source }] of Object.entries(holidays).sort(([a], [b]) => a.localeCompare(b))) {
    if (iso < date || iso > last) continue;
    const base = name.replace(BRIDGE, '');
    const previous = groups.at(-1);
    const follows = previous && Date.parse(iso) - Date.parse(previous.to) === 86_400_000;
    if (follows && previous.base === base) {
      previous.to = iso;
      previous.sources.add(source);
    } else {
      groups.push({ base, name, from: iso, to: iso, sources: new Set([source]) });
    }
  }
  return groups;
}
