// The account settings, with the same names and the same .env format as the desktop tool.
import { readOtps, secretOf } from './otp-import.mjs';
import { totp } from './totp.mjs';

const TOTP_HINT = 'Chuỗi chữ và số khi cài 2FA, không phải mã 6 số.';
export const FIELDS = [
  { key: 'BLUEPRINT_USERNAME', group: 'Blueprint', label: 'User' },
  { key: 'BLUEPRINT_PASSWORD', group: 'Blueprint', label: 'Mật khẩu', secret: true },
  { key: 'BLUEPRINT_TOTP_SECRET', group: 'Blueprint', label: 'Khóa 2FA', secret: true, hint: TOTP_HINT },
  { key: 'VPN_USERNAME', group: 'VPN', label: 'User' },
  { key: 'VPN_PASSWORD', group: 'VPN', label: 'Mật khẩu', secret: true },
  { key: 'VPN_TOTP_SECRET', group: 'VPN', label: 'Khóa 2FA', secret: true, hint: 'Khác với khóa của Blueprint.' },
];
/** Where a setting belongs; the VPN file has no field of its own. */
export const groupOf = (key) => FIELDS.find((field) => field.key === key)?.group ?? 'VPN';
export const VPN_MODES = { 'password+otp': 'Mật khẩu + mã 2FA', otp: 'Chỉ mã 2FA', password: 'Chỉ mật khẩu' };
export const DEFAULTS = { BLUEPRINT_BASE_URL: 'https://blueprint.cyberlogitec.com.vn', VPN_PASSWORD_MODE: 'password+otp' };
const KEYS = ['BLUEPRINT_BASE_URL', ...FIELDS.map(({ key }) => key), 'VPN_PASSWORD_MODE'];
const PROFILE_LIMIT = 1_000_000;

export function parseEnv(text) {
  const values = {};
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?(\w+)\s*=\s*(?:'([^']*)'|"([^"]*)"|`([^`]*)`|([^#]*))/);
    if (!match || !KEYS.includes(match[1])) continue;
    const value = match[2] ?? match[3] ?? match[4] ?? match[5].trim();
    values[match[1]] = match[1].endsWith('TOTP_SECRET') ? secretOf(value) : value;
  }
  return values;
}

/** The value in quotes for .env, or null when no kind of quote fits. */
function quote(value) {
  const mark = ["'", '`', '"'].find((char) => !value.includes(char) && !(char === '"' && value.includes('\\')));
  return mark && !/[\r\n]/.test(value) ? `${mark}${value}${mark}` : null;
}

export const writeEnv = (values, profileName) => [
  '# Local secrets. Never share this file.',
  ...KEYS.map((key) => `${key}=${quote(values[key] ?? '')}`),
  `VPN_PROFILE=${quote(`vpn/${profileName}`)}`, ''].join('\n');

export const TEMPLATE_NAME = 'clt-daily-mau.txt';
/** An empty form for people without a .env file. */
export const writeTemplate = () => `# Điền vào giữa hai dấu nháy, lưu lại, rồi vào app bấm Chọn file.
# Mật khẩu có dấu ' thì đổi hai dấu nháy ngoài thành dấu ".
# File này sẽ chứa mật khẩu: nhập xong thì xóa đi, đừng gửi cho ai.

# --- Blueprint ---
BLUEPRINT_USERNAME=''
BLUEPRINT_PASSWORD=''
# Khóa 2FA: chuỗi chữ và số khi cài 2FA (không phải mã 6 số), hoặc link otpauth://
BLUEPRINT_TOTP_SECRET=''

# --- VPN ---
VPN_USERNAME=''
VPN_PASSWORD=''
# Khác với khóa của Blueprint
VPN_TOTP_SECRET=''
# password+otp: mật khẩu + mã 2FA | otp: chỉ mã 2FA | password: chỉ mật khẩu
VPN_PASSWORD_MODE='${DEFAULTS.VPN_PASSWORD_MODE}'
`;

/** The folder in Documents with a readable copy of the account, one per user. */
export const COPY_ROOT = 'App/clt-daily';
export const copyFolder = (values) => `${COPY_ROOT}/${values.BLUEPRINT_USERNAME.trim().replace(/[^\p{L}\p{N}_.@-]+/gu, '-').replace(/^\.+/, '') || 'user'}`;

/** What a chosen file is, told by its text: Android often hides or changes file names. */
export function recognise({ name, text }) {
  if (text.length <= PROFILE_LIMIT && /^\s*remote\s+\S+/m.test(text)) {
    const base = (name ?? '').replace(/\.ovpn.*$|\.[^.]*$/i, '').replace(/[^\w.-]+/g, '-').replace(/^[.-]+/, '') || 'company';
    return { profile: { name: `${base}.ovpn`, text } };
  }
  const values = parseEnv(text);
  if (Object.values(values).some(Boolean)) return { values };
  try {
    const otps = readOtps(text);
    return otps.length ? { otps } : null;
  } catch {
    return { problem: 'đang khóa bằng mật khẩu, xuất lại loại không khóa' };
  }
}

/** Everything the app needs, one by one: { key, name, state: 'ok' | 'missing' | 'wrong', text }. */
export function checkAll(values, hasProfile) {
  const unused = { otp: 'VPN_PASSWORD', password: 'VPN_TOTP_SECRET' }[values.VPN_PASSWORD_MODE];
  const items = FIELDS.filter(({ key }) => key !== unused).map(({ key, group, label }) => {
    const item = { key, name: `${group} – ${label}` };
    if (!values[key]) return { ...item, state: 'missing', text: 'Chưa điền' };
    if (quote(values[key]) === null) return { ...item, state: 'wrong', text: 'Có ký tự không lưu được' };
    try {
      if (key.endsWith('TOTP_SECRET')) totp(values[key]);
    } catch {
      return { ...item, state: 'wrong', text: 'Không đúng, chỉ gồm A–Z và 2–7' };
    }
    return { ...item, state: 'ok' };
  });
  return [{ key: 'profile', name: 'File VPN (.ovpn)', state: hasProfile ? 'ok' : 'missing', text: 'Chưa có' }, ...items];
}

/** What is wrong, in words, or null when everything can be saved. */
export function findMistake(values, hasProfile) {
  const items = checkAll(values, hasProfile);
  const missing = items.filter(({ state }) => state === 'missing');
  if (missing.length) return `Còn thiếu: ${missing.map(({ name }) => name).join(', ')}`;
  const wrong = items.find(({ state }) => state === 'wrong');
  if (wrong) return `${wrong.name}: ${wrong.text}`;
  if (!Object.hasOwn(VPN_MODES, values.VPN_PASSWORD_MODE)) return 'VPN – Cách ghép mật khẩu: không hợp lệ';
  return values.BLUEPRINT_BASE_URL.startsWith('https://') ? null : 'Địa chỉ Blueprint phải bắt đầu bằng https://';
}
