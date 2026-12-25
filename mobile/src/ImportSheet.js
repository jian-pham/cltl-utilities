// The popup that asks for what is still missing: by file or QR code. Typing is done on the pages of the account tab.
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Nudge, Sheet } from './motion';
import { FIELDS, groupOf } from './settings.mjs';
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
  'App có link otpauth:// thì dán thẳng vào ô Khóa 2FA trong tab Blueprint hoặc VPN.',
  'Microsoft Authenticator, Authy không cho xuất. Phải cài lại 2FA để có mã QR mới, rồi quét mã đó.',
  'Ảnh QR và file xuất mở được mọi tài khoản trong đó: nhập xong thì xóa.',
];
function OtpHelp() {
  const theme = useTheme();
  const [isOpen, setOpen] = useState(false);
  return (
    <>
      <Pressable accessibilityRole="button" onPress={() => setOpen(!isOpen)} style={{ minHeight: 40, justifyContent: 'center' }}>
        <Text bold size={14} color={theme.action}>{isOpen ? 'Ẩn cách lấy khóa 2FA' : 'Cách lấy khóa 2FA từ từng app'}</Text>
      </Pressable>
      {isOpen && OTP_HELP.map((line) => <Text key={line} size={13}>• {line}</Text>)}
    </>
  );
}

/** The 2FA key of one account. Its buttons change this key only, and the last one used wins. */
function OtpSlot({ clv, field }) {
  const theme = useTheme();
  const item = clv.checklist.find(({ key }) => key === field);
  if (!item) return null;
  const otps = clv.imported?.otps[field] ?? [];
  return (
    <View style={{ gap: 10, paddingTop: 12, borderTopWidth: 1, borderColor: theme.line }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <Text bold>Khóa 2FA của {groupOf(field)}</Text>
        <Pill tone={item.state === 'ok' ? 'ok' : 'bad'}>{item.state === 'ok' ? '✓ Đã có' : item.state === 'wrong' ? '✕ Không đúng' : '✕ Chưa có'}</Pill>
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button size={14} disabled={clv.isLocked} onPress={() => clv.scanQr(field)} style={{ minHeight: 46, flex: 1 }}>Quét mã QR</Button>
        <Button size={14} disabled={clv.isLocked} onPress={() => clv.pickFiles(field)} style={{ minHeight: 46, flex: 1 }}>Chọn ảnh, file</Button>
      </View>
      {otps.length > 0 && (
        <View accessibilityRole="radiogroup" style={{ gap: 8 }}>
          <Text size={13}>Mã nào của {groupOf(field)}?</Text>
          {otps.map(({ secret, title }) => (
            <Choice key={secret} isPicked={clv.draft.values[field] === secret} onPress={() => clv.setField(field, secret)}>{title}</Choice>
          ))}
        </View>
      )}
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
  useEffect(() => { if (message?.tone === 'bad') list.current?.scrollTo({ y: 0, animated: true }); }, [message]);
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
              <Text muted size={13}>{isSaved ? 'App dùng được rồi.' : left ? `Còn thiếu ${left} mục. Điền đủ mới xem giờ và chấm công được: chọn file để app tự điền, hoặc đóng lại rồi gõ tay.` : 'Lưu xong là dùng được.'}</Text>
            </View>
            <Button onPress={() => close()} style={{ minHeight: 44 }}>Đóng</Button>
          </View>
          <ScrollView ref={list} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 12 }}>
            {message?.tone === 'bad' && <Notice tone="bad" onPress={clv.clearMessage}>{message.text}</Notice>}
            {strangers.length > 0 && <Notice tone="warn">Không dùng được: {strangers.map(({ name, problem }) => (problem ? `${name} (${problem})` : name)).join(', ')}. Cần file .ovpn, .env, hoặc ảnh có mã QR 2FA rõ nét.</Notice>}
            {!clv.canStartVpn && (
              <Card style={{ padding: 14, gap: 10 }}>
                <Text bold>Máy chưa có OpenVPN for Android</Text>
                <Text muted size={13}>App cần nó để tự bật VPN. Cài xong quay lại đây là được. Đừng nhầm với OpenVPN Connect.</Text>
                <Button onPress={() => clv.setup.find(({ key }) => key === 'vpnApp').open()} style={{ minHeight: 46 }}>Mở CH Play để cài</Button>
              </Card>
            )}
            <Nudge isOn={!profile}><FileSlot
              title="1. VPN: file .ovpn" isMissing={!profile} disabled={isLocked} onPress={() => clv.pickFiles()}
              detail="Bắt buộc. File công ty cấp để kết nối VPN." pill={profile ? ['ok', `✓ ${profile}`] : ['bad', '✕ Chưa có']}
            ><OtpSlot clv={clv} field="VPN_TOTP_SECRET" /></FileSlot></Nudge>
            <FileSlot
              title="2. Blueprint: file .env" disabled={isLocked} onPress={() => clv.pickFiles()}
              detail="Có thì app tự điền user, mật khẩu và khóa 2FA, cả của VPN. Chưa có thì tải file mẫu về điền." pill={env ? ['ok', `✓ Có ${env.count}/${FIELDS.length} mục`] : ['idle', 'Không bắt buộc']}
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
              <OtpSlot clv={clv} field="BLUEPRINT_TOTP_SECRET" />
            </FileSlot>
            <OtpHelp />
            <Text muted size={13}>Chọn nhiều file một lần cũng được. Không thấy file? Mở file trong Zalo, Drive hay app Tệp rồi chọn mở bằng clt-daily.</Text>
          </ScrollView>
          <View style={{ padding: 16, paddingTop: 12, paddingBottom: insets.bottom + 12, borderTopWidth: 1, borderColor: theme.line, backgroundColor: theme.card }}>
            {isSaved ? <Button primary onPress={() => close(onDone)}>Xong, kết nối</Button>
              : left ? <Button onPress={() => close()}>{`Gõ tay ${left} mục còn thiếu`}</Button>
                : <Button primary disabled={isLocked} onPress={clv.save}>Lưu</Button>}
          </View>
        </View>
      </KeyboardAvoidingView>
      ); }}</Sheet>
    </Modal>
  );
}
