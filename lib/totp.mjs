import { createHash, createHmac } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { ROOT } from './env.mjs';

const USED_FILE = resolve(ROOT, '.state', 'otp-used.json');

const STEP = 30;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function decodeBase32(text) {
  let bits = '';
  for (const char of text.toUpperCase().replace(/[\s=-]/g, '')) {
    const index = ALPHABET.indexOf(char);
    if (index < 0) throw new Error('TOTP secret is not valid base32');
    bits += index.toString(2).padStart(5, '0');
  }
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)));
}

/** RFC 6238 code: SHA-1, 6 digits, 30 seconds. */
export function totp(secret, now = Date.now()) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(now / 1000 / STEP)));
  const mac = createHmac('sha1', decodeBase32(secret)).update(counter).digest();
  const offset = mac[mac.length - 1] & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1e6).padStart(6, '0');
}

// The login server's clock can be a little behind: it rejects a code sent right after the switch as not valid yet.
const SETTLE_SECONDS = 5;

/** Seconds to wait before a code can be used. `usedStep` was already sent: servers accept a code once. */
export function secondsToWait(now, usedStep, minSecondsLeft) {
  const seconds = now / 1000;
  const age = seconds % STEP;
  if (usedStep === Math.floor(seconds / STEP) || STEP - age < minSecondsLeft) return STEP - age + SETTLE_SECONDS;
  return Math.max(0, SETTLE_SECONDS - age);
}

/** Like totp(), but waits until the code is safely valid and was not used before. */
export async function freshTotp(secret, minSecondsLeft = 5) {
  const id = createHash('sha256').update(secret).digest('hex').slice(0, 16);
  let used = {};
  try {
    used = JSON.parse(readFileSync(USED_FILE, 'utf8'));
  } catch { /* first use */ }
  await new Promise((done) => setTimeout(done, secondsToWait(Date.now(), used[id], minSecondsLeft) * 1000));
  mkdirSync(dirname(USED_FILE), { recursive: true });
  writeFileSync(USED_FILE, JSON.stringify({ ...used, [id]: Math.floor(Date.now() / 1000 / STEP) }));
  return totp(secret);
}
