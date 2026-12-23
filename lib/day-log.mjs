import { appendFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { ROOT } from './env.mjs';

const DIR = resolve(ROOT, 'logs');

/** Vietnam date and time, as { date: 'YYYY-MM-DD', time: 'HH:MM:SS' }. */
export function localNow(at = Date.now()) {
  const [date, time] = new Date(at + 7 * 3_600_000).toISOString().split(/[T.]/);
  return { date, time };
}

export const logFile = (date) => resolve(DIR, `${date}.log`);

export function appendLog(text) {
  const { date, time } = localNow();
  mkdirSync(DIR, { recursive: true });
  appendFileSync(logFile(date), text.trim().split(/\r?\n/).map((line) => `[${time}] ${line}\n`).join(''));
}

/** Delete the log of one day. Other days are kept. */
export const clearLog = (date) => rmSync(logFile(date), { force: true });

export function readLog(date) {
  try {
    return readFileSync(logFile(date), 'utf8');
  } catch {
    return '';
  }
}
