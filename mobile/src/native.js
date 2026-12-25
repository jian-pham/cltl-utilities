// Everything that touches the phone: files, network, clipboard, other apps and notifications.
import { requireOptionalNativeModule } from 'expo';
import * as Clipboard from 'expo-clipboard';
import { fetch as expoFetch } from 'expo/fetch';
import { Directory, File, Paths } from 'expo-file-system';
import * as IntentLauncher from 'expo-intent-launcher';
import * as Network from 'expo-network';
import * as Notifications from 'expo-notifications';
import { Linking, Networking } from 'react-native';
import { COPY_ROOT, copyFolder, DEFAULTS, parseEnv, TEMPLATE_NAME, writeEnv, writeTemplate } from './settings.mjs';
import { vpnWatcher, withCredentials } from './vpn.mjs';

export { WebView } from 'react-native-webview';

const OPENVPN = 'net.openvpn.openvpn';
const OPENVPN_FOR_ANDROID = 'de.blinkt.openvpn';
// modules/clv-vpn
const Vpn = requireOptionalNativeModule('ClvVpn');
const VPN_TIMEOUT_MS = 20_000;
const GRANT_READ = 1;
const CHANNEL = 'reminders';

// ---- The app's own folder: .env, vpn/<profile>.ovpn and data.json. Android keeps other apps out of it. ----

const FOLDER = new Directory(Paths.document, 'clt-daily');
const VPN_FOLDER = new Directory(FOLDER, 'vpn');
const ENV_FILE = new File(FOLDER, '.env');
const DATA_FILE = new File(FOLDER, 'data.json');

const findProfile = () => (VPN_FOLDER.exists ? VPN_FOLDER.list().find((entry) => entry instanceof File) : undefined);

/** Everything saved: { values, profileName, data }. */
export async function load() {
  const values = { ...DEFAULTS, ...(ENV_FILE.exists ? parseEnv(await ENV_FILE.text()) : {}) };
  let data = {};
  try {
    if (DATA_FILE.exists) data = JSON.parse(await DATA_FILE.text());
  } catch { /* an unreadable file: start again */ }
  return { values, profileName: findProfile()?.name ?? null, data };
}

/** `profile` is null to keep the saved VPN file. */
export async function saveSettings(values, profile) {
  VPN_FOLDER.create({ intermediates: true, idempotent: true });
  if (profile) {
    for (const old of VPN_FOLDER.list()) old.delete();
    await new File(VPN_FOLDER, profile.name).write(profile.text);
  }
  await ENV_FILE.write(writeEnv(values, findProfile().name));
}

/** A copy in Documents for the user to look at. The app itself only reads its own folder. Resolves to the path. */
export async function writeCopy(values) {
  const profile = findProfile();
  const folder = copyFolder(values);
  // Not ".env": file managers hide names that start with a dot.
  await Vpn.writeDocuments(folder, { 'clt-daily.env': writeEnv(values, profile.name), [profile.name]: await profile.text() });
  return `Documents/${folder}`;
}
export const deleteCopy = async () => { await Vpn?.deleteDocuments(COPY_ROOT); };
export const openCopy = (path) => IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
  data: `content://com.android.externalstorage.documents/document/${encodeURIComponent(`primary:${path}`)}`, type: 'vnd.android.document/directory', flags: GRANT_READ,
});

let saving = Promise.resolve();
/** Writes wait for each other, so that an older one never lands last. */
export function saveData(data) {
  const write = async () => {
    FOLDER.create({ intermediates: true, idempotent: true });
    await DATA_FILE.write(JSON.stringify(data));
  };
  saving = saving.then(write, write);
  return saving;
}

export async function eraseAll() {
  await saving.catch(() => {});
  if (FOLDER.exists) FOLDER.delete();
  await deleteCopy();
  await Notifications.cancelAllScheduledNotificationsAsync();
  await planPunches([]);
  await clearCookies();
}

// ---- Files chosen by the user ----

const readFile = async (uri, name, type) => {
  const isPicture = type?.startsWith('image/') || /\.(png|jpe?g|webp|heic)$/i.test(name ?? '');
  return { name, text: isPicture ? (await Vpn.readQr(uri)).join('\n') : await new File(uri).text() };
};

/** Open Android's file picker. Any type: Android does not know .env and .ovpn. Files are read in place, no copy is made. */
export async function pickFiles() {
  const files = await Vpn.pickFiles();
  return Promise.all(files.map(({ uri, name, mimeType }) => readFile(uri, name, mimeType)));
}

/** Scan with the camera. Resolves to the text, or null when the user went back. */
export const scanQr = () => Vpn.scanQr('Đưa mã QR 2FA vào khung');

/** A form to fill in with any text editor, in Download. Resolves to its address. */
export const saveTemplate = () => Vpn.writeDownload(TEMPLATE_NAME, writeTemplate());
export const openTemplate = (address, isSent) => Vpn.openText(address, isSent);

/** Files opened with this app from Zalo, Drive or a file manager. */
export function onFileOpened(callback) {
  const open = async (uri) => {
    if (uri?.startsWith('content://')) callback(await readFile(uri, decodeURIComponent(uri).split('/').at(-1)).catch(() => null));
  };
  Linking.getInitialURL().then(open);
  const subscription = Linking.addEventListener('url', ({ url }) => open(url));
  return () => subscription.remove();
}

// ---- Network ----

/** Settle with `work`, or fail as soon as `signal` is aborted or the time is over, whatever `work` does. */
function within(work, timeout, signal, onGiveUp) {
  return new Promise((resolve, reject) => {
    let timer;
    const stop = () => giveUp('AbortError');
    const clear = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
    };
    function giveUp(name) {
      clear();
      onGiveUp?.();
      reject(Object.assign(new Error(name), { name }));
    }
    timer = setTimeout(() => giveUp('TimeoutError'), timeout);
    signal?.addEventListener('abort', stop);
    work.finally(clear).then(resolve, reject);
  });
}

/** One request, no redirect following. Cookies are kept by Android and shared with the web view. */
export async function send(url, { signal, timeout = 8_000, ...options }) {
  if (signal?.aborted) throw Object.assign(new Error('AbortError'), { name: 'AbortError' });
  const controller = new AbortController();
  const work = async () => {
    const response = await expoFetch(url, {
      ...options, headers: { Accept: 'application/json, text/plain, */*', ...options.headers },
      credentials: 'include', redirect: 'manual', signal: controller.signal,
    });
    const text = await response.text();
    return { status: response.status, headers: response.headers, text: async () => text };
  };
  return within(work(), timeout, signal, () => controller.abort());
}

export const clearCookies = () => new Promise((done) => { Networking.clearCookies(done); });
export const isVpnOn = async () => Boolean(Vpn?.isVpnOn());
export const onNetworkChange = (callback) => {
  const subscription = Network.addNetworkStateListener(callback);
  return () => subscription.remove();
};

// ---- OpenVPN for Android: the app turns the VPN on by itself ----

// The web address opens CH Play too, and still works on phones without it.
export const canStartVpn = () => Boolean(Vpn?.isInstalled());
export const installVpnApp = () => Linking.openURL(`https://play.google.com/store/apps/details?id=${OPENVPN_FOR_ANDROID}`);
/** Ask for the permissions. Shows nothing once they are given. */
export const prepareVpn = (signal) => within(Vpn.prepare(), 120_000, signal);

/** Turn the VPN on. Resolves to 'connected', 'rejected' or 'stopped'. */
export async function startVpn(username, password, signal) {
  const config = withCredentials(await findProfile().text(), username, password);
  const watch = vpnWatcher();
  let subscription;
  const outcome = new Promise((resolve) => {
    subscription = Vpn.addListener('onStatus', ({ level }) => {
      const result = watch(level);
      if (result) resolve(result);
    });
  });
  try {
    // Giving up also stops the attempt: its one-time code is soon worthless.
    return await within(Vpn.start(config).then(() => outcome), VPN_TIMEOUT_MS, signal, () => stopVpn().catch(() => {}));
  } finally {
    subscription.remove();
  }
}
export const stopVpn = async () => { await Vpn?.stop(); };

// ---- The status in the notification bar ----

export const showStatus = (states) => Vpn.showStatus(JSON.stringify(states));
/** Xiaomi only: 'blocked' means that swiping the app away also ends the status. */
export const autoStart = () => Vpn?.autoStart() ?? 'none';
export const openAutoStart = () => Vpn.openAutoStart();
export const hasNotifications = () => Boolean(Vpn?.hasNotifications());
/** Android's own question the first time, its settings page once that was refused. */
export async function askNotifications() {
  if (!await allowReminders()) await Vpn.openNotifications();
}
export const isBatteryFree = () => Boolean(Vpn?.isBatteryFree());
export const askBattery = () => Vpn.askBattery();
export const closeApp = async () => { await Vpn?.closeApp(); };
/** Ends the whole process, once everything is saved. */
export async function quitApp() {
  await saving.catch(() => {});
  await Vpn?.quitApp();
}
export const hideStatus = async () => { await Vpn?.hideStatus(); };

// ---- OpenVPN Connect: the user pastes the password ----

export async function copySecret(text) {
  await Clipboard.setStringAsync(text, { isSensitive: true });
  setTimeout(() => Clipboard.setStringAsync('').catch(() => {}), 60_000);
}

export function openVpnApp() {
  try {
    IntentLauncher.openApplication(OPENVPN);
  } catch {
    Linking.openURL(`market://details?id=${OPENVPN}`).catch(() => {});
    throw new Error('Máy chưa cài OpenVPN Connect.');
  }
}

/** Hand the saved VPN file to OpenVPN Connect, so that nobody has to look for it. */
export async function openProfile() {
  try {
    await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
      data: findProfile().contentUri, type: 'application/x-openvpn-profile', flags: GRANT_READ,
    });
  } catch {
    throw new Error('Không mở được file VPN. Kiểm tra đã cài OpenVPN Connect chưa.');
  }
}

// ---- Reminders ----

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

export async function allowReminders() {
  await Notifications.setNotificationChannelAsync(CHANNEL, { name: 'Nhắc chấm công', importance: Notifications.AndroidImportance.HIGH });
  return (await Notifications.requestPermissionsAsync()).granted;
}

/** When the app punches by itself, without being opened. Replaces the earlier times. */
export const planPunches = async (times) => { await Vpn?.planPunches(times); };
/** Tell the user something now. */
export const notify = (title, body) => Notifications.scheduleNotificationAsync({ content: { title, body }, trigger: { channelId: CHANNEL } });

/** Replace all planned reminders. */
export async function planReminders(list) {
  await Notifications.cancelAllScheduledNotificationsAsync();
  for (const { at, direction } of list) {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: direction === 'in' ? 'Chưa thấy chấm vào' : 'Chưa thấy chấm ra',
        body: 'App chưa tự chấm được. Bấm để mở app và chấm.',
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: CHANNEL },
    });
  }
}
