// The account: what is there and what is missing, the two forms, a test login, and the saved files.
import { useEffect, useRef, useState } from 'react';
import { Alert, Platform, Switch, View } from 'react-native';
import { Field } from './Field';
import { FIELDS, groupOf, VPN_MODES } from './settings.mjs';
import { Button, Card, Checklist, Choice, Pill, Sections, Text, useTheme } from './ui';

const SECTIONS = { summary: 'Tổng', Blueprint: 'Blueprint', VPN: 'VPN', test: 'Test', files: 'File' };

function confirmErase(onConfirm) {
  if (Platform.OS === 'web') return onConfirm();
  return Alert.alert('Xóa hết dữ liệu?', 'Ngắt VPN, rồi xóa tài khoản, file VPN, lịch, log và bản xem trong Documents. Giờ chấm công trên Blueprint giữ nguyên.',
    [{ text: 'Hủy', style: 'cancel' }, { text: 'Xóa', style: 'destructive', onPress: onConfirm }]);
}

function Summary({ clv }) {
  return (
    <View style={{ gap: 10 }}>
      <Checklist items={clv.checklist} />
      <Button primary={!clv.isReady} disabled={clv.isLocked} onPress={clv.openImport}>{clv.isReady ? 'Nhập lại từ file' : 'Nhập bằng file'}</Button>
      <Text muted size={13}>Nhận file .ovpn, .env và ảnh mã QR 2FA. Muốn gõ tay thì mở tab Blueprint và VPN.</Text>
      <Text muted size={13}>App dùng bản lưu trong thư mục riêng, app khác không đọc được. Gỡ app là mất bản này.</Text>
    </View>
  );
}

/** The fields of one group. Saving covers both groups. */
function Form({ clv, group, onSave, children }) {
  const theme = useTheme();
  return (
    <>
      {FIELDS.filter((field) => field.group === group).map((field) => <Field key={field.key} clv={clv} field={field} />)}
      {children}
      <Button primary disabled={clv.isLocked} onPress={onSave} style={{ marginTop: 20 }}>Lưu</Button>
      {clv.isDirty && <Text bold size={13} color={theme.tones.warn[1]} style={{ marginTop: 8 }}>Có thay đổi chưa lưu.</Text>}
    </>
  );
}

function VpnFile({ clv }) {
  const theme = useTheme();
  const name = clv.draft.profile?.name ?? clv.profileName;
  return (
    <Card style={{ padding: 14, gap: 10, marginBottom: 14, borderColor: name ? theme.line : theme.tones.bad[1] }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <Text bold>File VPN (.ovpn)</Text>
        <View style={{ flexShrink: 1 }}><Pill tone={name ? 'ok' : 'bad'}>{name ? `✓ ${name}` : '✕ Chưa có'}</Pill></View>
      </View>
      <Button primary={!name} disabled={clv.isLocked} onPress={() => clv.pickFiles()} style={{ minHeight: 46 }}>{name ? 'Chọn file khác' : 'Chọn file'}</Button>
    </Card>
  );
}

function VpnMode({ clv }) {
  return (
    <>
      <Text bold size={14} style={{ marginBottom: 6 }}>Cách ghép mật khẩu</Text>
      <View accessibilityRole="radiogroup" style={{ gap: 8 }}>
        {Object.entries(VPN_MODES).map(([mode, label]) => (
          <Choice key={mode} isPicked={clv.draft.values.VPN_PASSWORD_MODE === mode} onPress={() => clv.setField('VPN_PASSWORD_MODE', mode)}>{label}</Choice>
        ))}
      </View>
    </>
  );
}

function Test({ clv, onTest }) {
  return (
    <Card style={{ padding: 14, gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <Text bold>Đăng nhập thử Blueprint</Text>
        <Pill tone={clv.isVpnOn ? 'ok' : 'idle'}>{clv.isVpnOn ? 'VPN đang bật' : 'VPN đang tắt'}</Pill>
      </View>
      <Text muted size={13}>Dùng thông tin đang điền, kể cả chưa lưu. Không lưu gì và không chấm công. Ở ngoài công ty thì cần bật VPN trước.</Text>
      <Button primary disabled={clv.isLocked} onPress={onTest}>Thử đăng nhập</Button>
    </Card>
  );
}

function Files({ clv }) {
  const theme = useTheme();
  if (!clv.isReady) return <Text muted>Chưa lưu tài khoản nên chưa có file nào.</Text>;
  return (
    <>
      <Card style={{ padding: 14, gap: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ flex: 1 }}>
            <Text bold>Để bản xem trong Documents</Text>
            <Text muted size={13}>File VPN và file env, mỗi user một thư mục. Có mật khẩu bên trong, đừng gửi cho ai.</Text>
          </View>
          <Switch
            accessibilityLabel="Để bản xem trong Documents" value={clv.isCopyOn} disabled={clv.isLocked} onValueChange={clv.setCopy}
            trackColor={{ false: theme.line, true: theme.action }} thumbColor="#ffffff"
          />
        </View>
        {clv.isCopyOn && (clv.copyPath
          ? <><Text size={14} color={theme.action}>{clv.copyPath}</Text><Button onPress={clv.openCopy}>Mở thư mục</Button></>
          : <><Text size={14} color={theme.tones.bad[1]}>Chưa ghi được. Nếu vừa cài lại app, xóa thư mục Documents/App/clt-daily cũ rồi thử lại.</Text><Button disabled={clv.isLocked} onPress={() => clv.setCopy(true)}>Thử lại</Button></>)}
      </Card>
      <Button danger disabled={clv.isLocked} onPress={() => confirmErase(clv.erase)} style={{ marginTop: 28 }}>Xóa hết dữ liệu trong app</Button>
    </>
  );
}

export function SettingsScreen({ clv }) {
  const problems = clv.checklist.filter(({ state }) => state !== 'ok').map(({ key }) => groupOf(key));
  const [picked, setPicked] = useState(problems[0] ?? 'summary');
  /** Open the page where something is missing, unless this page has something missing itself. */
  const showMissing = (groups = problems) => { if (groups.length && !groups.includes(picked)) setPicked(groups[0]); };
  // The popup may have filled only a part.
  const wasOpen = useRef(clv.isImportOpen);
  useEffect(() => {
    if (wasOpen.current && !clv.isImportOpen) showMissing();
    wasOpen.current = clv.isImportOpen;
  }, [clv.isImportOpen]);
  const save = () => { showMissing(); clv.save(); };
  // A login with half an account only counts as a failed one.
  const test = () => {
    const missing = problems.filter((group) => group === 'Blueprint');
    if (missing.length) showMissing(missing);
    else clv.test();
  };
  const count = (group) => problems.filter((item) => item === group).length;
  return (
    <>
      <Sections items={SECTIONS} counts={{ Blueprint: count('Blueprint'), VPN: count('VPN') }} picked={picked} onPick={setPicked} />
      {picked === 'summary' && <Summary clv={clv} />}
      {picked === 'Blueprint' && <Form clv={clv} group="Blueprint" onSave={save} />}
      {picked === 'VPN' && <><VpnFile clv={clv} /><Form clv={clv} group="VPN" onSave={save}><VpnMode clv={clv} /></Form></>}
      {picked === 'test' && <Test clv={clv} onTest={test} />}
      {picked === 'files' && <Files clv={clv} />}
    </>
  );
}
