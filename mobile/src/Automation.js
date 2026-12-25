// Automatic punching: on or off, at what times, and what it does today.
import { Switch, View } from 'react-native';
import { clock, LATEST_IN } from '../../lib/attendance-view.mjs';
import { IN_FROM, IN_UNTIL, OUT_FROM, OUT_UNTIL, OUTCOMES } from '../../lib/punch-rules.mjs';
import { Live } from './motion';
import { isDesktopTime, movedTime, TIMES } from './plan.mjs';
import { Button, Card, Pill, Text, Title, useTheme } from './ui';

function AutoCard({ clv }) {
  const theme = useTheme();
  const { isAutoOn, isBlocked, lastCheck, attendance, now, times } = clv;
  const day = attendance?.days.find((entry) => entry.wrkDt === attendance.today);
  const row = (name, value) => (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingHorizontal: 14, paddingVertical: 9, borderTopWidth: 1, borderColor: theme.line }}>
      <Text muted size={14}>{name}</Text><Text size={14} style={{ flexShrink: 1, textAlign: 'right' }}>{value}</Text>
    </View>
  );
  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', padding: 14, gap: 12 }}>
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text bold size={17}>Tự chấm</Text>
            {isAutoOn && !isBlocked && <Live color={theme.tones.ok[1]} />}
          </View>
          <Text muted size={13}>{`Tới ${times.in} và ${times.out} app tự bật VPN, đăng nhập và chấm, không cần mở app. Chấm xong có thông báo.`}</Text>
        </View>
        <Switch
          accessibilityLabel="Tự chấm" value={isAutoOn} disabled={clv.isLocked || !clv.isReady} onValueChange={clv.setAuto}
          trackColor={{ false: theme.line, true: theme.action }} thumbColor="#ffffff"
        />
      </View>
      {isBlocked && <View style={{ paddingHorizontal: 14, paddingBottom: 12 }}><Pill tone="bad">Đã dừng: sai đăng nhập hoặc không có quyền</Pill></View>}
      {row(`Chấm vào (${IN_FROM} – ${IN_UNTIL})`, day?.atndTms ? `Đã có ${clock(day.atndTms)}` : clv.isSkipped ? 'Bỏ qua hôm nay' : isAutoOn ? `Tự chấm lúc ${times.in}` : 'Chưa chấm')}
      {row(`Chấm ra (${OUT_FROM} – ${OUT_UNTIL})`, day?.lveTms ? `Đã có ${clock(day.lveTms)}` : clv.isSkipped ? 'Bỏ qua hôm nay' : isAutoOn ? `Tự chấm lúc ${times.out}` : 'Chưa chấm')}
      {row('Kiểm tra gần nhất', lastCheck ? `${lastCheck.time} · ${OUTCOMES[lastCheck.outcome]?.[1] ?? ''}` : `Hôm nay (${now.date.slice(8)}/${now.date.slice(5, 7)}) chưa kiểm tra`)}
      {isAutoOn && !isBlocked && (
        <View style={{ padding: 14, paddingTop: 6 }}>
          <Button onPress={() => clv.setSkipped(!clv.isSkipped)} style={{ minHeight: 46 }}>{clv.isSkipped ? 'Hôm nay tự chấm lại' : 'Bỏ qua hôm nay'}</Button>
        </View>
      )}
    </Card>
  );
}

/** The time of one punch, moved with buttons, so that it can never be outside the punch hours. */
function TimeCard({ clv, direction, label, from, until }) {
  const theme = useTheme();
  const time = clv.times[direction];
  const step = (by) => {
    const next = movedTime(direction, time, by);
    return (
      <Button key={by} disabled={next === time} onPress={() => clv.setTime(direction, next)} style={{ flex: 1, paddingHorizontal: 4 }}>{by > 0 ? `+${by}` : `−${-by}`}</Button>
    );
  };
  const warning = direction === 'in' && time > LATEST_IN ? `Sau ${LATEST_IN} là bị tính đi trễ.`
    : isDesktopTime(time) ? 'Dễ trùng lúc bản Windows cũng tự chấm. Nên lệch 1–2 phút.' : null;
  return (
    <Card style={{ padding: 14, gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Text bold>{label}</Text>
          <Text muted size={13}>Trong khung {from} – {until}</Text>
        </View>
        <Text bold size={28} accessibilityLiveRegion="polite" style={{ fontVariant: ['tabular-nums'] }}>{time}</Text>
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>{[-15, -1, 1, 15].map(step)}</View>
      {warning && <Text bold size={13} color={theme.tones.warn[1]}>{warning}</Text>}
    </Card>
  );
}

export function Automation({ clv }) {
  const { times } = clv;
  const isDefault = times.in === TIMES.in && times.out === TIMES.out;
  return (
    <>
      <AutoCard clv={clv} />
      <Title>Giờ tự chấm</Title>
      <View style={{ gap: 10 }}>
        <TimeCard clv={clv} direction="in" label="Chấm vào" from={IN_FROM} until={IN_UNTIL} />
        <TimeCard clv={clv} direction="out" label="Chấm ra" from={OUT_FROM} until={OUT_UNTIL} />
        <Text muted size={13}>Nút cộng trừ tính bằng phút, đổi là lưu ngay.</Text>
        {!isDefault && <Button onPress={() => { clv.setTime('in', TIMES.in); clv.setTime('out', TIMES.out); }}>Về mặc định ({TIMES.in} và {TIMES.out})</Button>}
      </View>
    </>
  );
}
