// Browser preview with invented data, to look at the screens on a computer. Nothing is sent anywhere.
// Add ?setup to the address to see the first start, &partial for a half filled form, &theme=dark&accent=green for the look.
import { DEFAULTS } from './settings.mjs';
import { localNow, siteDate } from './blueprint.mjs';

const isSetup = globalThis.location?.search.includes('setup');
const isPartial = globalThis.location?.search.includes('partial');
const look = Object.fromEntries(new URLSearchParams(globalThis.location?.search));
const { date } = localNow();
const times = { atndTms: '0812', lveTms: '1735' };

function month(offset) {
  const first = new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1 + offset, 1));
  const days = [];
  for (let at = new Date(first); at.getUTCMonth() === first.getUTCMonth(); at.setUTCDate(at.getUTCDate() + 1)) {
    const iso = at.toISOString().slice(0, 10);
    const isWeekend = at.getUTCDay() % 6 === 0;
    const number = at.getUTCDate();
    days.push({
      wrkDt: siteDate(iso), dyTpCd: isWeekend ? 'W' : 'B', dyTpNm: isWeekend ? 'Weekend' : 'Business Day', wrkShft: isWeekend ? null : '08:30 - 17:30',
      ...(isWeekend || iso > date ? { atndTms: null, lveTms: null } : iso === date ? { atndTms: '0805', lveTms: null }
        : number === 8 ? { atndTms: '0847', lveTms: '1740' } : number === 10 ? { atndTms: '0810', lveTms: null } : times),
    });
  }
  return { days, leaves: offset ? [] : [{ lveDt: days[15].wrkDt, lveTpNm: 'Annual Leave', stsNm: 'Approved' }] };
}
const answer = (body) => ({ status: 200, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify(body) });

export const load = async () => ({
  values: isSetup ? { ...DEFAULTS, ...(isPartial && { BLUEPRINT_USERNAME: 'demo.user', BLUEPRINT_TOTP_SECRET: '1890' }) } : { ...DEFAULTS, BLUEPRINT_USERNAME: 'demo.user', BLUEPRINT_PASSWORD: 'demo', BLUEPRINT_TOTP_SECRET: 'GEZDGNBV', VPN_USERNAME: 'demo.user', VPN_PASSWORD: 'demo', VPN_TOTP_SECRET: 'GEZDGNBV' },
  profileName: isSetup ? null : 'company.ovpn', data: { look: { theme: look.theme, accent: look.accent } },
});
export async function send(url, options) {
  if (url.endsWith('checkPunchWebAllowed')) return answer({ allowed: true });
  if (url.endsWith('insert')) return answer(1);
  if (!options.body) return { status: 404, headers: new Headers(), text: async () => '' };
  const { wrkDt } = JSON.parse(options.body);
  const offset = (Number(wrkDt.slice(0, 4)) - Number(date.slice(0, 4))) * 12 + Number(wrkDt.slice(4, 6)) - Number(date.slice(5, 7));
  const { days, leaves } = month(offset);
  return answer({ data: { listDailyAttendance: days, listLeaveRequest: leaves } });
}
export const saveSettings = async () => {};
export const saveData = async () => {};
export const eraseAll = async () => {};
export const writeCopy = async () => 'Documents/App/clt-daily/demo.user';
export const deleteCopy = async () => {};
export const openCopy = async () => {};
export const pickFiles = async () => look.otp !== undefined ? [{ name: 'qr.png', text: 'otpauth://totp/Bank:me?secret=GEZDGNBVGY3TQOJQ&issuer=Bank\notpauth://totp/Blueprint:demo?secret=GEZDGNBV&issuer=Blueprint\notpauth://totp/OpenVPN:demo?secret=GEZDGNBVGY3TQOJQ2222&issuer=OpenVPN' }] : [{ name: 'company.ovpn', text: 'client\nremote 10.0.0.1 1194\n' }];
export const scanQr = async () => 'otpauth://totp/me?secret=GEZDGNBVGY3TQOJQ';
export const saveTemplate = async () => 'content://demo';
export const openTemplate = async () => {};
export const onFileOpened = () => () => {};
export const clearCookies = async () => {};
export const isVpnOn = async () => true;
export const onNetworkChange = () => () => {};
export const copySecret = async () => {};
export const canStartVpn = () => !globalThis.location?.search.includes('novpnapp');
export const installVpnApp = () => {};
export const prepareVpn = async () => {};
export const startVpn = async () => 'connected';
export const stopVpn = async () => {};
export const showStatus = async () => {};
export const closeApp = async () => {};
export const quitApp = async () => {};
export const hideStatus = async () => {};
export const autoStart = () => 'blocked';
export const openAutoStart = async () => {};
export const hasNotifications = () => true;
export const askNotifications = async () => {};
export const isBatteryFree = () => false;
export const askBattery = async () => {};
export const openVpnApp = () => {};
export const openProfile = async () => {};
export const allowReminders = async () => true;
export const planReminders = async () => {};
export const planPunches = async () => {};
export const notify = async () => {};
export const WebView = () => null;
