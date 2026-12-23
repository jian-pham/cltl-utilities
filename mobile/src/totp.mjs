// RFC 6238 codes: SHA-1, 6 digits, 30 seconds. Same behaviour as lib/totp.mjs, which needs Node's crypto.
import { hmac } from '@noble/hashes/hmac.js';
import { sha1 } from '@noble/hashes/legacy.js';

export const STEP = 30;
// The login server's clock can be a little behind, so a code is not used right after the switch.
const SETTLE_SECONDS = 5;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function decodeBase32(text) {
  const bytes = [];
  let buffer = 0;
  let bits = 0;
  for (const char of text.toUpperCase().replace(/[\s=-]/g, '')) {
    const index = ALPHABET.indexOf(char);
    if (index < 0) throw new Error('TOTP secret is not valid base32');
    buffer = ((buffer << 5) | index) & 0xfff;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  return Uint8Array.from(bytes);
}

export function totp(secret, now = Date.now()) {
  const counter = new Uint8Array(8);
  new DataView(counter.buffer).setUint32(4, Math.floor(now / 1000 / STEP));
  const mac = hmac(sha1, decodeBase32(secret), counter);
  const offset = mac[mac.length - 1] & 15;
  const value = new DataView(mac.buffer, mac.byteOffset).getUint32(offset) & 0x7fffffff;
  return String(value % 1e6).padStart(6, '0');
}

/** Seconds to wait before a code can be used. `usedStep` was already sent: servers accept a code once. */
export function secondsToWait(now, usedStep, minSecondsLeft = 5) {
  const seconds = now / 1000;
  const age = seconds % STEP;
  if (usedStep === Math.floor(seconds / STEP) || STEP - age < minSecondsLeft) return STEP - age + SETTLE_SECONDS;
  return Math.max(0, SETTLE_SECONDS - age);
}
