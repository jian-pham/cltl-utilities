import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { ROOT } from './env.mjs';

/** How far ahead the calendar and the holidays go. */
export const MONTHS_AHEAD = 3;

/** Last day of that range. Dates are YYYY-MM-DD. */
export function lastShownDay(date) {
  const [year, month] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month + MONTHS_AHEAD, 0)).toISOString().slice(0, 10);
}

const FILE = resolve(ROOT, '.state', 'attendance.json');

function save(changes) {
  mkdirSync(dirname(FILE), { recursive: true });
  writeFileSync(FILE, JSON.stringify({ ...loadAttendance(), ...changes }));
}

/** This month, read just now. */
export const saveAttendance = (attendance) => save({ ...attendance, readAt: Date.now() });

/** The coming months for the schedule tab, as { YYYYMM: { readOn, days, leaves } }. */
export const saveMonths = (months) => save({ months });

/** Last attendance read, or null when there is none. */
export function loadAttendance() {
  try {
    return JSON.parse(readFileSync(FILE, 'utf8'));
  } catch {
    return null;
  }
}
