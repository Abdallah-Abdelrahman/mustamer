import { setAudioModeAsync } from 'expo-audio';
import { Check, CircleCheck, Moon, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Animated, Pressable, ScrollView, Text, TextInput, useWindowDimensions, Vibration, View } from 'react-native';
import { refresh } from '../adapters/refresh';
import { previewSound } from '../adapters/sounds';
import { systemClock } from '../adapters/systemClock';
import { awardBadges, BADGES, loadHistory } from '../core/badges';
import { closeRunning, prefilledEnd, running } from '../core/actions';
import { addDays, atLocal, formatMin, localDate, reflectDate } from '../core/calendar';
import { liveActivities, startAt } from '../core/library';
import { applySlide, firstFree, highlightOf, newItem, plannedOf, resolveClash, type PlanItem, type Slot } from '../core/plan';
import { prayerTimes } from '../core/prayer';
import {
  addQiyam,
  celebrated,
  finishReflect,
  firstDay,
  isLast,
  movable,
  next,
  pickTomorrowHighlight,
  qiyamNothing,
  rateHighlight,
  removeQiyam,
  reviewWeekStart,
  runningBefore,
  runningOf,
  setEnd,
  setFocus,
  setReason,
  SKIP_REASONS,
  startReflect,
  toExplain,
  toggleMove,
  type ReflectContext,
  type ReflectDraft,
} from '../core/reflect';
import type { BadgeAward } from '../core/repository';
import { CELEBRATION_SOUND } from '../core/sounds';
import { weeklyStats } from '../core/stats';
import { repo } from './db';
import { hhmm } from './fields';
import { addMin, Btn, Chip, EmptyState, ErrorText, Group, Kicker, Row, Sheet, SlotPicker, Tag, TimeSheet } from './kit';
import { C, R, s } from './theme';
import { AroundChoice, AroundRow, ClashNote, NO_AROUND, type Around } from './TaskSheet';
import { dayTitle, HighlightCard, slotOf, WeekStrip } from './Today';
import { Jar, openDatesNow } from './Week';

const reflectCtx = (): ReflectContext => {
  const st = repo.settings()!;
  return {
    now: new Date(),
    timeZone: systemClock.timeZone,
    lib: repo.library()!,
    prayersOf: (d) => prayerTimes(d, st.coordinates, st.prayerMethod),
    weeklyReviewDay: st.weeklyReviewDay,
    firstDay: firstDay(repo),
  };
};

// Saves newly earned badges, returns the ones not celebrated yet [D32].
function toCelebrate(): BadgeAward[] {
  const now = new Date();
  return awardBadges(repo, loadHistory(repo, repo.library()!, localDate(now, systemClock.timeZone), openDatesNow(now)));
}

// On app open: badges from days the app wasn't opened; today's wait for tonight's Reflect [module 8].
export function pastCelebrations(): BadgeAward[] {
  const ctx = reflectCtx();
  const current = reflectDate(ctx.now, ctx.timeZone, (d) => ctx.prayersOf(d).fajr);
  return toCelebrate().filter((a) => a.earnedOn < current);
}

const STEPS = ['skipped', 'move', 'highlight', 'focus', 'qiyam', 'tomorrow', 'review'];
const TITLES: Record<string, string> = {
  running: 'Still running',
  skipped: 'What slipped?',
  move: 'Move to tomorrow?',
  highlight: 'Did you do it?',
  focus: 'How was your focus?',
  qiyam: 'Qiyam last night',
  tomorrow: "Tomorrow's Highlight",
  review: 'Your week',
};
const cap = (w: string) => w[0].toUpperCase() + w.slice(1);

// Evening Reflect [S46-S48, S80, S83, D21], F25-F33: one short flow, nothing saved until Finish.
export default function Reflect({ onClose }: { onClose: () => void }) {
  const [draft, setDraft] = useState<ReflectDraft | string>(() => startReflect(repo, reflectCtx()));
  const [error, setError] = useState('');
  const [blocked, setBlocked] = useState(''); // a step that can't be left yet says why (F30)
  if (typeof draft === 'string')
    return (
      <View style={[s.screen, { flex: 1 }]}>
        <Text style={s.title}>Reflect</Text>
        <Text style={[s.body, { color: C.muted }]}>{draft}</Text>
        <Btn title="Close" kind="purple" onPress={onClose} />
      </View>
    );
  if (draft.step === 'celebrate')
    return (
      <Celebration
        awards={draft.celebrations}
        onDone={() => {
          celebrated(draft, repo, new Date());
          onClose();
        }}
      />
    );
  if (draft.step === 'done') return <DayClosed onClose={onClose} />;

  const ctx = reflectCtx();
  const go = (r: ReflectDraft | string) => {
    if (typeof r === 'string') return setError(r);
    setError('');
    setDraft(r);
  };
  const finish = () => go(finishReflect(draft, ctx, repo, { newBadges: toCelebrate, refresh: () => void refresh(repo) }));
  const at = Math.max(0, STEPS.indexOf(draft.step)); // 'running' lights the first bar

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentContainerStyle={[s.screen, { paddingBottom: 24 }]} keyboardShouldPersistTaps="handled">
        <View style={[s.row, { justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'nowrap' }]}>
          <View style={{ flex: 1, gap: 2 }}>
            <View style={[s.row, { gap: 6 }]}>
              <Moon size={13} color={C.purple} />
              <Kicker color={C.purple}>{`Reflect · ${dayTitle(draft.date)}`}</Kicker>
            </View>
            <Text style={s.title}>{TITLES[draft.step]}</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Close without saving" onPress={onClose} style={{ backgroundColor: C.s1, borderRadius: 999, padding: 8 }}>
            <X size={18} color={C.muted} />
          </Pressable>
        </View>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          {STEPS.map((st, i) => (
            <View key={st} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: i <= at ? C.purple : C.s2 }} />
          ))}
        </View>
        <Step draft={draft} ctx={ctx} set={go} block={setBlocked} />
      </ScrollView>
      <View style={{ paddingHorizontal: 16, paddingBottom: 40, gap: 8 }}>
        <ErrorText>{error}</ErrorText>
        {isLast(draft, ctx) ? (
          <Btn title="Finish" kind="purple" onPress={() => (blocked ? setError(blocked) : finish())} />
        ) : (
          <Btn title={draft.step === 'running' ? 'Looks right' : 'Next'} kind="purple" onPress={() => (blocked ? setError(blocked) : go(next(draft, ctx, repo)))} />
        )}
      </View>
    </View>
  );
}

type StepProps = { draft: ReflectDraft; ctx: ReflectContext; set: (r: ReflectDraft | string) => void; block: (why: string) => void };

function Step(p: StepProps) {
  switch (p.draft.step) {
    case 'running':
      return <RunningStep {...p} />;
    case 'skipped':
      return <SkippedStep {...p} />;
    case 'move':
      return <MoveStep {...p} />;
    case 'highlight':
      return <HighlightStep {...p} />;
    case 'focus':
      return <FocusStep {...p} />;
    case 'qiyam':
      return <QiyamStep {...p} />;
    case 'tomorrow':
      return <TomorrowStep {...p} />;
    case 'review':
      return <ReviewStep {...p} />;
    default:
      return null;
  }
}

// F66 RF-11: started tasks that never got a Done, from any date up to the one reflected, oldest first; ends
// prefilled with start + planned length, tap one to change it [D50]. Also the app-open sheet below.
function RunningList({ items, ends, setEnd: change }: { items: PlanItem[]; ends: Record<string, Date>; setEnd: (id: string, end: Date) => void }) {
  const [editing, setEditing] = useState<string>();
  const item = items.find((i) => i.id === editing);
  return (
    <>
      <Text style={[s.body, { color: C.muted }]}>These never got a Done. When did they end?</Text>
      <Group>
        {items.map((i) => (
          <Row
            key={i.id}
            label={`${i.title} · ${dayTitle(i.planDate).split(' ')[0]} started ${hhmm(i.actualStart!)}`}
            value={`ended ${hhmm(ends[i.id])}`}
            valueColor={C.gold}
            onPress={() => setEditing(i.id)}
          />
        ))}
      </Group>
      <Text style={s.caption}>Prefilled with start plus planned length.</Text>
      {item && (
        <TimeSheet
          title={`${item.title} ended`}
          value={hhmm(ends[item.id])}
          onCancel={() => setEditing(undefined)}
          onDone={(v) => {
            change(item.id, slotOf(item.planDate, hhmm(item.actualStart!), v).end); // past midnight rolls to the next day
            setEditing(undefined);
          }}
        />
      )}
    </>
  );
}

const RunningStep = ({ draft, set }: StepProps) => <RunningList items={runningOf(draft)} ends={draft.ends} setEnd={(id, end) => set(setEnd(draft, id, end))} />;

// F66 on app open: a task left running on a day that's over and Reflect hasn't run since. "Looks right" closes
// them with these ends; Cancel asks again next open. Nothing closes without me [D50].
export function StillRunningSheet({ close }: { close: () => void }) {
  const [plans] = useState(() => {
    const st = repo.settings()!;
    return runningBefore(repo, reflectDate(new Date(), systemClock.timeZone, (d) => prayerTimes(d, st.coordinates, st.prayerMethod).fajr));
  });
  const items = plans.flatMap(running).sort((a, b) => +a.actualStart! - +b.actualStart!);
  const [ends, setEnds] = useState(() => Object.fromEntries(items.map((i) => [i.id, prefilledEnd(i)])));
  const [error, setError] = useState('');
  return (
    <Sheet
      title="Still running"
      onCancel={close}
      action={{
        label: 'Looks right',
        onPress: () => {
          if (items.some((i) => ends[i.id] < i.actualStart!)) return setError('An end must be after its start.');
          plans.forEach((p) => repo.savePlan(closeRunning(p, ends)));
          refresh(repo);
          close();
        },
      }}
    >
      <RunningList items={items} ends={ends} setEnd={(id, end) => setEnds({ ...ends, [id]: end })} />
      <ErrorText>{error}</ErrorText>
    </Sheet>
  );
}

// F25 RF-1, F60 RF-1b: a one-tap reason for each, "other" with a note [D20, D51]. Always shown, empty when nothing slipped.
function SkippedStep({ draft, set }: StepProps) {
  return (
    <>
      {!toExplain(draft).length && (
        <EmptyState icon={CircleCheck} color={C.purple} title="Nothing slipped today" body="Every task was started or done. Next, rate your Highlight." />
      )}
      {toExplain(draft).map((i) => (
        <View key={i.id} style={[s.card, { gap: 10 }]}>
          <View style={[s.row, { justifyContent: 'space-between' }]}>
            <Text style={[s.headline, { fontSize: 15 }]}>{i.title}</Text>
            <Tag kind={i.outcome === 'missed' ? 'missed' : 'skipped'} label={cap(i.outcome)} />
          </View>
          <View style={s.row}>
            {SKIP_REASONS.map((r) => (
              <Chip key={r} label={cap(r)} color={C.purple} on={i.skipReason === r} onPress={() => set(setReason(draft, i.id, r, i.skipNote))} />
            ))}
          </View>
          {i.skipReason === 'other' && (
            <TextInput
              style={s.input}
              defaultValue={i.skipNote}
              onEndEditing={(e) => set(setReason(draft, i.id, 'other', e.nativeEvent.text))}
              placeholder="What happened?"
              placeholderTextColor={C.muted}
              accessibilityLabel={`Note for ${i.title}`}
            />
          )}
        </View>
      ))}
    </>
  );
}

// F26 RF-2: moving is my choice; nothing moves by itself [D20].
function MoveStep({ draft, set }: StepProps) {
  return (
    <>
      <Group style={{ backgroundColor: C.s1 }}>
        {movable(draft).map((i) => {
          const on = draft.moveIds.includes(i.id);
          return (
            <Row
              key={i.id}
              label={`${i.title}${i.outcome === 'partly' ? ' · partly' : ''}${i.moveCount ? ` · moved ${i.moveCount}x` : ''}`}
              onPress={() => set(toggleMove(draft, i.id))}
              right={
                <View style={[s.row, { gap: 4 }]}>
                  {on && <Check size={14} color={C.gold} />}
                  <Text style={{ color: on ? C.gold : C.muted, fontSize: 14 }}>{on ? 'Move' : 'Leave'}</Text>
                </View>
              }
            />
          );
        })}
      </Group>
      <Text style={[s.body, { color: C.muted }]}>Moved tasks wait in tomorrow&apos;s Unscheduled until you give them a time.</Text>
    </>
  );
}

// F27 RF-3: a big three-way answer; only "Yes" counts for the streak [D27].
function HighlightStep({ draft, set }: StepProps) {
  const h = highlightOf(draft.plan)!;
  const answer = { done: 'yes', partly: 'partly', skipped: 'no' }[h.outcome as string];
  return (
    <>
      <HighlightCard item={h} />
      {(['yes', 'partly', 'no'] as const).map((a) => (
        <Pressable
          key={a}
          accessibilityRole="button"
          accessibilityState={{ selected: answer === a }}
          onPress={() => set(rateHighlight(draft, a))}
          style={{ backgroundColor: C.s2, borderRadius: R.button, paddingVertical: 14, alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 6, borderWidth: 1.5, borderColor: answer === a ? C.green : C.s2 }}
        >
          {answer === a && <Check size={16} color={C.text} />}
          <Text style={[s.headline, { fontSize: 15 }]}>{cap(a)}</Text>
        </Pressable>
      ))}
    </>
  );
}

// F28 RF-4: focus 1-5 as big circles and an optional one-line note.
function FocusStep({ draft, set }: StepProps) {
  const [note, setNote] = useState(draft.note);
  return (
    <>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        {([1, 2, 3, 4, 5] as const).map((f) => (
          <Pressable
            key={f}
            accessibilityRole="button"
            accessibilityState={{ selected: draft.focus === f }}
            onPress={() => set(setFocus(draft, f, note))}
            style={{ width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: draft.focus === f ? C.purple : C.s2 }}
          >
            <Text style={{ color: draft.focus === f ? '#ffffff' : C.muted, fontSize: 18, fontWeight: '700' }}>{f}</Text>
          </Pressable>
        ))}
      </View>
      <View style={[s.row, { justifyContent: 'space-between', marginTop: -4 }]}>
        <Text style={s.caption}>scattered</Text>
        <Text style={s.caption}>deep</Text>
      </View>
      <TextInput
        style={[s.input, { backgroundColor: C.s1 }]}
        value={note}
        onChangeText={setNote}
        onEndEditing={() => draft.focus && set(setFocus(draft, draft.focus, note))}
        placeholder="One line about today (optional)"
        placeholderTextColor={C.muted}
        accessibilityLabel="Note"
        maxLength={140}
      />
    </>
  );
}

// F29 RF-5: recorded, never planned: pick from the library or type it, optional minutes [S83, D59].
function QiyamStep({ draft, set }: StepProps) {
  const [title, setTitle] = useState('');
  const [activityId, setActivityId] = useState<string>();
  const [minutes, setMinutes] = useState('');
  const add = () => {
    const r = addQiyam(draft, { title, activityId, minutes: minutes ? Number(minutes) : undefined });
    set(r);
    if (typeof r !== 'string') {
      setTitle('');
      setActivityId(undefined);
      setMinutes('');
    }
  };
  return (
    <>
      <Text style={[s.body, { color: C.muted }]}>Between midnight and Fajr. No streaks, no pressure.</Text>
      {draft.qiyam.length > 0 && (
        <Group style={{ backgroundColor: C.s1 }}>
          {draft.qiyam.map((q) => (
            <Row
              key={q.id}
              label={q.title}
              value={q.minutes ? formatMin(q.minutes) : undefined}
              right={
                <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${q.title}`} onPress={() => set(removeQiyam(draft, q.id))}>
                  <X size={16} color={C.muted} />
                </Pressable>
              }
            />
          ))}
        </Group>
      )}
      <View style={s.row}>
        {liveActivities(repo.library()!).map((a) => (
          <Chip
            key={a.id}
            label={a.name}
            color={C.purple}
            on={activityId === a.id}
            onPress={() => {
              setActivityId(a.id);
              setTitle(a.name);
            }}
          />
        ))}
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <TextInput
          style={[s.input, { flex: 2, backgroundColor: C.s1 }]}
          value={title}
          onChangeText={(t) => {
            setTitle(t);
            setActivityId(undefined);
          }}
          placeholder="or type what you did"
          placeholderTextColor={C.muted}
          accessibilityLabel="Qiyam activity"
        />
        <TextInput style={[s.input, { flex: 1, backgroundColor: C.s1 }]} value={minutes} onChangeText={setMinutes} keyboardType="number-pad" placeholder="Min" placeholderTextColor={C.muted} accessibilityLabel="Minutes" />
      </View>
      {!!title && <Btn small title="+ Add" onPress={add} />}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected: draft.qiyamNothing }}
        onPress={() => set(qiyamNothing(draft))}
        style={{ backgroundColor: C.s2, borderRadius: R.button, paddingVertical: 14, alignItems: 'center', borderWidth: 1.5, borderColor: draft.qiyamNothing ? C.purple : C.s2 }}
      >
        <Text style={[s.headline, { fontSize: 15 }]}>Nothing happened</Text>
      </Pressable>
    </>
  );
}

// F30 RF-6: a task from tomorrow's plan or a new one, then a slot (D79). Skippable: Plan picks it tomorrow (F8) [D24].
function TomorrowStep({ draft, ctx, set, block }: StepProps) {
  // F30 RF-6: pick from your library (never prayers) or type one, then a slot [D24]. Each pick is applied to
  // tomorrow as it was when the step opened, so changing it replaces the earlier pick.
  // F30, F79: fixed time or around a prayer (D12); a name prefills Start with the first free slot from 09:00
  // and is applied right away, so what shows is what is saved.
  const [base] = useState(draft.tomorrow!);
  const current = highlightOf(draft.tomorrow!);
  const library = liveActivities(ctx.lib);
  const pctx = { date: base.date, lib: ctx.lib, prayers: ctx.prayersOf(base.date), timeZone: ctx.timeZone };
  const [activityId, setActivityId] = useState<string>();
  const [title, setTitle] = useState('');
  const [start, setStart] = useState('');
  const [length, setLength] = useState(60);
  const [around, setAround] = useState(NO_AROUND);
  type Pick = { activityId?: string; title: string; start: string; length: number; around: Around };
  const nameOf = (p: Pick) => library.find((a) => a.id === p.activityId)?.name ?? p.title.trim();
  const itemOf = (p: Pick) => plannedOf(base, p.activityId) ?? newItem(base.date, ctx.timeZone, { title: nameOf(p) });
  const slotFor = (p: Pick) => {
    if (!p.around.on) return p.start ? slotOf(base.date, p.start, addMin(p.start, p.length)) : undefined;
    const st = startAt(ctx.lib, pctx, p.around.timing, p.length);
    return { start: st, end: new Date(+st + p.length * 60_000) };
  };
  // A name without a time gets the first free slot from 09:00 [D24].
  const prefilled = (p: Pick): Pick => {
    if (p.start || p.around.on || !nameOf(p)) return p;
    const nine = atLocal(base.date, '09:00', ctx.timeZone);
    const free = firstFree(base, { ...itemOf(p), plannedStart: nine, plannedEnd: new Date(+nine + p.length * 60_000) }, nine);
    setStart(hhmm(free));
    return { ...p, start: hhmm(free) };
  };
  // F72, F73: the overlap check on the slot [D79]; while it shows, nothing is applied until a button is tapped.
  const clashOf = (p: Pick) => {
    const sl = slotFor(p);
    if (!nameOf(p) || !sl) return undefined;
    const candidate = { ...itemOf(p), plannedStart: sl.start, plannedEnd: sl.end };
    return { candidate, clash: resolveClash(base, candidate) };
  };
  const apply = (p: Pick, at?: Slot, slide: PlanItem[] = []) => {
    const sl = at ?? slotFor(p);
    if (!nameOf(p) || !sl) return;
    const timing = p.around.on && !at ? p.around.timing : undefined;
    set(pickTomorrowHighlight({ ...draft, tomorrow: applySlide(base, slide) }, ctx, { title: nameOf(p), activityId: p.activityId, timing, ...sl }));
  };
  const change = (next: Pick) => {
    const p = prefilled(next);
    if (!nameOf(p)) return set({ ...draft, tomorrow: base });
    return clashOf(p)?.clash ? set({ ...draft, tomorrow: base }) : apply(p);
  };
  const state: Pick = { activityId, title, start, length, around };
  const checked = clashOf(state);
  const missing = !!nameOf(state) && !slotFor(state) ? 'Pick a time for your Highlight' : '';
  // Next waits until the named Highlight has a time, or the name is cleared (skipping stays allowed).
  useEffect(() => {
    block(missing);
    return () => block('');
  }, [missing, block]);
  return (
    <>
      {current && <HighlightCard item={current} />}
      {library.length > 0 && (
        <>
          <Kicker>From your library</Kicker>
          <View style={s.row}>
            {library.map((a) => (
              <Chip
                key={a.id}
                label={a.name}
                color={C.purple}
                on={activityId === a.id}
                onPress={() => {
                  setActivityId(a.id);
                  setTitle('');
                  setLength(a.defaultDurationMin);
                  change({ ...state, activityId: a.id, title: '', length: a.defaultDurationMin });
                }}
              />
            ))}
          </View>
        </>
      )}
      <TextInput
        style={[s.input, { backgroundColor: C.s1 }]}
        value={title}
        onChangeText={(t) => {
          setTitle(t);
          setActivityId(undefined);
          change({ ...state, activityId: undefined, title: t });
        }}
        placeholder="or: what matters most tomorrow?"
        placeholderTextColor={C.muted}
        accessibilityLabel="Tomorrow's Highlight"
      />
      <AroundChoice
        value={around}
        accent={C.purple}
        onChange={(v) => {
          setAround(v);
          change({ ...state, around: v });
        }}
      />
      <SlotPicker
        start={around.on ? hhmm(slotFor(state)!.start) : start}
        length={length}
        own={library.find((a) => a.id === activityId)?.defaultDurationMin}
        accent={C.purple}
        suggest="09:00"
        error={missing}
        day={around.on ? 'tomorrow' : undefined}
        startRow={
          around.on ? (
            <AroundRow
              value={around}
              onChange={(v) => {
                setAround(v);
                change({ ...state, around: v });
              }}
            />
          ) : undefined
        }
        onChange={(st, len) => {
          if (!around.on) setStart(st);
          setLength(len);
          change({ ...state, start: around.on ? start : st, length: len });
        }}
      />
      {checked?.clash && (
        <ClashNote
          plan={base}
          candidate={checked.candidate}
          clash={checked.clash}
          suggest="09:00"
          onSave={(at, slide) => apply(state, at, slide)}
          onMove={(v) => {
            const off = { ...around, on: false };
            setAround(off);
            setStart(v);
            change({ ...state, around: off, start: v });
          }}
        />
      )}
      <Text style={s.caption}>You can also pick it on the Plan tab tomorrow.</Text>
    </>
  );
}

// F31 RF-7: the most recent Sat-Fri week, or this week on Friday; same numbers as Week [S51, S53, D22, D35].
function ReviewStep({ draft }: StepProps) {
  const ws = reviewWeekStart(draft.date);
  const fri = addDays(ws, 6);
  const plans = repo.plans(ws, fri).map((p) => (p.date === draft.date ? draft.plan : p));
  const qiyam = [...repo.qiyam(ws, fri).filter((q) => q.planDate !== draft.date), ...draft.qiyam];
  const st = weeklyStats({ weekStart: ws, until: fri, openDates: [], plans, qiyam, rest: new Set(repo.restDays()) });
  const reasons = Object.entries(st.skipsByReason).sort((a, b) => b[1] - a[1]);
  const top = Math.max(1, ...reasons.map(([, n]) => n));
  const line = (label: string, value: string) => (
    <View style={[s.row, { justifyContent: 'space-between' }]}>
      <Text style={[s.body, { fontSize: 16 }]}>{label}</Text>
      <Text style={[s.body, { fontSize: 16, fontWeight: '700' }]}>{value}</Text>
    </View>
  );
  return (
    <>
      <View style={s.card}>
        {line('Highlights done', `${st.highlightHits} / ${st.highlightDays}`)}
        {line('Planned vs actual', `${formatMin(st.plannedMin)} / ${formatMin(st.actualMin)}`)}
        {line('Qiyam', `${st.qiyamNights} of 7 nights`)}
      </View>
      {reasons.length > 0 && (
        <View style={s.card}>
          <Kicker>Skips by reason</Kicker>
          {reasons.map(([r, n]) => (
            <View key={r} style={[s.row, { flexWrap: 'nowrap' }]}>
              <Text style={[s.body, { width: 100 }]}>{cap(r)}</Text>
              <View style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: C.s2, overflow: 'hidden' }}>
                <View style={{ width: `${(n / top) * 100}%`, height: 6, backgroundColor: C.orange }} />
              </View>
              <Text style={[s.body, { width: 24, textAlign: 'right' }]}>{n}</Text>
            </View>
          ))}
        </View>
      )}
      {st.mostSkipped.length > 0 && (
        <View style={s.card}>
          <Kicker>Most skipped</Kicker>
          <Text style={s.body}>{st.mostSkipped.slice(0, 3).map((m) => `${m.title} ${m.count}x`).join(', ')}</Text>
        </View>
      )}
      {st.movedOften.length > 0 && (
        <View style={s.card}>
          <Kicker>Moved 3+ times</Kicker>
          <Text style={[s.body, { fontSize: 15 }]}>{st.movedOften.map((m) => m.title).join(', ')}</Text>
        </View>
      )}
      <Text style={s.caption}>Adjust next week&apos;s templates in Templates.</Text>
    </>
  );
}

// F33 RF-9: the closing screen: streaks updated, tomorrow is ready.
function DayClosed({ onClose }: { onClose: () => void }) {
  const now = new Date();
  return (
    <View style={{ flex: 1, backgroundColor: C.bg, padding: 16, paddingBottom: 40 }}>
      <View style={{ flex: 1, justifyContent: 'center', gap: 10 }}>
        <View style={{ alignItems: 'center', gap: 8, marginBottom: 16 }}>
          <Moon size={22} color={C.text} />
          <Text style={[s.title, { fontSize: 30 }]}>Day closed</Text>
          <Text style={[s.body, { color: C.muted, textAlign: 'center' }]}>Tomorrow is planned and its alerts are set.</Text>
        </View>
        <WeekStrip today={localDate(now, systemClock.timeZone)} now={now} onTomorrow={() => undefined} />
      </View>
      <Btn title="Done" kind="purple" onPress={onClose} />
    </View>
  );
}

const CONFETTI = [C.gold, C.orange, C.purple, C.green, C.red];

// F32 RF-8, 2A full-screen celebration: confetti, a big medal and C2, one tap to continue [S49, S50, D32, D44, D47].
export function Celebration({ awards, onDone }: { awards: BadgeAward[]; onDone: () => void }) {
  const [index, setIndex] = useState(0);
  const { width, height } = useWindowDimensions();
  const [fall] = useState(() => new Animated.Value(0));
  const badge = BADGES.find((b) => b.id === awards[index]?.badgeId);

  useEffect(() => {
    // The sound follows the silent switch; the vibration always plays [D47].
    Vibration.vibrate();
    fall.setValue(0);
    Animated.timing(fall, { toValue: 1, duration: 2600, useNativeDriver: true }).start();
    setAudioModeAsync({ playsInSilentMode: false }).then(() => previewSound(CELEBRATION_SOUND));
    return () => void setAudioModeAsync({ playsInSilentMode: true }); // sound previews stay audible
  }, [index, fall]);

  if (!badge) return null;
  const last = index === awards.length - 1;
  return (
    <View style={{ flex: 1, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16 }}>
      {Array.from({ length: 24 }, (_, i) => (
        <Animated.View
          key={i}
          style={{
            position: 'absolute',
            top: 0,
            left: ((i * 37) % 100) * (width / 100),
            width: 8,
            height: 14,
            borderRadius: 2,
            backgroundColor: CONFETTI[i % CONFETTI.length],
            transform: [
              { translateY: fall.interpolate({ inputRange: [0, 1], outputRange: [-40 - (i % 6) * 60, height] }) },
              { rotate: fall.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${(i % 2 ? 1 : -1) * 540}deg`] }) },
            ],
          }}
        />
      ))}
      <Text style={[s.kicker, { letterSpacing: 3 }]}>New badge</Text>
      <View accessibilityLabel="Gold medal">
        <Jar b={{ ...badge, progress: 1, earned: true }} size={140} />
      </View>
      <Text style={{ color: C.text, fontSize: 26, fontWeight: '700', textAlign: 'center' }}>{badge.name}</Text>
      <Text style={[s.body, { color: C.muted, textAlign: 'center' }]}>{badge.rule}</Text>
      <View style={{ position: 'absolute', left: 16, right: 16, bottom: 40 }}>
        <Btn title={last ? "See tomorrow's plan" : 'Next'} kind="primary" onPress={() => (last ? onDone() : setIndex(index + 1))} />
      </View>
    </View>
  );
}
