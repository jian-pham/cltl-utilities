// Everything on the phone that has to be switched on, each with its state and a shortcut to the right page.
import { Switch, View } from 'react-native';
import { Button, Card, Look, Pill, Text, Title, useTheme } from './ui';

const STATES = { ok: ['ok', '✓ Đã bật'], missing: ['bad', '✕ Chưa bật'], unknown: ['warn', 'Tự kiểm tra'] };

function Step({ item: { title, why, how, state, label, open }, number }) {
  const theme = useTheme();
  return (
    <Card style={{ padding: 14, gap: 8, borderColor: state === 'missing' ? theme.tones.bad[1] : theme.line }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <Text bold style={{ flexShrink: 1 }}>{number}. {title}</Text>
        <Pill tone={STATES[state][0]}>{STATES[state][1]}</Pill>
      </View>
      <Text muted size={13}>{why}</Text>
      {state !== 'ok' && <Text size={13}>{how}</Text>}
      {state !== 'ok' && open && <Button primary={state === 'missing'} onPress={open} style={{ minHeight: 46 }}>{label}</Button>}
    </Card>
  );
}

function Option({ title, detail, value, disabled, onChange }) {
  const theme = useTheme();
  return (
    <Card style={{ flexDirection: 'row', alignItems: 'center', padding: 14, gap: 12 }}>
      <View style={{ flex: 1 }}>
        <Text bold>{title}</Text>
        <Text muted size={13}>{detail}</Text>
      </View>
      <Switch
        accessibilityLabel={title} value={value} disabled={disabled} onValueChange={onChange}
        trackColor={{ false: theme.line, true: theme.action }} thumbColor="#ffffff"
      />
    </Card>
  );
}

export function SetupScreen({ clv }) {
  const theme = useTheme();
  const { setup } = clv;
  const missing = setup.filter(({ state }) => state === 'missing').length;
  const [background, color] = theme.tones[missing ? 'bad' : 'ok'];
  return (
    <>
      <Text accessibilityRole="header" bold size={24}>Cấu hình</Text>
      <Card style={{ padding: 14, marginVertical: 14, backgroundColor: background, borderColor: background }}>
        <Text bold size={17} color={color}>{missing ? `Còn ${missing} mục chưa bật` : '✓ Đã bật đủ'}</Text>
        <Text size={13} color={color}>{missing ? 'Bấm nút ở từng mục, bật xong quay lại đây là app tự cập nhật.' : 'App chạy được hết chức năng.'}</Text>
      </Card>
      <View style={{ gap: 10 }}>
        {setup.map((item, index) => <Step key={item.key} item={item} number={index + 1} />)}
      </View>

      <Title>Tùy chọn</Title>
      <View style={{ gap: 10 }}>
        <Option
          title="Tự kết nối khi mở app" detail="Tắt thì chỉ chạy khi bấm Kết nối hoặc Chấm, và Tự chấm cũng tắt."
          value={!clv.isManual} disabled={clv.isLocked || !clv.isReady} onChange={(isOn) => clv.setManual(!isOn)}
        />
        <Option
          title="Trạng thái trên thanh thông báo" detail="Cho biết app đang chạy và giờ chấm hôm nay, có nút chấm nhanh. Không tự chấm."
          value={clv.isStatusOn} onChange={clv.setStatus}
        />
      </View>
      <Look clv={clv} />
    </>
  );
}
