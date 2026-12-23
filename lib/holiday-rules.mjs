// Reading and combining holidays. No Node or Windows calls here: the Android app in mobile/ uses these rules too.
export const FEED = 'https://calendar.google.com/calendar/ical/vi.vietnamese%23holiday%40group.v.calendar.google.com/public/basic.ics';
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

/** Days off entered by HR, among days read from Blueprint. */
export function companyHolidays(days) {
  const company = {};
  for (const day of days) {
    if (['B', 'W'].includes(day.dyTpCd)) continue;
    const [month, date, year] = day.wrkDt.split('/');
    company[`${year}-${month}-${date}`] = (day.vacDesc || day.dyTpNm || 'Nghỉ lễ').trim();
  }
  return company;
}
