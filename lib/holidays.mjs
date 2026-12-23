// Holidays from three places: Blueprint (entered by HR), Google's public Vietnam calendar, and holidays.json.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { lastShownDay, loadAttendance } from './attendance-store.mjs';
import { ROOT } from './env.mjs';

const FEED = 'https://calendar.google.com/calendar/ical/vi.vietnamese%23holiday%40group.v.calendar.google.com/public/basic.ics';
const CACHE_FILE = resolve(ROOT, '.state', 'public-holidays.json');
const DAY = 86_400_000;

/** The feed names one holiday in several ways; use one name so that its days are shown together. */
function cleanName(text) {
  // The feed mixes composed and decomposed Vietnamese letters.
  const summary = text.normalize('NFC');
  if (/^tết(?! dương)/i.test(summary)) return 'Tết Nguyên đán';
  if (/^tết dương/i.test(summary)) return 'Tết Dương lịch';
  if (/war invalids/i.test(summary)) return 'Ngày Thương binh Liệt sĩ';
  const inLieu = summary.match(/^ngày nghỉ (.+)$/i) ?? summary.match(/^(.+) quan sát$/i);
  if (inLieu) return `${inLieu[1]} (nghỉ bù)`;
  return summary.replace(/ *\(ngày lễ bổ sung\)$/i, '');
}

/** Days off in the calendar text, as { 'YYYY-MM-DD': name }. Observances such as Christmas are left out. */
export function parseFeed(text) {
  const days = {};
  // Long lines are folded: a line break followed by a space.
  for (const [event] of text.replace(/\r?\n[ \t]/g, '').matchAll(/BEGIN:VEVENT[\s\S]*?END:VEVENT/g)) {
    const field = (name) => event.match(new RegExp(`^${name}[^:\\r\\n]*:(.*)$`, 'm'))?.[1].trim() ?? '';
    if (field('DESCRIPTION').normalize('NFC') !== 'Ngày lễ') continue;
    const iso = (value) => `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;
    const end = Date.parse(iso(field('DTEND')));
    for (let at = Date.parse(iso(field('DTSTART'))); at < end; at += DAY) {
      days[new Date(at).toISOString().slice(0, 10)] = cleanName(field('SUMMARY').replace(/\\(.)/g, '$1'));
    }
  }
  return days;
}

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

/** Combine the sources. `manual` wins over the public calendar: a name adds a day off, false removes one. */
export function mergeHolidays({ company, publicDays, manual }) {
  const merged = {};
  for (const [day, name] of Object.entries({ ...publicDays, ...manual })) {
    if (name) merged[day] = { name, source: manual[day] ? 'manual' : 'public' };
  }
  for (const [day, name] of Object.entries(company)) {
    merged[day] = { name: merged[day]?.name ?? name, source: 'company' };
  }
  return merged;
}

/** All known holidays, as { 'YYYY-MM-DD': { name, source: 'company' | 'public' | 'manual' } }. */
export function loadHolidays() {
  const { days = [], months = {} } = loadAttendance() ?? {};
  const company = {};
  for (const day of [...Object.values(months).flatMap((month) => month.days), ...days]) {
    if (['B', 'W'].includes(day.dyTpCd)) continue;
    const [month, date, year] = day.wrkDt.split('/');
    company[`${year}-${month}-${date}`] = (day.vacDesc || day.dyTpNm || 'Nghỉ lễ').trim();
  }
  // A broken holidays.json throws: punching on a holiday is worse than not punching.
  const manual = JSON.parse(readFileSync(resolve(ROOT, 'holidays.json'), 'utf8'));
  return mergeHolidays({ company, publicDays: loadCache().days, manual });
}
