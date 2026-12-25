import { useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { Text, useTheme } from './ui';

// Drawn here, so that no icon font is needed.
function QrIcon({ color }) {
  const corner = (place) => (
    <View style={{ position: 'absolute', width: 9, height: 9, borderWidth: 2, borderRadius: 2, borderColor: color, alignItems: 'center', justifyContent: 'center', ...place }}>
      <View style={{ width: 2, height: 2, backgroundColor: color }} />
    </View>
  );
  const dot = (left, top) => <View style={{ position: 'absolute', left, top, width: 3, height: 3, backgroundColor: color }} />;
  return (
    <View style={{ width: 21, height: 21 }}>
      {corner({ left: 0, top: 0 })}{corner({ right: 0, top: 0 })}{corner({ left: 0, bottom: 0 })}
      {dot(12, 12)}{dot(18, 12)}{dot(15, 15)}{dot(12, 18)}{dot(18, 18)}
    </View>
  );
}

function PictureIcon({ color }) {
  const hill = (left, top, size) => <View style={{ position: 'absolute', left, top, width: size, height: size, backgroundColor: color, transform: [{ rotate: '45deg' }] }} />;
  return (
    <View style={{ width: 23, height: 19, borderWidth: 2, borderRadius: 4, borderColor: color, overflow: 'hidden' }}>
      <View style={{ position: 'absolute', left: 3, top: 2, width: 4, height: 4, borderRadius: 2, backgroundColor: color }} />
      {hill(1, 11, 9)}{hill(9, 8, 12)}
    </View>
  );
}

/** One account setting.
 Says by itself when it is missing or wrong. */
export function Field({ clv, field, isFullName }) {
  const theme = useTheme();
  const [isShown, setShown] = useState(false);
  const item = clv.checklist.find(({ key }) => key === field.key);
  const isBad = item && item.state !== 'ok';
  const red = theme.tones.bad[1];
  return (
    <View style={{ marginBottom: 14 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
        <Text bold size={14}>{isFullName ? `${field.group} – ${field.label}` : field.label}</Text>
        {isBad && <Text bold size={13} color={red}>✕ {item.text}</Text>}
        {!item && <Text muted size={13}>Không cần</Text>}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: isBad ? red : theme.line, borderRadius: 10, backgroundColor: theme.card }}>
        <TextInput
          accessibilityLabel={`${field.group} ${field.label}`} value={clv.draft.values[field.key] ?? ''} onChangeText={(text) => clv.setField(field.key, text.trim())}
          secureTextEntry={field.secret && !isShown} autoCapitalize="none" autoCorrect={false} autoComplete="off" importantForAutofill="no" spellCheck={false}
          style={{ flex: 1, height: 48, paddingHorizontal: 12, fontSize: 16, color: theme.text }}
        />
        {field.secret && (
          <Pressable accessibilityRole="button" onPress={() => setShown(!isShown)} style={{ height: 48, paddingHorizontal: 14, justifyContent: 'center' }}>
            <Text bold size={14} color={theme.action}>{isShown ? 'Ẩn' : 'Hiện'}</Text>
          </Pressable>
        )}
        {field.key.endsWith('TOTP_SECRET') && item && [
          ['Quét mã QR', QrIcon, () => clv.scanQr(field.key)], ['Lấy khóa từ app 2FA hoặc ảnh', PictureIcon, isFullName ? clv.pickFiles : clv.openOtpImport],
        ].map(([label, Icon, onPress]) => (
          <Pressable
            key={label} accessibilityRole="button" accessibilityLabel={label} disabled={clv.isLocked} onPress={onPress}
            style={({ pressed }) => ({ width: 44, height: 48, alignItems: 'center', justifyContent: 'center', opacity: clv.isLocked ? 0.5 : pressed ? 0.6 : 1 })}
          >
            <Icon color={theme.action} />
          </Pressable>
        ))}
      </View>
      {field.hint && <Text muted size={13} style={{ marginTop: 6 }}>{field.hint}</Text>}
    </View>
  );
}
