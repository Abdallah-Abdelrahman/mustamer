import * as Haptics from 'expo-haptics';
import { Calendar, Clock, Flame, Menu, Moon, Snowflake, Sparkles, Star, X } from 'lucide-react-native';
import { Fragment, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Pressable, ScrollView, Switch, Text, useWindowDimensions, View, type ScrollViewInstance } from 'react-native';
import { GestureDetector, useNativeGesture, usePanGesture, type PanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { refresh } from '../adapters/refresh';
import { systemClock } from '../adapters/systemClock';
import { applyEvent, dueState } from '../core/actions';
import { highlightStreak, loadHistory, reflectStreak, streakNote, type StreakNote } from '../core/badges';
import { reflectBar, reflectTimeOf } from '../core/reflect';
import { addDays, atLocal, formatMin, isFinal, localDate, WEEKDAYS, weekday, weekStart, type PlanDate } from '../core/calendar';
import { autoScrollStep, dropTarget, type RowBox } from '../core/drag';
import { highlightOf, overlaps, swapItems, swappable, syncTemplate, undoSwap, type DayPlan, type PlanContext, type PlanItem } from '../core/plan';
import { prayerTimes } from '../core/prayer';
import type { Mark } from '../core/streaks';
import { repo } from './db';
import { ActionTab, ReviewTab } from './DayTabs';
import { DAY_NAMES, hhmm } from './fields';
import { Btn, EmptyState, Group, Header, Row, Segmented, TAB_INSET, Tag, TimeSheet, toast } from './kit';
import { HighlightSheet, SwapSheet, TaskSheet } from './TaskSheet';
import { C, R, s } from './theme';

const TABS = ['Plan', 'Action', 'Review'] as const;
type TabProps = { day: Day; onTemplates: () => void; onTomorrow?: () => void; onDrag?: (on: boolean) => void; scroll?: RefObject<Scroller> };
// F92 (D80): the Plan page's vertical scroll, for auto-scroll while a task is lifted: offset, viewport and content height.
type Scroller = { view: ScrollViewInstance | null; y: number; h: number; content: number };

export const dayTitle = (d: PlanDate) => new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');

export function contextOf(date: PlanDate): PlanContext {
  const st = repo.settings()!;
  const fajrOf = (d: PlanDate) => prayerTimes(d, st.coordinates, st.prayerMethod).fajr;
  // F75: once its Reflect is saved the date is final; nothing new is added to it [D21].
  const final = isFinal(date, repo.reflections(date, date).length > 0, new Date(), fajrOf);
  return { date, lib: repo.library()!, prayers: prayerTimes(date, st.coordinates, st.prayerMethod), timeZone: systemClock.timeZone, final };
}

export const planOf = (date: PlanDate) => repo.plan(date) ?? syncTemplate(undefined, contextOf(date));

// 'HH:MM' on a plan date; an end at or before the start runs past midnight [D58 build detail].
export function slotOf(date: PlanDate, start: string, end: string) {
  const tz = systemClock.timeZone;
  const a = atLocal(date, start, tz);
  let b = atLocal(date, end, tz);
  if (b <= a) b = atLocal(addDays(date, 1), end, tz);
  return { start: a, end: b };
}

// What every tab needs: the plan date and a save that also refreshes the alerts [spec module 4].
// save returns the validation message when the change is refused, shown inline by the caller.
export type Day = { date: PlanDate; plan: DayPlan; save: (p: DayPlan | string) => string | undefined; today: PlanDate };

export const isPrayer = (ctx: PlanContext, i: PlanItem) => !!ctx.lib.activities.find((a) => a.id === i.activityId)?.prayer;
export const range = (i: PlanItem) => `${hhmm(i.plannedStart!)} to ${hhmm(i.plannedEnd!)}`;

// Today [S17-S24, S36-S43, S81, S84]: F7-F15. Streak card, then Plan / Action / Review swipe tabs.
// Tomorrow (F12) opens from tomorrow's circle in the streak card or the text button under the plan.
// F70: `edge` is the drawer's edge pan; the pager waits for it to fail, so inside the 24 px edge a swipe right
// opens the drawer and everywhere else the pager swipes between Plan, Action and Review [D36].
export default function Today({ edge, onMenu, onReflect, onTemplates }: { edge: PanGesture; onMenu: () => void; onReflect: () => void; onTemplates: () => void; version: number }) {
  const [, bump] = useState(0);
  const { width } = useWindowDimensions();
  const pager = useRef<ScrollViewInstance>(null);
  const [tab, setTab] = useState(0);
  const [dragging, setDragging] = useState(false); // F92: a lifted task holds the pager; the page only auto-scrolls
  const planScroll = useRef<Scroller>({ view: null, y: 0, h: 0, content: 0 });
  const pagerGesture = useNativeGesture({ requireToFail: edge });
  const now = new Date();
  const today = localDate(now, systemClock.timeZone); // between midnight and Fajr this is already the new date [D52]
  const [date, setDate] = useState(today);
  // F9: only a real date change moves Today back to today's date; the segment stays.
  const [seen, setSeen] = useState(today);
  const [note, setNote] = useState<PlanDate>();
  const noteWas = useRef<PlanDate>(undefined);
  if (seen !== today) {
    setSeen(today);
    setDate(today);
  }
  const save = (p: DayPlan | string) => {
    if (typeof p === 'string') return p;
    repo.savePlan(p);
    bump((n) => n + 1);
    refresh(repo).then(() => bump((n) => n + 1));
  };
  const day: Day = { date, plan: planOf(date), save, today };
  const tomorrow = date > today;

  return (
    // F84: any tap closes the streak note; a dot then reopens it unless it was the one shown before this tap.
    <View
      style={{ flex: 1, backgroundColor: C.bg }}
      onTouchStart={() => {
        noteWas.current = note;
        if (note) setNote(undefined);
      }}
    >
      <View style={{ paddingTop: 64, paddingHorizontal: 16, gap: 12 }}>
        <Header kicker={dayTitle(date)} title={tomorrow ? 'Tomorrow' : 'Today'} onMenu={onMenu} />
        {tomorrow ? (
          <Segmented options={['Today', 'Tomorrow'] as const} value="Tomorrow" onChange={(v) => v === 'Today' && setDate(today)} />
        ) : (
          <>
            <ReflectBar now={now} onReflect={onReflect} onChange={() => bump((n) => n + 1)} />
            <WeekStrip today={today} now={now} onTomorrow={() => setDate(addDays(today, 1))} note={note} onNote={(d) => setNote(noteWas.current === d ? undefined : d)} />
            <Segmented
              options={TABS}
              value={TABS[tab]}
              onChange={(t) => {
                const i = TABS.indexOf(t);
                setTab(i);
                pager.current?.scrollTo({ x: i * width, animated: true });
              }}
            />
          </>
        )}
      </View>
      {tomorrow ? (
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: TAB_INSET, gap: 10 }}>
          <PlanTab day={day} onTemplates={onTemplates} />
        </ScrollView>
      ) : (
        // F9: the pager position has one writer per change. A `contentOffset` prop changed on every tab switch
        // (Fabric applies it on each change) fought the animated scrollTo, and the scroll end wrote the old
        // tab back, so tapping Action did nothing. It is only restored on mount (back from Tomorrow).
        <GestureDetector gesture={pagerGesture}>
          <ScrollView
            ref={pager}
            horizontal
            pagingEnabled
            scrollEnabled={!dragging}
            showsHorizontalScrollIndicator={false}
            onLayout={() => pager.current?.scrollTo({ x: tab * width, animated: false })}
            onMomentumScrollEnd={(e) => setTab(Math.round(e.nativeEvent.contentOffset.x / width))}
          >
            {PAGES.map((Tab, i) => (
              <ScrollView
                key={i}
                style={{ width }}
                scrollEnabled={!dragging}
                contentContainerStyle={{ padding: 16, paddingBottom: TAB_INSET, gap: 10 }}
                keyboardShouldPersistTaps="handled"
                {...(i === 0 && {
                  ref: (v: ScrollViewInstance | null) => void (planScroll.current.view = v),
                  scrollEventThrottle: 16,
                  onScroll: (e: { nativeEvent: { contentOffset: { y: number } } }) => void (planScroll.current.y = e.nativeEvent.contentOffset.y),
                  onLayout: (e: { nativeEvent: { layout: { height: number } } }) => void (planScroll.current.h = e.nativeEvent.layout.height),
                  onContentSizeChange: (_w: number, h: number) => void (planScroll.current.content = h),
                })}
              >
                <Tab day={day} onTemplates={onTemplates} onTomorrow={() => setDate(addDays(today, 1))} onDrag={setDragging} scroll={planScroll} />
              </ScrollView>
            ))}
          </ScrollView>
        </GestureDetector>
      )}
    </View>
  );
}

// F14 TD-8: the purple Reflect bar; "change" moves tonight's time only (F19 SH-3) [D10].
// Before Reflect time it still shows, so Reflect early and tonight's time stay reachable.
// F76 TD-8b: it follows the date Reflect would close; after midnight that is the day before, open until Fajr [D54].
function ReflectBar({ now, onReflect, onChange }: { now: Date; onReflect: () => void; onChange: () => void }) {
  const [editing, setEditing] = useState(false);
  const st = repo.settings()!;
  const tz = systemClock.timeZone;
  const bar = reflectBar(now, tz, (d) => prayerTimes(d, st.coordinates, st.prayerMethod).fajr, (d) => repo.reflections(d, d).length > 0, st);
  if (!bar) return null;
  const { date } = bar;
  const time = reflectTimeOf(date, st);
  return (
    <View style={{ backgroundColor: C.purple_dim, borderWidth: 1, borderColor: C.purple, borderRadius: R.card, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <View style={{ flex: 1, gap: 2 }}>
        <View style={s.row}>
          <Moon size={16} color={C.purple} />
          <Text style={[s.headline, { color: C.purple, fontSize: 15 }]}>
            {bar.state === 'late' ? `${DAY_NAMES[weekday(date)]}'s Reflect` : bar.state === 'ready' ? 'Reflect is ready' : "Tonight's Reflect"}
          </Text>
        </View>
        {bar.state === 'late' ? (
          <Text style={[s.caption, { color: C.text }]}>Still open until Fajr at {hhmm(bar.until!)}</Text>
        ) : (
          <Text style={[s.caption, { color: C.text }]}>
            Tonight at {time} ·{' '}
            <Text accessibilityRole="button" onPress={() => setEditing(true)} style={{ textDecorationLine: 'underline', color: C.purple }}>
              change
            </Text>
          </Text>
        )}
      </View>
      <Btn small kind="purple" title="Start" onPress={onReflect} style={{ alignSelf: 'center' }} />
      {editing && (
        // F19 SH-3
        <TimeSheet
          title="Tonight's Reflect"
          action="Set"
          note={`Default stays ${st.reflectTime} · change it in Settings`}
          value={time}
          onCancel={() => setEditing(false)}
          onDone={(t) => {
            setEditing(false);
            repo.saveSettings({ ...repo.settings()!, reflectOverride: { date, time: t } });
            refresh(repo);
            onChange();
          }}
        />
      )}
    </View>
  );
}

const DOT: Record<Mark, { bg: string; fg: string; border?: string; dashed?: boolean }> = {
  done: { bg: C.orange, fg: C.bg },
  freeze: { bg: C.freeze, fg: C.text },
  rest: { bg: 'transparent', fg: C.faint, border: C.faint, dashed: true },
  miss: { bg: C.s2, fg: C.faint },
  today: { bg: 'transparent', fg: C.orange, border: C.orange },
  none: { bg: C.s2, fg: C.faint },
};

// F84 TD-14 (D31): the tapped dot's note icon, in the mark's colour (the freeze one as drawn on its dot).
const NOTE_ICON: Record<StreakNote['mark'], { Icon: typeof Flame; color: string }> = {
  done: { Icon: Flame, color: C.orange },
  freeze: { Icon: Snowflake, color: C.text },
  rest: { Icon: Moon, color: C.faint },
  miss: { Icon: X, color: C.faint },
  today: { Icon: Clock, color: C.orange },
  none: { Icon: X, color: C.faint },
  before: { Icon: Sparkles, color: C.faint },
};
const SLOT = 34; // a dot's layout slot; the ring is drawn outside it, so the row still fits the card
const POINTER = 12;

// Streak card: both streak counts and this Sat-Fri week's Highlight marks [S24, S61, D31].
// F84 TD-14: with `onNote`, a dot from Saturday up to today can be tapped: a white ring and core's note under the
// strip, with a pointer under that dot. Today closes it on any other tap. Tomorrow's dot still opens Tomorrow.
export function WeekStrip({ today, now, onTomorrow, note, onNote }: { today: PlanDate; now: Date; onTomorrow: () => void; note?: PlanDate; onNote?: (d: PlanDate) => void }) {
  const [W, setW] = useState(0);
  const st = repo.settings()!;
  const fajrOf = (d: PlanDate) => prayerTimes(d, st.coordinates, st.prayerMethod).fajr;
  const reflected = new Set(repo.reflections(addDays(today, -1), today).map((r) => r.planDate));
  const openDates = [addDays(today, -1), today].filter((d) => !isFinal(d, reflected.has(d), now, fajrOf));
  const h = loadHistory(repo, repo.library()!, today, openDates);
  const hs = h && highlightStreak(h);
  const rs = h && reflectStreak(h);
  const days = WEEKDAYS.map((_, i) => addDays(weekStart(today), i));
  const rest = new Set(repo.restDays());
  const shown = note ? streakNote(h, 'Highlight', note) : undefined;
  const at = note ? days.indexOf(note) : -1;
  const NoteIcon = NOTE_ICON[shown?.mark ?? 'before'].Icon;
  return (
    <View style={s.card}>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <View style={s.row}>
          <Flame size={16} color={C.text} />
          <Text style={[s.headline, { fontSize: 15 }]}>Highlight {hs?.count ?? 0}</Text>
        </View>
        <View style={s.row}>
          <Moon size={14} color={C.purple} />
          <Text style={{ color: C.purple, fontSize: 13.5 }}>Reflect {rs?.count ?? 0}</Text>
        </View>
      </View>
      <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'nowrap' }]} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
        {days.map((d, i) => {
          const mark: Mark = rest.has(d) ? 'rest' : (hs?.marks.get(d) ?? (d === today ? 'today' : 'none'));
          const dot = DOT[mark];
          const isTomorrow = d === addDays(today, 1);
          const tappable = !!onNote && d <= today;
          return (
            <Pressable
              key={d}
              disabled={!isTomorrow && !tappable}
              onPress={isTomorrow ? onTomorrow : () => onNote?.(d)}
              accessibilityRole={isTomorrow || tappable ? 'button' : undefined}
              accessibilityLabel={tappable ? streakNote(h, 'Highlight', d).title : `${dayTitle(d)}: ${mark}${isTomorrow ? ', open tomorrow' : ''}`}
              style={{ width: SLOT, height: SLOT, borderRadius: SLOT / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: dot.bg, borderWidth: dot.border ? 1.5 : 0, borderColor: dot.border, borderStyle: dot.dashed ? 'dashed' : 'solid' }}
            >
              {d === note && (
                // F84: a 2pt white ring with a 2pt gap, outside the slot.
                <View style={{ position: 'absolute', inset: -4 - (dot.border ? 1.5 : 0), borderRadius: SLOT / 2 + 4, borderWidth: 2, borderColor: C.text }} />
              )}
              {mark === 'freeze' ? <Snowflake size={16} color={C.text} /> : <Text style={{ color: dot.fg, fontWeight: '700', fontSize: 12 }}>{'SSMTWTF'[i]}</Text>}
            </Pressable>
          );
        })}
      </View>
      {shown && at >= 0 && (
        <View style={{ backgroundColor: C.s2, borderWidth: 1, borderColor: C.line, borderRadius: R.card, padding: 14, marginTop: 6, flexDirection: 'row', gap: 10 }}>
          <View
            style={{ position: 'absolute', top: -POINTER / 2 - 1, left: SLOT / 2 + (at * (W - SLOT)) / 6 - POINTER / 2, width: POINTER, height: POINTER, backgroundColor: C.s2, borderTopWidth: 1, borderLeftWidth: 1, borderColor: C.line, transform: [{ rotate: '45deg' }] }}
          />
          <NoteIcon size={18} color={NOTE_ICON[shown.mark].color} style={{ marginTop: 2 }} />
          <Text style={[s.body, { flex: 1, fontSize: 15 }]}>
            <Text style={{ fontWeight: '700' }}>{shown.title}</Text>
            {shown.text ? ` ${shown.text}` : ''}
          </Text>
        </View>
      )}
    </View>
  );
}

// One timeline row: time on the left, a rail, then the card. Prayers get a purple left edge [D72].
// F92: `outline` is the lifted task (gold) or the one it would swap with (dashed gold).
export function TimelineRow({ time, dot = C.line, prayer, outline, onPress, children }: { time: string; dot?: string; prayer?: boolean; outline?: 'lifted' | 'target'; onPress?: () => void; children: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'stretch', gap: 6 }}>
      <Text style={{ color: C.muted, width: 40, textAlign: 'right', paddingTop: 14, fontSize: 12 }}>{time}</Text>
      <View style={{ width: 10, alignItems: 'center' }}>
        <View style={{ position: 'absolute', top: 0, bottom: -10, width: 2, backgroundColor: C.s2 }} />
        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: dot, marginTop: 19 }} />
      </View>
      <Pressable accessibilityRole={onPress ? 'button' : undefined} disabled={!onPress} onPress={onPress} style={[s.card, { flex: 1, gap: 2 }, prayer && { borderLeftWidth: 3, borderLeftColor: C.purple }, outline && { borderWidth: 1.5, borderColor: C.gold, borderStyle: outline === 'target' ? 'dashed' : 'solid' }]}>
        {children}
      </Pressable>
    </View>
  );
}

const NowLine = () => (
  <View accessibilityLabel="Now" style={{ flexDirection: 'row', alignItems: 'center', marginLeft: 48 }}>
    <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: C.red }} />
    <View style={{ flex: 1, height: 1.5, backgroundColor: C.red }} />
  </View>
);

// F7 TD-1 (D24): the gold card pinned at the top shows the Highlight's time and state, with no buttons; Start and
// Done are on its timeline row. Reflect passes no state.
export function HighlightCard({ item, onPress, state }: { item: PlanItem; onPress?: () => void; state?: 'due' | 'started' }) {
  return (
    <Pressable accessibilityRole={onPress ? 'button' : undefined} disabled={!onPress} onPress={onPress} style={[s.card, { borderWidth: 1, borderColor: C.gold, backgroundColor: C.gold_dim, gap: 4 }]}>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <View style={[s.row, { gap: 6 }]}>
          <Star size={14} color={C.gold} />
          <Text style={[s.kicker, { color: C.gold }]}>Highlight</Text>
        </View>
        {item.plannedStart && <Text style={{ color: C.gold, fontSize: 12 }}>{range(item)}</Text>}
      </View>
      <View style={s.row}>
        <Text style={[s.section, { fontSize: 18 }]}>{item.title}</Text>
        {item.outcome === 'done' && <Tag kind="done" label="Done" />}
      </View>
      {state && <Text style={s.caption}>{state === 'started' ? `in progress · since ${hhmm(item.actualStart!)}` : 'starts now'}</Text>}
    </Pressable>
  );
}

// F92 TD-15 (D80): a long-press (about 300 ms, a light tap) lifts the row: gold border, shadow, a little larger.
// Let go over another task to swap (`onDrop` says whether it landed); anywhere else it springs back.
// The layout is read on the outer plain view: the gesture detector moves its child to (0, 0), so the inner
// view's onLayout said y 0 for every row [T47]. Held near the top or bottom edge, the page scrolls and the row
// stays under the finger; `onMove` gets the shift in content coordinates.
function DragRow({ enabled, scroll, onLayout, onLift, onMove, onDrop, children }: { enabled: boolean; scroll?: RefObject<Scroller>; onLayout: (y: number, h: number) => void; onLift: () => void; onMove: (dy: number) => void; onDrop: () => boolean; children: ReactNode }) {
  const y = useSharedValue(0);
  const up = useSharedValue(0);
  const ref = useRef({ held: false, dy: 0, finger: 0, top: 0, base: 0, at: 0, frame: 0 }); // `at`: scroll offset now
  useEffect(() => {
    const live = ref.current;
    return () => {
      live.held = false;
      cancelAnimationFrame(live.frame);
    };
  }, []);
  const shift = () => {
    const live = ref.current;
    const d = live.dy + live.at - live.base;
    y.value = d;
    onMove(d);
  };
  const tick = () => {
    const sc = scroll?.current;
    const live = ref.current;
    if (!live.held) return;
    const step = sc?.view ? autoScrollStep(live.finger - live.top, sc.h, sc.content, live.at) : 0;
    if (step) {
      live.at += step;
      sc!.view!.scrollTo({ y: live.at, animated: false });
      shift();
    }
    live.frame = requestAnimationFrame(tick);
  };
  const pan = usePanGesture({
    enabled,
    activateAfterLongPress: 300,
    runOnJS: true,
    onActivate: (e) => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      up.value = withTiming(1, { duration: 120 });
      const live = ref.current;
      const at = scroll?.current.y ?? 0;
      Object.assign(live, { held: true, dy: 0, finger: e.absoluteY, base: at, at });
      // The edge check starts once the page's place on screen is known.
      scroll?.current.view?.measureInWindow((_x, top) => {
        live.top = top;
        live.frame = requestAnimationFrame(tick);
      });
      onLift();
    },
    onUpdate: (e) => {
      Object.assign(ref.current, { dy: e.translationY, finger: e.absoluteY });
      shift();
    },
    onDeactivate: () => {
      ref.current.held = false;
      cancelAnimationFrame(ref.current.frame);
      const landed = onDrop();
      up.value = withTiming(0, { duration: 120 });
      y.value = landed ? 0 : withSpring(0);
    },
  });
  const outer = useAnimatedStyle(() => ({ zIndex: up.value > 0 ? 1 : 0 }));
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }, { scale: 1 + 0.03 * up.value }], shadowOpacity: 0.5 * up.value }));
  return (
    <Animated.View onLayout={(e) => onLayout(e.nativeEvent.layout.y, e.nativeEvent.layout.height)} style={outer}>
      <GestureDetector gesture={pan}>
        <Animated.View style={[{ shadowColor: '#000', shadowRadius: 12, shadowOffset: { width: 0, height: 6 } }, style]}>{children}</Animated.View>
      </GestureDetector>
    </Animated.View>
  );
}

const PAGES: ((p: TabProps) => ReactNode)[] = [(p) => <PlanTab {...p} />, ActionTab, ReviewTab];

type Editing = { item?: PlanItem; highlight?: boolean } | undefined;

// F7: the timeline dot follows the same state as the Start/Done pill; prayers too, "Before you started" rows don't [D50].
const DUE_DOT = { due: C.orange, started: C.gold };

// F7 TD-1, F8 TD-2, F12 TD-6, F13 TD-7, F15 TD-9, F57 TD-10, F75 TD-13.
// F75: after that date's Reflect the plan is read-only: no adding, no edit sheets, no Start pills [D21].
function PlanTab({ day, onTemplates, onTomorrow, onDrag, scroll }: TabProps) {
  const [editing, setEditing] = useState<Editing>();
  const [drag, setDrag] = useState<{ id: string; over?: string }>();
  const [swapping, setSwapping] = useState<{ ids: string[]; pending: DayPlan }>();
  const rows = useRef<Record<string, RowBox>>({}).current;
  const over = useRef<string>(undefined);
  const { plan, date, today } = day;
  const ctx = contextOf(date);
  const closed = !!ctx.final;
  const reflected = repo.reflections(date, date)[0];
  const edit = (item: PlanItem) => (closed ? undefined : () => setEditing({ item }));
  const now = new Date();
  const highlight = highlightOf(plan);
  const flagged = overlaps(plan);
  // D24 (F7): the Highlight is also a normal row at its time, with Start then Done.
  const timed = plan.items.filter((i) => !i.unscheduled && i.plannedStart).sort((a, b) => +a.plannedStart! - +b.plannedStart!);
  const unscheduled = plan.items.filter((i) => i.unscheduled && !i.isHighlight);
  const rest = repo.restDays().includes(date);
  const nowAt = date === today ? timed.findIndex((i) => i.plannedStart! > now) : -2;
  const toggleRest = () => {
    repo.setRestDay(date, !rest);
    day.save(plan);
  };
  // F15: the Prayers block is always there, so "nothing planned" means nothing besides the prayers [D72].
  const empty = !highlight && timed.every((i) => isPrayer(ctx, i)) && unscheduled.length === 0 && !rest;
  // F92, F93 (D80): today's plan only; the template is never touched.
  const movable = (i: PlanItem) => date === today && swappable(i, ctx);
  const hover = (id: string, dy: number) => {
    over.current = dropTarget(rows, id, rows[id].y + rows[id].h / 2 + dy, timed.filter(movable).map((t) => t.id));
    setDrag((d) => (d?.over === over.current ? d : { id, over: over.current }));
  };
  const done = (ids: string[], next: DayPlan) => {
    const [a, b] = ids.map((id) => plan.items.find((i) => i.id === id)!.title);
    day.save(next);
    toast(`Swapped ${a} and ${b}, today only`, () => day.save(undoSwap(planOf(date), plan, next)));
  };
  const drop = (id: string) => {
    const target = over.current;
    over.current = undefined;
    setDrag(undefined);
    onDrag?.(false);
    if (!target) return false;
    const r = swapItems(plan, id, target, ctx);
    if (typeof r === 'string') toast(r);
    else if (r.clash) setSwapping({ ids: [id, target], pending: r.plan }); // F94: nothing saved until a choice
    else done([id, target], r.plan);
    return true;
  };
  const installed = repo.settings()?.installedAt;
  const dayOne = installed && date === localDate(installed, systemClock.timeZone) && plan.items.some((i) => i.before);

  return (
    <>
      {dayOne && (
        // F57 TD-10 [D56]
        <View style={{ borderWidth: 1, borderColor: C.line, borderRadius: R.card, padding: 14, gap: 4 }}>
          <View style={[s.row, { gap: 6 }]}>
            <Sparkles size={16} color={C.text} />
            <Text style={s.section}>Day one starts now</Text>
          </View>
          <Text style={[s.body, { color: C.muted }]}>Earlier tasks today are not counted. Tracking starts from {hhmm(installed)}.</Text>
        </View>
      )}
      {empty && (
        // F15 TD-9
        <EmptyState
          icon={Calendar}
          title="Nothing planned today"
          body="Your day fills from your weekly routine. Build it in Templates, or add a one-off task now."
          action={closed ? undefined : { label: '+ Add task', onPress: () => setEditing({}) }}
          text={{ label: 'Open Templates', onPress: onTemplates }}
        />
      )}
      {rest && date === today && (
        // F13 TD-7
        <View style={{ borderWidth: 1, borderStyle: 'dashed', borderColor: C.faint, borderRadius: R.card, padding: 16, alignItems: 'center', gap: 6 }}>
          <Moon size={24} color={C.text} />
          <Text style={s.headline}>Rest day</Text>
          <Text style={[s.body, { color: C.muted, textAlign: 'center' }]}>Streaks pause today. Remove tasks you don&apos;t want alerts for.</Text>
          <Btn small title="Undo rest day" onPress={toggleRest} style={{ alignSelf: 'center' }} />
        </View>
      )}
      {highlight ? (
        <HighlightCard
          item={highlight}
          onPress={edit(highlight)}
          state={closed ? undefined : dueState(highlight, today, now)}
        />
      ) : empty || closed ? null : date === today ? (
        // F8: Reflect was skipped last night, so today's Highlight is picked here [S81, D56].
        <View style={{ borderWidth: 1, borderStyle: 'dashed', borderColor: C.gold, borderRadius: R.card, padding: 14, gap: 6 }}>
          <View style={[s.row, { gap: 6 }]}>
            <Star size={14} color={C.gold} />
            <Text style={[s.kicker, { color: C.gold }]}>No Highlight yet</Text>
          </View>
          <Text style={[s.body, { color: C.muted }]}>What matters most today? Pick before midnight to keep the streak.</Text>
          <Btn small kind="primary" title="Set today's Highlight" onPress={() => setEditing({ highlight: true })} />
        </View>
      ) : (
        <Text style={s.caption}>Tomorrow&apos;s Highlight is picked in tonight&apos;s Reflect.</Text>
      )}

      {timed.map((i, n) => {
        const prayer = isPrayer(ctx, i);
        const before = i.before && i.outcome === 'pending';
        const state = closed ? undefined : dueState(i, today, now);
        const due = !!state;
        const grip = movable(i);
        return (
          <Fragment key={i.id}>
            {n === nowAt && <NowLine />}
            <DragRow
              enabled={grip}
              scroll={scroll}
              onLayout={(y, h) => (rows[i.id] = { y, h })}
              onLift={() => {
                setDrag({ id: i.id });
                onDrag?.(true);
              }}
              onMove={(dy) => hover(i.id, dy)}
              onDrop={() => drop(i.id)}
            >
              <TimelineRow time={hhmm(i.plannedStart!)} prayer={prayer} dot={state && DUE_DOT[state]} outline={drag?.id === i.id ? 'lifted' : drag?.over === i.id ? 'target' : undefined} onPress={edit(i)}>
                <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'nowrap' }]}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <View style={s.row}>
                      <Text style={[s.body, { fontSize: 14 }, before && { color: C.muted }]}>{i.title}</Text>
                      {before && <Tag kind="started" label="Before you started" />}
                    </View>
                    <Text style={s.caption}>
                      {before
                        ? `tap ${prayer ? 'I prayed' : 'Done'} to record it`
                        : i.actualStart && i.outcome === 'pending'
                          ? `in progress · since ${hhmm(i.actualStart)}` // F7: stays until Done [D50]
                          : prayer ? 'prayer' : formatMin(Math.round((+i.plannedEnd! - +i.plannedStart!) / 60_000))}
                      {i.moveCount ? ` · moved ${i.moveCount}x` : ''}
                    </Text>
                    {flagged.has(i.id) && <Text style={{ color: C.orange, fontSize: 12 }}>Overlaps another task</Text>}
                  </View>
                  {before && !closed && (
                    // One tap records it without touching streaks or Zero-Skip [D56].
                    <Btn small title={prayer ? 'I prayed' : 'Done'} onPress={() => day.save(applyEvent(plan, { kind: 'done', itemId: i.id, at: new Date() }))} />
                  )}
                  {grip && <Menu size={18} color={C.faint} accessibilityLabel="Hold to drag" />}
                  {due && (
                    <Btn
                      small
                      kind={i.actualStart ? 'primary' : 'secondary'}
                      title={i.actualStart ? 'Done' : 'Start'}
                      onPress={() => day.save(applyEvent(plan, { kind: i.actualStart ? 'done' : 'start', itemId: i.id, at: new Date() }))}
                    />
                  )}
                </View>
              </TimelineRow>
            </DragRow>
          </Fragment>
        );
      })}
      {nowAt === -1 && timed.length > 0 && <NowLine />}

      {unscheduled.length > 0 && (
        <>
          <Text style={[s.kicker, { marginTop: 8 }]}>Unscheduled · moved from yesterday</Text>
          <Group style={{ backgroundColor: C.s1 }}>
            {unscheduled.map((i) => (
              <Row key={i.id} label={i.title} value="Set time" onPress={edit(i)} />
            ))}
          </Group>
        </>
      )}

      {date > today && (
        // F12 TD-6
        <>
          <Group style={{ backgroundColor: C.s1, marginTop: 4 }}>
            <Row label={`Mark ${DAY_NAMES[weekday(date)]} as a rest day`} right={<Switch value={rest} onValueChange={toggleRest} trackColor={{ true: C.gold, false: C.s2 }} />} />
          </Group>
          <Text style={s.caption}>Rest days count neither for nor against streaks.</Text>
        </>
      )}

      {!empty && !closed && <Btn title="+ Add task" onPress={() => setEditing({})} style={{ marginTop: 4 }} />}
      {closed && reflected ? (
        // F75 TD-13: the closing card at the end of the plan.
        <View style={{ backgroundColor: C.s1, borderRadius: R.card, padding: 16, alignItems: 'center', gap: 6, marginTop: 4 }}>
          <Moon size={24} color={C.purple} />
          <Text style={s.section}>Today is closed</Text>
          <Text style={[s.body, { color: C.muted, textAlign: 'center' }]}>You reflected at {hhmm(reflected.completedAt)}. New tasks go on tomorrow&apos;s plan.</Text>
          {onTomorrow && <Btn small title="Tomorrow's plan" onPress={onTomorrow} style={{ alignSelf: 'center', marginTop: 6 }} />}
        </View>
      ) : (
        onTomorrow && <Btn kind="text" title="Tomorrow's plan" onPress={onTomorrow} />
      )}

      {editing?.highlight && <HighlightSheet day={day} ctx={ctx} close={() => setEditing(undefined)} />}
      {editing && !editing.highlight && (
        <TaskSheet day={day} ctx={ctx} item={editing.item} close={() => setEditing(undefined)} />
      )}
      {swapping && (
        <SwapSheet
          day={day}
          ids={swapping.ids}
          pending={swapping.pending}
          close={() => setSwapping(undefined)}
          onDone={(p) => {
            setSwapping(undefined);
            done(swapping.ids, p);
          }}
        />
      )}
    </>
  );
}
