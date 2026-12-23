// Holidays from three places: Blueprint (entered by HR), Google's public Vietnam calendar, and holidays.json.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { lastShownDay, loadAttendance } from './attendance-store.mjs';
import { ROOT } from './env.mjs';
import { FEED, companyHolidays, mergeHolidays, parseFeed } from './holiday-rules.mjs';

export { mergeHolidays, parseFeed } from './holiday-rules.mjs';

const CACHE_FILE = resolve(ROOT, '.state', 'public-holidays.json');

function loadCache() {
  try {
    return JSON.parse(readFileSync(CACHE_FILE, 'utf8'));
  } catch {
    return { days: {} };
  }
}

/** Update the public calendar at most once a day. A failure keeps the previous copy. */
export async function refreshPublicHolidays(date) {
  if (loadCache().readOn === date) return;
  try {
    const response = await fetch(FEED, { signal: AbortSignal.timeout(10_000) });
    const days = response.ok ? parseFeed(await response.text()) : {};
    if (!Object.keys(days).some((day) => day.startsWith(date.slice(0, 4)))) throw new Error('unexpected answer');
    mkdirSync(dirname(CACHE_FILE), { recursive: true });
    // The feed covers many years: keep only what is used.
    const used = Object.entries(days).filter(([day]) => day >= date && day <= lastShownDay(date));
    writeFileSync(CACHE_FILE, JSON.stringify({ readOn: date, days: Object.fromEntries(used) }));
  } catch (error) {
    console.error(`Public holidays not updated: ${error.cause?.code ?? error.message}`);
  }
}

/** All known holidays, as { 'YYYY-MM-DD': { name, source: 'company' | 'public' | 'manual' } }. */
export function loadHolidays() {
  const { days = [], months = {} } = loadAttendance() ?? {};
  const company = companyHolidays([...Object.values(months).flatMap((month) => month.days), ...days]);
  // A broken holidays.json throws: punching on a holiday is worse than not punching.
  const manual = JSON.parse(readFileSync(resolve(ROOT, 'holidays.json'), 'utf8'));
  return mergeHolidays({ company, publicDays: loadCache().days, manual });
}
