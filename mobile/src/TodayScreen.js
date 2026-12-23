import { useState } from 'react';
import { Alert, Platform, Pressable, View } from 'react-native';
import { clock, duration, notes, shortDate, violations, weekday } from '../../lib/attendance-view.mjs';
import { localNow, siteDate } from './blueprint.mjs';
import { Live } from './motion';
import { nextStep, reminders, todayPlan } from './plan.mjs';
import { Button, Card, Pill, Text, Title, useTheme } from './ui';

const STAGES = { vpn: '1. VPN', login: '2. Đăng nhập', read: '3. Đọc giờ' };
const STATES = { idle: ['idle', 'Chưa'], running: ['running', 'Đang chạy'], ok: ['ok', '✓ Xong'], bad: ['bad', '✕ Lỗi'] };

function Status({ label, value: [tone, text] }) {
  return (
    <View style={{ flex: 1, padding: 12, gap: 4 }}>
      <Text muted size={12}>{label}</Text>
      <Pill tone={tone}>{text}</Pill>
    </View>
  );
}

function BigTime({ label, value, bad, plan }) {
  const theme = useTheme();
  const [background, color] = !value ? [theme.card, theme.muted] : theme.tones[bad ? 'bad' : 'ok'];
  return (
    <Card style={{ flex: 1, padding: 14, backgroundColor: background, borderColor: background }}>
      <Text size={13} color={color}>{label}</Text>
      <Text bold size={38} color={color} style={{ fontVariant: ['tabular-nums'] }}>{clock(value)}</Text>
      {plan && !/^\d/.test(plan[1]) && <Pill tone={plan[0]}>{plan[1]}</Pill>}
    </Card>
  );
}

function DayRow({ day, leaves, today, isFirst }) {
  const theme = useTheme();
  const { lateIn, earlyOut } = violations(day, leaves);
  const list = notes(day, leaves, today);
  const cell = (text, bad) => <Text bold={bad} color={bad ? theme.tones.bad[1] : undefined} style={{ flex: 1, textAlign: 'right', fontVariant: ['tabular-nums'] }}>{text}</Text>;
  return (
    <View style={{ paddingHorizontal: 14, paddingVertical: 10, borderTopWidth: isFirst ? 0 : 1, borderColor: theme.line, opacity: day.dyTpCd === 'B' ? 1 : 0.65 }}>
      <View style={{ flexDirection: 'row' }}>
        <Text style={{ flex: 1.8 }}>{shortDate(day.wrkDt)} <Text muted size={13}>{weekday(day.wrkDt)}</Text></Text>
        {cell(clock(day.atndTms), lateIn)}{cell(clock(day.lveTms), earlyOut)}{cell(duration(day))}
      </View>
      {list.length > 0 && <Text size={13} color={list.some(({ warn }) => warn) ? theme.tones.bad[1] : theme.muted}>{list.map(({ text }) => text).join(' · ')}</Text>}
    </View>
  );
}

function confirmPunch(label, onConfirm) {
  if (Platform.OS === 'web') return onConfirm();
  return Alert.alert(`${label}?`, 'Đây là chấm công thật, không hoàn tác được.', [{ text: 'Hủy', style: 'cancel' }, { text: label, onPress: onConfirm }]);
}

export function TodayScreen({ clv, onOpenBlueprint }) {
  const theme = useTheme();
  const [isMonthOpen, setMonthOpen] = useState(false);
  const { attendance, holidays, isAutoOn, now, busy, isLocked, stages, isVpnOn } = clv;
  const isAuto = isAutoOn && !clv.isBlocked;
  const isConnected = Object.values(stages).every((state) => state === 'ok');
  const today = siteDate(now.date);
  const day = attendance?.days.find((entry) => entry.wrkDt === today);
  const wrong = day ? violations(day, attendance.leaves) : {};
  const plan = todayPlan({ attendance, holidays, isOn: isAutoOn, ...now });
  const coming = reminders({ attendance, holidays: clv.autoHolidays });
  const direction = day?.atndTms ? 'out' : 'in';
  const label = direction === 'in' ? 'Chấm vào' : day.lveTms ? 'Chấm ra lại' : 'Chấm ra';
  const headline = !day ? 'Chưa đọc được giờ hôm nay' : !day.atndTms ? 'Chưa chấm vào' : !day.lveTms ? 'Đã chấm vào, chưa chấm ra' : 'Đã có giờ vào và giờ ra';
  const past = attendance?.days.filter((entry) => entry.wrkDt <= today).reverse() ?? [];

  return (
    <>
      <Text accessibilityRole="header" bold size={24}>{headline}</Text>
      <Text muted>{weekday(today)}, {shortDate(today)}/{today.slice(6)}{day?.wrkShft ? ` · Ca ${day.wrkShft}` : ''}{plan.off ? ` · ${plan.off}` : ''}</Text>

      <View style={{ flexDirection: 'row', gap: 12, marginVertical: 16 }}>
        <BigTime label="Giờ vào" value={day?.atndTms} bad={wrong.lateIn} plan={plan.punchIn} />
        <BigTime label="Giờ ra" value={day?.lveTms} bad={wrong.earlyOut} plan={plan.punchOut} />
      </View>

      <Button primary={Boolean(day)} size={18} disabled={isLocked || !day} onPress={() => confirmPunch(label, () => clv.punch(direction))} style={{ minHeight: 60 }}>{label}</Button>
      <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
        {busy && !isLocked ? <Button onPress={clv.stop} style={{ flex: 1 }}>Dừng</Button>
          : <Button primary={!day} disabled={isLocked} onPress={clv.refresh} style={{ flex: 1 }}>{isConnected ? 'Làm mới' : 'Kết nối'}</Button>}
        <Button disabled={isLocked} onPress={onOpenBlueprint} style={{ flex: 1 }}>Mở Blueprint</Button>
      </View>

      <Card style={{ marginTop: 16 }}>
        <View style={{ flexDirection: 'row' }}>
          {Object.entries(STAGES).map(([key, name]) => <Status key={key} label={name} value={STATES[stages[key]]} />)}
        </View>
        <View style={{ paddingHorizontal: 12, paddingBottom: 12 }}>
          {isAuto && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 2 }}>
              <Live color={theme.tones.ok[1]} />
              <Text bold size={14} color={theme.tones.ok[1]}>{clv.isSkipped ? 'Tự chấm đang bật, bỏ qua hôm nay' : 'Tự chấm đang bật'}</Text>
            </View>
          )}
          <Text muted size={13}>
            VPN: {isVpnOn ? 'đang bật' : 'đang tắt'}{isAuto ? '' : ` · Tự chấm: ${clv.isBlocked ? 'đã dừng' : 'đang tắt'}`}
            {attendance ? ` · Đọc lúc ${localNow(attendance.readAt).time}` : ''}
          </Text>
          <Text muted size={13}>Tiếp theo: <Text bold size={13}>{clv.isBlocked ? 'Sửa tài khoản rồi lưu lại' : nextStep({ plan, isOn: isAutoOn, coming, ...now })}</Text></Text>
        </View>
      </Card>
      <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
        {isVpnOn && clv.canStartVpn && <Button disabled={isLocked} onPress={clv.stopVpn} style={{ flex: 1 }}>Tắt VPN</Button>}
        <Button disabled={isLocked} onPress={clv.end} style={{ flex: 1 }}>{isVpnOn ? 'Kết thúc, tắt VPN' : 'Kết thúc'}</Button>
      </View>
      {!isVpnOn && !clv.canStartVpn && stages.vpn !== 'ok' && (
        <View style={{ gap: 10, marginTop: 10 }}>
          <Button onPress={clv.installVpnApp}>Cài OpenVPN for Android để app tự bật VPN</Button>
          <Button disabled={isLocked} onPress={clv.openVpn}>Chép mật khẩu, mở OpenVPN Connect</Button>
        </View>
      )}

      {day && (
        <>
          <Title>Tháng {today.slice(0, 2)}/{today.slice(6)}</Title>
          <Card>
            <View style={{ flexDirection: 'row', paddingHorizontal: 14, paddingTop: 10 }}>
              {['Ngày', 'Vào', 'Ra', 'Tổng'].map((name, index) => <Text key={name} muted size={12} style={{ flex: index ? 1 : 1.8, textAlign: index ? 'right' : 'left' }}>{name}</Text>)}
            </View>
            {(isMonthOpen ? past : past.slice(0, 3)).map((entry, index) => <DayRow key={entry.wrkDt} day={entry} leaves={attendance.leaves} today={today} isFirst={!index} />)}
          </Card>
          <Pressable accessibilityRole="button" onPress={() => setMonthOpen(!isMonthOpen)} style={{ minHeight: 48, justifyContent: 'center' }}>
            <Text bold style={{ textAlign: 'center' }}>{isMonthOpen ? 'Thu gọn' : 'Xem cả tháng'}</Text>
          </Pressable>
        </>
      )}

      <Title>Log hôm nay</Title>
      {clv.log.length === 0 ? <Text muted>Chưa có log.</Text> : (
        <>
          <Card style={{ paddingVertical: 6 }}>
            {clv.log.slice(0, 30).map(({ time, tone, text }, index) => (
              <View key={`${clv.log.length - index}`} style={{ flexDirection: 'row', gap: 10, paddingHorizontal: 14, paddingVertical: 5 }}>
                <Text muted size={13}>{time}</Text><LogText tone={tone}>{text}</LogText>
              </View>
            ))}
          </Card>
          <Button size={14} onPress={clv.clearLog} style={{ marginTop: 10, minHeight: 44 }}>Xóa log</Button>
        </>
      )}
    </>
  );
}

function LogText({ tone, children }) {
  const theme = useTheme();
  return <Text size={13} color={tone === 'bad' ? theme.tones.bad[1] : undefined} style={{ flex: 1 }}>{children}</Text>;
}
