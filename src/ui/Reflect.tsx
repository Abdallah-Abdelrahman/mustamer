import { setAudioModeAsync } from 'expo-audio';
import { useEffect, useState } from 'react';
import { Alert, Animated, Pressable, ScrollView, Text, TextInput, useWindowDimensions, Vibration, View } from 'react-native';
import { refresh } from '../adapters/refresh';
import { previewSound } from '../adapters/sounds';
import { systemClock } from '../adapters/systemClock';
import { awardBadges, BADGES, loadHistory } from '../core/badges';
import { addDays, isFinal, localDate, reflectDate, type PlanDate } from '../core/calendar';
import { liveActivities } from '../core/library';
import { highlightOf } from '../core/plan';
import { prayerTimes } from '../core/prayer';
import {
  addQiyam,
  celebrated,
  finishReflect,
  isLast,
  movable,
  next,
  pickTomorrowHighlight,
  qiyamNothing,
  rateHighlight,
  removeQiyam,
  reviewWeekStart,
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
import { Btn, Chip, hhmm, TimeField } from './fields';
import { C, s } from './theme';
import { dayTitle, slotOf } from './Today';

const reflectCtx = (): ReflectContext => {
  const st = repo.settings()!;
  return {
    now: new Date(),
    timeZone: systemClock.timeZone,
    lib: repo.library()!,
    prayersOf: (d) => prayerTimes(d, st.coordinates, st.prayerMethod),
    weeklyReviewDay: st.weeklyReviewDay,
  };
};

// Saves newly earned badges, returns the ones not celebrated yet [D32].
function toCelebrate(): BadgeAward[] {
  const ctx = reflectCtx();
  const fajrOf = (d: PlanDate) => ctx.prayersOf(d).fajr;
  const today = localDate(ctx.now, ctx.timeZone);
  const reflected = new Set(repo.reflections(addDays(today, -1), today).map((r) => r.planDate));
  const openDates = [addDays(today, -1), today].filter((d) => !isFinal(d, reflected.has(d), ctx.now, fajrOf));
  return awardBadges(repo, loadHistory(repo, ctx.lib, today, openDates));
}

// On app open: badges from days the app wasn't opened; today's wait for tonight's Reflect [module 8].
export function pastCelebrations(): BadgeAward[] {
  const ctx = reflectCtx();
  const current = reflectDate(ctx.now, ctx.timeZone, (d) => ctx.prayersOf(d).fajr);
  return toCelebrate().filter((a) => a.earnedOn < current);
}

const TITLES: Record<string, string> = {
  skipped: 'Skipped and missed',
  move: 'Move to tomorrow?',
  highlight: 'Did you do your Highlight?',
  focus: 'How was your focus?',
  qiyam: 'Qiyam last night',
  tomorrow: "Tomorrow's Highlight",
  review: 'Weekly review',
};

// Evening Reflect [S46-S48, S80, S83, D21]: one short flow, nothing saved until Finish.
export default function Reflect({ onClose }: { onClose: () => void }) {
  const [draft, setDraft] = useState<ReflectDraft | string>(() => startReflect(repo, reflectCtx()));
  if (typeof draft === 'string')
    return (
      <View style={s.screen}>
        <Text style={s.h1}>Reflect</Text>
        <Text style={s.text}>{draft}</Text>
        <Btn title="Close" onPress={onClose} />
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

  const ctx = reflectCtx();
  const go = (r: ReflectDraft | string) => (typeof r === 'string' ? Alert.alert(r) : setDraft(r));
  const finish = () => {
    const r = finishReflect(draft, ctx, repo, { newBadges: toCelebrate, refresh: () => void refresh(repo) });
    if (typeof r === 'string') return Alert.alert(r);
    if (r.step === 'done') return onClose();
    setDraft(r);
  };

  return (
    <ScrollView contentContainerStyle={s.screen} keyboardShouldPersistTaps="handled">
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Text style={[s.kicker, { color: C.purple }]}>🌙 Reflect · {dayTitle(draft.date)}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Close without saving" onPress={onClose}>
          <Text style={{ color: C.muted, fontSize: 20 }}>✕</Text>
        </Pressable>
      </View>
      <Text style={s.h1}>{TITLES[draft.step]}</Text>
      <Step draft={draft} ctx={ctx} set={go} />
      {isLast(draft, ctx) ? (
        <Btn title="Finish" kind="primary" onPress={finish} />
      ) : (
        <Btn title="Next →" kind="primary" onPress={() => go(next(draft, ctx, repo))} />
      )}
    </ScrollView>
  );
}

type StepProps = { draft: ReflectDraft; ctx: ReflectContext; set: (r: ReflectDraft | string) => void };

function Step(p: StepProps) {
  switch (p.draft.step) {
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

// 1. A one-tap reason for each, "other" with a note [D20, D51].
function SkippedStep({ draft, set }: StepProps) {
  return (
    <>
      {toExplain(draft).map((i) => (
        <View key={i.id} style={s.card}>
          <Text style={s.text}>
            {i.title} <Text style={{ color: i.outcome === 'missed' ? C.danger : C.muted }}>· {i.outcome}</Text>
          </Text>
          <View style={s.row}>
            {SKIP_REASONS.map((r) => (
              <Chip key={r} label={r} on={i.skipReason === r} onPress={() => set(setReason(draft, i.id, r, i.skipNote))} />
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

// 2. Moving is my choice; nothing moves by itself [D20].
function MoveStep({ draft, set }: StepProps) {
  return (
    <>
      <Text style={s.note}>Moved tasks wait in tomorrow&apos;s unscheduled area until you give them a time.</Text>
      {movable(draft).map((i) => (
        <Chip
          key={i.id}
          label={`${draft.moveIds.includes(i.id) ? '→ ' : ''}${i.title} · ${i.outcome}${i.moveCount ? ` · moved ${i.moveCount}×` : ''}`}
          on={draft.moveIds.includes(i.id)}
          onPress={() => set(toggleMove(draft, i.id))}
        />
      ))}
    </>
  );
}

// 3. yes / partly / no [D27]
function HighlightStep({ draft, set }: StepProps) {
  const h = highlightOf(draft.plan)!;
  const answer = { done: 'yes', partly: 'partly', skipped: 'no' }[h.outcome as string];
  return (
    <>
      <View style={[s.card, { borderWidth: 1, borderColor: C.gold }]}>
        <Text style={{ color: C.gold, fontSize: 12, letterSpacing: 1 }}>★ HIGHLIGHT</Text>
        <Text style={{ color: C.text, fontSize: 17, fontWeight: '700' }}>{h.title}</Text>
      </View>
      <View style={s.row}>
        {(['yes', 'partly', 'no'] as const).map((a) => (
          <Chip key={a} label={a} on={answer === a} onPress={() => set(rateHighlight(draft, a))} />
        ))}
      </View>
    </>
  );
}

// 4. Focus 1-5 and an optional one-line note
function FocusStep({ draft, set }: StepProps) {
  const [note, setNote] = useState(draft.note);
  return (
    <>
      <View style={s.row}>
        {([1, 2, 3, 4, 5] as const).map((f) => (
          <Chip key={f} label={String(f)} on={draft.focus === f} onPress={() => set(setFocus(draft, f, note))} />
        ))}
      </View>
      <TextInput
        style={s.input}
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

// 5. Recorded, never planned: pick from the library or type it, optional minutes [S83, D59].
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
      <Text style={s.note}>Between midnight and Fajr before {dayTitle(draft.date)}. No streaks, no pressure.</Text>
      {draft.qiyam.map((q) => (
        <View key={q.id} style={[s.card, s.row, { justifyContent: 'space-between' }]}>
          <Text style={s.text}>
            {q.title}
            {q.minutes ? ` · ${q.minutes} min` : ''}
          </Text>
          <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${q.title}`} onPress={() => set(removeQiyam(draft, q.id))}>
            <Text style={{ color: C.muted }}>✕</Text>
          </Pressable>
        </View>
      ))}
      <View style={s.row}>
        {liveActivities(repo.library()!).map((a) => (
          <Chip
            key={a.id}
            label={a.name}
            on={activityId === a.id}
            onPress={() => {
              setActivityId(a.id);
              setTitle(a.name);
            }}
          />
        ))}
      </View>
      <TextInput
        style={s.input}
        value={title}
        onChangeText={(t) => {
          setTitle(t);
          setActivityId(undefined);
        }}
        placeholder="or type what you did"
        placeholderTextColor={C.muted}
        accessibilityLabel="Qiyam activity"
      />
      <TextInput
        style={s.input}
        value={minutes}
        onChangeText={setMinutes}
        keyboardType="number-pad"
        placeholder="Minutes (optional)"
        placeholderTextColor={C.muted}
        accessibilityLabel="Minutes"
      />
      <Btn title="+ Add" onPress={add} />
      <Chip label="Nothing happened" on={draft.qiyamNothing} onPress={() => set(qiyamNothing(draft))} />
    </>
  );
}

// 6. A task from tomorrow's plan or a new one, with its slot [D24].
function TomorrowStep({ draft, ctx, set }: StepProps) {
  const tomorrow = draft.tomorrow!;
  const current = highlightOf(tomorrow);
  const [pickId, setPickId] = useState<string>();
  const [title, setTitle] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [prefill, setPrefill] = useState(0);
  const valid = /^\d\d:\d\d$/;
  const save = () => {
    if (!valid.test(start) || !valid.test(end)) return Alert.alert('Set a start and end time.');
    const slot = slotOf(tomorrow.date, start, end);
    set(pickTomorrowHighlight(draft, ctx, pickId ? { itemId: pickId, ...slot } : { title, ...slot }));
  };
  return (
    <>
      {current && (
        <View style={[s.card, { borderWidth: 1, borderColor: C.gold }]}>
          <Text style={{ color: C.gold, fontSize: 12, letterSpacing: 1 }}>★ {dayTitle(tomorrow.date).toUpperCase()}</Text>
          <Text style={{ color: C.text, fontSize: 17, fontWeight: '700' }}>{current.title}</Text>
          <Text style={s.note}>
            {hhmm(current.plannedStart!)} – {hhmm(current.plannedEnd!)}
          </Text>
        </View>
      )}
      <Text style={s.text}>Pick a task</Text>
      <View style={s.row}>
        {tomorrow.items
          .filter((i) => !i.isHighlight)
          .map((i) => (
            <Chip
              key={i.id}
              label={i.title}
              on={pickId === i.id}
              onPress={() => {
                setPickId(i.id);
                setTitle(i.title);
                if (i.plannedStart) {
                  setStart(hhmm(i.plannedStart));
                  setEnd(hhmm(i.plannedEnd!));
                  setPrefill((n) => n + 1);
                }
              }}
            />
          ))}
      </View>
      <TextInput
        style={s.input}
        value={title}
        onChangeText={(t) => {
          setTitle(t);
          setPickId(undefined);
        }}
        placeholder="or: what matters most tomorrow?"
        placeholderTextColor={C.muted}
        accessibilityLabel="Tomorrow's Highlight"
      />
      <TimeField key={`s${prefill}`} label="From" value={start} onChange={setStart} />
      <TimeField key={`e${prefill}`} label="To" value={end} onChange={setEnd} />
      <Btn title={current ? 'Change Highlight' : 'Set Highlight'} onPress={save} />
      {!current && <Text style={s.note}>You can also skip this and pick it on the Plan tab tomorrow.</Text>}
    </>
  );
}

// 7. The most recent Sat-Fri week, or this week on Friday [S51, S53, D22, D35].
function ReviewStep({ draft }: StepProps) {
  const ws = reviewWeekStart(draft.date);
  const fri = addDays(ws, 6);
  const plans = repo.plans(ws, fri).map((p) => (p.date === draft.date ? draft.plan : p));
  const qiyam = [...repo.qiyam(ws, fri).filter((q) => q.planDate !== draft.date), ...draft.qiyam];
  const st = weeklyStats({ weekStart: ws, until: fri, openDates: [], plans, qiyam, rest: new Set(repo.restDays()) });
  const line = (label: string, value: string) => (
    <Text style={s.text} key={label}>
      <Text style={{ color: C.muted }}>{label}: </Text>
      {value}
    </Text>
  );
  const reasons = Object.entries(st.skipsByReason).map(([r, n]) => `${r} ${n}`).join(', ');
  return (
    <View style={s.card}>
      <Text style={s.kicker}>
        {dayTitle(ws)} – {dayTitle(fri)}
      </Text>
      {line('Highlight', `${st.highlightHits} of ${st.highlightDays} days`)}
      {line('Planned vs actual', `${st.plannedMin} min vs ${st.actualMin} min`)}
      {line('Skips by reason', reasons || 'none')}
      {line('Most skipped', st.mostSkipped.slice(0, 3).map((m) => `${m.title} ×${m.count}`).join(', ') || 'none')}
      {line('Moved 3+ times', st.movedOften.map((m) => `${m.title} (${m.moveCount}×)`).join(', ') || 'none')}
      {line('Qiyam', `${st.qiyamNights} of 7 nights${st.qiyamMinutes.length ? ' · ' + st.qiyamMinutes.map((q) => `${q.title} ${q.minutes} min`).join(', ') : ''}`)}
      <Text style={s.note}>Adjust next week&apos;s templates in Templates.</Text>
    </View>
  );
}

const CONFETTI = ['#e8b931', '#f5873a', '#8b7cf6', '#4cc38a', '#e5484d'];

// 2A full-screen celebration: confetti, a big medal and C2, one tap to continue [S49, S50, D32, D47].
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
      <View
        accessibilityLabel="Gold medal"
        style={{ width: 160, height: 160, borderRadius: 80, backgroundColor: C.gold, borderWidth: 6, borderColor: '#8a6a12', alignItems: 'center', justifyContent: 'center' }}
      >
        <Text style={{ fontSize: 72 }}>🏅</Text>
      </View>
      <Text style={{ color: C.text, fontSize: 26, fontWeight: '700', textAlign: 'center' }}>{badge.name}</Text>
      <Text style={[s.note, { textAlign: 'center', fontSize: 15 }]}>{badge.rule}</Text>
      <View style={{ position: 'absolute', left: 24, right: 24, bottom: 48 }}>
        <Btn title={last ? 'Nice — tomorrow’s plan →' : 'Nice — next →'} kind="primary" onPress={() => (last ? onDone() : setIndex(index + 1))} />
      </View>
    </View>
  );
}
