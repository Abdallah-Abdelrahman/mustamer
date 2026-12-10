import { useState } from 'react';
import { Alert, Text, TextInput, View } from 'react-native';
import { correct, drift } from '../core/actions';
import { addDays, atLocal } from '../core/calendar';
import { addMoved, syncTemplate, type DayPlan, type PlanItem } from '../core/plan';
import { SKIP_REASONS, type SkipReason } from '../core/reflect';
import { repo } from './db';
import { Btn, Chip, hhmm, TimeField } from './fields';
import { C, s } from './theme';
import { contextOf, type Day } from './Today';
import { systemClock } from '../adapters/systemClock';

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
          <Chip key={r} label={r} on={item.skipReason === r} onPress={() => day.save(withReason(day.plan, item.id, r, note))} />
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

// What actually happened: actual times, drift, outcome, plus Qiyam entries [S36-S39, S84].
export function ActionTab({ day }: { day: Day }) {
  const [fixing, setFixing] = useState<string>();
  const { plan, date } = day;
  const items = plan.items.filter((i) => !i.unscheduled).sort((a, b) => +(a.plannedStart ?? 0) - +(b.plannedStart ?? 0));
  const qiyam = repo.qiyam(date, date);
  const at = (t: string) => atLocal(date, t, systemClock.timeZone);

  return (
    <>
      {qiyam.map((q) => (
        <View key={q.id} style={[s.card, { borderLeftWidth: 3, borderLeftColor: C.purple }]}>
          <Text style={s.text}>Qiyam · {q.title}</Text>
          <Text style={s.note}>unplanned{q.minutes ? ` · ${q.minutes} min` : ''}</Text>
        </View>
      ))}
      {items.map((i) => (
        <View key={i.id} style={s.card}>
          <Text style={s.text}>
            {i.isHighlight ? '★ ' : ''}
            {i.title}
          </Text>
          <Text style={s.note}>
            planned {i.plannedStart ? `${hhmm(i.plannedStart)}–${hhmm(i.plannedEnd!)}` : '—'} · actual{' '}
            {i.actualStart ? hhmm(i.actualStart) : '—'}–{i.actualEnd ? hhmm(i.actualEnd) : '—'}
          </Text>
          {!!drift(i) && <Text style={{ color: C.orange, fontSize: 13 }}>{drift(i)}</Text>}
          <View style={s.row}>
            {(['done', 'partly', 'skipped'] as const).map((o) => (
              <Chip key={o} label={o} on={i.outcome === o} onPress={() => day.save(correct(plan, i.id, { outcome: o }))} />
            ))}
            {i.outcome === 'missed' && <Text style={{ color: C.danger }}>missed</Text>}
          </View>
          {i.outcome === 'skipped' && <Reasons day={day} item={i} />}
          {fixing === i.id ? (
            <>
              <TimeField label="Actual start" value={i.actualStart ? hhmm(i.actualStart) : ''} onChange={(t) => day.save(correct(plan, i.id, { actualStart: at(t) }))} />
              <TimeField label="Actual end" value={i.actualEnd ? hhmm(i.actualEnd) : ''} onChange={(t) => day.save(correct(plan, i.id, { actualEnd: at(t) }))} />
              <Btn title="Done fixing" onPress={() => setFixing(undefined)} />
            </>
          ) : (
            <Btn title="Fix times" onPress={() => setFixing(i.id)} />
          )}
        </View>
      ))}
      {items.length === 0 && qiyam.length === 0 && <Text style={s.note}>Nothing recorded yet.</Text>}
    </>
  );
}

// Skipped and missed tasks with reasons, and "→ tomorrow" by choice [S40-S43, D20].
export function ReviewTab({ day }: { day: Day }) {
  const { plan, date } = day;
  const tomorrowDate = addDays(date, 1);
  const tomorrow = repo.plan(tomorrowDate) ?? syncTemplate(undefined, contextOf(tomorrowDate));
  const slipped = plan.items.filter((i) => ['skipped', 'missed', 'partly'].includes(i.outcome));
  return (
    <>
      {slipped.map((i) => {
        const moved = tomorrow.items.some((t) => t.movedFromItemId === i.id);
        return (
          <View key={i.id} style={s.card}>
            <Text style={s.text}>
              {i.title} <Text style={{ color: i.outcome === 'missed' ? C.danger : C.muted }}>· {i.outcome}</Text>
            </Text>
            {i.moveCount > 0 && <Text style={s.note}>already moved {i.moveCount}×</Text>}
            {i.outcome !== 'partly' && <Reasons day={day} item={i} />}
            <Btn
              title={moved ? 'Moved to tomorrow ✓' : '→ tomorrow'}
              onPress={() => {
                if (moved) return;
                repo.savePlan(addMoved(tomorrow, [i]));
                day.save(plan);
                Alert.alert(`${i.title} is in tomorrow's plan, unscheduled.`);
              }}
            />
          </View>
        );
      })}
      {slipped.length === 0 && <Text style={s.note}>Nothing skipped or missed.</Text>}
    </>
  );
}
