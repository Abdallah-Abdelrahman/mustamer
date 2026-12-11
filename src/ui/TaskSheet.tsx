import { ArrowRight, Check, Play, Star } from 'lucide-react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { applyEvent } from '../core/actions';
import { addDays, formatMin, weekday, type PlanDate } from '../core/calendar';
import { liveActivities, saveOneOff } from '../core/library';
import { addMoved, addTask, editTask, removeTask, setHighlight, type DayPlan, type PlanContext, type PlanItem } from '../core/plan';
import { resolveTiming, type Prayer } from '../core/prayer';
import { BUILTIN_SOUNDS } from '../core/sounds';
import { repo } from './db';
import { DAY_NAMES, hhmm, PRAYERS } from './fields';
import { addMin, Btn, Chip, confirm, ErrorText, Group, Kicker, nextFreeSlot, Row, Segmented, Sheet, SlotPicker, toast } from './kit';
import { C, R, s } from './theme';
import { planOf, slotOf, type Day } from './Today';

const MIN = 60_000;
const minutesOf = (i?: PlanItem) => (i?.plannedStart && i.plannedEnd ? Math.round((+i.plannedEnd - +i.plannedStart) / MIN) : undefined);

const nextFree = (plan: DayPlan, date: PlanDate, today: PlanDate, skipId?: string) =>
  nextFreeSlot(
    date === today ? hhmm(new Date()) : '09:00',
    plan.items.filter((x) => x.plannedStart && x.id !== skipId).map((x) => [hhmm(x.plannedStart!), hhmm(x.plannedEnd!)]),
  );

const soundName = (id?: string) => [...BUILTIN_SOUNDS, ...repo.sounds()].find((x) => x.id === id)?.name ?? '';

// F16 SH-1 new task, F17 SH-1b edit, F67 SH-1c around a prayer, F24 AL-3 inline error, F22 AL-1 toast, F23 AL-2 confirm.
// One task in today's or tomorrow's plan; the template is not touched [S21, S22, D25].
export function TaskSheet({ day, ctx, item, close }: { day: Day; ctx: PlanContext; item?: PlanItem; close: () => void }) {
  const { plan, date, today } = day;
  const lib = repo.library()!;
  const [title, setTitle] = useState(item?.title ?? '');
  const [activityId, setActivityId] = useState(item?.activityId);
  const own = lib.activities.find((a) => a.id === activityId)?.defaultDurationMin;
  const [start, setStart] = useState(item?.plannedStart ? hhmm(item.plannedStart) : '');
  const [length, setLength] = useState(minutesOf(item) ?? own ?? 30);
  const [error, setError] = useState<{ title?: string; start?: string }>({});
  // Around a prayer: stored as {prayer, offsetMin} and re-resolved when prayer times change [D12].
  const [around, setAround] = useState(!!item?.timing);
  const [prayer, setPrayer] = useState<Prayer>(item?.timing?.prayer ?? 'maghrib');
  const [offset, setOffset] = useState(item?.timing?.offsetMin ?? 0);
  const [offsetOpen, setOffsetOpen] = useState(false);
  const prayerStart = resolveTiming(date, { prayer, offsetMin: offset }, ctx.timeZone, ctx.prayers);
  const slot = () =>
    around ? { start: prayerStart, end: new Date(+prayerStart + length * MIN) } : start ? slotOf(date, start, addMin(start, length)) : undefined;
  const done = (err?: string) => (err ? setError({ start: err }) : close());

  const submit = () => {
    if (!title.trim()) return setError({ title: 'Name the task.' });
    const sl = slot();
    if (!sl) return setError({ start: 'Set a start time.' });
    const timing = around ? { prayer, offsetMin: offset } : undefined;
    done(day.save(item ? editTask(plan, ctx, item.id, { title, slot: sl, timing }) : addTask(plan, ctx, { title, activityId, timing, ...sl }, new Date())));
  };

  const moveToTomorrow = (i: PlanItem) => {
    const tomorrow = addDays(date, 1);
    const before = { today: plan, tomorrow: planOf(tomorrow) };
    repo.savePlan(addMoved(before.tomorrow, [i]));
    day.save(removeTask(plan, i.id));
    close();
    toast(`${i.title} moved to tomorrow`, () => {
      repo.savePlan(before.tomorrow);
      day.save(before.today);
    });
  };

  return (
    <Sheet title={item ? item.title : 'New task'} onCancel={close} action={{ label: 'Save', onPress: submit }}>
      {(!item || !item.activityId) && (
        <>
          <TextInput
            style={s.input}
            value={title}
            onChangeText={(t) => {
              setTitle(t);
              setError({});
            }}
            placeholder="What, like Call mum"
            placeholderTextColor={C.muted}
            accessibilityLabel="Task title"
          />
          <ErrorText>{error.title}</ErrorText>
        </>
      )}
      {!item && liveActivities(lib).length > 0 && (
        <>
          <Kicker>From library</Kicker>
          <View style={s.row}>
            {liveActivities(lib).map((a) => (
              <Chip
                key={a.id}
                label={a.name}
                on={activityId === a.id}
                onPress={() => {
                  setActivityId(a.id);
                  setTitle(a.name);
                  setLength(a.defaultDurationMin);
                  setError({});
                }}
              />
            ))}
          </View>
        </>
      )}
      <Kicker>When</Kicker>
      <Segmented options={['Fixed time', 'Around a prayer'] as const} value={around ? 'Around a prayer' : 'Fixed time'} onChange={(v) => setAround(v === 'Around a prayer')} />
      {around && (
        <View style={s.row}>
          {PRAYERS.map(([p, name]) => (
            <Chip key={p} label={name} on={prayer === p} onPress={() => setPrayer(p)} />
          ))}
        </View>
      )}
      <SlotPicker
        start={around ? hhmm(prayerStart) : start}
        length={length}
        own={own ?? minutesOf(item)}
        suggest={nextFree(plan, date, today, item?.id)}
        error={error.start}
        day={around ? (date === today ? 'today' : 'tomorrow') : undefined}
        startRow={around ? <Row label="Starts" value={offsetText(offset)} valueColor={C.gold} onPress={() => setOffsetOpen(true)} /> : undefined}
        onChange={(st, len) => {
          if (!around) setStart(st);
          setLength(len);
          setError({});
        }}
      />
      {offsetOpen && (
        <OffsetSheet
          value={offset}
          onCancel={() => setOffsetOpen(false)}
          onDone={(m) => {
            setOffset(m);
            setOffsetOpen(false);
          }}
        />
      )}
      <Group>
        <Row label="Sound" value={soundName(lib.activities.find((a) => a.id === activityId)?.soundId ?? repo.settings()!.defaultSounds.task)} />
      </Group>

      {item && (
        <Group>
          {date === today && item.outcome === 'pending' && (
            <Row
              label={item.actualStart || item.before ? 'Mark done' : 'Start now'}
              icon={item.actualStart || item.before ? Check : Play}
              onPress={() => done(day.save(applyEvent(plan, { kind: item.actualStart || item.before ? 'done' : 'start', itemId: item.id, at: new Date() })))}
            />
          )}
          {!item.isHighlight && date === today && (
            <Row
              label="Make this the Highlight"
              icon={Star}
              onPress={() => {
                const sl = slot();
                if (!sl) return setError({ start: 'Set a start time.' });
                done(day.save(setHighlight(plan, ctx, { itemId: item.id, ...sl })));
              }}
            />
          )}
          {date === today && item.outcome === 'pending' && !item.actualStart && <Row label="Move to tomorrow" icon={ArrowRight} onPress={() => moveToTomorrow(item)} />}
        </Group>
      )}

      {!activityId && (
        // A one-off task, saved to the library with one tap [S22, D62].
        <Btn
          kind="text"
          title="Save to library"
          onPress={() => {
            const r = saveOneOff(lib, title, length, repo.settings()!.defaultSounds.task);
            if (typeof r === 'string') return setError({ title: r });
            repo.saveLibrary(r.lib);
            setActivityId(r.activity.id);
            if (item) day.save({ ...plan, items: plan.items.map((i) => (i.id === item.id ? { ...i, activityId: r.activity.id } : i)) });
            toast(`${title} saved to library`);
          }}
        />
      )}
      {item && (
        <Btn
          kind="destructive"
          title="Delete from this day"
          onPress={() =>
            confirm(
              `Delete ${item.title}?`,
              `Only from ${date === today ? 'today' : 'tomorrow'}.${item.entryId ? ` Your ${DAY_NAMES[weekday(date)]} template keeps it.` : ''}`,
              'Delete',
              () => done(day.save(removeTask(plan, item.id))),
            )
          }
        />
      )}
    </Sheet>
  );
}

const offsetText = (m: number) => (m === 0 ? 'at the prayer' : `${formatMin(Math.abs(m))} ${m > 0 ? 'after' : 'before'}`);

// F67: minutes before or after the prayer on a wheel (iOS countdown), 5-min steps.
function OffsetSheet({ value, onCancel, onDone }: { value: number; onCancel: () => void; onDone: (m: number) => void }) {
  const [mins, setMins] = useState(Math.abs(value));
  const [after, setAfter] = useState(value >= 0);
  const shown = new Date();
  shown.setHours(Math.floor(mins / 60), mins % 60, 0, 0);
  return (
    <Sheet title="Starts" onCancel={onCancel} action={{ label: 'Done', onPress: () => onDone(after ? mins : -mins) }} scroll={false}>
      <DateTimePicker
        mode="countdown"
        display="spinner"
        minuteInterval={5}
        themeVariant="dark"
        textColor={C.text}
        value={shown}
        onValueChange={(_, d) => setMins(d.getHours() * 60 + d.getMinutes())}
        style={{ backgroundColor: C.s2, borderRadius: R.button }}
      />
      <Segmented options={['before', 'after'] as const} value={after ? 'after' : 'before'} onChange={(x) => setAfter(x === 'after')} />
    </Sheet>
  );
}

// F21 SH-5: pick a planned task or type one, then a time slot. Today's fallback when Reflect was skipped [S81, D56].
export function HighlightSheet({ day, ctx, close }: { day: Day; ctx: PlanContext; close: () => void }) {
  const { plan, date, today } = day;
  const [pickId, setPickId] = useState<string>();
  const [title, setTitle] = useState('');
  const [start, setStart] = useState('');
  const [length, setLength] = useState(60);
  const [error, setError] = useState('');

  const submit = () => {
    if (!pickId && !title.trim()) return setError('Pick a task or type one.');
    if (!start) return setError('Set a start time.');
    const sl = slotOf(date, start, addMin(start, length));
    const err = day.save(setHighlight(plan, ctx, pickId ? { itemId: pickId, ...sl } : { title, ...sl }));
    if (err) setError(err);
    else close();
  };

  return (
    <Sheet
      title={
        <View style={[s.row, { gap: 6 }]}>
          <Star size={15} color={C.text} />
          <Text style={[s.headline, { fontSize: 15 }]}>Today&apos;s Highlight</Text>
        </View>
      }
      onCancel={close}
      action={{ label: 'Set', onPress: submit }}
    >
      {plan.items.length > 0 && (
        <>
          <Kicker>Pick a task</Kicker>
          <View style={s.row}>
            {plan.items.map((i) => (
              <Chip
                key={i.id}
                label={i.title}
                on={pickId === i.id}
                onPress={() => {
                  setPickId(i.id);
                  setTitle('');
                  setError('');
                  if (i.plannedStart) {
                    setStart(hhmm(i.plannedStart));
                    setLength(minutesOf(i)!);
                  }
                }}
              />
            ))}
          </View>
        </>
      )}
      <TextInput
        style={s.input}
        value={title}
        onChangeText={(t) => {
          setTitle(t);
          setPickId(undefined);
          setError('');
        }}
        placeholder="or: what matters most today?"
        placeholderTextColor={C.muted}
        accessibilityLabel="Highlight title"
      />
      <SlotPicker
        start={start}
        length={length}
        own={minutesOf(plan.items.find((i) => i.id === pickId))}
        suggest={nextFree(plan, date, today, pickId)}
        error={error}
        onChange={(st, len) => {
          setStart(st);
          setLength(len);
          setError('');
        }}
      />
    </Sheet>
  );
}
