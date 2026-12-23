// The status line on top of the page: connections, today's punches, and the account in use.
import { clock, escape, violations } from './attendance-view.mjs';
import { OUTCOMES, decide, isHoliday } from './auto.mjs';
import { buttonUrl } from './page-buttons.mjs';
import { nextAction } from './next-action.mjs';

const svg = (paths) => `<svg class="icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const SHIELD = '<path d="M12 3l7 3v5c0 4.6-3 8-7 10-4-2-7-5.400-7-10V6z"/>';
const ICONS = {
  vpn: svg(`${SHIELD}<path d="M9 12l2 2 4-4"/>`),
  vpnOff: svg(`${SHIELD}<path d="M9.500 9.500l5 5M14.500 9.500l-5 5"/>`),
  blueprint: svg('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3.500 6 3.500 9s-.5 6-3.500 9c-3-3-3.500-6-3.500-9S9 6 12 3z"/>'),
  in: svg('<path d="M14 4h5v16h-5M4 12h10M10 8l4 4-4 4"/>'),
  out: svg('<path d="M10 4H5v16h5M10 12h10M16 8l4 4-4 4"/>'),
  day: svg('<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/>'),
  user: svg('<circle cx="12" cy="8" r="4"/><path d="M4.500 20c1-4 4-6 7.500-6s6.500 2 7.500 6"/>'),
  next: svg('<path d="M4 12h15M13 6l6 6-6 6"/>'),
  retry: svg('<path d="M20 11a8 8 0 1 0-2.3 6.2M20 4v7h-7"/>'),
  info: svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.800v.1"/>'),
};

// The icon in front of a state. A running one gets its spinner from the style sheet.
const MARKS = {
  ok: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  bad: svg('<path d="M6.500 6.500l11 11M17.500 6.500l-11 11"/>'),
  warn: svg('<path d="M12 5v9M12 18.500v.1"/>'),
  idle: svg('<circle cx="12" cy="12" r="9"/><path class="hand" d="M12 12V6.5"/><path d="M12 12h3"/>'),
};
const pill = (tone, text) => `<span class="value ${tone}">${MARKS[tone] ?? ''}<span>${escape(text)}</span></span>`;

const item = (icon, label, [tone, text], details = '') =>
  `<div class="item ${tone}"${details ? ` title="${escape(details)}"` : ''}><span class="label">${ICONS[icon]}${label}</span>${pill(tone, text)}</div>`;

function renderConnection({ vpn, login, running, checkedAt }) {
  const vpnValue = running === 'vpn-connect' ? ['running', 'Đang kết nối']
    : { up: ['ok', 'Đã kết nối'], down: ['bad', 'Chưa kết nối'], unknown: ['warn', 'Không rõ'] }[vpn.state];
  const loginValue = running === 'blueprint-login' ? ['running', 'Đang đăng nhập'] : {
    ok: ['ok', 'Đã đăng nhập'],
    failed: ['bad', 'Lỗi đăng nhập'],
    expired: ['warn', 'Hết phiên'],
    unreachable: vpn.state === 'down' ? ['idle', 'Chờ VPN'] : ['bad', 'Không vào được'],
  }[login?.state] ?? ['idle', 'Chưa đăng nhập'];
  return `<div class="group" data-connection>
${item(vpn.state === 'down' ? 'vpnOff' : 'vpn', 'VPN', vpnValue, `${vpn.address ? `${vpn.address} · ` : ''}Kiểm tra lúc ${checkedAt}`)}
${item('blueprint', 'Blueprint', loginValue, login ? `Kiểm tra lúc ${login.time} ngày ${login.date.split('-').reverse().join('/')}` : '')}
</div>`;
}

/** Today's punches: [tone, text] for in and out, or { off } when nothing is due today. `time` is HH:MM. */
export function todayPlan({ status, attendance, date, time }) {
  const { inFrom, inTarget, inUntil, outFrom, outUntil } = status.hours;
  if (new Date(date).getUTCDay() % 6 === 0 || isHoliday(date)) return { off: 'Ngày nghỉ' };
  const day = attendance?.days.find((entry) => entry.wrkDt === attendance.today);
  const skip = Object.fromEntries(['in', 'out'].map((direction) => [direction, attendance ? decide(direction, attendance).skip : undefined]));
  if (['holiday', 'leave', 'halfDay'].includes(skip.in)) {
    return { off: { holiday: 'Ngày nghỉ', leave: 'Có đơn nghỉ', halfDay: 'Nghỉ nửa buổi, chấm tay' }[skip.in] };
  }
  const isOn = status.state === 'on';
  const outcome = status.lastCheck?.outcome;
  const open = (from, until, waiting) => {
    if (time > until) return ['bad', 'Quá hạn'];
    if (!isOn) return ['warn', 'Cần chấm tay'];
    if (time < from) return ['idle', `Chờ ${from}`];
    if (status.isBlocked) return ['bad', 'Đã dừng'];
    return ['failed', 'waiting'].includes(outcome) ? ['bad', 'Đang thử lại'] : waiting;
  };

  const wrong = day ? violations(day, attendance.leaves) : {};
  const punchIn = skip.in === 'alreadyIn' ? [wrong.lateIn ? 'warn' : 'ok', clock(day.atndTms)]
    : open(inFrom, inUntil, time <= inTarget ? ['running', 'Đang chờ'] : attendance ? ['warn', 'Trễ, đang chờ'] : ['idle', 'Chưa đọc được']);
  const punchOut = skip.out === 'alreadyOut' ? ['ok', clock(day.lveTms)]
    : skip.out === 'noIn' && time >= outFrom ? ['bad', 'Thiếu giờ vào']
      : open(outFrom, outUntil, ['running', 'Đang chờ']);
  return { punchIn, punchOut, isLateIn: skip.in === 'alreadyIn' };
}

function renderToday(context) {
  const { status, connection } = context;
  const { inFrom, inTarget, outFrom, outUntil } = status.hours;
  const { off, punchIn, punchOut } = context.plan;
  const auto = { on: 'Tự chấm đang bật', off: 'Tự chấm đang tắt', missing: 'Chưa cài tự chấm' }[status.state];
  const last = status.lastCheck ? ` · Kiểm tra lúc ${status.lastCheck.time}: ${OUTCOMES[status.lastCheck.outcome]?.[1] ?? ''}` : '';
  const items = connection.running === 'blueprint-punch' ? item('in', 'Chấm công', ['running', 'Đang xử lý'])
    : off ? item('day', 'Hôm nay', ['idle', off], auto)
      : `${item('in', `Vào · hạn ${inTarget}`, punchIn, `${auto}, từ ${inFrom} đến ${inTarget}${last}`)}
${item('out', `Ra · hạn ${outUntil}`, punchOut, `${auto}, từ ${outFrom} đến ${outUntil}${last}`)}`;
  return `<div class="group">\n${items}\n</div>`;
}

/** What runs now, and the next step. The time left is shown only while the page is live. */
function renderNext(context, problem) {
  const url = buttonUrl('retry');
  const retry = url ? `<a class="button small retry" data-command="retry" data-progress="Đang bật VPN, đăng nhập và đọc giờ. Không chấm công." title="Bật VPN, đăng nhập, đọc giờ. Không chấm công." href="${url}">${ICONS.retry}${problem ? 'Thử lại' : 'Làm mới'}</a>` : '';
  const { now, next, detail } = nextAction(context);
  // Auto punch is on and waiting for this moment.
  const isWaiting = !now && context.status.state === 'on' && !context.status.isBlocked;
  return `<p class="next${context.status.isBlocked ? ' bad' : ''}">${now ? pill('running', `Đang chạy: ${now}`) : ''}<span class="label"><span class="nudge">${ICONS.next}</span>Tiếp theo</span>${isWaiting ? pill('running', next) : `<strong>${escape(next)}</strong>`}`
    + `${detail && (context.connection.live || !detail.includes('còn')) ? pill(context.status.isBlocked ? 'bad' : 'idle', detail) : ''}${retry}</p>`;
}

/** The error in words. It opens the settings when they can fix it. */
function renderProblem(problem) {
  if (!problem) return '';
  const text = `<strong>✕ ${escape(problem.name)}:</strong> ${escape(problem.text)}`;
  return problem.isSetting ? `<button type="button" class="settings-open problem">${text} <u>Bấm để sửa</u></button>` : `<p class="problem">${text}</p>`;
}

/** `missing` lists the settings still to fill in: then the whole line is an error that opens the settings. */
export function renderHeader({ user, missing = [], problem, ...context }) {
  if (missing.length) {
    const groups = Object.entries(Object.groupBy(missing, ({ group }) => group))
      .map(([group, fields]) => `${group} (${fields.map(({ label }) => label).join(', ')})`);
    return `<header class="status"><button type="button" class="settings-open setup"><strong>✕ Chưa đủ thông tin để chạy</strong>
<span>Thiếu ${escape(groups.join(' và '))}. Bấm để nhập.</span></button></header>`;
  }
  const { live, checkedAt } = context.connection;
  context.plan = todayPlan(context);
  return `<header class="status">
${renderConnection(context.connection)}
${renderToday(context)}
<div class="group account">
${item('user', 'Tài khoản', [problem?.isSetting ? 'bad' : 'plain', user || '–'])}
<button type="button" class="settings-open" title="Tài khoản và file VPN" aria-label="Tài khoản và file VPN">${ICONS.info}</button>
</div>
${renderProblem(problem)}
${renderNext(context, problem)}
${live ? `<p class="live" data-at="${checkedAt}" hidden></p>` : ''}
</header>`;
}
