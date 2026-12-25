import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { BackHandler, KeyboardAvoidingView, Modal, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { phonePage } from './blueprint-page.mjs';
import { ImportSheet } from './ImportSheet';
import { Floating, TabLine, TabPage } from './motion';
import { WebView } from './native';
import { ScheduleScreen } from './ScheduleScreen';
import { SettingsScreen } from './SettingsScreen';
import { SetupScreen } from './SetupScreen';
import { TodayScreen } from './TodayScreen';
import { Button, Notice, Text, ThemeProvider, useTheme } from './ui';
import { clv as store } from './clv';
import { useClv } from './useClv';

// The logo stays until the saved data is there, so the app never opens on an empty page.
SplashScreen.preventAutoHideAsync().catch(() => {});
SplashScreen.setOptions({ fade: true, duration: 250 });

const TABS = { today: 'Chấm công', schedule: 'Lịch', settings: 'Tài khoản', setup: 'Cấu hình' };
const TAB_HEIGHT = 58;
// How long a message stays. A problem takes longer to read.
const SHOW_MS = { ok: 3_000, idle: 2_000, warn: 6_000, bad: 6_000 };
// These work without the account.
const FREE_TABS = ['settings', 'setup'];

/** What the app is doing, or what came out of it. Goes away by itself; the log keeps every message. */
function Toast({ clv, hint, onHintOver, bottom }) {
  const { busy, isLocked, message } = clv;
  const [seen, setSeen] = useState(null);
  const isBusy = Boolean(busy) && !hint;
  const notice = hint ?? (message === seen ? null : message);
  useEffect(() => {
    if (isBusy || !notice) return undefined;
    const timer = setTimeout(() => (hint ? onHintOver() : setSeen(message)), SHOW_MS[notice.tone]);
    return () => clearTimeout(timer);
  }, [isBusy, notice, hint, message, onHintOver]);
  return (
    <Floating bottom={bottom}>
      {isBusy ? <Notice key="busy" isFloating tone="running" busy action={isLocked ? undefined : ['Dừng', clv.stop]}>{busy}…</Notice>
        : notice ? <Notice key="done" isFloating tone={notice.tone} onPress={() => (hint ? onHintOver() : setSeen(message))}>{notice.text}</Notice> : null}
    </Floating>
  );
}

/** Blueprint's own page. Already logged in: it shares the app's cookies. */
function BlueprintPage({ baseUrl, onClose }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, paddingTop: insets.top, paddingBottom: insets.bottom, backgroundColor: theme.bg }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', padding: 8 }}>
          <Text bold size={17} style={{ flex: 1, paddingLeft: 8 }}>Blueprint</Text>
          <Button onPress={onClose} style={{ minHeight: 44 }}>Đóng</Button>
        </View>
        <WebView source={{ uri: `${baseUrl}/UI_TAT_028` }} injectedJavaScriptBeforeContentLoaded={phonePage} injectedJavaScript={phonePage} webviewDebuggingEnabled={__DEV__} originWhitelist={['https://*']} style={{ flex: 1 }} />
      </View>
    </Modal>
  );
}

function Main({ clv }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [picked, setPicked] = useState(() => globalThis.location?.hash?.slice(1) || 'today');
  const [isBlueprintOpen, setBlueprintOpen] = useState(false);
  const [hint, setHint] = useState(null);
  const [clearHint] = useState(() => () => setHint(null));
  const { isLoaded, isReady, busy, openImport } = clv;
  // First start, or everything was erased: ask at once.
  useEffect(() => { if (isLoaded) SplashScreen.hideAsync().catch(() => {}); }, [isLoaded]);
  useEffect(() => { if (isLoaded && !isReady) openImport(); }, [isLoaded, isReady, openImport]);
  // Without the account the other tabs have nothing to show: ask for the rest, and go there once it is saved.
  const pick = (key) => {
    setPicked(key);
    if (!isReady && !FREE_TABS.includes(key)) openImport();
  };
  const finish = () => {
    clv.closeImport();
    if (picked === 'settings') setPicked(missing && !clv.isSetupShown ? 'setup' : 'today');
    clv.setupShown();
    clv.refresh();
  };
  // Shown once by itself, when the account is in and the phone still blocks something. Later the tab carries the number.
  const missing = clv.setup.filter(({ state }) => state === 'missing').length;
  const mustShowSetup = isLoaded && isReady && missing > 0 && !clv.isSetupShown && !clv.isImportOpen && !busy;
  useEffect(() => {
    if (!mustShowSetup) return;
    clv.setupShown();
    setPicked('setup');
  }, [mustShowSetup]);
  // Nothing works without the account.
  const tab = isReady || FREE_TABS.includes(picked) ? picked : 'settings';
  const index = Object.keys(TABS).indexOf(tab);
  // Back goes to the first tab, and only leaves the app from there, on the second time.
  const home = isReady ? 'today' : 'settings';
  const isWarned = useRef(false);
  isWarned.current = Boolean(hint);
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!store.canGoBack()) return true;
      if (tab !== home) setPicked(home);
      else if (isWarned.current) {
        setHint(null);
        return false;
      } else setHint({ tone: 'idle', text: 'Vuốt lần nữa để thoát' });
      return true;
    });
    return () => subscription.remove();
  }, [tab, home]);
  if (!isLoaded) return <View style={{ flex: 1, backgroundColor: theme.bg }} />;

  return (
    <View style={{ flex: 1, backgroundColor: theme.bg, paddingTop: insets.top }}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <TabPage index={index} count={Object.keys(TABS).length} onSwipe={(by) => pick(Object.keys(TABS)[index + by])}><ScrollView
          key={tab} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, paddingBottom: 32, width: '100%', maxWidth: 640, alignSelf: 'center' }}
          refreshControl={FREE_TABS.includes(tab) ? undefined : <RefreshControl refreshing={false} onRefresh={clv.refresh} colors={[theme.action]} progressBackgroundColor={theme.card} />}
        >
          {tab === 'today' && <TodayScreen clv={clv} onOpenBlueprint={() => setBlueprintOpen(true)} />}
          {tab === 'schedule' && <ScheduleScreen clv={clv} />}
          {tab === 'settings' && <SettingsScreen clv={clv} />}
          {tab === 'setup' && <SetupScreen clv={clv} />}
        </ScrollView></TabPage>
      </KeyboardAvoidingView>
      <View accessibilityRole="tablist" style={{ flexDirection: 'row', borderTopWidth: 1, borderColor: theme.line, backgroundColor: theme.card, paddingBottom: insets.bottom }}>
        {Object.entries(TABS).map(([key, label]) => (
          <Pressable
            key={key} accessibilityRole="tab" accessibilityState={{ selected: tab === key }} onPress={() => pick(key)}
            style={{ flex: 1, height: TAB_HEIGHT, alignItems: 'center', justifyContent: 'center' }}
          >
            <Text bold size={14} color={tab === key ? theme.action : theme.muted}>{label}{key === 'setup' && missing > 0 && <Text bold size={13} color={theme.tones.bad[1]}> ({missing})</Text>}</Text>
          </Pressable>
        ))}
        <TabLine index={index} count={Object.keys(TABS).length} color={theme.action} />
      </View>
      <Toast clv={clv} hint={hint} onHintOver={clearHint} bottom={insets.bottom + TAB_HEIGHT + 12} />
      {isBlueprintOpen && <BlueprintPage baseUrl={clv.values.BLUEPRINT_BASE_URL} onClose={() => setBlueprintOpen(false)} />}
      {clv.isImportOpen && <ImportSheet clv={clv} onDone={finish} />}
      <StatusBar style={theme.scheme === 'dark' ? 'light' : 'dark'} />
    </View>
  );
}

export default function App() {
  const clv = useClv();
  return <SafeAreaProvider><ThemeProvider mode={clv.look.theme} accent={clv.look.accent}><Main clv={clv} /></ThemeProvider></SafeAreaProvider>;
}
