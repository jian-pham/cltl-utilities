// Connection state shown in the page header: the VPN, the Blueprint login, and the skill running now.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { localNow } from './day-log.mjs';
import { ROOT } from './env.mjs';
import { powershell } from './powershell.mjs';

export const LOGIN_FILE = resolve(ROOT, '.state', 'login.json');
const RUNNING_FILE = resolve(ROOT, '.state', 'running.json');

/** Address of the OpenVPN tunnel, or null when it is down. */
export function tunnelAddress() {
  const addresses = powershell(`Get-NetAdapter -IncludeHidden | Where-Object { $_.InterfaceDescription -match 'OpenVPN' -and $_.Status -eq 'Up' }`
    + ' | Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue'
    + " | Where-Object { $_.IPAddress -notlike '169.254.*' } | ForEach-Object { $_.IPAddress }");
  return addresses.split(/\s+/)[0] || null;
}

/** { state: 'up' | 'down' | 'unknown', address } */
export function readVpn() {
  try {
    const address = tunnelAddress();
    return { state: address ? 'up' : 'down', address };
  } catch {
    return { state: 'unknown', address: null };
  }
}

function write(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value));
}

function read(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/** Remember whether the latest Blueprint login worked. */
export const saveLogin = (ok, message = '') => write(LOGIN_FILE, { state: ok ? 'ok' : 'failed', message, ...localNow() });
/** { state: 'ok' | 'failed', message, date, time }, or null when there was no login yet. */
export const readLogin = () => read(LOGIN_FILE);

/** Tell the live page which skill is running now; null when done. */
export const saveRunning = (skill, following = []) => (skill ? write(RUNNING_FILE, { skill, following, pid: process.pid }) : rmSync(RUNNING_FILE, { force: true }));
/** { running: skill, following: skills after it }, or {}. A run that was killed does not count. */
export function readRunning() {
  const running = read(RUNNING_FILE);
  if (!running) return {};
  try {
    process.kill(running.pid, 0);
    return { running: running.skill, following: running.following };
  } catch {
    return {};
  }
}

export const readConnection = () => ({ vpn: readVpn(), login: readLogin(), checkedAt: localNow().time });
