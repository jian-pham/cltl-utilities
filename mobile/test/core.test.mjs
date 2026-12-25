import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { parseEnv as nodeParseEnv } from 'node:util';
import { secondsToWait as desktopWait, totp as desktopTotp } from '../../lib/totp.mjs';
import { BlueprintError, createBlueprint, encodeForm, localNow, parseForm, retryReads, siteDate } from '../src/blueprint.mjs';
import { checkAll, copyFolder, DEFAULTS, findMistake, groupOf, parseEnv, recognise, writeEnv, writeTemplate } from '../src/settings.mjs';
import { guessOtps, placeOtps, readOtps, secretOf } from '../src/otp-import.mjs';
import { secondsToWait, totp } from '../src/totp.mjs';
import { vpnWatcher, withCredentials } from '../src/vpn.mjs';

// Metro imports JSON without an attribute; Node needs one.
registerHooks({ load: (url, context, next) => (url.endsWith('.json')
  ? { format: 'module', shortCircuit: true, source: `export default ${readFileSync(new URL(url), 'utf8')}` } : next(url, context)) });
const { autoDecision, statusStates, holidaysFrom, isDesktopTime, movedTime, punchTimes, reminders, setupItems, todayPlan, usableData } = await import('../src/plan.mjs');

const SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

test('TOTP matches RFC 6238 and the desktop tool', () => {
  assert.equal(totp(SECRET, 59_000), '287082');
  assert.equal(totp(SECRET, 1_234_567_890_000), '005924');
  for (let i = 0; i < 200; i++) {
    const now = 1_700_000_000_000 + i * 7_919_000;
    assert.equal(totp('jbsw y3dp-ehpk3pxp', now), desktopTotp('jbsw y3dp-ehpk3pxp', now));
    assert.equal(secondsToWait(now, 0, 20), desktopWait(now, 0, 20));
  }
});

test('settings files are recognised, checked and written back', () => {
  const { values } = recognise({ name: 'x.txt', text: "\uFEFF# x\r\nBLUEPRINT_PASSWORD='a#b!=c'\r\nBLUEPRINT_USERNAME=me # note\nVPN_PASSWORD=\"x y\"\nOTHER=1\n" });
  assert.deepEqual(values, { BLUEPRINT_PASSWORD: 'a#b!=c', BLUEPRINT_USERNAME: 'me', VPN_PASSWORD: 'x y' });
  const { profile } = recognise({ name: '../CLV VPN.ovpn.bin', text: 'client\nremote 10.0.0.1 1194\n' });
  assert.equal(profile.name, 'CLV-VPN.ovpn');
  assert.equal(recognise({ name: 'photo.jpg', text: 'nothing here' }), null);
  assert.match(findMistake({ ...DEFAULTS, ...values }, false), /File VPN.*Blueprint – Khóa 2FA/);
  const all = { ...DEFAULTS, ...values, VPN_USERNAME: 'me', VPN_TOTP_SECRET: SECRET, BLUEPRINT_TOTP_SECRET: '1890' };
  assert.match(findMistake(all, true), /không đúng/i);
  assert.deepEqual(checkAll(all, false).filter(({ state }) => state !== 'ok').map(({ key, state }) => [key, state]), [['profile', 'missing'], ['BLUEPRINT_TOTP_SECRET', 'wrong']]);
  all.BLUEPRINT_TOTP_SECRET = SECRET;
  assert.equal(findMistake(all, true), null);
  // Only what the chosen way of building the VPN password uses is needed.
  assert.equal(findMistake({ ...all, VPN_PASSWORD_MODE: 'otp', VPN_PASSWORD: '' }, true), null);
  assert.equal(findMistake({ ...all, VPN_PASSWORD_MODE: 'password', VPN_TOTP_SECRET: '' }, true), null);
  assert.equal(copyFolder({ BLUEPRINT_USERNAME: 'me  ' }), 'App/clt-daily/me');
  assert.equal(copyFolder({ BLUEPRINT_USERNAME: '../../a b' }), 'App/clt-daily/-..-a-b');
  assert.equal(copyFolder({ BLUEPRINT_USERNAME: '..' }), 'App/clt-daily/user');
  const text = writeEnv(all, 'a.ovpn');
  assert.deepEqual(parseEnv(text), all);
  assert.deepEqual({ ...nodeParseEnv(text) }, { ...all, VPN_PROFILE: 'vpn/a.ovpn' });
});

test('the empty form reads back as a .env file', () => {
  const filled = writeTemplate().replace("BLUEPRINT_USERNAME=''", "BLUEPRINT_USERNAME='me'").replace("VPN_TOTP_SECRET=''", `VPN_TOTP_SECRET='otpauth://totp/a?secret=${SECRET}&issuer=b'`);
  const { values } = recognise({ name: 'clt-daily-mau (1).txt', text: filled });
  assert.deepEqual(values, { BLUEPRINT_USERNAME: 'me', BLUEPRINT_PASSWORD: '', BLUEPRINT_TOTP_SECRET: '', VPN_USERNAME: '', VPN_PASSWORD: '', VPN_TOTP_SECRET: SECRET, VPN_PASSWORD_MODE: 'password+otp' });
});

test('2FA keys from other apps', () => {
  // The example that is known from Google Authenticator's export format.
  const google = 'otpauth-migration://offline?data=CjEKCkhlbGxvId6tvu8SGEV4YW1wbGU6YWxpY2VAZ29vZ2xlLmNvbRoHRXhhbXBsZTAC';
  assert.deepEqual(readOtps(google), [{ secret: 'JBSWY3DPEHPK3PXP', title: 'Example – alice@google.com' }]);
  const links = `otpauth://totp/OpenVPN:me%40a?secret=${SECRET.toLowerCase()}&issuer=OpenVPN\notpauth://totp/Blueprint:me?secret=JBSWY3DPEHPK3PXP\notpauth://hotp/x?secret=JBSWY3DP&counter=1\notpauth://totp/y?secret=JBSWY3DP&digits=8`;
  const items = readOtps(links);
  assert.deepEqual(items.map(({ title }) => title), ['OpenVPN – me@a', 'Blueprint – me']);
  assert.deepEqual(guessOtps(items), { VPN_TOTP_SECRET: SECRET, BLUEPRINT_TOTP_SECRET: 'JBSWY3DPEHPK3PXP' });
  // Two candidates: the user has to say which.
  assert.deepEqual(guessOtps([...items, { secret: 'AAAA', title: 'vpn 2' }]), { BLUEPRINT_TOTP_SECRET: 'JBSWY3DPEHPK3PXP' });
  const aegis = { db: { entries: [{ type: 'totp', name: 'me', issuer: 'Blueprint', info: { secret: SECRET, algo: 'SHA1', digits: 6, period: 30 } }, { type: 'totp', name: 'z', issuer: 'z', info: { secret: SECRET, algo: 'SHA256', digits: 6, period: 30 } }] } };
  assert.deepEqual(recognise({ name: 'a.json', text: JSON.stringify(aegis) }), { otps: [{ secret: SECRET, title: 'Blueprint – me' }] });
  assert.match(recognise({ name: 'a.json', text: JSON.stringify({ db: 'x' }) }).problem, /mật khẩu/);
  assert.deepEqual(readOtps(JSON.stringify({ services: [{ name: 'VPN', secret: SECRET, otp: { account: 'me', digits: 6, period: 30, algorithm: 'SHA1', tokenType: 'TOTP' } }] })), [{ secret: SECRET, title: 'VPN – me' }]);
  assert.equal(secretOf(links.split('\n')[0]), SECRET);
  assert.equal(secretOf('ABC'), 'ABC');
  assert.equal(recognise({ name: 'x', text: 'otpauth-migration://offline?data=%%%' }), null);
});

test('login form', () => {
  const form = parseForm('<form\n action="/go?a=1&amp;b=2"><input name="username" value=""><input type="checkbox" name="rememberMe"><input name="password"></form>');
  assert.deepEqual(form, { action: '/go?a=1&b=2', fields: { username: '', password: '' } });
  assert.equal(encodeForm({ p: "a&b c'+" }), "p=a%26b%20c'%2B");
});

const day = (wrkDt, more = {}) => ({ wrkDt, dyTpCd: 'B', dyTpNm: 'Business Day', atndTms: null, lveTms: null, ...more });
const answer = (body, status = 200) => ({ status, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify(body) });

/** A fake server. `insert` is what the punch request does. */
function fakeSite(today, insert) {
  const sent = [];
  const site = createBlueprint('https://site.test', async (url) => {
    const path = url.split('/').at(-1);
    sent.push(path);
    if (path === 'checkPunchWebAllowed') return answer({ allowed: true });
    if (path === 'insert') return insert();
    return answer({ data: { listDailyAttendance: [day(siteDate(localNow().date), today)], listLeaveRequest: [] } });
  });
  return { site, inserts: () => sent.filter((path) => path === 'insert').length };
}
const kind = (expected) => (error) => error instanceof BlueprintError && error.kind === expected;

test('a punch is sent once, and only in the right direction', async () => {
  let fake = fakeSite({}, () => answer(1));
  await fake.site.punch('in');
  assert.equal(fake.inserts(), 1);
  await assert.rejects(fake.site.punch('out'), kind('notIn'));
  assert.equal(fake.inserts(), 1);
  fake = fakeSite({ atndTms: '0800' }, () => { throw new TypeError('network'); });
  await assert.rejects(fake.site.punch('in'), kind('alreadyIn'));
  assert.equal(fake.inserts(), 0);
  await assert.rejects(fake.site.punch('out'), kind('unknown'));
  assert.equal(fake.inserts(), 1);
  fake = fakeSite({ atndTms: '0800' }, () => answer(2));
  await assert.rejects(fake.site.punch('out'), kind('office'));
});

test('after a network failure only reads are sent again', async () => {
  const count = async (url, options, name = 'TypeError') => {
    let sent = 0;
    const send = retryReads(async () => { sent++; throw Object.assign(new Error('lost'), { name }); }, async () => {});
    await assert.rejects(send(url, options), /lost/);
    return sent;
  };
  assert.equal(await count('https://x/UI_TAT_028', {}), 2);
  assert.equal(await count('https://x/api/checkInOut/searchDailyAttendanceCheckInOut', { method: 'POST' }), 2);
  assert.equal(await count('https://x/api/checkInOut/insert', { method: 'POST' }), 1);
  assert.equal(await count('https://x/sso/login', { method: 'POST' }), 1);
  assert.equal(await count('https://x/UI_TAT_028', {}, 'AbortError'), 1);
});

test('a rejected password is sent once', async () => {
  let posts = 0;
  const site = createBlueprint('https://site.test', async (url, { method }) => {
    if (url === 'https://site.test/UI_TAT_028') return { status: 302, headers: new Headers({ location: 'https://sso.test/login' }), text: async () => '' };
    if (method === 'POST') posts++;
    return { status: 200, headers: new Headers(), text: async () => '<form action="/login"><input name="username"><input name="password"></form>' };
  });
  await assert.rejects(site.login({ username: 'a', password: 'b' }), kind('password'));
  assert.equal(posts, 1);
});

test('automatic punch follows the desktop rules', () => {
  const attendance = { today: '12/23/2026', days: [day('12/23/2026')], leaves: [] };
  const at = (time, more = {}) => autoDecision({ attendance, holidays: {}, date: '2026-12-23', time, ...more });
  assert.deepEqual(at('05:59'), { skip: 'outside' });
  assert.deepEqual(at('08:00'), { punch: 'in' });
  assert.deepEqual(at('17:30'), { skip: 'outside' });
  assert.deepEqual(at('17:31'), { skip: 'noIn' });
  assert.deepEqual(at('08:00', { holidays: { '2026-12-23': {} } }), { skip: 'holiday' });
  attendance.days[0].atndTms = '0800';
  assert.deepEqual(at('08:01'), { skip: 'alreadyIn' });
  assert.deepEqual(at('18:00'), { punch: 'out' });
  attendance.leaves = [{ lveDt: '12/23/2026', lveTpNm: 'Annual', hafDyCd: 'AF' }];
  assert.equal(at('18:00').skip, 'halfDay');
});

test('reminders skip weekends, holidays, leave and what is done', () => {
  const attendance = { today: '12/23/2026', days: [day('12/23/2026', { atndTms: '0800' })], leaves: [{ lveDt: '12/24/2026', lveTpNm: 'Annual' }], months: { 202701: { days: [day('01/01/2027', { dyTpCd: 'H', dyTpNm: 'New Year' })], leaves: [] } } };
  const holidays = holidaysFrom(attendance, {});
  const list = reminders({ attendance, holidays, now: Date.parse('2026-12-23T07:00:00+07:00') });
  assert.deepEqual(list.slice(0, 3).map(({ date, direction }) => `${date} ${direction}`), ['2026-12-23 out', '2026-12-25 in', '2026-12-25 out']);
  assert.ok(!list.some(({ date }) => ['2026-12-26', '2026-12-27', '2027-01-01'].includes(date)));
  assert.equal(new Date(list[0].at).toISOString(), '2026-12-23T10:33:00.000Z');
  assert.deepEqual(todayPlan({ attendance, holidays, isOn: true, date: '2026-12-23', time: '18:00' }).punchOut, ['running', 'Chờ tự chấm']);
});

test('the newest 2FA key wins, and only where it was asked for', () => {
  const values = { VPN_TOTP_SECRET: 'AAAA', BLUEPRINT_TOTP_SECRET: 'BBBB' };
  const one = [{ secret: 'CCCC', title: 'Không tên' }];
  assert.deepEqual(placeOtps({ values, items: one, wanted: 'VPN_TOTP_SECRET' }), { values: { ...values, VPN_TOTP_SECRET: 'CCCC' }, lists: { VPN_TOTP_SECRET: [] } });
  // Nobody said what it is for: the user chooses.
  assert.deepEqual(placeOtps({ values, items: one }), { values, lists: { VPN_TOTP_SECRET: one, BLUEPRINT_TOTP_SECRET: one } });
  const both = [{ secret: 'DDDD', title: 'OpenVPN – me' }, { secret: 'EEEE', title: 'Blueprint – me' }];
  assert.deepEqual(placeOtps({ values, items: both }).values, { VPN_TOTP_SECRET: 'DDDD', BLUEPRINT_TOTP_SECRET: 'EEEE' });
  assert.deepEqual(placeOtps({ values, items: both, wanted: 'BLUEPRINT_TOTP_SECRET' }).values, { VPN_TOTP_SECRET: 'AAAA', BLUEPRINT_TOTP_SECRET: 'EEEE' });
  assert.deepEqual(placeOtps({ values, items: [] }), { values, lists: {} });
});

test('every missing setting has a page to be filled in', () => {
  const groups = Object.fromEntries(checkAll(DEFAULTS, false).map(({ key }) => [key, groupOf(key)]));
  assert.deepEqual([groups.profile, groups.VPN_USERNAME, groups.BLUEPRINT_TOTP_SECRET], ['VPN', 'VPN', 'Blueprint']);
});

test('the user can move the times, but not out of the punch hours', () => {
  assert.deepEqual(punchTimes({}), { in: '08:12', out: '17:33' });
  assert.deepEqual(punchTimes({ autoTimes: { in: '08:22', out: '17:30' } }), { in: '08:22', out: '17:33' });
  assert.deepEqual([movedTime('in', '08:12', -15), movedTime('in', '06:03', -15), movedTime('out', '17:33', -15), movedTime('out', '21:59', 15)], ['07:57', '06:00', '17:31', '22:00']);
  assert.deepEqual(['08:12', '17:33', '08:15', '08:29', '17:31'].map(isDesktopTime), [false, false, true, true, true]);
  const attendance = { today: '12/23/2026', days: [day('12/23/2026')], leaves: [] };
  const list = reminders({ attendance, holidays: {}, times: { in: '08:22', out: '18:01' }, now: Date.parse('2026-12-23T08:15:00+07:00') });
  assert.deepEqual(list.slice(0, 2).map(({ at }) => new Date(at).toISOString()), ['2026-12-23T01:22:00.000Z', '2026-12-23T11:01:00.000Z']);
});

test('the notification bar plans its states ahead', () => {
  const attendance = { today: '12/23/2026', days: [day('12/23/2026', { atndTms: '0800' })], leaves: [] };
  const now = Date.parse('2026-12-23T09:00:00+07:00');
  const states = statusStates({ attendance, holidays: {}, now });
  const at = (time) => states.findLast((state) => state.at <= Date.parse(time)).text;
  assert.equal(at('2026-12-23T09:00:00+07:00'), 'Vào 08:00');
  assert.equal(at('2026-12-23T17:34:00+07:00'), 'Chấm ra');
  assert.equal(at('2026-12-24T07:00:00+07:00'), 'clt');
  assert.equal(at('2026-12-24T08:13:00+07:00'), 'Chấm vào');
  assert.equal(at('2026-12-26T12:00:00+07:00'), 'clt');
  assert.deepEqual([states[0].punch, states.find(({ text }) => text === 'Chấm vào').punch, states.find(({ text }) => text === 'clt').punch], ['out', 'in', '']);
  assert.equal(statusStates({ attendance: { ...attendance, days: [day('12/23/2026', { atndTms: '0800', lveTms: '1735' })] }, holidays: {}, now })[0].punch, '');
  assert.equal(statusStates({ attendance, holidays: {}, busy: 'Đang bật VPN', now })[0].detail, 'Đang bật VPN…');
  assert.ok(statusStates({ attendance: null, holidays: {}, now }).length > 1);
  // The countdown to the next punch, only with automatic punching.
  const time = (text) => Date.parse(text);
  const auto = statusStates({ attendance, holidays: {}, isAuto: true, now });
  assert.ok(auto[0].canSkip);
  assert.equal(statusStates({ attendance, holidays: {}, now })[0].canSkip, false);
  assert.equal(auto[0].until, time('2026-12-23T17:33:00+07:00'));
  assert.equal(auto.find(({ at }) => at === time('2026-12-24T00:00:00+07:00')).until, time('2026-12-24T08:12:00+07:00'));
  assert.equal(auto.find(({ at }) => at === time('2026-12-26T00:00:00+07:00')).until, 0);
  assert.ok(states.every(({ until }) => until === 0));
});

test('the setup list names what is off, and asks for autostart only where it exists', () => {
  const all = { hasVpnApp: true, isVpnLinked: true, hasNotifications: true, isBatteryFree: true, autoStart: 'none' };
  assert.ok(setupItems(all).every(({ state }) => state === 'ok'));
  assert.ok(!setupItems(all).some(({ key }) => key === 'autoStart'));
  assert.deepEqual(setupItems({ ...all, autoStart: 'blocked', isBatteryFree: false }).filter(({ state }) => state === 'missing').map(({ key }) => key), ['autoStart', 'battery']);
});

test('the VPN profile carries the credentials once', () => {
  const profile = 'client\r\nauth-user-pass \r\nauth-retry interact\nremote 10.0.0.1 1194\n<ca>\nauth-user-pass in a block stays\n</ca>\n<auth-user-pass>\nold\nold\n</auth-user-pass>\nverb 3\n';
  assert.equal(withCredentials(profile, 'me', 'p#w123456'), 'client\nremote 10.0.0.1 1194\n<ca>\nauth-user-pass in a block stays\n</ca>\nverb 3\n\nauth-retry none\n<auth-user-pass>\nme\np#w123456\n</auth-user-pass>\n');
});

test('VPN status: the state of the previous connection does not count', () => {
  const read = (...levels) => levels.map(vpnWatcher());
  assert.deepEqual(read('LEVEL_AUTH_FAILED', 'LEVEL_NOTCONNECTED', 'LEVEL_START', 'LEVEL_CONNECTING_SERVER_REPLIED', 'LEVEL_CONNECTED'), [null, null, null, null, 'connected']);
  assert.equal(read('LEVEL_START', 'LEVEL_AUTH_FAILED')[1], 'rejected');
  assert.equal(read('LEVEL_START', 'LEVEL_NOTCONNECTED')[1], 'stopped');
});

test('attendance without days or today is dropped, the rest is kept', () => {
  assert.deepEqual(usableData({ attendance: { months: {} }, isAutoOn: true }), { isAutoOn: true });
  const attendance = { today: '12/23/2026', days: [], leaves: [] };
  assert.deepEqual(usableData({ attendance }), { attendance });
  assert.deepEqual(usableData({}), {});
});
