import { ArrowRight, Check, Play, Star, TriangleAlert } from 'lucide-react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { ActionSheetIOS, Text, TextInput, View } from 'react-native';
import { applyEvent } from '../core/actions';
import { addDays, formatMin, weekday, type PlanDate } from '../core/calendar';
import { liveActivities, saveOneOff, startAt } from '../core/library';
import { addTask, applySlide, addEveryWeek, addOneOff, asksEveryWeek, editTask, everyWeek, HIGHLIGHT_TIME_ERROR, highlightStart, highlightTimeError, newItem, plannedOf, moveInto, removeTask, resolveClash, setHighlight, swapClash, templateCopyFor, type Clash, type DayPlan, type PlanContext, type PlanItem, type Slot } from '../core/plan';
import { aroundText, isBefore, type AroundPrayer, type Prayer } from '../core/prayer';
import { BUILTIN_SOUNDS } from '../core/sounds';
import { repo } from './db';
import { DAY_NAMES, hhmm, PRAYERS } from './fields';
import { addMin, Btn, Chip, confirm, ErrorText, Group, Kicker, nextFreeSlot, Row, Segmented, Sheet, SlotPicker, TimeSheet, toast } from './kit';
import { C, R, s } from './theme';
import { contextOf, planOf, range, slotOf, type Day } from './Today';

const MIN = 60_000;
const minutesOf = (i?: PlanItem) => (i?.plannedStart && i.plannedEnd ? Math.round((+i.plannedEnd - +i.plannedStart) / MIN) : undefined);

// D79: the next free minute, rounded up to the next whole minute.
const nextMinute = () => new Date(Math.ceil(Date.now() / MIN) * MIN);
const nextFree = (plan: DayPlan, date: PlanDate, today: PlanDate, skipId?: string) =>
  nextFreeSlot(
    date === today ? hhmm(nextMinute()) : '09:00',
    plan.items.filter((x) => x.plannedStart && x.id !== skipId).map((x) => [hhmm(x.plannedStart!), hhmm(x.plannedEnd!)]),
  );

const soundName = (id?: string) => [...BUILTIN_SOUNDS, ...repo.sounds()].find((x) => x.id === id)?.name ?? '';

// F16 SH-1 new task, F17 SH-1b edit, F67 SH-1c after a prayer, F71 SH-1d before one, F72/F73 overlap check, F24 AL-3 inline error, F22 AL-1 toast, F23 AL-2 confirm.
// One task in today's or tomorrow's plan [S21, S22, D25]. F77 SH-1g: Save on a new task, or a new time or length,
// asks "Only this <Weekday>" (one-off) or "Every <Weekday>" (also the weekday's template) [D11].
export function TaskSheet({ day, ctx, item, close }: { day: Day; ctx: PlanContext; item?: PlanItem; close: () => void }) {
  const { plan, date, today } = day;
  const lib = repo.library()!;
  const [title, setTitle] = useState(item?.title ?? '');
  const [activityId, setActivityId] = useState(item?.activityId);
  const own = lib.activities.find((a) => a.id === activityId)?.defaultDurationMin;
  const [start, setStart] = useState(item?.plannedStart ? hhmm(item.plannedStart) : '');
  const [length, setLength] = useState(minutesOf(item) ?? own ?? 30);
  const [error, setError] = useState<{ title?: string; start?: string }>({});
  // Around a prayer: stored as {prayer, offsetMin, before} and re-resolved when prayer times change [D12].
  const [around, setAround] = useState(!!item?.timing);
  const [prayer, setPrayer] = useState<Prayer>(item?.timing?.prayer ?? 'maghrib');
  const [offset, setOffset] = useState(Math.abs(item?.timing?.offsetMin ?? 0));
  const [before, setBefore] = useState(!!item?.timing && isBefore(item.timing));
  const [offsetOpen, setOffsetOpen] = useState(false);
  const timing = { prayer, offsetMin: offset, before: before || undefined };
  const prayerStart = startAt(lib, ctx, timing, length);
  const slot = () =>
    around ? { start: prayerStart, end: new Date(+prayerStart + length * MIN) } : start ? slotOf(date, start, addMin(start, length)) : undefined;
  const done = (err?: string) => (err ? setError({ start: err }) : close());
  const sl = slot();
  const candidate = sl && { ...(item ?? newItem(date, ctx.timeZone, { title })), title, plannedStart: sl.start, plannedEnd: sl.end };
  const clash = candidate && resolveClash(plan, candidate);

  // `at`: a time picked from the overlap warning, always a fixed time; `slide`: the items Slide moves [D79].
  const submit = (at?: Slot, slide: PlanItem[] = []) => {
    if (!title.trim()) return setError({ title: 'Name the task.' });
    const sl = at ?? slot();
    if (!sl) return setError({ start: 'Set a start time.' });
    const t = around && !at ? timing : undefined;
    const base = applySlide(plan, slide);
    const task = { title, activityId, timing: t, ...sl };
    const next = item ? editTask(base, ctx, item.id, { title, slot: sl, timing: t }) : addTask(base, ctx, task, new Date());
    if (typeof next === 'string' || !asksEveryWeek(item, sl)) return done(day.save(next));
    const name = DAY_NAMES[weekday(date)];
    ActionSheetIOS.showActionSheetWithOptions(
      { title: `Save ${title.trim()}`, message: `Only this ${name}, or every ${name} from now on?`, options: [`Only this ${name}`, `Every ${name}`, 'Cancel'], cancelButtonIndex: 2, tintColor: C.gold },
      (i) => {
        if (i === 0) return done(day.save(item ? next : addOneOff(base, ctx, task, new Date())));
        if (i !== 1) return; // Cancel: back to the sheet
        const sound = repo.settings()!.defaultSounds.task;
        const r = item ? everyWeek(next, ctx, item.id, sound) : addEveryWeek(base, ctx, task, new Date(), sound);
        if (typeof r === 'string') return done(r);
        repo.saveLibrary(r.lib);
        done(day.save(r.plan));
      },
    );
  };

  const moveToTomorrow = (i: PlanItem, merge = false) => {
    const tomorrow = addDays(date, 1);
    const before = { today: plan, tomorrow: planOf(tomorrow) };
    repo.savePlan(moveInto(repo.plan(tomorrow), contextOf(tomorrow), i, merge));
    day.save(removeTask(plan, i.id));
    close();
    toast(`${i.title} moved to tomorrow`, () => {
      repo.savePlan(before.tomorrow);
      day.save(before.today);
    });
  };
  // F86 SH-1h (D20): asks first when tomorrow's template already has this activity; Cancel leaves it here.
  const askThenMove = (i: PlanItem) => {
    const tomorrow = addDays(date, 1);
    const copy = templateCopyFor(repo.plan(tomorrow), i.activityId, contextOf(tomorrow));
    if (!copy) return moveToTomorrow(i);
    askMove(i.title, tomorrow, copy.start, (merge) => moveToTomorrow(i, merge));
  };

  return (
    <Sheet title={item ? item.title : 'New task'} onCancel={close} action={clash ? undefined : { label: 'Save', onPress: () => submit() }}>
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
        startRow={around ? <Row label={before ? 'Ends' : 'Starts'} value={offsetText(timing)} valueColor={C.gold} onPress={() => setOffsetOpen(true)} /> : undefined}
        onChange={(st, len) => {
          if (!around) setStart(st);
          setLength(len);
          setError({});
        }}
      />
      {offsetOpen && (
        <OffsetSheet
          value={offset}
          before={before}
          onCancel={() => setOffsetOpen(false)}
          onDone={(m, b) => {
            setOffset(m);
            setBefore(b);
            setOffsetOpen(false);
          }}
        />
      )}
      {clash && (
        <ClashNote
          plan={plan}
          candidate={candidate}
          clash={clash}
          suggest={nextFree(plan, date, today, item?.id)}
          onSave={submit}
          onMove={(v) => {
            setAround(false);
            setStart(v);
            setError({});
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
          {date === today && item.outcome === 'pending' && !item.actualStart && <Row label="Move to tomorrow" icon={ArrowRight} onPress={() => askThenMove(item)} />}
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

// F67 "15 min after Maghrib ends", F71 "15 min before the adhan" [D12].
export const offsetText = (t: { prayer: Prayer; offsetMin: number; before?: boolean }) =>
  isBefore(t) ? `${t.offsetMin ? formatMin(Math.abs(t.offsetMin)) : 'right'} before the adhan` : aroundText(t);

// F67, F71: minutes after the prayer ends or before the adhan, on a wheel (iOS countdown) from 0 in 1-min steps [D79].
function OffsetSheet({ value, before, onCancel, onDone }: { value: number; before: boolean; onCancel: () => void; onDone: (m: number, before: boolean) => void }) {
  const [mins, setMins] = useState(value);
  const [b, setB] = useState(before);
  const shown = new Date();
  shown.setHours(Math.floor(mins / 60), mins % 60, 0, 0);
  return (
    <Sheet title={b ? 'Ends' : 'Starts'} onCancel={onCancel} action={{ label: 'Done', onPress: () => onDone(mins, b) }} scroll={false}>
      <DateTimePicker
        mode="countdown"
        display="spinner"
        minuteInterval={1}
        themeVariant="dark"
        textColor={C.text}
        value={shown}
        onValueChange={(_, d) => setMins(d.getHours() * 60 + d.getMinutes())}
        style={{ backgroundColor: C.s2, borderRadius: R.button }}
      />
      <Segmented options={['before', 'after'] as const} value={b ? 'before' : 'after'} onChange={(x) => setB(x === 'before')} />
    </Sheet>
  );
}

// F85 RF-2b, F86 SH-1h (D20): the task's activity is already in that day's plan from the template. Merge or a
// second session; Cancel calls nothing.
export function askMove(title: string, date: PlanDate, start: Date, onPick: (merge: boolean) => void) {
  const name = DAY_NAMES[weekday(date)];
  ActionSheetIOS.showActionSheetWithOptions(
    {
      title: `Move ${title}`,
      message: `It is already in ${name}'s plan at ${hhmm(start)}, from your template.`,
      options: [`Merge into ${name} ${hhmm(start)}`, 'Add a second session', 'Cancel'],
      cancelButtonIndex: 2,
      tintColor: C.gold,
    },
    (i) => i < 2 && onPick(i === 0),
  );
}

// F79, F21: Fixed time or Around a prayer for the Highlight, the same D12 rules as a task (F67, F71).
export type Around = { on: boolean; timing: AroundPrayer };
export const NO_AROUND: Around = { on: false, timing: { prayer: 'maghrib', offsetMin: 0 } };
export function AroundChoice({ value, onChange, accent }: { value: Around; onChange: (v: Around) => void; accent?: string }) {
  return (
    <>
      <Segmented options={['Fixed time', 'Around a prayer'] as const} value={value.on ? 'Around a prayer' : 'Fixed time'} onChange={(v) => onChange({ ...value, on: v === 'Around a prayer' })} />
      {value.on && (
        <View style={s.row}>
          {PRAYERS.map(([p, name]) => (
            <Chip key={p} label={name} color={accent} on={value.timing.prayer === p} onPress={() => onChange({ ...value, timing: { ...value.timing, prayer: p } })} />
          ))}
        </View>
      )}
    </>
  );
}
// F79, F21: the Starts or Ends row that replaces the start wheel, with its offset wheel.
export function AroundRow({ value, onChange }: { value: Around; onChange: (v: Around) => void }) {
  const [open, setOpen] = useState(false);
  const t = value.timing;
  return (
    <>
      <Row label={isBefore(t) ? 'Ends' : 'Starts'} value={offsetText(t)} valueColor={C.gold} onPress={() => setOpen(true)} />
      {open && (
        <OffsetSheet
          value={Math.abs(t.offsetMin)}
          before={isBefore(t)}
          onCancel={() => setOpen(false)}
          onDone={(m, b) => {
            setOpen(false);
            onChange({ ...value, timing: { prayer: t.prayer, offsetMin: m, before: b || undefined } });
          }}
        />
      )}
    </>
  );
}

// F72, F73: shown under the summary line as soon as the picked time overlaps; its buttons replace Save [D79].
// A task: Slide (when it can), Pick another time, Keep both (not for a swap, `keep` false: F94). A prayer is fixed:
// after it ends, before the adhan, or pick.
export function ClashNote({ plan, candidate, clash, suggest, onSave, onMove, keep = true }: { plan: DayPlan; candidate: PlanItem; clash: Clash; suggest: string; onSave: (at?: Slot, slide?: PlanItem[]) => void; onMove: (start: string) => void; keep?: boolean }) {
  const [picking, setPicking] = useState(false);
  const w = clash.with;
  const length = +candidate.plannedEnd! - +candidate.plannedStart!;
  const span = (sl: Slot) => `${hhmm(sl.start)} to ${hhmm(sl.end)}`;
  // A prayer option that lands on another item only moves the start there, so that warning shows next.
  const place = (sl: Slot) => (resolveClash(plan, { ...candidate, plannedStart: sl.start, plannedEnd: sl.end }) ? onMove(hhmm(sl.start)) : onSave(sl));
  const pick = { label: 'Pick another time', onPress: () => setPicking(true) };
  const after = { start: w.plannedEnd!, end: new Date(+w.plannedEnd! + length) };
  const before = { start: new Date(+w.plannedStart! - length), end: w.plannedStart! };
  const mine = clash.slide?.find((i) => i.id === candidate.id);
  const slide = clash.slide && {
    label: `Slide ${clash.slide[0].title} to ${hhmm(clash.slide[0].plannedStart!)}`,
    onPress: () => onSave(mine && { start: mine.plannedStart!, end: mine.plannedEnd! }, clash.slide!.filter((i) => i !== mine)),
  };
  const actions = clash.prayer
    ? [{ label: `After ${w.title}, ${span(after)}`, onPress: () => place(after) }, { label: `Before the adhan, ${span(before)}`, onPress: () => place(before) }, pick]
    : [...(slide ? [slide] : []), pick, ...(keep ? [{ label: 'Keep both', onPress: () => onSave() }] : [])];
  const kinds = actions.length === 3 ? (['primary', 'secondary', 'text'] as const) : keep ? (['secondary', 'text'] as const) : (['primary', 'text'] as const);
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', gap: 8, borderWidth: 1, borderColor: C.orange, backgroundColor: '#3a2410', borderRadius: R.button, padding: 12 }}>
        <TriangleAlert size={18} color={C.orange} />
        <Text style={{ flex: 1, color: C.orange, fontSize: 15 }}>
          Overlaps <Text style={{ fontWeight: '700' }}>{w.title}</Text> {range(w)}
          {clash.prayer ? '. Prayers stay where they are.' : ''}
        </Text>
      </View>
      {actions.map((a, n) => (
        <Btn key={a.label} title={a.label} kind={kinds[n]} onPress={a.onPress} />
      ))}
      {picking && (
        <TimeSheet
          title="Start time"
          value={suggest}
          onCancel={() => setPicking(false)}
          onDone={(v) => {
            setPicking(false);
            onMove(v);
          }}
        />
      )}
    </View>
  );
}

// F94 SH-1i (D80, D79): a swap whose new times overlap. The usual choice for the first swapped task that clashes:
// Slide or Pick another time (a prayer: after it, before the adhan, or another time). Nothing is saved until no
// clash is left; Cancel leaves both tasks as they were.
export function SwapSheet({ day, ids, pending, onDone, close }: { day: Day; ids: string[]; pending: DayPlan; onDone: (p: DayPlan) => void; close: () => void }) {
  const [p, setP] = useState(pending);
  const [error, setError] = useState('');
  const ctx = contextOf(day.date);
  const c = swapClash(p, ids);
  const [a, b] = ids.map((id) => p.items.find((i) => i.id === id)!);
  const minutes = (i: PlanItem) => Math.round((+i.plannedEnd! - +i.plannedStart!) / MIN);
  const next = (np: DayPlan | string) => {
    if (typeof np === 'string') return setError(np);
    setError('');
    if (swapClash(np, ids)) setP(np);
    else onDone(np);
  };
  if (!c) return null;
  return (
    <Sheet title={`Swap ${a.title} and ${b.title}`} onCancel={close}>
      <Text style={[s.body, { color: C.muted }]}>{`${a.title} is ${formatMin(minutes(a))}, ${b.title} ${formatMin(minutes(b))}.`}</Text>
      <ClashNote
        key={`${c.item.id}${+c.item.plannedStart!}`}
        plan={p}
        candidate={c.item}
        clash={c.clash}
        keep={false}
        suggest={nextFree(p, day.date, day.today, c.item.id)}
        onSave={(at, slide = []) => next(at ? editTask(applySlide(p, slide), ctx, c.item.id, { slot: at }) : applySlide(p, slide))}
        onMove={(v) => next(editTask(p, ctx, c.item.id, { slot: slotOf(day.date, v, addMin(v, minutes(c.item))) }))}
      />
      <ErrorText>{error}</ErrorText>
    </Sheet>
  );
}

// F21 SH-5: pick from your library (never prayers) or type one, then a time slot. Today's fallback when Reflect
// was skipped [S81, D24, D56]. A pick takes the activity's length; if it is already planned today, that item moves.
// F21: fixed time or around a prayer (D12); a name prefills Start with the first free slot, so Set always has a time.
// F72, F73: the overlap check before Set [D79]; while it shows, Set is held with "Pick a time".
export function HighlightSheet({ day, ctx, close }: { day: Day; ctx: PlanContext; close: () => void }) {
  const { plan, date, today } = day;
  const library = liveActivities(ctx.lib);
  const [activityId, setActivityId] = useState<string>();
  const [title, setTitle] = useState('');
  const [start, setStart] = useState('');
  const [length, setLength] = useState(60);
  const [error, setError] = useState('');
  const [around, setAround] = useState(NO_AROUND);

  const name = library.find((a) => a.id === activityId)?.name ?? title.trim();
  const picked = plannedOf(plan, activityId);
  const prayerStart = startAt(ctx.lib, ctx, around.timing, length);
  const slot = around.on ? { start: prayerStart, end: new Date(+prayerStart + length * MIN) } : start ? slotOf(date, start, addMin(start, length)) : undefined;
  const candidate = slot && { ...(picked ?? newItem(date, ctx.timeZone, { title: name })), plannedStart: slot.start, plannedEnd: slot.end };
  const clash = candidate && resolveClash(plan, candidate);
  // The first free slot from 09:00 (or from now, later today) for a Highlight of `len` minutes [D24].
  const prefill = (id: string | undefined, label: string, len: number) => {
    if (start || around.on || !label) return;
    const now = new Date();
    const free = highlightStart(plan, { ...(plannedOf(plan, id) ?? newItem(date, ctx.timeZone, { title: label })), plannedStart: now, plannedEnd: new Date(+now + len * MIN) }, now, ctx.timeZone);
    if (free) setStart(hhmm(free));
  };

  const submit = (at?: Slot, slide: PlanItem[] = []) => {
    if (!name) return setError('Pick one or type one.');
    const sl = at ?? slot;
    if (!sl) return setError(HIGHLIGHT_TIME_ERROR);
    const timing = around.on && !at ? around.timing : undefined;
    const err = day.save(setHighlight(applySlide(plan, slide), ctx, { title: name, activityId, timing, ...sl }));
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
      action={{
        label: 'Set',
        onPress: () => {
          const err = highlightTimeError(plan, name, candidate);
          return err ? setError(err) : submit();
        },
      }}
    >
      {library.length > 0 && (
        <>
          <Kicker>From your library</Kicker>
          <View style={s.row}>
            {library.map((a) => (
              <Chip
                key={a.id}
                label={a.name}
                on={activityId === a.id}
                onPress={() => {
                  setActivityId(a.id);
                  setTitle('');
                  setLength(a.defaultDurationMin);
                  setError('');
                  prefill(a.id, a.name, a.defaultDurationMin);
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
          setActivityId(undefined);
          setError('');
          prefill(undefined, t.trim(), length);
        }}
        placeholder="or: what matters most today?"
        placeholderTextColor={C.muted}
        accessibilityLabel="Highlight title"
      />
      <AroundChoice value={around} onChange={setAround} />
      <SlotPicker
        start={around.on ? hhmm(prayerStart) : start}
        length={length}
        own={library.find((a) => a.id === activityId)?.defaultDurationMin}
        suggest={nextFree(plan, date, today, picked?.id)}
        error={error}
        day={around.on ? (date === today ? 'today' : 'tomorrow') : undefined}
        startRow={around.on ? <AroundRow value={around} onChange={setAround} /> : undefined}
        onChange={(st, len) => {
          if (!around.on) setStart(st);
          setLength(len);
          setError('');
        }}
      />
      {clash && (
        <ClashNote
          plan={plan}
          candidate={candidate}
          clash={clash}
          suggest={nextFree(plan, date, today, picked?.id)}
          onSave={submit}
          onMove={(v) => {
            setAround({ ...around, on: false });
            setStart(v);
            setError('');
          }}
        />
      )}
    </Sheet>
  );
}
