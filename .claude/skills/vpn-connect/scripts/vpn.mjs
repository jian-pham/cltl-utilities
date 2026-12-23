// Control the company VPN through OpenVPN Connect.
// Usage: node vpn.mjs [status|connect|disconnect]
import { execFile, spawn } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { tunnelAddress } from '../../../../lib/connection.mjs';
import { ROOT, required } from '../../../../lib/env.mjs';
import { freshTotp } from '../../../../lib/totp.mjs';

const APP = join(process.env.ProgramFiles ?? 'C:\\Program Files', 'OpenVPN Connect', 'OpenVPNConnect.exe');
const LOG = join(process.env.APPDATA ?? '', 'OpenVPN Connect', 'log', 'ovpn.log');
// Only this profile is ever replaced; profiles imported by hand are left alone.
const PROFILE_NAME = 'cltl-utilities-vpn';

const run = promisify(execFile);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const app = async (...args) => (await run(APP, args, { timeout: 30_000, windowsHide: true })).stdout;
const launch = (...args) => spawn(APP, args, { detached: true, stdio: 'ignore', windowsHide: true }).unref();

async function managedProfiles() {
  const output = await app('--list-profiles');
  const start = output.indexOf('[');
  if (start < 0) return [];
  return JSON.parse(output.slice(start, output.lastIndexOf(']') + 1)).filter((p) => p.name.startsWith(PROFILE_NAME));
}

async function buildPassword() {
  const mode = process.env.VPN_PASSWORD_MODE || 'password+otp';
  if (mode === 'password') return required('VPN_PASSWORD');
  const otp = await freshTotp(required('VPN_TOTP_SECRET'), 15);
  if (mode === 'otp') return otp;
  if (mode === 'password+otp') return required('VPN_PASSWORD') + otp;
  throw new Error(`Unknown VPN_PASSWORD_MODE "${mode}"`);
}

const logSize = () => (existsSync(LOG) ? statSync(LOG).size : 0);
function logSince(offset) {
  if (!existsSync(LOG)) return '';
  const content = readFileSync(LOG);
  return content.subarray(content.length >= offset ? offset : 0).toString('utf8');
}

async function removeManaged() {
  for (const profile of await managedProfiles()) await app(`--remove-profile=${profile.id}`);
}

// OpenVPN Connect takes credentials only at import, so import a profile holding a fresh OTP.
async function importManaged() {
  await removeManaged();
  await app(`--import-profile=${resolve(ROOT, required('VPN_PROFILE'))}`, `--name=${PROFILE_NAME}`,
    `--username=${required('VPN_USERNAME')}`, `--password=${await buildPassword()}`);
  const [profile] = await managedProfiles();
  if (!profile) throw new Error('OpenVPN Connect did not import the profile');
  return profile.id;
}

async function connect() {
  const current = tunnelAddress();
  if (current) return console.log(`VPN already connected (${current}).`);
  const id = await importManaged();
  const offset = logSize();
  launch(`--connect-shortcut=${id}`, '--minimize');
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    await sleep(1500);
    // One attempt only: repeated bad logins can lock the account.
    if (/AUTH_FAILED/.test(logSince(offset))) {
      throw new Error('VPN server rejected the login. Check VPN_PASSWORD, VPN_TOTP_SECRET and VPN_PASSWORD_MODE.');
    }
    const address = tunnelAddress();
    if (address) return console.log(`VPN connected (${address}).`);
  }
  throw new Error('VPN did not connect within 45 seconds. Look at the OpenVPN Connect window.');
}

async function disconnect() {
  if (!tunnelAddress()) return console.log('VPN is not connected.');
  launch('--disconnect-shortcut');
  for (let i = 0; i < 10; i++) {
    await sleep(1500);
    if (!tunnelAddress()) return console.log('VPN disconnected.');
  }
  throw new Error('VPN is still connected. OpenVPN Connect may be asking for confirmation.');
}

async function status() {
  const address = tunnelAddress();
  console.log(address ? `VPN connected (${address}).` : 'VPN not connected.');
}

const command = process.argv[2] ?? 'status';
const commands = { status, connect, disconnect };
try {
  if (!Object.hasOwn(commands, command)) throw new Error('Usage: node vpn.mjs [status|connect|disconnect]');
  if (!existsSync(APP)) throw new Error(`OpenVPN Connect not found at ${APP}`);
  await commands[command]();
} catch (error) {
  // execFile errors include the command line, which holds the password.
  console.error(error.cmd ? `OpenVPN Connect command failed (code ${error.code ?? error.signal}).` : error.message);
  process.exitCode = 1;
}
