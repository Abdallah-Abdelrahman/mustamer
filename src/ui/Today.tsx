import { useRef, useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, Text, TextInput, useWindowDimensions, View, type ScrollViewInstance } from 'react-native';
import { refresh } from '../adapters/refresh';
import { systemClock } from '../adapters/systemClock';
import { applyEvent } from '../core/actions';
import { highlightStreak, loadHistory, reflectStreak } from '../core/badges';
import { addDays, atLocal, isFinal, localDate, WEEKDAYS, weekStart, type PlanDate } from '../core/calendar';
import { liveActivities, saveOneOff } from '../core/library';
import { addMoved, addTask, editTask, highlightOf, overlaps, removeTask, setHighlight, syncTemplate, type DayPlan, type PlanContext, type PlanItem } from '../core/plan';
import { prayerTimes } from '../core/prayer';
import type { Mark } from '../core/streaks';
import { repo } from './db';
import { ActionTab, ReviewTab } from './DayTabs';
import { Btn, Chip, hhmm, TimeField } from './fields';
import { C, s } from './theme';

const MIN = 60_000;
const TABS = ['Plan', 'Action', 'Review'] as const;

export const dayTitle = (d: PlanDate) => new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

export function contextOf(date: PlanDate): PlanContext {
  const st = repo.settings()!;
  return { date, lib: repo.library()!, prayers: prayerTimes(date, st.coordinates, st.prayerMethod), timeZone: systemClock.timeZone };
}

const planOf = (date: PlanDate) => repo.plan(date) ?? syncTemplate(undefined, contextOf(date));

// 'HH:MM' on a plan date; an end at or before the start runs past midnight [D58 build detail].
export function slotOf(date: PlanDate, start: string, end: string) {
  const tz = systemClock.timeZone;
  const a = atLocal(date, start, tz);
  let b = atLocal(date, end, tz);
  if (b <= a) b = atLocal(addDays(date, 1), end, tz);
  return { start: a, end: b };
}

// What every tab needs: the plan date and a save that also refreshes the alerts [spec module 4].
export type Day = { date: PlanDate; plan: DayPlan; save: (p: DayPlan | string) => boolean; today: PlanDate };

// Today [S17-S24, S36-S43, S81, S84]: week strip card (1B), then Plan / Action / Review swipe tabs.
export default function Today({ onSettings, onReflect, version }: { onSettings: () => void; onReflect: () => void; version: number }) {
  const [, bump] = useState(0);
  const { width } = useWindowDimensions();
  const pager = useRef<ScrollViewInstance>(null);
  const [tab, setTab] = useState(0);
  const now = new Date();
  const today = localDate(now, systemClock.timeZone); // between midnight and Fajr this is already the new date [D52]
  const [date, setDate] = useState(today);
  const save = (p: DayPlan | string) => {
    if (typeof p === 'string') {
      Alert.alert(p);
      return false;
    }
    repo.savePlan(p);
    bump((n) => n + 1);
    refresh(repo).then(() => bump((n) => n + 1));
    return true;
  };
  const day: Day = { date, plan: planOf(date), save, today };

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }} key={version}>
      <View style={{ paddingTop: 64, paddingHorizontal: 16, gap: 12 }}>
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <View>
            <Text style={s.kicker}>Mustamer</Text>
            <Text style={s.h1}>{dayTitle(today)}</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Settings" onPress={onSettings} style={{ backgroundColor: C.card, borderRadius: 20, padding: 10 }}>
            <Text style={{ color: C.text, fontSize: 18 }}>⚙</Text>
          </Pressable>
        </View>
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <ReflectControl today={today} onChange={() => bump((n) => n + 1)} />
          <Pressable accessibilityRole="button" onPress={onReflect} style={{ backgroundColor: C.card, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6 }}>
            <Text style={{ color: C.purple, fontWeight: '600' }}>Reflect now</Text>
          </Pressable>
        </View>
        <WeekStrip today={today} now={now} />
        <View style={[s.row, { backgroundColor: C.card, borderRadius: 10, padding: 4, flexWrap: 'nowrap' }]}>
          {TABS.map((t, i) => (
            <Pressable
              key={t}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === i }}
              onPress={() => {
                setTab(i);
                pager.current?.scrollTo({ x: i * width, animated: true });
              }}
              style={{ flex: 1, padding: 8, borderRadius: 8, alignItems: 'center', backgroundColor: tab === i ? C.line : undefined }}
            >
              <Text style={{ color: tab === i ? C.text : C.muted }}>{t}</Text>
            </Pressable>
          ))}
        </View>
        <View style={s.row}>
          <Chip label="Today" on={date === today} onPress={() => setDate(today)} />
          <Chip label="Tomorrow" on={date === addDays(today, 1)} onPress={() => setDate(addDays(today, 1))} />
        </View>
      </View>
      <ScrollView
        ref={pager}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={(e) => setTab(Math.round(e.nativeEvent.contentOffset.x / width))}
      >
        {[PlanTab, ActionTab, ReviewTab].map((Tab, i) => (
          <ScrollView key={i} style={{ width }} contentContainerStyle={{ padding: 16, paddingBottom: 48, gap: 10 }} keyboardShouldPersistTaps="handled">
            <Tab day={day} />
          </ScrollView>
        ))}
      </ScrollView>
    </View>
  );
}

// "Reflect at 21:30 ›" changes tonight's time only [D10].
function ReflectControl({ today, onChange }: { today: PlanDate; onChange: () => void }) {
  const [editing, setEditing] = useState(false);
  const st = repo.settings()!;
  const time = st.reflectOverride?.date === today ? st.reflectOverride.time : st.reflectTime;
  if (!editing)
    return (
      <Pressable accessibilityRole="button" onPress={() => setEditing(true)}>
        <Text style={{ color: C.purple, fontSize: 15 }}>🌙 Reflect at {time} ›</Text>
      </Pressable>
    );
  return (
    <View style={s.card}>
      <TimeField
        label="Tonight's Reflect at"
        value={time}
        onChange={(t) => {
          repo.saveSettings({ ...repo.settings()!, reflectOverride: { date: today, time: t } });
          refresh(repo);
          onChange();
        }}
      />
      <Btn title="Done" onPress={() => setEditing(false)} />
    </View>
  );
}

const DOT: Record<Mark, { bg: string; fg: string; border?: string }> = {
  done: { bg: C.orange, fg: C.bg },
  freeze: { bg: '#2b4a6b', fg: C.text },
  rest: { bg: C.bg, fg: C.muted, border: C.line },
  miss: { bg: C.line, fg: C.muted },
  today: { bg: C.bg, fg: C.orange, border: C.orange },
  none: { bg: C.line, fg: C.muted },
};

// Week strip card 1B: both streak counts and this Sat-Fri week's Highlight marks [S24, S61, D31].
function WeekStrip({ today, now }: { today: PlanDate; now: Date }) {
  const st = repo.settings()!;
  const fajrOf = (d: PlanDate) => prayerTimes(d, st.coordinates, st.prayerMethod).fajr;
  const reflected = new Set(repo.reflections(addDays(today, -1), today).map((r) => r.planDate));
  const openDates = [addDays(today, -1), today].filter((d) => !isFinal(d, reflected.has(d), now, fajrOf));
  const h = loadHistory(repo, repo.library()!, today, openDates);
  const hs = h && highlightStreak(h);
  const rs = h && reflectStreak(h);
  const days = WEEKDAYS.map((_, i) => addDays(weekStart(today), i));
  const frozen = days.find((d) => hs?.marks.get(d) === 'freeze');
  const rest = new Set(repo.restDays());
  return (
    <View style={s.card}>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Text style={{ color: C.text, fontWeight: '700' }}>🔥 Highlight {hs?.count ?? 0} days</Text>
        <Text style={{ color: C.purple }}>🌙 Reflect {rs?.count ?? 0}</Text>
      </View>
      <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'nowrap' }]}>
        {days.map((d, i) => {
          const mark: Mark = rest.has(d) ? 'rest' : (hs?.marks.get(d) ?? (d === today ? 'today' : 'none'));
          const dot = DOT[mark];
          const letter = mark === 'freeze' ? '❄' : mark === 'rest' ? 'S' : 'SSMTWTF'[i];
          return (
            <View
              key={d}
              accessibilityLabel={`${dayTitle(d)}: ${mark}`}
              style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: dot.bg, borderWidth: dot.border ? 2 : 0, borderColor: dot.border, borderStyle: mark === 'rest' ? 'dashed' : 'solid' }}
            >
              <Text style={{ color: dot.fg, fontWeight: '700' }}>{letter}</Text>
            </View>
          );
        })}
      </View>
      {(frozen || days.some((d) => rest.has(d))) && (
        <Text style={s.note}>
          {frozen ? `❄ freeze used ${dayTitle(frozen).slice(0, 3)}` : ''}
          {frozen && days.some((d) => rest.has(d)) ? ' · ' : ''}
          {days.some((d) => rest.has(d)) ? 'S = rest day' : ''}
        </Text>
      )}
    </View>
  );
}

type Editing = { item?: PlanItem; highlight?: boolean } | undefined;

function PlanTab({ day }: { day: Day }) {
  const [editing, setEditing] = useState<Editing>();
  const { plan, date, today } = day;
  const ctx = contextOf(date);
  const highlight = highlightOf(plan);
  const flagged = overlaps(plan);
  const timed = plan.items.filter((i) => !i.isHighlight && !i.unscheduled && i.plannedStart).sort((a, b) => +a.plannedStart! - +b.plannedStart!);
  const unscheduled = plan.items.filter((i) => i.unscheduled && !i.isHighlight);
  const rest = repo.restDays().includes(date);

  return (
    <>
      {highlight ? (
        <Pressable accessibilityRole="button" onPress={() => setEditing({ item: highlight })} style={[s.card, { borderWidth: 1, borderColor: C.gold, backgroundColor: '#2a2410' }]}>
          <Text style={{ color: C.gold, fontSize: 12, letterSpacing: 1 }}>★ HIGHLIGHT</Text>
          <Text style={{ color: C.text, fontSize: 17, fontWeight: '700' }}>{highlight.title}</Text>
          <Text style={s.note}>
            {highlight.plannedStart ? `${hhmm(highlight.plannedStart)} – ${hhmm(highlight.plannedEnd!)}` : 'no time yet'} · {highlight.outcome}
          </Text>
        </Pressable>
      ) : date === today ? (
        // Reflect was skipped last night: pick today's Highlight here [S81, D56].
        <Pressable accessibilityRole="button" onPress={() => setEditing({ highlight: true })} style={[s.card, { borderWidth: 1, borderColor: C.gold, borderStyle: 'dashed' }]}>
          <Text style={{ color: C.gold, fontWeight: '700' }}>★ Pick today&apos;s Highlight</Text>
          <Text style={s.note}>Choose a task or type a new one with a time.</Text>
        </Pressable>
      ) : (
        <Text style={s.note}>Tomorrow&apos;s Highlight is picked in tonight&apos;s Reflect.</Text>
      )}

      {date > today && (
        <Chip
          label={rest ? 'Rest day ✓' : 'Mark as rest day'}
          on={rest}
          onPress={() => {
            repo.setRestDay(date, !rest);
            day.save(plan);
          }}
        />
      )}

      {unscheduled.length > 0 && (
        <View style={s.card}>
          <Text style={s.kicker}>Unscheduled</Text>
          {unscheduled.map((i) => (
            <Pressable key={i.id} accessibilityRole="button" onPress={() => setEditing({ item: i })}>
              <Text style={s.text}>
                {i.title} <Text style={s.note}>· moved {i.moveCount}× · tap to give it a time</Text>
              </Text>
            </Pressable>
          ))}
        </View>
      )}

      {/* F7: the Prayers block expands into one item per prayer, with a purple edge [D72]. */}
      {timed.map((i) => {
        const prayer = !!ctx.lib.activities.find((a) => a.id === i.activityId)?.prayer;
        return (
          <View key={i.id} style={[s.row, { flexWrap: 'nowrap', alignItems: 'flex-start' }]}>
            <Text style={{ color: C.muted, width: 44, paddingTop: 12 }}>{hhmm(i.plannedStart!)}</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => setEditing({ item: i })}
              style={[s.card, { flex: 1 }, prayer && { borderLeftWidth: 3, borderLeftColor: C.purple }]}
            >
              <Text style={s.text}>{i.title}</Text>
              <Text style={s.note}>
                {prayer ? 'prayer · ' : ''}
                {hhmm(i.plannedStart!)}–{hhmm(i.plannedEnd!)}
                {i.outcome !== 'pending' ? ` · ${i.outcome}` : i.actualStart ? ` · started ${hhmm(i.actualStart)}` : ''}
                {i.moveCount ? ` · moved ${i.moveCount}×` : ''}
              </Text>
              {flagged.has(i.id) && <Text style={{ color: C.orange, fontSize: 13 }}>⚠ overlaps another task</Text>}
              {date === today && i.outcome === 'pending' && (
                <Btn
                  title={i.actualStart ? 'Done' : 'Start'}
                  onPress={() => day.save(applyEvent(plan, { kind: i.actualStart ? 'done' : 'start', itemId: i.id, at: new Date() }))}
                />
              )}
            </Pressable>
          </View>
        );
      })}
      {timed.length === 0 && unscheduled.length === 0 && <Text style={s.note}>Nothing planned. Add a task or set up Templates.</Text>}

      <Btn title="+ Add task" onPress={() => setEditing({})} />

      <Modal visible={!!editing} animationType="slide" onRequestClose={() => setEditing(undefined)}>
        {editing && <TaskEditor day={day} ctx={ctx} editing={editing} close={() => setEditing(undefined)} />}
      </Modal>
    </>
  );
}

// Add / edit / move / delete one task in today's or tomorrow's plan; the template is not touched [S21, S22, D25].
function TaskEditor({ day, ctx, editing, close }: { day: Day; ctx: PlanContext; editing: NonNullable<Editing>; close: () => void }) {
  const { plan, date, today } = day;
  const item = editing.item;
  const [title, setTitle] = useState(item?.title ?? '');
  const [activityId, setActivityId] = useState(item?.activityId);
  const [start, setStart] = useState(item?.plannedStart ? hhmm(item.plannedStart) : '');
  const [end, setEnd] = useState(item?.plannedEnd ? hhmm(item.plannedEnd) : '');
  const [pickId, setPickId] = useState<string>();
  const [prefill, setPrefill] = useState(0); // remounts the time fields when a chip fills them in
  const lib = repo.library()!;
  const valid = /^\d\d:\d\d$/;
  const slot = () => (valid.test(start) && valid.test(end) ? slotOf(date, start, end) : undefined);
  const done = (ok: boolean) => ok && close();

  const submit = () => {
    const sl = slot();
    if (!sl) return Alert.alert('Set a start and end time.');
    if (editing.highlight)
      return done(day.save(setHighlight(plan, ctx, pickId ? { itemId: pickId, ...sl } : { title, activityId, ...sl })));
    if (item) return done(day.save(editTask(plan, ctx, item.id, { title, slot: sl })));
    done(day.save(addTask(plan, ctx, { title, activityId, ...sl })));
  };

  return (
    <ScrollView contentContainerStyle={s.screen} keyboardShouldPersistTaps="handled">
      <Text style={s.h1}>{editing.highlight ? "Today's Highlight" : item ? 'Edit task' : 'Add task'}</Text>
      <Text style={s.note}>{dayTitle(date)} only. The template stays as it is.</Text>

      {editing.highlight && (
        <>
          <Text style={s.text}>Pick a task</Text>
          <View style={s.row}>
            {plan.items.map((i) => (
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
          <Text style={s.text}>or type a new one</Text>
        </>
      )}

      {!item && !pickId && (
        <View style={s.row}>
          {liveActivities(lib).map((a) => (
            <Chip
              key={a.id}
              label={a.name}
              on={activityId === a.id}
              onPress={() => {
                setActivityId(a.id);
                setTitle(a.name);
                if (valid.test(start)) {
                  const e = new Date(atLocal(date, start, ctx.timeZone).getTime() + a.defaultDurationMin * MIN);
                  setEnd(hhmm(e));
                  setPrefill((n) => n + 1);
                }
              }}
            />
          ))}
        </View>
      )}
      <TextInput
        style={s.input}
        value={title}
        onChangeText={(t) => {
          setTitle(t);
          setPickId(undefined);
        }}
        placeholder="What"
        placeholderTextColor={C.muted}
        accessibilityLabel="Task title"
      />
      <TimeField key={`s${prefill}`} label="Start" value={start} onChange={setStart} />
      <TimeField key={`e${prefill}`} label="End" value={end} onChange={setEnd} />
      <Btn title="Save" kind="primary" onPress={submit} />

      {item && !item.activityId && (
        // A one-off task, saved to the library with one tap [S22, D62].
        <Btn
          title="Save to library"
          onPress={() => {
            const sl = slot();
            const r = saveOneOff(lib, title, sl ? Math.round((+sl.end - +sl.start) / MIN) : 30, repo.settings()!.defaultSounds.task);
            if (typeof r === 'string') return Alert.alert(r);
            repo.saveLibrary(r.lib);
            done(day.save({ ...plan, items: plan.items.map((i) => (i.id === item.id ? { ...i, activityId: r.activity.id } : i)) }));
          }}
        />
      )}
      {item && date === today && item.outcome === 'pending' && !item.actualStart && (
        <Btn
          title="Move to tomorrow"
          onPress={() => {
            const tomorrow = addDays(date, 1);
            repo.savePlan(addMoved(planOf(tomorrow), [item]));
            done(day.save(removeTask(plan, item.id)));
          }}
        />
      )}
      {item && <Btn title="Delete from this day" kind="danger" onPress={() => done(day.save(removeTask(plan, item.id)))} />}
      <Btn title="Cancel" onPress={close} />
    </ScrollView>
  );
}
