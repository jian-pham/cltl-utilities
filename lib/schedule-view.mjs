// The "Lịch tự chấm" tab: state of auto punching, this month's plan, and the coming holidays.
import { escape, halfDay, isApproved, isCorrection, isoDate, leavesOn, time, violations, WEEKDAYS } from './attendance-view.mjs';
import { lastShownDay } from './attendance-store.mjs';
import { OUTCOMES } from './auto.mjs';
import { loadHolidays } from './holidays.mjs';
import { buttonUrl } from './page-buttons.mjs';

/** State of auto punching, with its on/off button. */
function renderAuto({ state, next, lastCheck, done, hours }) {
  const [label, tone] = { on: ['Đang bật', 'ok'], off: ['Đang tắt', 'skipped'], missing: ['Chưa cài', 'skipped'] }[state];
  const toggle = buttonUrl(state === 'on' ? 'auto-off' : 'auto-on');
  const outcome = (direction) => {
    if (done[direction]) return OUTCOMES[done[direction]]?.[1] ?? '';
    return state === 'on' ? 'Chưa chấm, đang chờ' : '–';
  };
  const row = (name, value) => `<tr><th scope="row">${name}</th><td class="notes">${value}</td></tr>`;
  return `<h2>Trạng thái <span class="badge ${tone}">${label}</span></h2>
<p class="stale" data-on="${state === 'on'}" data-last="${lastCheck?.time ?? ''}" hidden>Hơn 20 phút rồi chưa kiểm tra. Nếu máy vừa mở lại thì chờ 5 phút; nếu vẫn vậy, chạy lại install.cmd.</p>
<div class="table"><table class="facts"><tbody>
${row('Hoạt động', state === 'on'
    ? '<span class="badge running">Đang chạy</span> Tự kiểm tra mỗi 5 phút trong khung giờ'
    : '<span class="badge skipped">Đã dừng</span>')}
${row(`Chấm vào (từ ${hours.inFrom}, ưu tiên tới ${hours.inTarget})`, outcome('in'))}
${row(`Chấm ra (từ ${hours.outFrom})`, outcome('out'))}
${row('Kiểm tra gần nhất', lastCheck ? `${lastCheck.time} · ${OUTCOMES[lastCheck.outcome]?.[1] ?? ''}` : 'Hôm nay chưa kiểm tra')}
${row('Kiểm tra tiếp theo', state === 'on' && next ? `${next.slice(11)} ngày ${next.slice(8, 10)}/${next.slice(5, 7)}` : '–')}
</tbody></table></div>
<p class="muted">Chỉ chấm khi bạn đang dùng máy. Tự chạy cùng Windows.</p>
${toggle ? `<p><a class="button" data-command="auto" data-progress="Đang đổi trạng thái tự chấm." href="${toggle}">${state === 'on' ? 'Tắt tự chấm' : 'Bật tự chấm'}</a></p>\n<p class="progress muted" role="status"></p>` : ''}`;
}

const PENDING = { Submitted: 'Chờ duyệt', 'In Processing': 'Đang duyệt', 'Cancel Request': 'Đang xin hủy' };
// Marks a day off in lieu, in holidays.json and in Blueprint's own names.
const BRIDGE = / *\((nghỉ bù|compensation day)\)$/i;
const ICONS = { holiday: '★', success: '✓', error: '✕', warning: '⚠' };

/** How a day went or what will happen: { kind, text }, an optional note above the text, plus a badge for today while it is still open. */
function judge(day, { leaves, holidays, date, status }) {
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

function renderCell(day, context) {
  const iso = isoDate(day.wrkDt);
  const { kind, note, text, badge } = judge(day, context);
  const { lateIn, earlyOut } = violations(day, context.leaves);
  const times = day.atndTms || day.lveTms ? `<span class="times-cell">${time(day.atndTms, lateIn)}<small>→</small>${time(day.lveTms, earlyOut)}</span>` : '';
  const icon = ICONS[kind] ? `<i aria-hidden="true">${ICONS[kind]}</i>` : '';
  return `<td class="${kind}${iso === context.date ? ' current' : ''}"><b>${Number(iso.slice(8))}${icon}</b>${times}${note ? `<span class="request" title="${escape(note)}">${escape(note)}</span>` : ''}`
    + `${text ? `<span class="reason" title="${escape(text)}">${escape(text)}</span>` : ''}`
    + `${badge ? `<em class="badge ${badge[0]}">${badge[1]}</em>` : ''}</td>`;
}

/** Empty cells before the 1st. Weeks start on Monday. */
const blanksBefore = (days) => (new Date(`${isoDate(days[0].wrkDt)}T00:00:00Z`).getUTCDay() + 6) % 7;
const weeksIn = ({ days }) => Math.ceil((blanksBefore(days) + days.length) / 7);

/** Every month gets `weekCount` rows, so the page does not jump when switching. */
function renderMonth({ days, leaves }, isShown, weekCount, context) {
  const [year, month] = isoDate(days[0].wrkDt).split('-');
  const cells = [...Array(blanksBefore(days)).fill('<td class="blank"></td>'),
    ...days.map((day) => renderCell(day, { ...context, leaves }))];
  while (cells.length < weekCount * 7) cells.push('<td class="blank"></td>');
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(`<tr>${cells.slice(i, i + 7).join('')}</tr>`);
  const names = [...WEEKDAYS.slice(1), WEEKDAYS[0]];
  return `<div class="month" data-month="${month}/${year}"${isShown ? '' : ' hidden'}>
<div class="table"><table class="calendar">
<thead><tr>${names.map((name) => `<th>${name}</th>`).join('')}</tr></thead>
<tbody>
${weeks.join('\n')}
</tbody>
</table></div>
</div>`;
}

/** This month and the next few, one at a time. */
function renderCalendar({ days, leaves, today, months = {} }, context) {
  const current = `${today.slice(6)}${today.slice(0, 2)}`;
  const last = lastShownDay(isoDate(today)).slice(0, 7).replace('-', '');
  const all = Object.entries({ ...months, [current]: { days, leaves } }).sort(([a], [b]) => a - b)
    .filter(([key, month]) => month.days.length && key >= current && key <= last);
  const weekCount = Math.max(...all.map(([, month]) => weeksIn(month)));
  return `<div class="month-nav">
<h2>Tháng ${today.slice(0, 2)}/${today.slice(6)}</h2>
<button type="button" data-step="-1" aria-label="Tháng trước">‹</button>
<button type="button" data-step="1" aria-label="Tháng sau">›</button>
<button type="button" class="this-month" data-month="${today.slice(0, 2)}/${today.slice(6)}">Tháng này</button>
</div>
${all.map(([key, month]) => renderMonth(month, key === current, weekCount, context)).join('\n')}
<p class="day-detail" role="status">Bấm vào một ngày để xem chi tiết.</p>
<p class="legend"><span class="success">✓ Đúng giờ hoặc đơn đã duyệt</span><span class="warning">⚠ Vào trễ, ra sớm hoặc đơn chờ duyệt</span><span class="error">✕ Lỗi hoặc thiếu giờ</span><span class="holiday">★ Nghỉ lễ</span></p>`;
}

/** Has HR entered these days in Blueprint? */
function renderSource(sources) {
  if (!sources.has('company')) return sources.has('manual') ? '<span class="badge skipped">Tự nhập</span>' : '<span class="badge refused">Chưa nhập</span>';
  return sources.size === 1 ? '<span class="badge ok">✓ Đã nhập</span>' : '<span class="badge refused">Nhập một phần</span>';
}

function renderHolidays(holidays, date) {
  const last = lastShownDay(date);
  // Join neighbouring days with the same base name into one line.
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
  const format = (iso) => iso.split('-').reverse().join('/');
  const daysBetween = (start, end) => Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000);
  const dayName = (iso) => WEEKDAYS[new Date(iso).getUTCDay()];
  const rows = groups.map(({ base, name, from, to, sources }, index) => {
    const isOneDay = from === to;
    const left = daysBetween(date, from);
    return `<tr${index ? '' : ' class="next"'}><th scope="row"><b>${isOneDay ? format(from) : `${format(from).slice(0, 5)} – ${format(to)}`}</b>`
      + `<small>${isOneDay ? dayName(from) : `${dayName(from)} – ${dayName(to)}`}</small></th>`
      + `<td class="notes"><span class="holiday-name">★ ${escape(isOneDay ? name : base)}</span></td>`
      + `<td>${daysBetween(from, to) + 1} ngày</td><td>${left > 0 ? `Còn ${left} ngày` : 'Đang nghỉ'}</td>`
      + `<td>${renderSource(sources)}</td></tr>`;
  });
  return `<h2>Ngày lễ sắp tới</h2>
${rows.length ? `<div class="table"><table class="holidays"><thead><tr><th>Ngày</th><th>Dịp lễ</th><th>Nghỉ</th><th>Sắp tới</th><th>Công ty</th></tr></thead><tbody>\n${rows.join('\n')}\n</tbody></table></div>` : ''}
${rows.length ? '' : `<p>Không có ngày lễ nào tới hết tháng ${last.slice(5, 7)}/${last.slice(0, 4)}.</p>`}
<p class="muted">Những ngày này không tự chấm. Nguồn: lịch HR nhập trên Blueprint và lịch nghỉ lễ Việt Nam của Google, cập nhật mỗi ngày. Công ty nghỉ khác thì sửa holidays.json.</p>`;
}

/** `attendance` is null when today's data has not been read yet. */
export function renderSchedule({ status, attendance, date }) {
  const holidays = loadHolidays();
  return [
    renderAuto(status),
    attendance ? renderCalendar(attendance, { holidays, date, status }) : '',
    renderHolidays(holidays, date),
  ].join('\n');
}
