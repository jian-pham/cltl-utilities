// Blueprint login, attendance and punch over HTTP. Follows the scripts in .claude/skills/blueprint-*.
// `send(url, { method, headers, body })` makes one request without following redirects and keeps cookies.
import { MONTHS_AHEAD } from '../../lib/attendance-view.mjs';

const PAGE = '/UI_TAT_028';
const API = '/api/checkInOut/';
const FORM_TYPE = 'application/x-www-form-urlencoded';

export class BlueprintError extends Error {
  constructor(kind, message = kind) { super(message); this.kind = kind; }
}

/** Date and time in Vietnam: { date: 'YYYY-MM-DD', time: 'HH:MM' }. */
export function localNow(now = Date.now()) {
  const iso = new Date(now + 7 * 3_600_000).toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
}
/** YYYY-MM-DD to MM/DD/YYYY, as Blueprint writes dates. */
export const siteDate = (iso) => `${iso.slice(5, 7)}/${iso.slice(8)}/${iso.slice(0, 4)}`;

const decode = (text) => text.replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const attribute = (tag, name) => decode(tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1] ?? '');

export function parseForm(html) {
  const form = html.match(/<form\b[^>]*>[\s\S]*?<\/form>/i)?.[0];
  if (!form) return null;
  const fields = {};
  for (const [tag] of form.matchAll(/<input\b[^>]*>/gi)) {
    const type = attribute(tag, 'type');
    if (type === 'checkbox' || (type === 'radio' && !/\bchecked\b/.test(tag))) continue;
    if (attribute(tag, 'name')) fields[attribute(tag, 'name')] = attribute(tag, 'value');
  }
  return { action: attribute(form.match(/<form\b[^>]*>/i)[0], 'action'), fields };
}

export const encodeForm = (fields) =>
  Object.entries(fields).map(([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(value)}`).join('&');

/**
 * Send again, once, when the network fails: the first requests after the VPN comes up can get lost.
 * Only for requests that change nothing. A punch, a password or a one-time code is never sent twice.
 */
export function retryReads(send, pause = () => new Promise((done) => { setTimeout(done, 1_000); })) {
  return async (url, options) => {
    try {
      return await send(url, options);
    } catch (error) {
      const isRead = (options.method ?? 'GET') === 'GET' || url.endsWith('/searchDailyAttendanceCheckInOut');
      if (!isRead || error?.name === 'AbortError') throw error;
      await pause();
      return send(url, options);
    }
  };
}

export function createBlueprint(baseUrl, send) {
  const base = new URL(baseUrl);
  if (base.protocol !== 'https:') throw new BlueprintError('other', 'Địa chỉ Blueprint phải là https');

  async function navigate(url, form) {
    let target = new URL(url, base);
    let response = await send(target.href, form
      ? { method: 'POST', headers: { 'Content-Type': FORM_TYPE }, body: encodeForm(form) } : {});
    // Follow redirects with GET, as a browser does after a form post.
    for (let hop = 0; response.status >= 300 && response.status < 400; hop++) {
      if (hop === 10) throw new BlueprintError('other', 'Quá nhiều lần chuyển trang');
      target = new URL(response.headers.get('location'), target);
      if (target.protocol !== 'https:') throw new BlueprintError('other', 'Bị chuyển sang trang không an toàn');
      response = await send(target.href, {});
    }
    return { url: target, status: response.status, body: await response.text() };
  }

  const isApp = (page) => page.url.host === base.host && page.status === 200;

  /** Log in, unless the session is still valid. A rejected password or OTP is never sent again. */
  async function login({ username, password, nextOtp }) {
    let page = await navigate(PAGE);
    if (isApp(page)) return;
    let form = parseForm(page.body);
    if (form && 'password' in form.fields) {
      page = await navigate(new URL(form.action, page.url), { ...form.fields, username, password });
      form = parseForm(page.body);
      if (form && 'password' in form.fields) throw new BlueprintError('password');
    }
    const otpField = ['otp', 'totp'].find((name) => form && name in form.fields);
    if (otpField) {
      page = await navigate(new URL(form.action, page.url), { ...form.fields, [otpField]: await nextOtp() });
      form = parseForm(page.body);
      if (form && otpField in form.fields) throw new BlueprintError('otp');
    }
    if (!isApp(page)) throw new BlueprintError('other', `HTTP ${page.status} ${page.url.host}`);
  }

  async function call(path, options = {}) {
    const response = await send(new URL(API + path, base).href, options);
    const isJson = response.headers.get('content-type')?.includes('json');
    if ([301, 302, 303, 401].includes(response.status) || (response.status === 200 && !isJson)) {
      throw new BlueprintError('session');
    }
    if (response.status !== 200) throw new BlueprintError('other', `${path}: HTTP ${response.status}`);
    return JSON.parse(await response.text());
  }

  /** Attendance and leave requests of one month. `key` is YYYYMM. */
  async function readMonth(key) {
    const { data } = await call('searchDailyAttendanceCheckInOut', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ wrkDt: `${key}01`, fmtD: '', wrkT: '', timeZone: 420, checkMonthFlg: 'Y' }),
    });
    return { days: data?.listDailyAttendance ?? [], leaves: data?.listLeaveRequest ?? [] };
  }

  /** This month: { days, leaves, today, readAt }. `today` is MM/DD/YYYY. */
  async function readAttendance() {
    const { date } = localNow();
    const today = siteDate(date);
    const month = await readMonth(date.slice(0, 7).replace('-', ''));
    if (!month.days.some((day) => day.wrkDt === today)) throw new BlueprintError('other', `Không có dữ liệu ngày ${today}`);
    return { ...month, today, readAt: Date.now() };
  }

  /** The coming months, as { YYYYMM: { readOn, days, leaves } }. Each is read at most once a day; a failure keeps the old copy. */
  async function readComingMonths(saved = {}) {
    const { date } = localNow();
    const months = {};
    for (let offset = 1; offset <= MONTHS_AHEAD; offset++) {
      const key = new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1 + offset, 1))
        .toISOString().slice(0, 7).replace('-', '');
      if (saved[key]) months[key] = saved[key];
      if (saved[key]?.readOn === date) continue;
      try {
        months[key] = { readOn: date, ...await readMonth(key) };
      } catch { /* only for display: the next refresh tries again */ }
    }
    return months;
  }

  /** Send one punch, 'in' or 'out'. Never sent twice. */
  async function punch(direction) {
    const { days, today } = await readAttendance();
    const before = days.find((day) => day.wrkDt === today);
    // The server has one endpoint for both directions, so check the direction here.
    if (direction === 'in' && before.atndTms) throw new BlueprintError('alreadyIn');
    if (direction === 'out' && !before.atndTms) throw new BlueprintError('notIn');
    // The phone's HTTP client silently resends on a stale kept-alive connection. Closing this one makes the
    // punch open its own connection, so there is no stale one to resend on.
    const headers = { Connection: 'close' };
    const permission = await call('checkPunchWebAllowed', { headers });
    if (permission.allowed !== true) throw new BlueprintError('notAllowed');
    let code;
    try {
      code = await call('insert', { method: 'POST', headers });
    } catch (error) {
      if (error instanceof BlueprintError) throw error;
      // The server may have recorded the punch before the connection dropped.
      throw new BlueprintError('unknown');
    }
    if (code !== 1) throw new BlueprintError({ 2: 'office', 3: 'location', 4: 'notAllowed' }[code] ?? 'rejected', JSON.stringify(code));
  }

  return { login, readAttendance, readComingMonths, punch };
}

const MESSAGES = {
  password: 'Sai user hoặc mật khẩu Blueprint. Đừng thử nhiều lần, có thể bị khóa tài khoản.',
  otp: 'Mật khẩu đúng nhưng khóa 2FA sai, hoặc giờ điện thoại bị lệch.',
  session: 'Phiên đăng nhập đã hết. Bấm Làm mới để đăng nhập lại.',
  alreadyIn: 'Hôm nay đã chấm vào rồi. Không gửi gì.',
  notIn: 'Hôm nay chưa chấm vào. Không gửi gì.',
  notAllowed: 'Tài khoản này không được chấm công trên web.',
  office: 'Blueprint từ chối: chỉ chấm được khi đang ở văn phòng.',
  location: 'Blueprint từ chối: hồ sơ thiếu Location, liên hệ HR.',
  unknown: 'Mất kết nối giữa chừng, chưa rõ đã ghi nhận chưa. Làm mới để xem trước khi chấm lại.',
};
/** An error in words for the user. */
export function explain(error) {
  if (!(error instanceof BlueprintError)) return 'Không vào được Blueprint. Kiểm tra mạng và VPN. Có wifi chặn VPN, thử đổi sang 4G.';
  if (error.kind === 'rejected') return `Blueprint từ chối chấm công (mã ${error.message}).`;
  return MESSAGES[error.kind] ?? `Phản hồi lạ: ${error.message}`;
}
/** Repeating these cannot help, and repeating a rejected login can lock the account. */
export const isPermanent = (error) => ['password', 'otp', 'notAllowed', 'location'].includes(error?.kind);
