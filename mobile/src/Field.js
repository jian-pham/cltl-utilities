import { useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { Text, useTheme } from './ui';

/** One account setting. Says by itself when it is missing or wrong. */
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
      </View>
      {field.key.endsWith('TOTP_SECRET') && item && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 22 }}>
          {[['Quét mã QR', () => clv.scanQr(field.key)], ['Lấy từ app 2FA, ảnh', isFullName ? clv.pickFiles : clv.openOtpImport]].map(([label, onPress]) => (
            <Pressable key={label} accessibilityRole="button" disabled={clv.isLocked} onPress={onPress} style={{ minHeight: 44, justifyContent: 'center' }}>
              <Text bold size={14} color={theme.action}>{label}</Text>
            </Pressable>
          ))}
        </View>
      )}
      {field.hint && <Text muted size={13}>{field.hint}</Text>}
    </View>
  );
}
