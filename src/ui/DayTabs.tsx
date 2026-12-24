import { ArrowRight, Check, CircleCheck, Play, Star } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { systemClock } from '../adapters/systemClock';
import { correct, drift } from '../core/actions';
import { addDays, atLocal, formatMin } from '../core/calendar';
import { addMoved, syncTemplate, type DayPlan, type PlanItem } from '../core/plan';
import { SKIP_REASONS, type SkipReason } from '../core/reflect';
import { repo } from './db';
import { hhmm } from './fields';
import { Btn, Chip, EmptyState, ErrorText, Group, Kicker, Row, Sheet, Tag, TimeRow } from './kit';
import { C, s } from './theme';
import { contextOf, range, TimelineRow, type Day } from './Today';

const cap = (w: string) => w[0].toUpperCase() + w.slice(1);
const withReason = (plan: DayPlan, id: string, reason: SkipReason, note?: string): DayPlan => ({
  ...plan,
  items: plan.items.map((i) => (i.id === id ? { ...i, skipReason: reason, skipNote: reason === 'other' ? note : undefined } : i)),
});

// One-tap reason, "other" with a note [S40, D20].
function Reasons({ day, item }: { day: Day; item: PlanItem }) {
  const [note, setNote] = useState(item.skipNote ?? '');
  return (
    <>
      <View style={s.row}>
        {SKIP_REASONS.map((r) => (
          <Chip key={r} label={cap(r)} on={item.skipReason === r} onPress={() => day.save(withReason(day.plan, item.id, r, note))} />
        ))}
      </View>
      {item.skipReason === 'other' && (
        <TextInput
          style={s.input}
          value={note}
          onChangeText={setNote}
          onEndEditing={() => day.save(withReason(day.plan, item.id, 'other', note))}
          placeholder="What happened?"
          placeholderTextColor={C.muted}
          accessibilityLabel="Skip note"
        />
      )}
    </>
  );
}

// F18 SH-2: after Skip in the app, one tap reason; a note only for Other [D20].
function SkipSheet({ day, item, close }: { day: Day; item: PlanItem; close: () => void }) {
  const [reason, setReason] = useState<SkipReason | undefined>(item.skipReason as SkipReason);
  const [note, setNote] = useState(item.skipNote ?? '');
  return (
    <Sheet
      title={`Why skip ${item.title}?`}
      onCancel={close}
      action={{
        label: 'Skip',
        onPress: () => {
          if (reason) day.save(withReason(day.plan, item.id, reason, note));
          close();
        },
      }}
    >
      <View style={s.row}>
        {SKIP_REASONS.map((r) => (
          <Chip key={r} label={cap(r)} on={reason === r} onPress={() => setReason(r)} />
        ))}
      </View>
      {reason === 'other' && <TextInput style={s.input} value={note} onChangeText={setNote} placeholder="What happened?" placeholderTextColor={C.muted} accessibilityLabel="Skip note" />}
    </Sheet>
  );
}

// F10 TD-4: correct actual start, end and outcome [D19]. Time rows open the wheel.
function FixSheet({ day, item, close, onSkipped }: { day: Day; item: PlanItem; close: () => void; onSkipped: () => void }) {
  const at = (t: string) => atLocal(day.date, t, systemClock.timeZone);
  const [startT, setStartT] = useState(item.actualStart ? hhmm(item.actualStart) : '');
  const [endT, setEndT] = useState(item.actualEnd ? hhmm(item.actualEnd) : '');
  const [outcome, setOutcome] = useState(item.outcome);
  const [error, setError] = useState('');
  const submit = () => {
    const fix = {
      actualStart: startT ? at(startT) : undefined,
      actualEnd: endT ? at(endT) : undefined,
      ...(outcome === 'done' || outcome === 'partly' || outcome === 'skipped' ? { outcome } : {}),
    };
    const err = day.save(correct(day.plan, item.id, fix));
    if (err) return setError(err);
    if (outcome === 'skipped' && item.outcome !== 'skipped') onSkipped();
    else close();
  };
  return (
    <Sheet title={item.title} onCancel={close} action={{ label: 'Save', onPress: submit }}>
      <Group>
        {item.plannedStart && <Row label="Planned" value={range(item)} />}
        <TimeRow label="Started" value={startT} suggest={item.plannedStart && hhmm(item.plannedStart)} onChange={setStartT} />
        <TimeRow label="Ended" value={endT} suggest={item.plannedEnd && hhmm(item.plannedEnd)} onChange={setEndT} />
      </Group>
      <ErrorText>{error}</ErrorText>
      <Kicker>Outcome</Kicker>
      <View style={s.row}>
        {(item.isHighlight ? (['done', 'skipped'] as const) : (['done', 'partly', 'skipped'] as const)).map((o) => ( // D27: no partly for the Highlight
          <Chip key={o} label={cap(o)} on={outcome === o} onPress={() => setOutcome(o)} />
        ))}
      </View>
    </Sheet>
  );
}

const LATE_MIN = 5;
// F9: one outcome tag per row (on time green, late orange, skipped or missed red); the sub-line says only
// how the start went [D19], then the real time spent, Done minus Start, never set against the plan [D50, D78].
// A started task stays in progress until Done. F68's past day shows the same lines.
function status(i: PlanItem): { kind: 'done' | 'late' | 'skipped' | 'missed' | 'started' | 'partly'; label: string; sub: string } {
  const late = !!i.actualStart && !!i.plannedStart && +i.actualStart - +i.plannedStart > LATE_MIN * 60_000;
  const took = i.actualStart && i.actualEnd ? ` · took ${formatMin(Math.max(0, Math.round((+i.actualEnd - +i.actualStart) / 60_000)))}` : '';
  const d = drift(i);
  if (i.outcome === 'done') return { kind: late ? 'late' : 'done', label: late ? 'Late' : 'Done', sub: (d || 'done') + took };
  if (i.outcome === 'partly') return { kind: 'partly', label: 'Partly', sub: (d || 'partly done') + took };
  if (i.outcome === 'skipped') return { kind: 'skipped', label: 'Skipped', sub: `skipped${i.skipReason ? ` · ${i.skipReason}` : ''}` };
  if (i.outcome === 'missed') return { kind: 'missed', label: 'Missed', sub: 'no tap' };
  return { kind: 'started', label: 'Started', sub: `in progress · ${formatMin(Math.max(0, Math.round((Date.now() - +i.actualStart!) / 60_000)))} so far` };
}
const DOT = { done: C.green, late: C.orange, partly: C.orange, skipped: C.red, missed: C.red, started: C.gold };

// F9 TD-3, F58 TD-11: what really happened, plus Qiyam entries [S36-S39, S84, D60]. Tap a row to fix times.
// F75: once the date's Reflect is saved, rows no longer open the fix-times sheet [D21].
// Only what was started or has an outcome; day one's "Before you started" items are not counted [D56].
// readOnly: F68's "What happened" for a past day; no fixes, Qiyam is shown in its Reflect card instead.
export function ActionTab({ day, readOnly }: { day: Day; readOnly?: boolean }) {
  const [fixing, setFixing] = useState<PlanItem>();
  const [skipping, setSkipping] = useState<PlanItem>();
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 60_000); // "so far" moves each minute while the tab is open
    return () => clearInterval(t);
  }, []);
  const { plan, date } = day;
  const items = plan.items
    .filter((i) => !i.unscheduled && !i.before && (i.actualStart || i.outcome !== 'pending'))
    .sort((a, b) => +(a.actualStart ?? a.plannedStart ?? 0) - +(b.actualStart ?? b.plannedStart ?? 0)); // F9: by the time each row shows
  const qiyam = readOnly ? [] : repo.qiyam(date, date);
  const locked = readOnly || !!contextOf(date).final;

  return (
    <>
      {qiyam.map((q) => (
        <TimelineRow key={q.id} time="" dot={C.purple}>
          <View style={s.row}>
            <Text style={[s.body, { fontSize: 14 }]}>Qiyam · {q.title}</Text>
            <Tag kind="qiyam" label="Qiyam" />
          </View>
          <Text style={s.caption}>recorded in Reflect{q.minutes ? ` · ${formatMin(q.minutes)}` : ''}</Text>
        </TimelineRow>
      ))}
      {items.map((i) => {
        const st = status(i);
        return (
          <TimelineRow key={i.id} time={hhmm(i.actualStart ?? i.plannedStart ?? new Date())} dot={DOT[st.kind]} onPress={locked ? undefined : () => setFixing(i)}>
            <View style={s.row}>
              {i.isHighlight && <Star size={14} color={C.text} />}
              <Text style={[s.body, { fontSize: 14 }]}>{i.title}</Text>
              <Tag kind={st.kind} label={st.label} />
            </View>
            <Text style={s.caption}>{st.sub}</Text>
          </TimelineRow>
        );
      })}
      {items.length === 0 && qiyam.length === 0 ? (
        <EmptyState icon={Play} title="Nothing recorded yet" body="Tap Start on an alert or on the task in Plan. What really happened, and how far it drifted, shows up here." />
      ) : (
        !locked && <Text style={[s.caption, { textAlign: 'center' }]}>Tap a row to fix times</Text>
      )}
      {fixing && (
        <FixSheet
          day={day}
          item={fixing}
          close={() => setFixing(undefined)}
          onSkipped={() => {
            setSkipping(fixing);
            setFixing(undefined);
          }}
        />
      )}
      {skipping && <SkipSheet day={day} item={skipping} close={() => setSkipping(undefined)} />}
    </>
  );
}

// F11 TD-5, F59 TD-12: skipped and missed tasks with reasons, and Tomorrow by choice; moved shows a check [S40-S43, D20, D51].
export function ReviewTab({ day }: { day: Day }) {
  const { plan, date } = day;
  const tomorrowDate = addDays(date, 1);
  const tomorrow = repo.plan(tomorrowDate) ?? syncTemplate(undefined, contextOf(tomorrowDate));
  const slipped = plan.items.filter((i) => ['skipped', 'missed', 'partly'].includes(i.outcome));
  return (
    <>
      {slipped.map((i) => {
        const moved = tomorrow.items.some((t) => t.movedFromItemId === i.id);
        const mins = i.plannedStart && i.plannedEnd ? Math.round((+i.plannedEnd - +i.plannedStart) / 60_000) : undefined;
        return (
          <View key={i.id} style={[s.card, { gap: 10 }]}>
            <View style={[s.row, { justifyContent: 'space-between' }]}>
              <Text style={[s.headline, { fontSize: 15 }]}>{i.title}</Text>
              <Tag kind={i.outcome as 'skipped' | 'missed' | 'partly'} label={cap(i.outcome)} />
            </View>
            <Text style={[s.caption, { marginTop: -6 }]}>
              {i.plannedStart ? hhmm(i.plannedStart) : 'no time'}
              {i.outcome === 'missed' ? ' · no tap' : mins ? ` · ${formatMin(mins)}` : ''}
              {i.moveCount > 0 ? ` · moved ${i.moveCount}x` : ''}
            </Text>
            {i.outcome !== 'partly' && <Reasons day={day} item={i} />}
            {moved ? (
              <View style={[s.row, { backgroundColor: `${C.green}26`, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7, alignSelf: 'flex-start', gap: 6 }]}>
                <Check size={14} color={C.green} />
                <Text style={{ color: C.green, fontWeight: '700', fontSize: 13 }}>Moved to tomorrow</Text>
              </View>
            ) : (
              <Btn
                small
                icon={ArrowRight}
                title="Tomorrow"
                onPress={() => {
                  repo.savePlan(addMoved(tomorrow, [i]));
                  day.save(plan);
                }}
              />
            )}
          </View>
        );
      })}
      {slipped.length === 0 && (
        // Green check: an empty Review is good news.
        <EmptyState icon={CircleCheck} color={C.green} title="Nothing slipped today" body="Skipped and missed tasks land here with their reasons, so you can move them to tomorrow." />
      )}
    </>
  );
}
