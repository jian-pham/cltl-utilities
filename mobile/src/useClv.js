// The state of the app for the screens.
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { attendanceToday, clv, isStatusOn } from './clv';
import * as native from './native';
import { holidaysFrom, punchTimes, setupItems } from './plan.mjs';
import { checkAll, findMistake } from './settings.mjs';

const OPENERS = {
  vpnApp: native.installVpnApp, vpnLink: clv.actions.linkVpn, notifications: native.askNotifications, autoStart: native.openAutoStart, battery: native.askBattery,
};

export function useClv() {
  const state = useSyncExternalStore(clv.subscribe, clv.getState);
  useEffect(() => clv.start(), []);
  const { isLoaded, values, profileName, data, draft, now } = state;
  const isReady = findMistake(values, Boolean(profileName)) === null;
  const isOn = isStatusOn(data);
  // Android asks the user for notifications only once; later calls show nothing.
  useEffect(() => { if (isLoaded && isReady && isOn) native.allowReminders().catch(() => {}); }, [isLoaded, isReady, isOn]);
  const holidays = useMemo(() => holidaysFrom(data.attendance, data.publicHolidays?.days), [data.attendance, data.publicHolidays]);
  const canStartVpn = native.canStartVpn();
  const setup = setupItems({
    hasVpnApp: canStartVpn, isVpnLinked: Boolean(data.isVpnLinked), hasNotifications: native.hasNotifications(),
    isBatteryFree: native.isBatteryFree(), autoStart: native.autoStart(),
  }).map((item) => ({
    ...item,
    // Linking the VPN needs the account and the VPN app first.
    open: item.key === 'vpnLink' && !(isReady && canStartVpn) ? null : async () => {
      try {
        await OPENERS[item.key]();
      } catch {
        clv.setMessage({ tone: 'bad', text: 'Không mở được trang này. Vào Cài đặt của máy, tìm clt-daily.' });
      }
    },
  }));
  return {
    ...state, ...clv.actions, isReady, holidays, setup, canStartVpn, attendance: attendanceToday(state),
    isDirty: Boolean(draft.profile) || Object.keys({ ...draft.values, ...values }).some((key) => (draft.values[key] ?? '') !== (values[key] ?? '')),
    checklist: checkAll(draft.values, Boolean(draft.profile || profileName)),
    times: punchTimes(data), isAutoOn: Boolean(data.isAutoOn), isBlocked: Boolean(data.isBlocked), isManual: Boolean(data.isManual), isStatusOn: isOn,
    isSetupShown: Boolean(data.isSetupShown), look: data.look ?? {}, isCopyOn: !data.isCopyOff, copyPath: data.copyPath,
    lastCheck: data.lastCheck?.date === now.date ? data.lastCheck : null,
    isSkipped: data.skippedDay === now.date, autoHolidays: data.skippedDay ? { ...holidays, [data.skippedDay]: 'Bỏ qua' } : holidays,
    log: data.log?.date === now.date ? data.log.lines : [],
  };
}
