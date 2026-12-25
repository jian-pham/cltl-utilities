import { Alert, Platform, Pressable, useWindowDimensions, View } from 'react-native';
import { clock, shortDate, violations, weekday } from '../../lib/attendance-view.mjs';
import { localNow, siteDate } from './blueprint.mjs';
import { Live, PressTile } from './motion';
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

/** One of the two big times, and the button to punch it: `action` says what a press does, or is null when there is nothing to punch. Together they fill half of the screen. */
function BigTime({ label, value, bad, plan, action, disabled, onPress }) {
  const theme = useTheme();
  const { width, height } = useWindowDimensions();
  const [background, color] = !value ? [theme.card, theme.muted] : theme.tones[bad ? 'bad' : 'ok'];
  const tall = Math.max(140, (height / 2 - 12) / 2);
  const size = Math.round(Math.min(110, width * 0.25, tall * 0.55));
  return (
    <PressTile accessibilityLabel={`${label} ${clock(value)}${action ? `. ${action}` : ''}`} disabled={!action || disabled} onPress={onPress}>
      <Card style={{ minHeight: tall, padding: 16, backgroundColor: background, borderWidth: 2, borderColor: action && !disabled ? theme.action : value ? background : theme.line }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, minHeight: 26 }}>
          <Text bold size={17} color={color}>{label}</Text>
          {plan && !/^\d/.test(plan[1]) && <Pill tone={plan[0]}>{plan[1]}</Pill>}
        </View>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <Text bold size={size} maxFontSizeMultiplier={1} color={color} style={{ lineHeight: Math.round(size * 1.15), fontVariant: ['tabular-nums'] }}>{clock(value)}</Text>
        </View>
        {action && <Text bold size={15} color={disabled ? theme.muted : theme.action} style={{ textAlign: 'center' }}>{action}</Text>}
      </Card>
    </PressTile>
  );
}

/** Opens Blueprint's own page: a small browser window, drawn here so that no icon font is needed. */
function BlueprintIcon({ disabled, onPress }) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel="Mở Blueprint" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} hitSlop={4}
      style={({ pressed }) => ({ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderWidth: 1, borderColor: theme.line, backgroundColor: theme.card, opacity: disabled ? 0.5 : pressed ? 0.7 : 1 })}
    >
      <View style={{ width: 22, height: 18, borderWidth: 2, borderRadius: 4, borderColor: theme.action }}>
        <View style={{ height: 4, backgroundColor: theme.action }} />
      </View>
    </Pressable>
  );
}

function confirmPunch(
label, onConfirm) {
  if (Platform.OS === 'web') return onConfirm();
  return Alert.alert(`${label} lúc ${localNow().time.slice(0, 5)}?`, 'Đây là chấm công thật, không hoàn tác được.', [{ text: 'Hủy', style: 'cancel' }, { text: label, onPress: onConfirm }]);
}

export function TodayScreen({ clv, onOpenBlueprint }) {
  const theme = useTheme();
  const { attendance, holidays, isAutoOn, now, busy, isLocked, stages, isVpnOn } = clv;
  const isAuto = isAutoOn && !clv.isBlocked;
  const isConnected = Object.values(stages).every((state) => state === 'ok');
  const today = siteDate(now.date);
  const day = attendance?.days.find((entry) => entry.wrkDt === today);
  const wrong = day ? violations(day, attendance.leaves) : {};
  const plan = todayPlan({ attendance, holidays, isOn: isAutoOn, ...now });
  const coming = reminders({ attendance, holidays: clv.autoHolidays, times: clv.times });
  // A time in stays as it is; a time out can be sent again.
  const press = (direction, label) => ({ action: label && `Bấm để ${label.toLowerCase()}`, disabled: isLocked, onPress: () => confirmPunch(label, () => clv.punch(direction)) });
  const last = clv.log[0];
  const headline = !day ? 'Chưa đọc được giờ hôm nay' : !day.atndTms ? 'Chưa chấm vào' : !day.lveTms ? 'Đã chấm vào, chưa chấm ra' : 'Đã có giờ vào và giờ ra';

  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <BlueprintIcon disabled={isLocked} onPress={onOpenBlueprint} />
        <View style={{ flex: 1 }}>
          <Text accessibilityRole="header" bold size={20}>{headline}</Text>
          <Text muted>{weekday(today)}, {shortDate(today)}/{today.slice(6)}{day?.wrkShft ? ` · Ca ${day.wrkShft}` : ''}{plan.off ? ` · ${plan.off}` : ''}</Text>
        </View>
      </View>

      <View style={{ gap: 12, marginTop: 16 }}>
        <BigTime label="Giờ vào" value={day?.atndTms} bad={wrong.lateIn} plan={plan.punchIn} {...press('in', day && !day.atndTms ? 'Chấm vào' : null)} />
        <BigTime label="Giờ ra" value={day?.lveTms} bad={wrong.earlyOut} plan={plan.punchOut} {...press('out', !day?.atndTms ? null : day.lveTms ? 'Chấm ra lại' : 'Chấm ra')} />
      </View>

      {busy && !isLocked ? <Button onPress={clv.stop} style={{ marginTop: 10 }}>Dừng</Button>
        : !isConnected && <Button primary={!day} disabled={isLocked} onPress={clv.refresh} style={{ marginTop: 10 }}>Kết nối</Button>}

      <Card style={{ marginTop: 16 }}>
        <View style={{ flexDirection: 'row' }}>
          {Object.entries(STAGES).map(([key, name]) => <Status key={key} label={name} value={STATES[stages[key]]} />)}
        </View>
        <View style={{ paddingHorizontal: 12, paddingBottom: 12 }}>
          {(busy || last) && (
            <Text bold size={14} color={busy ? theme.tones.running[1] : theme.tones[last.tone === 'bad' ? 'bad' : 'ok'][1]} style={{ marginBottom: 4 }}>
              {busy ? `${busy}…` : `${last.time} · ${last.tone === 'bad' ? '✕' : '✓'} ${last.text}`}
            </Text>
          )}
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
          <Text muted size={13}>Tiếp theo: <Text bold size={13}>{clv.isBlocked ? 'Sửa tài khoản rồi lưu lại' : nextStep({ plan, isOn: isAutoOn, coming, times: clv.times, ...now })}</Text></Text>
        </View>
      </Card>
      <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
        {isVpnOn && clv.canStartVpn && <Button disabled={isLocked} onPress={clv.stopVpn} style={{ flex: 1 }}>Tắt VPN</Button>}
        <Button disabled={isLocked} onPress={clv.end} style={{ flex: 1 }}>{isVpnOn ? 'Kết thúc, tắt VPN' : 'Kết thúc'}</Button>
      </View>
      {!isVpnOn && !clv.canStartVpn && stages.vpn !== 'ok' && (
        <Button onPress={clv.installVpnApp} style={{ marginTop: 10 }}>Cài OpenVPN for Android để app tự bật VPN</Button>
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
