// Colours of the desktop report, and the small parts shared by the screens.
import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Appearance, Pressable, StyleSheet, Text as NativeText, useColorScheme, View } from 'react-native';

const LIGHT = {
  bg: '#f5f7f6', card: '#ffffff', text: '#17211d', muted: '#5c6b64', line: '#dde4e0', action: '#1f56c4', actionText: '#ffffff',
  tones: { ok: ['#d5efe3', '#0a5c43'], bad: ['#fbdfdd', '#a01c1c'], warn: ['#fff0b8', '#6f4e00'], idle: ['#e6ebe8', '#5c6b64'], running: ['#dfe9fd', '#1f56c4'], festive: ['#ebe2fc', '#5a2ca8'] },
};
const DARK = {
  bg: '#111715', card: '#1a2220', text: '#e6ece9', muted: '#9aa8a2', line: '#2c3733', action: '#9dbdff', actionText: '#0d1c3d',
  tones: { ok: ['#173d2f', '#86e0bd'], bad: ['#4a1c1a', '#ffaaa3'], warn: ['#453909', '#f7db7c'], idle: ['#2a3431', '#9aa8a2'], running: ['#1c2e55', '#9dbdff'], festive: ['#35245f', '#d0b8ff'] },
};

const ThemeContext = createContext(LIGHT);
export const useTheme = () => useContext(ThemeContext);
export const MODES = { auto: 'Theo máy', light: 'Sáng', dark: 'Tối' };
/** For each accent: colour and text on it, then the soft background, first for light and then for dark. */
export const ACCENTS = {
  blue: { name: 'Xanh dương', light: ['#1f56c4', '#ffffff', '#dfe9fd'], dark: ['#9dbdff', '#0d1c3d', '#1c2e55'] },
  green: { name: 'Xanh lá', light: ['#0a6b4c', '#ffffff', '#d3f0e2'], dark: ['#7fe0b8', '#06281c', '#164233'] },
  violet: { name: 'Tím', light: ['#6a35c0', '#ffffff', '#ebe2fc'], dark: ['#cbb2ff', '#22103f', '#37245f'] },
  orange: { name: 'Cam', light: ['#a8430a', '#ffffff', '#fde5d6'], dark: ['#ffb48a', '#3a1604', '#542a14'] },
};

export function ThemeProvider({ mode = 'auto', accent = 'blue', children }) {
  const phone = useColorScheme();
  // Android's own dialogs and keyboard follow too.
  useEffect(() => { Appearance.setColorScheme?.(mode); }, [mode]);
  const scheme = (mode === 'auto' ? phone : mode) === 'dark' ? 'dark' : 'light';
  const theme = useMemo(() => {
    const base = scheme === 'dark' ? DARK : LIGHT;
    const [action, actionText, soft] = (ACCENTS[accent] ?? ACCENTS.blue)[scheme];
    return { ...base, scheme, action, actionText, tones: { ...base.tones, running: [soft, action] } };
  }, [scheme, accent]);
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

/** What the app has and what it still needs. */
export function Checklist({ items }) {
  const theme = useTheme();
  const done = items.filter(({ state }) => state === 'ok').length;
  return (
    <Card style={{ padding: 14, gap: 6 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 2 }}>
        <Text bold>App cần {items.length} mục</Text>
        <Text bold color={theme.tones[done === items.length ? 'ok' : 'bad'][1]}>{done}/{items.length}</Text>
      </View>
      <View style={{ height: 6, borderRadius: 3, backgroundColor: theme.tones.idle[0], marginBottom: 6 }}>
        <View style={{ height: 6, borderRadius: 3, width: `${(done / items.length) * 100}%`, backgroundColor: theme.action }} />
      </View>
      {items.map(({ key, name, state, text }) => (
        <View key={key} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
          <Text size={14} color={theme.tones[state === 'ok' ? 'ok' : 'bad'][1]}>{state === 'ok' ? '✓' : '✕'} <Text size={14}>{name}</Text></Text>
          {state !== 'ok' && <Text bold size={13} color={theme.tones.bad[1]} style={{ flexShrink: 1, textAlign: 'right' }}>{text}</Text>}
        </View>
      ))}
    </Card>
  );
}

export function Text({ muted, bold, size = 15, color, style, ...props }) {
  const theme = useTheme();
  return <NativeText {...props} style={[{ color: color ?? (muted ? theme.muted : theme.text), fontSize: size, lineHeight: Math.round(size * 1.4), fontWeight: bold ? '600' : '400' }, style]} />;
}

export const Title = (props) => <Text accessibilityRole="header" bold size={18} style={{ marginTop: 28, marginBottom: 10 }} {...props} />;

export function Card({ style, children }) {
  const theme = useTheme();
  return <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.line }, style]}>{children}</View>;
}

export function Pill({ tone = 'idle', children }) {
  const [background, color] = useTheme().tones[tone];
  return (
    <View style={[styles.pill, { backgroundColor: background }]}>
      <Text bold size={13} color={color} numberOfLines={1}>{children}</Text>
    </View>
  );
}

/** Seconds since this appeared. */
function Elapsed({ color }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds((old) => old + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  return <Text color={color} style={{ fontVariant: ['tabular-nums'] }}>{seconds}s</Text>;
}

export function Notice({ tone, children, onPress, busy, action, isFloating }) {
  const [background, color] = useTheme().tones[tone];
  return (
    <Pressable accessibilityLiveRegion="polite" onPress={onPress} disabled={!onPress} style={[styles.notice, { backgroundColor: background }, isFloating && { width: '100%', maxWidth: 608, elevation: 6, borderWidth: 1, borderColor: color }]}>
      {busy && <ActivityIndicator size="small" color={color} />}
      <Text color={color} style={{ flex: 1 }}>{children}</Text>
      {busy && <Elapsed color={color} />}
      {action && (
        <Pressable accessibilityRole="button" onPress={action[1]} hitSlop={12} style={{ paddingHorizontal: 10 }}>
          <Text bold color={color}>{action[0]}</Text>
        </Pressable>
      )}
    </Pressable>
  );
}

/** The titles of the pages inside a tab: `items` is { key: label }, `counts` is { key: number of problems }. */
export function Sections({ items, counts = {}, picked, onPick }) {
  const theme = useTheme();
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: 'row', gap: 2, padding: 4, marginBottom: 16, borderRadius: 12, backgroundColor: theme.tones.idle[0] }}>
      {Object.entries(items).map(([key, label]) => (
        <Pressable
          key={key} accessibilityRole="tab" accessibilityState={{ selected: key === picked }} onPress={() => onPick(key)}
          style={{ flexGrow: 1, flexShrink: 1, minHeight: 44, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center', borderRadius: 9, backgroundColor: key === picked ? theme.card : 'transparent' }}
        >
          <Text bold size={13} numberOfLines={1} color={key === picked ? theme.action : theme.muted}>{label}{counts[key] > 0 && <Text bold size={13} color={theme.tones.bad[1]}> ({counts[key]})</Text>}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** One of several choices. */

export function Choice({ isPicked, onPress, children }) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="radio" accessibilityState={{ checked: isPicked }} onPress={onPress}
      style={{ minHeight: 46, justifyContent: 'center', paddingHorizontal: 14, paddingVertical: 8, borderWidth: isPicked ? 2 : 1, borderRadius: 10, borderColor: isPicked ? theme.action : theme.line, backgroundColor: theme.card }}
    >
      <Text bold={isPicked}>{isPicked ? '● ' : '○ '}{children}</Text>
    </Pressable>
  );
}

export function Button({ primary, danger, disabled, onPress, children, style, size = 16 }) {
  const theme = useTheme();
  const color = primary ? theme.actionText : danger ? theme.tones.bad[1] : theme.text;
  return (
    <Pressable
      accessibilityRole="button" accessibilityState={{ disabled: Boolean(disabled) }} disabled={disabled} onPress={onPress}
      android_ripple={{ color: theme.line }}
      style={({ pressed }) => [styles.button, {
        backgroundColor: primary ? theme.action : theme.card, borderColor: primary ? theme.action : theme.line,
        opacity: disabled ? 0.5 : pressed ? 0.85 : 1,
      }, style]}
    >
      <Text bold size={size} color={color} style={{ textAlign: 'center' }}>{children}</Text>
    </Pressable>
  );
}

/** Light or dark, and the accent colour. */
export function Look({ clv }) {
  const theme = useTheme();
  const { theme: mode = 'auto', accent = 'blue' } = clv.look;
  const option = (key, isPicked, onPress, children, label) => (
    <Pressable
      key={key} accessibilityRole="radio" accessibilityState={{ checked: isPicked }} accessibilityLabel={label} onPress={onPress}
      style={{ flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 10, borderWidth: 2, borderColor: isPicked ? theme.action : theme.line, backgroundColor: isPicked ? theme.tones.running[0] : theme.card }}
    >
      {children}
    </Pressable>
  );
  return (
    <>
      <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: 8 }}>
        {Object.entries(MODES).map(([key, name]) => option(key, key === mode, () => clv.setLook({ theme: key }), <Text bold size={14}>{name}</Text>, name))}
      </View>
      <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
        {Object.entries(ACCENTS).map(([key, item]) => option(key, key === accent, () => clv.setLook({ accent: key }),
          <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: item[theme.scheme][0] }} />, item.name))}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 14, overflow: 'hidden' },
  pill: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999, maxWidth: '100%' },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 12, marginBottom: 12 },
  button: { minHeight: 50, justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 10, borderWidth: 1, borderRadius: 12, overflow: 'hidden' },
});
