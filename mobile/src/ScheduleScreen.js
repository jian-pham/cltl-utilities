import { useState } from 'react';
import { Pressable, Switch, View } from 'react-native';
import { clock, duration, isoDate, lastShownDay, shortDate, violations, weekday, WEEKDAYS } from '../../lib/attendance-view.mjs';
import { groupHolidays, judge } from '../../lib/day-judge.mjs';
import { IN_FROM, IN_UNTIL, OUT_FROM, OUT_UNTIL, OUTCOMES } from '../../lib/punch-rules.mjs';
import { Live } from './motion';
import { REMIND_IN, REMIND_OUT } from './plan.mjs';
import { Button, Card, Pill, Text, Title, useTheme } from './ui';

const TONES = { success: 'ok', warning: 'warn', error: 'bad', holiday: 'festive', leave: 'warn', planned: 'running' };
const ICONS = { success: '✓', warning: '!', error: '✕', holiday: '★' };
const HEADS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

function AutoCard({ clv }) {
  const theme = useTheme();
  const { isAutoOn, isBlocked, lastCheck, attendance, now } = clv;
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
          <Text muted size={13}>{`Tới ${REMIND_IN} và ${REMIND_OUT} app tự bật VPN, đăng nhập và chấm, không cần mở app. Chấm xong có thông báo.`}</Text>
        </View>
        <Switch
          accessibilityLabel="Tự chấm" value={isAutoOn} disabled={clv.isLocked} onValueChange={clv.setAuto}
          trackColor={{ false: theme.line, true: theme.action }} thumbColor="#ffffff"
        />
      </View>
      {isBlocked && <View style={{ paddingHorizontal: 14, paddingBottom: 12 }}><Pill tone="bad">Đã dừng: sai đăng nhập hoặc không có quyền</Pill></View>}
      {row(`Chấm vào (${IN_FROM} – ${IN_UNTIL})`, day?.atndTms ? `Đã có ${clock(day.atndTms)}` : clv.isSkipped ? 'Bỏ qua hôm nay' : isAutoOn ? `Tự chấm lúc ${REMIND_IN}` : 'Chưa chấm')}
      {row(`Chấm ra (${OUT_FROM} – ${OUT_UNTIL})`, day?.lveTms ? `Đã có ${clock(day.lveTms)}` : clv.isSkipped ? 'Bỏ qua hôm nay' : isAutoOn ? `Tự chấm lúc ${REMIND_OUT}` : 'Chưa chấm')}
      {row('Kiểm tra gần nhất', lastCheck ? `${lastCheck.time} · ${OUTCOMES[lastCheck.outcome]?.[1] ?? ''}` : `Hôm nay (${now.date.slice(8)}/${now.date.slice(5, 7)}) chưa kiểm tra`)}
      {isAutoOn && !isBlocked && (
        <View style={{ padding: 14, paddingTop: 6 }}>
          <Button onPress={() => clv.setSkipped(!clv.isSkipped)} style={{ minHeight: 46 }}>{clv.isSkipped ? 'Hôm nay tự chấm lại' : 'Bỏ qua hôm nay'}</Button>
        </View>
      )}
    </Card>
  );
}

function Calendar({ clv }) {
  const theme = useTheme();
  const [step, setStep] = useState(0);
  const [picked, setPicked] = useState(null);
  const { attendance, holidays, now } = clv;
  const current = now.date.slice(0, 7).replace('-', '');
  const last = lastShownDay(now.date).slice(0, 7).replace('-', '');
  const months = Object.entries({ ...attendance.months, [current]: attendance })
    .filter(([key, month]) => month.days.length && key >= current && key <= last).sort(([a], [b]) => a - b);
  const index = Math.min(step, months.length - 1);
  const [key, { days, leaves }] = months[index];
  const context = { leaves, holidays, date: now.date, status: { state: clv.isAutoOn ? 'on' : 'off', lastCheck: clv.lastCheck } };
  const cells = [...Array((new Date(isoDate(days[0].wrkDt)).getUTCDay() + 6) % 7).fill(null), ...days];
  while (cells.length % 7) cells.push(null);
  const move = (by) => { setStep(index + by); setPicked(null); };
  const detail = picked && days.find((day) => day.wrkDt === picked);
  const label = detail && judge(detail, context);

  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 24, marginBottom: 10 }}>
        <Text accessibilityRole="header" bold size={18} style={{ flex: 1 }}>Tháng {key.slice(4)}/{key.slice(0, 4)}</Text>
        <Button disabled={index === 0} onPress={() => move(-1)} style={{ width: 48 }}>‹</Button>
        <Button disabled={index === months.length - 1} onPress={() => move(1)} style={{ width: 48 }}>›</Button>
      </View>
      <Card style={{ padding: 4 }}>
        <View style={{ flexDirection: 'row' }}>
          {HEADS.map((name) => <Text key={name} muted size={12} style={{ flex: 1, textAlign: 'center', paddingVertical: 6 }}>{name}</Text>)}
        </View>
        {Array.from({ length: cells.length / 7 }, (_, week) => (
          <View key={week} style={{ flexDirection: 'row' }}>
            {cells.slice(week * 7, week * 7 + 7).map((day, column) => {
              if (!day) return <View key={column} style={{ flex: 1, margin: 1.5, borderWidth: 2, borderColor: 'transparent' }} />;
              const { kind } = judge(day, context);
              const [background, color] = theme.tones[TONES[kind]] ?? ['transparent', kind === 'weekend' ? theme.muted : theme.text];
              const isToday = isoDate(day.wrkDt) === now.date;
              const { lateIn, earlyOut } = violations(day, leaves);
              return (
                <Pressable
                  key={column} accessibilityRole="button" accessibilityLabel={`${weekday(day.wrkDt)} ${shortDate(day.wrkDt)}`} onPress={() => setPicked(day.wrkDt)}
                  style={{ flex: 1, height: 58, margin: 1.5, paddingTop: 4, alignItems: 'center', borderRadius: 8, backgroundColor: background, borderWidth: 2, borderColor: day.wrkDt === picked ? theme.text : isToday ? theme.action : 'transparent' }}
                >
                  <Text bold size={14} color={color}>{Number(day.wrkDt.slice(3, 5))}{ICONS[kind] && <Text size={10} color={color}> {ICONS[kind]}</Text>}</Text>
                  {day.atndTms && <Text size={10} bold={lateIn} color={color} style={{ lineHeight: 12 }}>{clock(day.atndTms)}</Text>}
                  {day.lveTms && <Text size={10} bold={earlyOut} color={color} style={{ lineHeight: 12 }}>{clock(day.lveTms)}</Text>}
                </Pressable>
              );
            })}
          </View>
        ))}
      </Card>
      <View style={{ minHeight: 48, justifyContent: 'center', paddingTop: 8 }}>
        {detail ? (
          <Text>
            <Text bold>{weekday(detail.wrkDt)}, {shortDate(detail.wrkDt)}</Text>
            {[label.note, label.text || label.badge?.[1], (detail.atndTms || detail.lveTms) && `${clock(detail.atndTms)} → ${clock(detail.lveTms)} (${duration(detail)})`].filter(Boolean).map((text) => ` · ${text}`).join('')}
          </Text>
        ) : <Text muted size={14}>Bấm vào một ngày để xem chi tiết.</Text>}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        <Pill tone="ok">✓ Đúng giờ</Pill><Pill tone="warn">! Trễ, sớm, chờ duyệt</Pill><Pill tone="bad">✕ Thiếu giờ</Pill><Pill tone="festive">★ Lễ</Pill>
        <Pill tone="running">Sẽ tự chấm</Pill>
      </View>
    </>
  );
}

function Holidays({ clv }) {
  const theme = useTheme();
  const { holidays, now } = clv;
  const groups = groupHolidays(holidays, now.date);
  const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
  const short = (iso) => `${iso.slice(8)}/${iso.slice(5, 7)}`;
  return (
    <>
      <Title>Ngày lễ sắp tới</Title>
      {groups.length === 0 ? <Text muted>Không có ngày lễ nào trong 3 tháng tới.</Text> : (
        <Card>
          {groups.map(({ base, name, from, to, sources }, index) => (
            <View key={from} style={{ padding: 14, gap: 4, borderTopWidth: index ? 1 : 0, borderColor: theme.line }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                <Text bold style={{ flex: 1 }}>★ {from === to ? name : base}</Text>
                <Text muted size={13}>{daysBetween(now.date, from) > 0 ? `Còn ${daysBetween(now.date, from)} ngày` : 'Đang nghỉ'}</Text>
              </View>
              <Text muted size={13}>
                {from === to ? `${WEEKDAYS[new Date(from).getUTCDay()]}, ${short(from)}` : `${short(from)} – ${short(to)} · ${daysBetween(from, to) + 1} ngày`}
                {sources.has('company') ? ' · Công ty đã nhập' : sources.has('manual') ? ' · Tự nhập' : ' · Công ty chưa nhập'}
              </Text>
            </View>
          ))}
        </Card>
      )}
    </>
  );
}

export function ScheduleScreen({ clv }) {
  return (
    <>
      <AutoCard clv={clv} />
      {clv.attendance ? <Calendar clv={clv} /> : <Text muted style={{ marginTop: 20 }}>Chưa đọc được giờ hôm nay nên chưa có lịch.</Text>}
      <Holidays clv={clv} />
    </>
  );
}
