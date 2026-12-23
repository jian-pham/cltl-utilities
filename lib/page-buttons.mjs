// Buttons on the exported page. A local HTML file cannot run a command, so they are links of a
// private type that Windows hands to clv.mjs. Registered for the current user only (HKCU).
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { ROOT } from './env.mjs';

const SCHEME = 'clv-utilities';
const KEY = `HKCU\\Software\\Classes\\${SCHEME}`;
const TOKEN_FILE = resolve(ROOT, '.state', 'button-token');
const COMMANDS = ['all', 'retry', 'open', 'auto-on', 'auto-off', 'clear-log'];

function readToken() {
  try {
    return readFileSync(TOKEN_FILE, 'utf8').trim() || null;
  } catch {
    return null;
  }
}

function reg(...args) {
  const { status, stderr } = spawnSync('reg.exe', args, { encoding: 'utf8', windowsHide: true });
  if (status !== 0) throw new Error(`Registry change failed: ${stderr?.trim()}`);
}

export function installButtons() {
  // conhost --headless runs the command in the background, without a console window.
  const conhost = resolve(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'conhost.exe');
  const command = `"${conhost}" --headless "${process.execPath}" "${resolve(ROOT, 'clv.mjs')}" url "%1"`;
  reg('add', KEY, '/ve', '/d', 'URL:clv utilities', '/f');
  reg('add', KEY, '/v', 'URL Protocol', '/d', '', '/f');
  reg('add', `${KEY}\\shell\\open\\command`, '/ve', '/d', command, '/f');
  mkdirSync(dirname(TOKEN_FILE), { recursive: true });
  writeFileSync(TOKEN_FILE, readToken() ?? randomBytes(24).toString('hex'), { mode: 0o600 });
}

export function uninstallButtons() {
  rmSync(TOKEN_FILE, { force: true });
  // Already removed is fine.
  if (spawnSync('reg.exe', ['query', KEY], { windowsHide: true }).status === 0) reg('delete', KEY, '/f');
}

/** Link for a command, or null when the buttons are not installed. */
export function buttonUrl(command) {
  const token = readToken();
  return token && `${SCHEME}://${command}?token=${token}`;
}

/** Command in a clicked link, or null. Any website can open such a link, so the token must match. */
export function commandFromUrl(url) {
  const [, command, token] = String(url).match(/^clv-utilities:\/\/([a-z-]+)\/?\?token=([0-9a-f]+)$/) ?? [];
  return COMMANDS.includes(command) && token === readToken() ? command : null;
}
