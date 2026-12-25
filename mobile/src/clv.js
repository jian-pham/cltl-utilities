// The state of the app and everything a button can start. One job runs at a time.
// Without React, because the buttons in the notification bar also work while no screen is open.
import { AppState } from 'react-native';
import { FEED, parseFeed } from '../../lib/holiday-rules.mjs';
import { isoDate, lastShownDay } from '../../lib/attendance-view.mjs';
import { OUTCOMES, windowAt } from '../../lib/punch-rules.mjs';
import { BlueprintError, createBlueprint, explain, isPermanent, localNow, retryReads } from './blueprint.mjs';
import * as native from './native';
import { mergeOtps, placeOtps, secretOf } from './otp-import.mjs';
import { autoDecision, duePunch, holidaysFrom, punchTimes, reminders, statusStates, usableData } from './plan.mjs';
import { copyFolder, DEFAULTS, FIELDS, findMistake, groupOf, recognise } from './settings.mjs';
import { secondsToWait, STEP, totp } from './totp.mjs';

// Coming back to the app within this time does not read everything again, unless a punch is due.
const FRESH_MS = 120_000;
const REQUEST_MS = 8_000;
// Long: giving up on a punch that is already sent leaves it unclear whether it was recorded.
const PUNCH_MS = 20_000;
const REACH_MS = 5_000;
// Without a VPN, Blueprint answers at once (in the office) or not at all.
const REACH_WITHOUT_VPN_MS = 2_500;
// After a failed automatic punch.
const RETRY_MS = 180_000;
const AUTO_TRIES = 4;
// Quitting does not wait longer than this for the VPN.
const QUIT_MS = 15_000;
// A back gesture right after another screen closed was meant for that screen.
const BACK_MS = 1_000;
// Planning waits until the user is done moving a time.
const PLAN_MS = 500;
// The reminder for when the app could not punch by itself, not even with the retries.
const LATE_MS = 15 * 60_000;
const IDLE_STAGES = { vpn: 'idle', login: 'idle', read: 'idle' };

const stopped = () => Object.assign(new Error('AbortError'), { name: 'AbortError' });
const isStopped = (error) => error?.name === 'AbortError';
/** An error that carries its own text for the user. */
const problem = (text) => Object.assign(new Error(text), { isMessage: true });
const sleep = (ms, signal) => new Promise((done, fail) => {
  const timer = setTimeout(done, ms);
  signal?.addEventListener('abort', () => { clearTimeout(timer); fail(stopped()); });
});

function createClv() {
  let state = {
    isLoaded: false, values: DEFAULTS, profileName: null, data: {}, busy: null, message: null, stages: IDLE_STAGES,
    // isLocked: the running job must not be interrupted.
    isLocked: false, isVpnOn: false, draft: { values: DEFAULTS, profile: null },
    // The popup for the account: whether it is open, and what the files chosen last were.
    isImportOpen: false, imported: null, template: null, now: localNow(),
    // Ended by the user: no status until the app is opened again.
    isEnded: false,
  };
  const listeners = new Set();
  // For work that is already running.
  const live = { values: state.values, data: state.data, draft: state.draft, isReady: false, isVpnOn: false, isQuitting: false, backFrom: 0, triedAt: 0, job: null, quiet: null, hadVpnApp: null };
  let shownStatus = null;

  function set(update) {
    state = { ...state, ...update };
    syncStatus();
    for (const listener of listeners) listener();
  }
  const setValues = (values) => set({ values });
  const setProfileName = (profileName) => set({ profileName });
  const setData = (data) => set({ data });
  const setBusy = (busy) => set({ busy });
  const setMessage = (message) => set({ message });
  const setStages = (stages) => set({ stages });
  const setLocked = (isLocked) => set({ isLocked });
  const setVpnOn = (isVpnOn) => set({ isVpnOn });
  const setDraft = (draft) => set({ draft });
  const setImportOpen = (isImportOpen) => set({ isImportOpen });
  const setImported = (imported) => set({ imported });
  const setNow = (now) => set({ now });

  /** Days without automatic punches: holidays, and the day that the user skips. */
  const daysOff = ({ attendance, publicHolidays, skippedDay }) => ({ ...holidaysFrom(attendance, publicHolidays?.days), ...(skippedDay && { [skippedDay]: 'Bỏ qua' }) });

  /** Keep the notification bar up to date. */
  function syncStatus() {
    // The user just swiped the status away: do not show it again.
    if (!state.isLoaded || live.isQuitting) return;
    const { data, busy, message, now } = state;
    const isAuto = Boolean(data.isAutoOn) && !data.isBlocked;
    const isOn = live.isReady && isStatusOn(data) && !state.isEnded;
    const key = [isOn, isAuto, data.attendance, data.publicHolidays, data.skippedDay, data.autoTimes, busy, message, now.date];
    if (shownStatus && key.every((value, index) => value === shownStatus[index])) return;
    shownStatus = key;
    if (!isOn) { native.hideStatus().catch(() => {}); return; }
    native.showStatus(statusStates({
      attendance: attendanceToday(state), saved: data.attendance, holidays: daysOff(data), times: punchTimes(data),
      isAuto, busy, failure: message?.tone === 'bad' ? message.text : null,
    })).catch(() => {});
  }

  const change = (update) => {
    live.data = { ...live.data, ...update };
    setData(live.data);
    native.saveData(live.data).catch(() => {});
  };

  const log = (tone, text) => {
    const { date, time } = localNow();
    const old = live.data.log;
    change({ log: { date, lines: [{ time, tone, text }, ...(old?.date === date ? old.lines : [])].slice(0, 200) } });
  };

  const editDraft = (update) => {
    live.draft = { ...live.draft, ...update };
    setDraft(live.draft);
  };

  const setStage = (name, value) => setStages({ ...state.stages, [name]: value });
  const checkVpn = async () => {
    live.isVpnOn = await native.isVpnOn().catch(() => false);
    setVpnOn(live.isVpnOn);
    return live.isVpnOn;
  };

  /** Interrupt the running job. False when it must finish, such as a punch being sent. */
  const stop = async () => {
    const { job } = live;
    if (!job) return true;
    if (!job.canStop) return false;
    job.controller.abort();
    await job.done;
    return true;
  };

  /** Work behind the scenes: shows nothing, blocks nothing, and ends as soon as a job starts. */
  const runQuietly = async (work) => {
    if (live.job || live.quiet) return;
    const controller = new AbortController();
    const done = work(controller.signal).catch(() => {});
    live.quiet = { controller, done };
    await done;
    live.quiet = null;
  };

  /**
   * Run one job. Its result or error is shown and logged. A new job replaces a running one that can be stopped,
   * so a slow connection never blocks the buttons. `work` gets { signal, lock }: after lock() it is not interrupted.
   */
  const run = async (label, work, { canStop = false } = {}) => {
    if (!await stop() || live.job) return;
    const controller = new AbortController();
    let finish;
    const job = { controller, canStop, done: new Promise((resolve) => { finish = resolve; }) };
    live.job = job;
    setBusy(label);
    setLocked(!canStop);
    setMessage(null);
    try {
      // One request at a time: a punch relies on no other connection being open.
      live.quiet?.controller.abort();
      await live.quiet?.done;
      const done = await work({
        signal: controller.signal,
        lock() {
          if (controller.signal.aborted) throw stopped();
          job.canStop = false;
          setLocked(true);
        },
      });
      if (done) {
        setMessage({ tone: 'ok', text: done });
        log('ok', done);
      }
    } catch (error) {
      if (!isStopped(error)) {
        // Network failures are not BlueprintErrors.
        const text = error.isMessage ? error.message : explain(error);
        setMessage({ tone: 'bad', text });
        // The log also keeps the technical cause, which the message leaves out.
        const cause = error.isMessage || error instanceof BlueprintError ? '' : ` [${String(error?.message ?? error).slice(0, 120)}]`;
        log('bad', `${label}: ${text}${cause}`);
      }
    } finally {
      setStages(Object.fromEntries(Object.entries(state.stages).map(([name, state]) => [name, state !== 'running' ? state : controller.signal.aborted ? 'idle' : 'bad'])));
      live.job = null;
      setBusy(null);
      setLocked(false);
      finish();
      checkVpn();
    }
  };

  /** Wait for a code that is safely valid and was not sent before. */
  const freshCode = async (secret, key, minSecondsLeft, signal) => {
    const used = live.data.usedSteps ?? {};
    const wait = secondsToWait(Date.now(), used[key], minSecondsLeft);
    if (wait > 1) setBusy(`Đợi mã 2FA mới (${Math.ceil(wait)} giây)`);
    await sleep(wait * 1000, signal);
    change({ usedSteps: { ...used, [key]: Math.floor(Date.now() / 1000 / STEP) } });
    return totp(secret);
  };

  const site = (signal, settings = live.values) => createBlueprint(settings.BLUEPRINT_BASE_URL, retryReads((url, options) => (
    native.send(url, { ...options, signal, timeout: url.endsWith('/insert') ? PUNCH_MS : REQUEST_MS }))));
  const signIn = (settings, signal) => site(signal, settings).login({
    username: settings.BLUEPRINT_USERNAME, password: settings.BLUEPRINT_PASSWORD,
    nextOtp: async () => {
      const code = await freshCode(settings.BLUEPRINT_TOTP_SECRET, 'blueprint', 5, signal);
      setBusy('Đang đăng nhập Blueprint');
      return code;
    },
  });

  /** Whether Blueprint answers at all. */
  const canReach = async (timeout, signal) => {
    try {
      await native.send(live.values.BLUEPRINT_BASE_URL, { signal, timeout });
      return true;
    } catch (error) {
      if (isStopped(error)) throw error;
      return false;
    }
  };

  const vpnPassword = async (key, minSecondsLeft, signal) => {
    const { VPN_PASSWORD_MODE: mode, VPN_PASSWORD: password, VPN_TOTP_SECRET: secret } = live.values;
    if (mode === 'password') return password;
    const code = await freshCode(secret, key, minSecondsLeft, signal);
    return mode === 'otp' ? code : password + code;
  };

  /** Get the permissions to control the VPN. Android shows nothing when they are already given. */
  const askVpn = async (signal) => {
    setBusy('Đang xin quyền bật VPN');
    try {
      await native.prepareVpn(signal);
    } catch (error) {
      if (isStopped(error)) throw error;
      throw problem(error?.code === 'NO_SERVICE'
        ? 'Điện thoại chặn app này gọi OpenVPN for Android. Mở OpenVPN for Android một lần rồi bấm Kết nối lại.'
        : 'OpenVPN for Android chưa cho phép app này bật VPN. Bấm Kết nối lại rồi chọn đồng ý.');
    }
    if (!live.data.isVpnLinked) change({ isVpnLinked: true });
  };
  const linkVpn = () => run('Đang xin quyền bật VPN', async ({ signal }) => {
    await askVpn(signal);
    return 'App đã được phép bật VPN';
  }, { canStop: true });

  const startVpn = async (signal) => {
    await askVpn(signal);
    const password = await vpnPassword('vpn', 8, signal);
    setBusy('Đang bật VPN');
    let outcome;
    try {
      outcome = await native.startVpn(live.values.VPN_USERNAME, password, signal);
    } catch (error) {
      if (isStopped(error)) throw error;
      throw problem('Bật VPN quá lâu không xong. Có wifi chặn VPN, thử đổi sang 4G.');
    }
    // After a rejected login the VPN no longer starts by itself: repeated failures can lock the account.
    if (outcome === 'rejected') {
      change({ isVpnBlocked: true });
      throw problem('VPN từ chối đăng nhập. Mỗi tài khoản chỉ được 2 máy cùng lúc: tắt VPN ở một máy rồi thử lại. Nếu vẫn lỗi thì sai user, mật khẩu hoặc khóa 2FA.');
    }
    if (outcome !== 'connected') throw problem('VPN bị ngắt khi đang kết nối. Thử lại, hoặc đổi sang 4G.');
    change({ isVpnBlocked: false });
    log('ok', 'Đã bật VPN');
  };

  /** Stage 1: reach Blueprint, turning the VPN on when that is needed. */
  const connect = async (signal) => {
    setStages({ ...IDLE_STAGES, vpn: 'running' });
    setBusy('Đang kiểm tra VPN');
    const isOn = await checkVpn();
    if (!await canReach(isOn ? REACH_MS : REACH_WITHOUT_VPN_MS, signal)) {
      if (isOn) throw problem('VPN đang bật nhưng không vào được Blueprint. Tắt VPN bật lại, hoặc đổi mạng.');
      if (!native.canStartVpn()) throw problem('Chưa bật VPN. Cài OpenVPN for Android để app tự bật.');
      await startVpn(signal);
      await checkVpn();
      // The routes can come up a moment after the VPN says that it is connected.
      if (!await canReach(REACH_MS, signal) && !await canReach(REACH_MS, signal)) throw problem('Đã bật VPN nhưng Blueprint không trả lời.');
    }
    setStage('vpn', 'ok');
  };

  /** Stages 2 and 3: read this month. Logs in once when the session has expired. */
  const read = async (signal) => {
    setStage('login', 'running');
    setBusy('Đang đọc giờ');
    try {
      let attendance;
      try {
        attendance = await site(signal).readAttendance();
      } catch (error) {
        if (error.kind !== 'session') throw error;
        setBusy('Đang đăng nhập Blueprint');
        await signIn(live.values, signal);
        log('ok', 'Đã đăng nhập Blueprint');
        setStage('login', 'ok');
        setStage('read', 'running');
        setBusy('Đang đọc giờ');
        attendance = await site(signal).readAttendance();
      }
      setStages({ ...state.stages, login: 'ok', read: 'ok' });
      change({ attendance: { ...attendance, months: live.data.attendance?.months }, isBlocked: false });
    } catch (error) {
      // After a rejected login nothing starts by itself any more: repeated failures can lock the account.
      if (isPermanent(error)) change({ isBlocked: true });
      throw error;
    }
  };

  const readHolidays = async (signal) => {
    const { date } = localNow();
    if (live.data.publicHolidays?.readOn === date) return;
    try {
      const response = await native.send(FEED, { signal });
      const days = parseFeed(await response.text());
      if (!Object.keys(days).some((day) => day.startsWith(date.slice(0, 4)))) return;
      const used = Object.entries(days).filter(([day]) => day >= date && day <= lastShownDay(date));
      change({ publicHolidays: { readOn: date, days: Object.fromEntries(used) } });
    } catch { /* keep the previous copy */ }
  };

  /** Plan the automatic punches, each with a reminder that goes away once the punch is there. `retryAt` is one more try. */
  const planPunches = async (retryAt) => {
    const list = live.data.isAutoOn ? reminders({ attendance: live.data.attendance, holidays: daysOff(live.data), times: punchTimes(live.data) }) : [];
    await native.planPunches([...(retryAt ? [retryAt] : []), ...list.map(({ at }) => at)]).catch(() => {});
    await native.planReminders(list.map((item) => ({ ...item, at: item.at + LATE_MS }))).catch(() => {});
  };

  /** Holidays, coming months and reminders. Only for display and planning, so nobody waits for them. */
  const readRest = () => runQuietly(async (signal) => {
    await readHolidays(signal);
    const months = await site(signal).readComingMonths(live.data.attendance?.months).catch(() => null);
    if (signal.aborted) return;
    if (months && live.data.attendance) change({ attendance: { ...live.data.attendance, months } });
    await planPunches();
  });

  const sendPunch = async (direction, { signal, lock }) => {
    lock();
    const name = direction === 'in' ? 'vào' : 'ra';
    setBusy(`Đang chấm ${name}`);
    try {
      await site(signal).punch(direction);
    } catch (error) {
      if (isPermanent(error)) change({ isBlocked: true });
      throw error;
    }
    const text = `Đã chấm ${name} lúc ${localNow().time}`;
    log('ok', text);
    // The punch is recorded: failing to read it back is not a failed punch.
    await read(signal).catch(() => {});
    return text;
  };

  const refresh = async () => {
    let isRead = false;
    await run('Đang kết nối', async ({ signal }) => {
      await connect(signal);
      await read(signal);
      isRead = true;
    }, { canStop: true });
    if (isRead) readRest();
    return isRead;
  };

  const punch = (direction, { onlyIfDue = false } = {}) => run('Đang kết nối', async (job) => {
    await connect(job.signal);
    await read(job.signal);
    if (onlyIfDue && duePunch(live.data.attendance) !== direction) return 'Hôm nay đã chấm rồi, không gửi gì';
    const text = await sendPunch(direction, job);
    await planPunches();
    setMessage({ tone: 'ok', text });
    return undefined;
  }, { canStop: true });

  const decideNow = () => {
    const { attendance } = live.data;
    const { date, time } = localNow();
    if (!attendance || isoDate(attendance.today) !== date) return null;
    return autoDecision({ attendance, holidays: daysOff(live.data), date, time });
  };

  /** After connecting and reading: punch when one is due. Resolves to the outcome. */
  const punchIfDue = async (job) => {
    const check = (outcome) => { change({ lastCheck: { ...localNow(), outcome } }); return outcome; };
    // Holidays decide whether today is a working day.
    await readHolidays(job.signal);
    if (job.signal.aborted) throw stopped();
    const { punch: direction, skip } = decideNow() ?? { skip: 'outside' };
    if (!direction) {
      if (skip === 'halfDay') setMessage({ tone: 'warn', text: OUTCOMES.halfDay[1] });
      return check(skip);
    }
    try {
      live.isPunchSent = true;
      setMessage({ tone: 'ok', text: `${await sendPunch(direction, job)} (tự chấm)` });
      return check('punched');
    } catch (error) {
      if (!isStopped(error)) check(isPermanent(error) ? 'blocked' : 'failed');
      throw error;
    }
  };

  /** The planned time has come, with the app open or not. Tells the user how it ended, and tries again when it could not connect. */
  const autoPunch = async () => {
    const wasOn = await checkVpn();
    const wasEnded = state.isEnded;
    let outcome = null;
    live.isPunchSent = false;
    set({ isEnded: false });
    await run('Đang tự chấm', async (job) => {
      await connect(job.signal);
      await read(job.signal);
      outcome = await punchIfDue(job);
    }, { canStop: true });
    // No new try, no message: the user wants the app gone.
    if (live.isQuitting) return;
    const { date, time } = localNow();
    const tries = live.data.autoTries?.date === date && live.data.autoTries.direction === windowAt(time) ? live.data.autoTries.count + 1 : 1;
    // Never after a punch was sent without an answer: it may have been recorded.
    const canRetry = !outcome && !live.isPunchSent && !live.data.isBlocked && !live.data.isVpnBlocked && windowAt(time) && tries < AUTO_TRIES;
    change({ autoTries: outcome ? undefined : { date, direction: windowAt(time), count: tries } });
    await planPunches(canRetry ? Date.now() + RETRY_MS : null);
    if (outcome === 'punched' || outcome === 'halfDay') await native.notify('Tự chấm', state.message?.text ?? OUTCOMES[outcome][1]).catch(() => {});
    else if (!outcome && !canRetry) await tellFailure();
    // Leave the VPN as it was: an account has room for two devices only.
    if (!wasOn && live.isVpnOn && !live.job && AppState.currentState !== 'active') await disconnect(new AbortController().signal).catch(() => {});
    set({ isEnded: wasEnded && AppState.currentState !== 'active' });
  };
  const tellFailure = () => native.notify('Chưa tự chấm được', `${state.message?.tone === 'bad' ? `${state.message.text}. `.replace('.. ', '. ') : ''}Bấm để mở app xem lại.`).catch(() => {});

  /** No automatic punches today, or do it after all. */
  const setSkipped = async (isSkipped) => {
    change({ skippedDay: isSkipped ? localNow().date : undefined });
    log('ok', isSkipped ? 'Hôm nay không tự chấm' : 'Hôm nay tự chấm lại');
    await planPunches();
  };

  /** The app came to the front. With automatic punching on, this is the moment it punches: the user is here. */
  const onOpened = async () => {
    if (live.backFrom === Infinity) live.backFrom = Date.now() + BACK_MS;
    if (live.isQuitting) return;
    set({ now: localNow(), isEnded: false });
    // Bring back a status that was hidden or killed.
    shownStatus = null;
    syncStatus();
    const isOn = await checkVpn();
    const { isReady, job, quiet, data: saved, triedAt, hadVpnApp } = live;
    live.hadVpnApp = native.canStartVpn();
    // Back from installing the VPN app: go on by itself, which also asks for the permission.
    if (hadVpnApp === false && live.hadVpnApp && isReady && !isOn && !job && !saved.isManual && !saved.isBlocked && !saved.isVpnBlocked) {
      await refresh();
      return;
    }
    if (!isReady || job || quiet || saved.isManual || saved.isBlocked) return;
    const isFresh = Date.now() - (saved.attendance?.readAt ?? 0) < FRESH_MS;
    if (isFresh && !(saved.isAutoOn && decideNow()?.punch)) return;
    // After a failure, coming back to the app does not start all over again.
    if (Date.now() - triedAt < FRESH_MS) return;
    // Without a way in, say nothing and leave the user alone.
    if (!isOn && !(saved.isVpnLinked && !saved.isVpnBlocked && native.canStartVpn())) {
      let isReached = false;
      await runQuietly(async (signal) => { isReached = await canReach(REACH_WITHOUT_VPN_MS, signal); });
      if (!isReached || live.job) return;
    }
    live.triedAt = Date.now();
    await run('Đang kết nối', async (job2) => {
      const { signal } = job2;
      await connect(signal);
      await read(signal);
      live.triedAt = 0;
      if (!live.data.isAutoOn) return;
      await punchIfDue(job2);
    }, { canStop: true });
    if (live.triedAt === 0) await readRest();
  };

  const setAuto = async (isOn) => {
    if (isOn && !await native.allowReminders().catch(() => false)) {
      setMessage({ tone: 'warn', text: 'Chưa cho phép thông báo nên app không báo được kết quả. Vẫn tự chấm.' });
    }
    change({ isAutoOn: isOn, lastCheck: undefined, skippedDay: undefined, ...(isOn && { isManual: false }) });
    live.triedAt = 0;
    log('ok', isOn ? 'Đã bật tự chấm' : 'Đã tắt tự chấm');
    await planPunches();
    if (isOn) await onOpened();
  };

  let planning = null;
  /** When to punch by itself: `direction` is 'in' or 'out', `time` is HH:MM. A new time also gets its tries back. */
  const setTime = (direction, time) => {
    change({ autoTimes: { ...punchTimes(live.data), [direction]: time }, autoTries: undefined });
    clearTimeout(planning);
    planning = setTimeout(planPunches, PLAN_MS);
  };

  const setStatus = async (isOn) => {
    if (isOn) await native.allowReminders().catch(() => {});
    change({ isStatusOn: isOn });
  };

  /** Manual: opening the app starts nothing, so it cannot punch by itself either. */
  const setManual = async (isManual) => {
    change({ isManual, ...(isManual && { isAutoOn: false }) });
    live.triedAt = 0;
    if (isManual) await planPunches();
    else await onOpened();
  };

  // ---- Settings ----

  /** Write the readable copy. The account is already saved, so a failure here only gets a remark. */
  const writeCopy = async () => {
    if (live.data.isCopyOff) return '';
    try {
      const path = await native.writeCopy(live.values);
      change({ copyPath: path });
      return `. Xem file ở ${path}`;
    } catch {
      change({ copyPath: null });
      return '. Chưa ghi được bản xem ra Documents';
    }
  };
  const setCopy = (isOn) => run('Đang lưu', async () => {
    change({ isCopyOff: !isOn, copyPath: null });
    if (isOn) return `Đã bật bản xem${await writeCopy()}`;
    await native.deleteCopy();
    return 'Đã xóa bản xem trong Documents';
  });
  const openCopy = () => native.openCopy(live.data.copyPath).catch(() => {
    setMessage({ tone: 'warn', text: `Không mở được thư mục. Vào app Tệp, tìm ${live.data.copyPath}` });
  });

  /** Save into the app's own folder. A saved session never survives: it may belong to another account. */
  const save = () => run('Đang lưu', async () => {
    const { values: next, profile } = live.draft;
    const mistake = findMistake(next, Boolean(profile || state.profileName));
    if (mistake) throw problem(mistake);
    const isOtherUser = next.BLUEPRINT_USERNAME !== live.values.BLUEPRINT_USERNAME;
    await native.clearCookies();
    await native.saveSettings(next, profile);
    live.values = next;
    live.isReady = true;
    setValues(next);
    if (profile) setProfileName(profile.name);
    editDraft({ profile: null });
    setStages(IDLE_STAGES);
    live.triedAt = 0;
    change({ isBlocked: false, isVpnBlocked: false, usedSteps: {}, ...(isOtherUser && { attendance: undefined, lastCheck: undefined }) });
    return `Đã lưu tài khoản và file VPN${await writeCopy()}`;
  });

  const readAll = (files) => files.map((file) => ({ name: file?.name ?? 'file không đọc được', ...(file && recognise(file)) }));
  const otpsIn = (found) => mergeOtps(...found.map((item) => item.otps ?? []));
  const valuesIn = (found) => Object.fromEntries(Object.entries(Object.assign({}, ...found.map((item) => item.values))).filter(([, value]) => value));

  /** Fill the form from files and show what is still missing. When nothing is, save at once. What comes last replaces what was there. */
  const takeFiles = async (files) => {
    const found = readAll(files);
    const values = valuesIn(found);
    const items = otpsIn(found);
    const profile = found.find((item) => item.profile)?.profile ?? live.draft.profile;
    const placed = placeOtps({ values: live.draft.values, lists: state.imported?.otps, items });
    // A key that is written out in .env leaves nothing to choose.
    const lists = Object.fromEntries(Object.entries(placed.lists).filter(([key]) => !values[key]));
    setMessage(null);
    setImported({ otps: lists, files: found.map((item) => ({
      name: item.name, kind: item.profile ? 'profile' : item.values ? 'env' : item.otps ? 'otp' : null, problem: item.problem, count: FIELDS.filter(({ key }) => item.values?.[key]).length,
    })) });
    setImportOpen(true);
    if (!found.some((item) => item.profile || item.values || item.otps)) return;
    editDraft({ values: { ...placed.values, ...values }, profile });
    if (!items.length && !findMistake(live.draft.values, Boolean(profile || state.profileName))) await save();
  };

  /** The 2FA key of one setting, from a picture, an exported file or a .env. Changes nothing else. */
  const takeKey = (files, key) => {
    const found = readAll(files);
    const items = otpsIn(found);
    const written = valuesIn(found)[key];
    if (!items.length && !written) {
      const reason = found.find((item) => item.problem)?.problem;
      setMessage({ tone: 'bad', text: `Không lấy được khóa 2FA từ ${found.map(({ name }) => name).join(', ')}${reason ? `: ${reason}` : ''}.` });
      return;
    }
    const placed = placeOtps({ values: live.draft.values, lists: state.imported?.otps, items, wanted: key });
    if (!items.length) Object.assign(placed, { values: { ...placed.values, [key]: written }, lists: { ...placed.lists, [key]: [] } });
    setImported({ files: [], ...state.imported, otps: placed.lists });
    editDraft({ values: placed.values });
    // More than one: the popup lets the user choose.
    if (placed.lists[key].length) set({ message: null, isImportOpen: true });
    else setMessage({ tone: 'ok', text: `Đã lấy khóa 2FA của ${groupOf(key)}. Nhớ bấm Lưu.` });
  };

  const openImport = () => set({ message: null, imported: null, isImportOpen: true });
  // Also forgets the keys of other accounts that came along.
  const closeImport = () => set({ isImportOpen: false, imported: null, template: null });

  const saveTemplate = async () => {
    try {
      set({ template: await native.saveTemplate(), message: null });
    } catch {
      setMessage({ tone: 'bad', text: 'Không lưu được file mẫu vào Download. Gõ tay ở tab Blueprint và VPN.' });
    }
  };
  const openTemplate = (isSent) => native.openTemplate(state.template, isSent).catch(() => {
    setMessage({ tone: 'bad', text: 'Không mở được. Vào app Tệp, thư mục Download, tìm clt-daily-mau.' });
  });

  /** `key` is the setting that the files are for: only a 2FA key is taken from them then. */
  const pickFiles = async (key) => {
    try {
      const files = await native.pickFiles();
      if (files.length) await (key ? takeKey(files, key) : takeFiles(files));
    } catch {
      setMessage({ tone: 'bad', text: 'Không đọc được file. Thử chép file vào Download rồi chọn lại.' });
      if (!key) setImportOpen(true);
    }
  };

  /** `key` is the setting that the code is for. */
  const scanQr = async (key) => {
    live.backFrom = Infinity;
    try {
      const text = await native.scanQr();
      if (text) takeKey([{ name: 'mã vừa quét', text }], key);
    } catch (error) {
      setMessage({ tone: 'bad', text: error?.code === 'NO_PERMISSION' ? 'Chưa cho phép dùng camera. Vào Cài đặt của máy > Ứng dụng > clt-daily > Quyền > Camera để bật.' : 'Không mở được camera. Chụp mã lại rồi chọn ảnh.' });
    } finally {
      live.backFrom = Date.now() + BACK_MS;
    }
  };

  /** Log in with what is in the form. Saves nothing and never punches. */
  const test = () => run('Đang thử đăng nhập', async ({ signal }) => {
    await native.clearCookies();
    try {
      await signIn(live.draft.values, signal);
      return 'Đăng nhập Blueprint được.';
    } finally {
      await native.clearCookies();
    }
  }, { canStop: true });

  const erase = () => run('Đang xóa', async ({ signal }) => {
    // First, while the app still may. A VPN that stays on does not stop the erasing.
    const isVpnLeft = live.isVpnOn && !await disconnect(signal).catch(() => false);
    setBusy('Đang xóa');
    await native.eraseAll();
    Object.assign(live, { values: DEFAULTS, data: {}, isReady: false });
    setValues(DEFAULTS);
    setData({});
    setProfileName(null);
    setStages(IDLE_STAGES);
    editDraft({ values: DEFAULTS, profile: null });
    if (isVpnLeft) throw problem('Đã xóa hết, nhưng VPN vẫn bật. Mở app VPN để tắt tay.');
  });

  // ---- VPN ----

  /** Turn the VPN off. False when it is still on, such as one from another VPN app. */
  const disconnect = async (signal) => {
    if (!native.canStartVpn()) return false;
    await askVpn(signal);
    setBusy('Đang tắt VPN');
    await native.stopVpn();
    for (let tries = 0; tries < 10 && await checkVpn(); tries += 1) await sleep(500, signal);
    return !live.isVpnOn;
  };
  const stopVpn = () => run('Đang tắt VPN', async ({ signal }) => {
    live.triedAt = Date.now();
    if (!await disconnect(signal)) throw problem('VPN vẫn bật. Nếu bật bằng app VPN khác thì tắt trong app đó.');
    setStages(IDLE_STAGES);
  });
  /** Done for now: VPN off, no status, screen closed. Reminders stay. The app stays open when the VPN does not go off. */
  const end = () => run('Đang kết thúc', async ({ signal }) => {
    if (await checkVpn() && !await disconnect(signal)) throw problem('VPN vẫn bật. Nếu bật bằng app VPN khác thì tắt trong app đó.');
    setStages(IDLE_STAGES);
    log('ok', 'Đã kết thúc');
    set({ isEnded: true });
    await native.hideStatus();
    await native.closeApp();
  });
  /** The status was swiped away: VPN off and the whole app gone, also when the VPN does not go off. Planned punches stay. */
  const quit = async () => {
    if (live.isQuitting) return;
    live.isQuitting = true;
    const controller = new AbortController();
    try {
      await load();
      // A punch that is being sent still finishes.
      while (!await stop()) await live.job?.done;
      live.quiet?.controller.abort();
      await live.quiet?.done;
      const timer = setTimeout(() => controller.abort(), QUIT_MS);
      const isOff = !await checkVpn() || await disconnect(controller.signal).catch(() => false);
      clearTimeout(timer);
      log(isOff ? 'ok' : 'bad', isOff ? 'Đã tắt app từ thanh thông báo' : 'Đã tắt app từ thanh thông báo, VPN vẫn bật');
      if (!isOff) await native.notify('VPN vẫn bật', 'App đã tắt nhưng không tắt được VPN. Mở app VPN để tắt tay.').catch(() => {});
    } finally {
      await native.quitApp();
    }
  };

  // ---- Life of the app ----

  let loading = null;
  /** Read what is saved, once. */
  const load = () => {
    loading ??= native.load().then((loaded) => {
      const data = usableData(loaded.data);
      const draft = { values: loaded.values, profile: null };
      Object.assign(live, { values: loaded.values, data, draft, isReady: findMistake(loaded.values, Boolean(loaded.profileName)) === null });
      set({ values: loaded.values, data, profileName: loaded.profileName, draft, isLoaded: true });
      // An account saved by an older version has no copy yet, or one under another name.
      if (live.isReady && data.copyPath !== `Documents/${copyFolder(loaded.values)}`) writeCopy();
    }).catch(() => set({ isLoaded: true }));
    return loading;
  };

  let isActing = false;
  /** From the notification bar: 'refresh', 'skip', 'punch/in' or 'punch/out' for its buttons, 'quit' when it is swiped away; or 'auto', the planned time. Resolves when all is done. */
  const act = async (action, isLocked) => {
    // Also in the middle of another action.
    if (action === 'quit') { await quit(); return; }
    if (isActing || live.isQuitting) return;
    isActing = true;
    try {
      await load();
      setNow(localNow());
      if (action === 'skip') { await setSkipped(true); return; }
      if (action === 'auto' && !live.data.isAutoOn) return;
      const isRejected = live.data.isBlocked || (live.data.isVpnBlocked && !await checkVpn());
      if (!live.isReady || isRejected) {
        setMessage({ tone: 'bad', text: live.isReady ? 'Lần trước bị từ chối đăng nhập. Mở app để kiểm tra tài khoản' : 'Chưa đủ tài khoản. Mở app để nhập' });
        if (action === 'auto') await tellFailure();
        return;
      }
      const direction = action.split('/')[1];
      if (action === 'auto') await autoPunch();
      else if (direction && isLocked) setMessage({ tone: 'bad', text: 'Chưa chấm. Mở khóa máy rồi bấm lại' });
      else if (direction) await punch(direction, { onlyIfDue: true });
      else await refresh();
      await live.quiet?.done;
    } finally {
      isActing = false;
    }
  };

  /** A screen is open. Returns how to stop. */
  const start = () => {
    let isStopped = false;
    let stopFiles = () => {};
    load().then(async () => {
      // An update of the app, or a phone that cleared its alarms, must not lose the plan.
      await planPunches();
      if (isStopped) return;
      onOpened();
      stopFiles = native.onFileOpened((file) => takeFiles([file]));
    });
    const app = AppState.addEventListener('change', (next) => { if (next === 'active') onOpened(); });
    const stopNetwork = native.onNetworkChange(async () => {
      const wasOn = live.isVpnOn;
      if (!await checkVpn() || wasOn) return;
      // The VPN just came up: a good moment to try again.
      live.triedAt = 0;
      if (AppState.currentState === 'active') onOpened();
    });
    const clock = setInterval(() => setNow(localNow()), 20_000);
    return () => { isStopped = true; stopFiles(); app.remove(); stopNetwork(); clearInterval(clock); };
  };

  return {
    subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
    getState: () => state,
    start, act, change, setMessage, setNow,
    /** Whether a back gesture is for this app, and not for the scanner that was just closed. */
    canGoBack: () => Date.now() >= live.backFrom,
    actions: {
      refresh, punch, stop, setAuto, setTime, setSkipped, setManual, setStatus, setCopy, openCopy, linkVpn, stopVpn, end, openImport, closeImport, pickFiles, scanQr, saveTemplate, openTemplate, save, test, erase,
      installVpnApp: native.installVpnApp,
      setField: (key, value) => editDraft({ values: { ...live.draft.values, [key]: key.endsWith('TOTP_SECRET') ? secretOf(value) : value } }),
      setLook: (look) => change({ look: { ...live.data.look, ...look } }),
      setupShown: () => change({ isSetupShown: true }),
      clearLog: () => change({ log: undefined }), clearMessage: () => setMessage(null),
    },
  };
}

/** On unless it was switched off. */
export const isStatusOn = (data) => data.isStatusOn !== false;
/** Yesterday's data must not be shown as today's. */
export const attendanceToday = ({ data, now }) => (data.attendance && isoDate(data.attendance.today) === now.date ? data.attendance : null);

export const clv = createClv();
