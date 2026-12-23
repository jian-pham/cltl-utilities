// The popup that asks for what is still missing: files first, then only the fields that they did not fill.
import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Field } from './Field';
import { Nudge, Sheet } from './motion';
import { FIELDS } from './settings.mjs';
import { Button, Card, Choice, Notice, Pill, Text, useTheme } from './ui';

function FileSlot({ title, detail, pill, isMissing, disabled, onPress, label = 'Chọn file', children }) {
  const theme = useTheme();
  return (
    <Card style={{ padding: 14, gap: 10, borderColor: isMissing ? theme.tones.bad[1] : theme.line }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <Text bold style={{ flexShrink: 1 }}>{title}</Text>
        <View style={{ flexShrink: 1 }}><Pill tone={pill[0]}>{pill[1]}</Pill></View>
      </View>
      <Text muted size={13}>{detail}</Text>
      <Button primary={isMissing} disabled={disabled} onPress={onPress} style={{ minHeight: 46 }}>{pill[0] === 'ok' ? 'Chọn file khác' : label}</Button>
      {children}
    </Card>
  );
}

const OTP_HELP = [
  'Google Authenticator: menu > Chuyển tài khoản > Xuất, ra mã QR. Mã ở máy khác thì quét luôn. Mã ở chính máy này thì lấy máy khác chụp lại, rồi quét màn hình máy đó.',
  'Aegis, 2FAS: Cài đặt > Xuất, chọn loại không đặt mật khẩu.',
  'App có link otpauth:// thì dán thẳng vào ô Khóa 2FA ở dưới.',
  'Microsoft Authenticator, Authy không cho xuất. Phải cài lại 2FA để có mã QR mới, rồi quét mã đó.',
  'Ảnh QR và file xuất mở được mọi tài khoản trong đó: nhập xong thì xóa.',
];
function OtpHelp({ isWanted }) {
  const theme = useTheme();
  const [isOpen, setOpen] = useState(isWanted);
  return (
    <>
      <Pressable accessibilityRole="button" onPress={() => setOpen(!isOpen)} style={{ minHeight: 40, justifyContent: 'center' }}>
        <Text bold size={14} color={theme.action}>{isOpen ? 'Ẩn cách lấy' : 'Cách lấy từ từng app'}</Text>
      </Pressable>
      {isOpen && OTP_HELP.map((line) => <Text key={line} size={13}>• {line}</Text>)}
    </>
  );
}

/** Which of the imported 2FA keys is for what. */
function OtpPicker({ clv, otps }) {
  return FIELDS.filter(({ key }) => key.endsWith('TOTP_SECRET') && clv.checklist.some((item) => item.key === key)).map(({ key, group }) => (
    <View key={key} accessibilityRole="radiogroup" style={{ gap: 8 }}>
      <Text bold>Mã 2FA nào của {group}?</Text>
      {otps.map(({ secret, title }) => (
        <Choice key={secret} isPicked={clv.draft.values[key] === secret} onPress={() => clv.setField(key, secret)}>{title}</Choice>
      ))}
    </View>
  ));
}

/** Keeps showing a field that was missing at first, so that it does not vanish at the first letter typed. */
function MissingFields({ clv }) {
  const [asked] = useState(() => new Set(clv.checklist.filter(({ state }) => state !== 'ok').map(({ key }) => key)));
  const fields = FIELDS.filter(({ key }) => asked.has(key) && clv.checklist.some((item) => item.key === key));
  if (!fields.length) return null;
  return (
    <View>
      <Text bold size={17} style={{ marginBottom: 10 }}>Điền nốt</Text>
      {fields.map((field) => <Field key={field.key} clv={clv} field={field} isFullName />)}
    </View>
  );
}

export function ImportSheet({ clv, onDone }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const closing = useRef(null);
  const list = useRef(null);
  const { checklist, imported, isLocked, message, isReady, isDirty, draft, profileName } = clv;
  const left = checklist.filter(({ state }) => state !== 'ok').length;
  const isSaved = isReady && !isDirty;
  const profile = draft.profile?.name ?? profileName;
  const env = imported?.files.find((file) => file.kind === 'env');
  const otps = imported?.otps ?? [];
  const strangers = imported?.files.filter((file) => !file.kind) ?? [];
  return (
    <Modal transparent statusBarTranslucent navigationBarTranslucent animationType="none" onRequestClose={() => closing.current?.()}>
      <Sheet onClose={clv.closeImport}>{(close) => { closing.current = close; return (
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable accessibilityLabel="Đóng" onPress={() => close()} style={{ flex: 1, minHeight: insets.top + 24 }} />
        <View style={{ maxHeight: '88%', width: '100%', maxWidth: 640, alignSelf: 'center', backgroundColor: theme.bg, borderTopLeftRadius: 22, borderTopRightRadius: 22, overflow: 'hidden' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', padding: 16, paddingBottom: 12, gap: 10, backgroundColor: theme.tones.running[0] }}>
            <View style={{ flex: 1 }}>
              <Text accessibilityRole="header" bold size={20}>{isSaved ? 'Đã đủ thông tin' : left ? 'Nhập tài khoản và VPN' : 'Đã đủ, bấm Lưu'}</Text>
              <Text muted size={13}>{isSaved ? 'App dùng được rồi.' : left ? `Còn thiếu ${left} mục. Điền đủ mới xem giờ và chấm công được: chọn file để app tự điền, hoặc gõ tay.` : 'Lưu xong là dùng được.'}</Text>
            </View>
            <Button onPress={() => close()} style={{ minHeight: 44 }}>Đóng</Button>
          </View>
          <ScrollView ref={list} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 12 }}>
            {message?.tone === 'bad' && <Notice tone="bad" onPress={clv.clearMessage}>{message.text}</Notice>}
            {strangers.length > 0 && <Notice tone="warn">Không dùng được: {strangers.map(({ name, problem }) => (problem ? `${name} (${problem})` : name)).join(', ')}. Cần file .ovpn, .env, hoặc ảnh có mã QR 2FA rõ nét.</Notice>}
            {!clv.canStartVpn && (
              <Card style={{ padding: 14, gap: 10 }}>
                <Text bold>Máy chưa có OpenVPN for Android</Text>
                <Text muted size={13}>App cần nó để tự bật VPN. Cài xong quay lại đây là được. Đừng nhầm với OpenVPN Connect: app đó phải dán mật khẩu bằng tay.</Text>
                <Button onPress={() => clv.setup.find(({ key }) => key === 'vpnApp').open()} style={{ minHeight: 46 }}>Mở CH Play để cài</Button>
              </Card>
            )}
            <Nudge isOn={!profile && !clv.isOtpWanted}><FileSlot
              title="1. File VPN (.ovpn)" isMissing={!profile} disabled={isLocked} onPress={clv.pickFiles}
              detail="Bắt buộc. File công ty cấp để kết nối VPN." pill={profile ? ['ok', `✓ ${profile}`] : ['bad', '✕ Chưa có']}
            /></Nudge>
            <FileSlot
              title="2. File thông tin (.env)" disabled={isLocked} onPress={clv.pickFiles}
              detail="Có thì app tự điền user, mật khẩu và khóa 2FA. Chưa có thì tải file mẫu về điền." pill={env ? ['ok', `✓ Có ${env.count}/${FIELDS.length} mục`] : ['idle', 'Không bắt buộc']}
            >
              {clv.template ? (
                <>
                  <Text size={13}>Đã lưu file clt-daily-mau trong Download. Điền xong, lưu lại rồi bấm Chọn file. Máy không có app sửa chữ thì gửi qua máy tính điền.</Text>
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <Button onPress={() => clv.openTemplate(false)} style={{ minHeight: 46, flex: 1 }}>Mở để điền</Button>
                    <Button onPress={() => clv.openTemplate(true)} style={{ minHeight: 46, flex: 1 }}>Gửi đi</Button>
                  </View>
                </>
              ) : <Button onPress={clv.saveTemplate} style={{ minHeight: 46 }}>Tải file mẫu</Button>}
            </FileSlot>
            <View onLayout={({ nativeEvent }) => { if (clv.isOtpWanted && !otps.length) list.current?.scrollTo({ y: nativeEvent.layout.y - 12, animated: true }); }}><Nudge isOn={clv.isOtpWanted}><FileSlot
              title="3. Khóa 2FA từ app khác" disabled={isLocked} onPress={clv.pickFiles} label="Chọn ảnh QR hoặc file"
              detail="Đang dùng Google Authenticator, Aegis, 2FAS…? Quét mã QR, hoặc chọn ảnh, file xuất ra, khỏi gõ khóa." pill={otps.length ? ['ok', `✓ Có ${otps.length} mã`] : ['idle', 'Không bắt buộc']}
            >
              <Button disabled={isLocked} onPress={() => clv.scanQr()} style={{ minHeight: 46 }}>Quét mã QR bằng camera</Button>
              <OtpHelp isWanted={clv.isOtpWanted} />
              {otps.length > 0 && <OtpPicker clv={clv} otps={otps} />}
            </FileSlot></Nudge></View>
            <Text muted size={13}>Chọn nhiều file một lần cũng được. Không thấy file? Mở file trong Zalo, Drive hay app Tệp rồi chọn mở bằng clt-daily.</Text>
            <MissingFields key={imported?.at ?? 0} clv={clv} />
          </ScrollView>
          <View style={{ padding: 16, paddingTop: 12, paddingBottom: insets.bottom + 12, borderTopWidth: 1, borderColor: theme.line, backgroundColor: theme.card }}>
            {isSaved ? <Button primary onPress={() => close(onDone)}>Xong, kết nối</Button>
              : <Button primary disabled={isLocked || left > 0} onPress={clv.save}>{left ? `Còn thiếu ${left} mục` : 'Lưu'}</Button>}
          </View>
        </View>
      </KeyboardAvoidingView>
      ); }}</Sheet>
    </Modal>
  );
}
