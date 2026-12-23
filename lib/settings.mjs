// Reads, checks and saves the settings in .env. Only the changed lines are rewritten; everything else is kept.
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { ROOT } from './env.mjs';
import { totp } from './totp.mjs';

const ENV_FILE = resolve(ROOT, '.env');
const EXAMPLE_FILE = resolve(ROOT, '.env.example');
const BACKUP_FILE = resolve(ROOT, '.env.backup');
export const TEST_PROFILE = resolve(ROOT, '.state', 'test.ovpn');
const PROFILE_LIMIT = 1_000_000;

/** The form, in order. A `secret` is never written into the page, only whether it is set. */
export const FIELDS = [
  { key: 'BLUEPRINT_BASE_URL', group: 'Blueprint', label: 'Địa chỉ Blueprint', default: 'https://blueprint.cyberlogitec.com.vn', readOnly: true },
  { key: 'BLUEPRINT_USERNAME', group: 'Blueprint', label: 'User' },
  { key: 'BLUEPRINT_PASSWORD', group: 'Blueprint', label: 'Mật khẩu', secret: true },
  { key: 'BLUEPRINT_TOTP_SECRET', group: 'Blueprint', label: 'Khóa 2FA', secret: true, hint: 'Chuỗi chữ và số khi cài 2FA, không phải mã 6 số.' },
  { key: 'VPN_PROFILE', group: 'VPN', label: 'File VPN (.ovpn)', file: true },
  { key: 'VPN_USERNAME', group: 'VPN', label: 'User' },
  { key: 'VPN_PASSWORD', group: 'VPN', label: 'Mật khẩu', secret: true },
  { key: 'VPN_TOTP_SECRET', group: 'VPN', label: 'Khóa 2FA', secret: true, hint: 'Chuỗi chữ và số khi cài 2FA, không phải mã 6 số.' },
  { key: 'VPN_PASSWORD_MODE', group: 'VPN', label: 'Cách ghép mật khẩu', default: 'password+otp',
    options: { 'password+otp': 'Mật khẩu + mã 2FA', otp: 'Chỉ mã 2FA', password: 'Chỉ mật khẩu' } },
];

/** Settings as they are in .env now, with the defaults filled in. */
export function readSettings() {
  const saved = existsSync(ENV_FILE) ? parseEnv(readFileSync(ENV_FILE, 'utf8')) : {};
  return Object.fromEntries(FIELDS.map((field) => [field.key, saved[field.key] || field.default || '']));
}

/** Saved secrets the user asked to see. */
export function revealSecrets(keys) {
  const values = readSettings();
  return Object.fromEntries(FIELDS.filter(({ key, secret }) => secret && keys.includes(key)).map(({ key }) => [key, values[key]]));
}

const hasProfile = (path) => Boolean(path) && existsSync(resolve(ROOT, path));

/** Required fields that are still empty. */
export const missingFields = (values = readSettings()) =>
  FIELDS.filter(({ key, file }) => (file ? !hasProfile(values[key]) : !values[key]));

export const envChangedAt = () => statSync(ENV_FILE, { throwIfNoEntry: false })?.mtimeMs ?? 0;

/** Join the form with what is saved: an empty field keeps its saved value. Throws a message for the user. */
export function mergeSettings(input, file) {
  const values = readSettings();
  for (const { key, label, readOnly, file: isFile, options, group } of FIELDS) {
    if (readOnly || isFile) continue;
    const value = typeof input[key] === 'string' ? input[key].trim() : '';
    if (!value) continue;
    if (/[\r\n]/.test(value) || !quote(value)) throw new Error(`${group} – ${label}: có ký tự không lưu được`);
    if (options && !Object.hasOwn(options, value)) throw new Error(`${group} – ${label}: không hợp lệ`);
    values[key] = value;
  }
  for (const { key, group, label } of FIELDS.filter((field) => field.key.endsWith('TOTP_SECRET'))) {
    try {
      if (values[key]) totp(values[key]);
    } catch {
      throw new Error(`${group} – ${label}: không đúng, chỉ gồm chữ A–Z và số 2–7`);
    }
  }
  if (file) {
    if (!/\.ovpn$/i.test(file.name)) throw new Error('File VPN phải có đuôi .ovpn');
    if (file.text.length > PROFILE_LIMIT || !/^\s*remote\s+\S+/m.test(file.text)) throw new Error('File này không phải cấu hình OpenVPN');
  }
  const missing = missingFields(values).filter((field) => !(field.file && file));
  if (missing.length) throw new Error(`Còn thiếu: ${missing.map(({ group, label }) => `${group} – ${label}`).join(', ')}`);
  return values;
}

/** Quote a value for .env, or '' when no kind of quote fits. */
function quote(value) {
  const mark = ["'", '`', '"'].find((char) => !value.includes(char) && !(char === '"' && value.includes('\\')));
  return mark ? `${mark}${value}${mark}` : '';
}

/** Keep the uploaded profile in vpn/. A different file that is already there is never overwritten. */
function saveProfile({ name, text }) {
  const base = basename(name).replace(/\.ovpn$/i, '').replace(/[^\w.-]+/g, '-') || 'vpn';
  mkdirSync(resolve(ROOT, 'vpn'), { recursive: true });
  for (let number = 1; ; number++) {
    const path = `vpn/${base}${number > 1 ? `-${number}` : ''}.ovpn`;
    const target = resolve(ROOT, path);
    if (!existsSync(target)) writeFileSync(target, text, { mode: 0o600 });
    else if (readFileSync(target, 'utf8') !== text) continue;
    return path;
  }
}

/** Save the merged values. Creates .env when there is none. Returns the changed keys. */
export function saveSettings(values, file) {
  const next = { ...values };
  if (file) next.VPN_PROFILE = saveProfile(file);
  const source = [ENV_FILE, EXAMPLE_FILE].find(existsSync);
  let text = source ? readFileSync(source, 'utf8') : '';
  const saved = existsSync(ENV_FILE) ? parseEnv(text) : {};
  const changed = FIELDS.map(({ key }) => key).filter((key) => next[key] !== saved[key]);
  if (!changed.length) return changed;
  for (const key of changed) {
    const line = `${key}=${quote(next[key])}`;
    const pattern = new RegExp(`^[ \\t]*(?:export[ \\t]+)?${key}[ \\t]*=.*$`, 'm');
    text = pattern.test(text) ? text.replace(pattern, () => line) : `${text.replace(/\n?$/, '\n')}${line}\n`;
  }
  const written = parseEnv(text);
  if (Object.entries({ ...saved, ...next }).some(([key, value]) => written[key] !== value)) {
    throw new Error('Không ghi được .env đúng như đã nhập, file cũ vẫn giữ nguyên');
  }
  if (existsSync(ENV_FILE)) copyFileSync(ENV_FILE, BACKUP_FILE);
  // Written aside and then renamed, so a crash cannot leave half a file.
  writeFileSync(`${ENV_FILE}.tmp`, text, { mode: 0o600 });
  renameSync(`${ENV_FILE}.tmp`, ENV_FILE);
  return changed;
}

/** Make a long-running process use the current .env. */
export const applySettings = () => Object.assign(process.env, readSettings());
