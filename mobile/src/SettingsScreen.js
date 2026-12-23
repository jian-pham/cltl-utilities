import { Alert, Platform, Switch, View } from 'react-native';
import { Field } from './Field';
import { FIELDS, VPN_MODES } from './settings.mjs';
import { Button, Card, Checklist, Choice, Text, Title, useTheme } from './ui';

function confirmErase(onConfirm) {
  if (Platform.OS === 'web') return onConfirm();
  return Alert.alert('Xóa hết dữ liệu?', 'Ngắt VPN, rồi xóa tài khoản, file VPN, lịch, log và bản xem trong Documents. Giờ chấm công trên Blueprint giữ nguyên.',
    [{ text: 'Hủy', style: 'cancel' }, { text: 'Xóa', style: 'destructive', onPress: onConfirm }]);
}

export function SettingsScreen({ clv }) {
  const theme = useTheme();
  const { draft, isLocked: isBusy } = clv;
  const fields = (group) => FIELDS.filter((field) => field.group === group).map((field) => (
    <Field key={field.key} clv={clv} field={field} />
  ));
  return (
    <>
      <Text accessibilityRole="header" bold size={24}>Tài khoản và VPN</Text>
      <View style={{ marginTop: 14, gap: 10 }}>
        <Checklist items={clv.checklist} />
        <Button primary={!clv.isReady} disabled={isBusy} onPress={clv.openImport}>{clv.isReady ? 'Nhập lại từ file' : 'Nhập phần còn thiếu'}</Button>
      </View>

      <Title>Blueprint</Title>
      {fields('Blueprint')}
      <Title>VPN</Title>
      {fields('VPN')}
      <Text bold size={14} style={{ marginBottom: 6 }}>Cách ghép mật khẩu</Text>
      <View accessibilityRole="radiogroup" style={{ gap: 8 }}>
        {Object.entries(VPN_MODES).map(([mode, label]) => (
          <Choice key={mode} isPicked={draft.values.VPN_PASSWORD_MODE === mode} onPress={() => clv.setField('VPN_PASSWORD_MODE', mode)}>{label}</Choice>
        ))}
      </View>

      <View style={{ flexDirection: 'row', gap: 10, marginTop: 20 }}>
        <Button disabled={isBusy} onPress={clv.test} style={{ flex: 1 }}>Thử</Button>
        <Button primary disabled={isBusy} onPress={clv.save} style={{ flex: 2 }}>Lưu</Button>
      </View>
      {clv.isDirty && <Text bold size={13} color={theme.tones.warn[1]} style={{ marginTop: 8 }}>Có thay đổi chưa lưu.</Text>}
      <Text muted size={13} style={{ marginTop: 8 }}>App dùng bản lưu trong thư mục riêng, app khác không đọc được. Gỡ app là mất bản này.</Text>

      {clv.isReady && (
        <>
          <Title>File đã lưu</Title>
          <Card style={{ padding: 14, gap: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ flex: 1 }}>
                <Text bold>Để bản xem trong Documents</Text>
                <Text muted size={13}>File VPN và file env, mỗi user một thư mục. Có mật khẩu bên trong, đừng gửi cho ai.</Text>
              </View>
              <Switch
                accessibilityLabel="Để bản xem trong Documents" value={clv.isCopyOn} disabled={isBusy} onValueChange={clv.setCopy}
                trackColor={{ false: theme.line, true: theme.action }} thumbColor="#ffffff"
              />
            </View>
            {clv.isCopyOn && (clv.copyPath
              ? <><Text size={14} color={theme.action}>{clv.copyPath}</Text><Button onPress={clv.openCopy}>Mở thư mục</Button></>
              : <><Text size={14} color={theme.tones.bad[1]}>Chưa ghi được. Nếu vừa cài lại app, xóa thư mục Documents/App/clt-daily cũ rồi thử lại.</Text><Button disabled={isBusy} onPress={() => clv.setCopy(true)}>Thử lại</Button></>)}
          </Card>
          <Title>Dùng OpenVPN Connect</Title>
          <Text muted size={13} style={{ marginBottom: 10 }}>Cách bật tay: OpenVPN Connect không nhận mật khẩu từ app khác nên phải dán.</Text>
          <View style={{ gap: 10 }}>
            <Button disabled={isBusy} onPress={clv.openProfile}>Đưa file VPN vào OpenVPN Connect (1 lần đầu)</Button>
            <Button disabled={isBusy} onPress={clv.openVpn}>Chép mật khẩu, mở OpenVPN Connect</Button>
          </View>
          <Button danger disabled={isBusy} onPress={() => confirmErase(clv.erase)} style={{ marginTop: 28 }}>Xóa hết dữ liệu trong app</Button>
        </>
      )}
    </>
  );
}
