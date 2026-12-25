// Four pages: what has to be switched on in the phone, with a shortcut to the right page; automatic punching; the options; the look.
import { useState } from 'react';
import { Switch, View } from 'react-native';
import { Automation } from './Automation';
import { Button, Card, Look, Pill, Sections, Text, useTheme } from './ui';

const SECTIONS = { access: 'Quyền', automation: 'Automation', options: 'Tùy chọn', look: 'Giao diện' };
const STATES = { missing: ['bad', '✕ Chưa bật'], unknown: ['warn', 'Tự kiểm tra'] };

/** Something still to switch on, or to check by hand. */
function Step({ item: { title, why, how, state, label, open }, number }) {
  const theme = useTheme();
  return (
    <Card style={{ padding: 14, gap: 8, borderColor: state === 'missing' ? theme.tones.bad[1] : theme.line }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <Text bold style={{ flexShrink: 1 }}>{number}. {title}</Text>
        <Pill tone={STATES[state][0]}>{STATES[state][1]}</Pill>
      </View>
      <Text muted size={13}>{why}</Text>
      <Text size={13}>{how}</Text>
      {open && <Button primary={state === 'missing'} onPress={open} style={{ minHeight: 46 }}>{label}</Button>}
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

function Access({ setup, missing }) {
  const theme = useTheme();
  const todo = setup.filter(({ state }) => state !== 'ok');
  const done = setup.filter(({ state }) => state === 'ok');
  const [background, color] = theme.tones[missing ? 'bad' : 'ok'];
  return (
    <>
      <Card style={{ padding: 14, marginBottom: 14, backgroundColor: background, borderColor: background }}>
        <Text bold size={17} color={color}>{missing ? `Còn ${missing} mục chưa bật` : '✓ Đã bật đủ'}</Text>
        <Text size={13} color={color}>{missing ? 'Bấm nút ở từng mục, bật xong quay lại đây là app tự cập nhật.' : 'App chạy được hết chức năng.'}</Text>
      </Card>
      <View style={{ gap: 10 }}>
        {todo.map((item, index) => <Step key={item.key} item={item} number={index + 1} />)}
        {done.length > 0 && (
          <Card style={{ paddingHorizontal: 14, paddingVertical: 6 }}>
            {done.map(({ key, title }) => (
              <View key={key} accessible accessibilityLabel={`${title}: đã bật`} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10, paddingVertical: 6 }}>
                <Text muted size={14} style={{ flexShrink: 1 }}>{title}</Text>
                <Text bold size={13} color={theme.tones.ok[1]}>✓ Đã bật</Text>
              </View>
            ))}
          </Card>
        )}
      </View>
    </>
  );
}

export function SetupScreen({ clv }) {
  const [picked, setPicked] = useState('access');
  const { setup } = clv;
  const missing = setup.filter(({ state }) => state === 'missing').length;
  return (
    <>
      <Sections items={SECTIONS} counts={{ access: missing }} picked={picked} onPick={setPicked} />
      {picked === 'access' && <Access setup={setup} missing={missing} />}
      {picked === 'automation' && <Automation clv={clv} />}
      {picked === 'options' && <View style={{ gap: 10 }}>
        <Option
          title="Tự kết nối khi mở app" detail="Tắt thì chỉ chạy khi bấm Kết nối hoặc Chấm, và Tự chấm cũng tắt."
          value={!clv.isManual} disabled={clv.isLocked || !clv.isReady} onChange={(isOn) => clv.setManual(!isOn)}
        />
        <Option
          title="Trạng thái trên thanh thông báo" detail="Cho biết app đang chạy và giờ chấm hôm nay, có nút chấm nhanh. Vuốt bỏ thông báo là tắt VPN và tắt hẳn app."
          value={clv.isStatusOn} onChange={clv.setStatus}
        />
      </View>}
      {picked === 'look' && <Look clv={clv} />}
    </>
  );
}
