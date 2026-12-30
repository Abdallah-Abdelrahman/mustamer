import { AlarmClock, Check, ChevronLeft, ChevronRight, Flame, LayoutGrid, Medal, Moon, Repeat, Sparkles, Star, Sunrise, Trophy, X, Zap, type LucideIcon } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, ScrollView, Text, View } from 'react-native';
import Svg, { Circle, Defs, Path, RadialGradient, Stop } from 'react-native-svg';
import { refresh } from '../adapters/refresh';
import { systemClock } from '../adapters/systemClock';
import { badges, BADGES, loadHistory, type BadgeStatus } from '../core/badges';
import { addDays, formatMin, isFinal, localDate, weekday, weekStart, type PlanDate } from '../core/calendar';
import { highlightOf } from '../core/plan';
import { prayerTimes } from '../core/prayer';
import { catchUpOpen, catchUpUntil, dueReview, firstDay, historyDays, historyFrom, historyNeedsPage, reflectTimeOf, reviewCounts, reviewWeekStart, type HistoryDay } from '../core/reflect';
import { ActionTab } from './DayTabs';
import { repo } from './db';
import { Btn, EmptyState, Header, Kicker, Sheet, TAB_INSET } from './kit';
import { KpiCard, KpiScreen, loadKpis, weekName, WeekPicker, weekRange, type KpiId } from './Kpis';
import { C, R, s } from './theme';
import { dayTitle, planOf } from './Today';

// Today, and yesterday until Fajr while its Reflect is open: never counted as a miss yet.
export function openDatesNow(now = new Date()): PlanDate[] {
  const st = repo.settings()!;
  const today = localDate(now, systemClock.timeZone);
  const fajrOf = (d: PlanDate) => prayerTimes(d, st.coordinates, st.prayerMethod).fajr;
  const reflected = new Set(repo.reflections(addDays(today, -1), today).map((r) => r.planDate));
  return [addDays(today, -1), today].filter((d) => !isFinal(d, reflected.has(d), now, fajrOf));
}

// The review day still waiting for its review: today on the review day, or a missed one [D35].
export function pendingReview(): PlanDate | undefined {
  const st = repo.settings();
  if (!st) return undefined;
  const today = localDate(new Date(), systemClock.timeZone);
  const reviewed = repo.reviews();
  const due = weekday(today) === st.weeklyReviewDay && !reviewed.includes(today) ? today : dueReview(today, st.weeklyReviewDay, reviewed);
  return due && reviewCounts(due, firstDay(repo)) ? due : undefined;
}

const ICON: Record<string, LucideIcon> = {
  'first-full-week': Medal,
  'highlight-7': Flame,
  'highlight-30': Flame,
  'highlight-100': Trophy,
  'reflect-30': Moon,
  'zero-skip': Sparkles,
  'fajr-7': Sunrise,
  comeback: Repeat,
  'focus-5': Zap,
  'on-time-50': AlarmClock,
};

const label = (b: BadgeStatus) => `${Math.round(b.progress * b.target)}/${b.target}`;

// Every badge with its progress; also the drawer's earned count (F70).
export function badgeStatuses(): BadgeStatus[] {
  const now = new Date();
  const h = loadHistory(repo, repo.library()!, localDate(now, systemClock.timeZone), openDatesNow(now));
  return h ? badges(h, repo.badges()) : BADGES.map((b) => ({ ...b, progress: 0, earned: false }));
}

const fajrOf = (d: PlanDate) => {
  const st = repo.settings()!;
  return prayerTimes(d, st.coordinates, st.prayerMethod).fajr;
};
// Q98 (D22): one history row per day with a plan, a Reflect or a rest day, newest first; core decides Catch up.
const nights = (from: PlanDate, to: PlanDate) =>
  historyDays(from, to, { plans: repo.plans(from, to), reflections: repo.reflections(from, to), rest: repo.restDays() }, { now: new Date(), timeZone: systemClock.timeZone, fajrOf });
type Night = HistoryDay;

const Dots = ({ n }: { n: number }) => (
  <View accessibilityLabel={`Focus ${n} of 5`} style={{ flexDirection: 'row', gap: 4 }}>
    {[1, 2, 3, 4, 5].map((i) => (
      <View key={i} style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: i <= n ? C.purple : C.s2 }} />
    ))}
  </View>
);

// F34 WK-1: done, not done or rest day, from the night's Highlight. An old partly Highlight reads as not done (Q90).
const result = (n: Pick<Night, 'rest' | 'highlight'>) =>
  n.rest
    ? { Icon: Moon, color: C.muted, label: 'Rest day' }
    : n.highlight?.outcome === 'done'
      ? { Icon: Check, color: C.green, label: 'Done' }
      : { Icon: X, color: C.red, label: 'Not done' };

// F34 WK-1: result icon, day and date, the note (or the Highlight), focus dots, chevron. A caught-up night reads
// "Caught up · note" (F91). F88 WK-8: no Reflect yet: a dashed moon, purple for tonight ("Today · Reflect at
// 21:30"); a past one reads "No Reflect" with Catch up while open, then its Highlight result (F91 WK-8b).
function NightRow({ n, onPress, onCatchUp }: { n: Night; onPress: () => void; onCatchUp: () => void }) {
  const { Icon, color } = result(n);
  const [day, ...date] = dayTitle(n.date).split(' ');
  const missed = !n.reflection && !n.rest;
  const sub = n.tonight
    ? `Today · Reflect at ${reflectTimeOf(n.date, repo.settings()!)}`
    : missed
      ? ['No Reflect', !n.catchUp && n.highlight?.title].filter(Boolean).join(' · ')
      : n.reflection?.caughtUpAt
        ? ['Caught up', n.reflection.note || n.highlight?.title].filter(Boolean).join(' · ')
        : n.reflection?.note || n.highlight?.title || (n.rest ? 'Rest day' : '');
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, borderTopWidth: 1, borderTopColor: C.s2 }}>
      {missed ? (
        <View style={{ width: 36, height: 36, borderRadius: 18, borderWidth: 1.5, borderStyle: 'dashed', borderColor: n.tonight ? C.purple : C.muted, alignItems: 'center', justifyContent: 'center' }}>
          <Moon size={16} color={n.tonight ? C.purple : C.muted} />
        </View>
      ) : (
        <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: `${color}26`, alignItems: 'center', justifyContent: 'center' }}>
          <Icon size={18} color={color} />
        </View>
      )}
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[s.body, { fontSize: 15 }]}>
          <Text style={{ fontWeight: '700' }}>{day}</Text> <Text style={{ color: C.muted }}>{date.join(' ')}</Text>
        </Text>
        <Text numberOfLines={1} style={[s.body, { color: C.muted }]}>
          {sub}
        </Text>
      </View>
      {n.reflection && <Dots n={n.reflection.focus} />}
      {missed && n.catchUp && (
        <Pressable accessibilityRole="button" accessibilityLabel={`Catch up ${dayTitle(n.date)}`} onPress={onCatchUp} style={{ backgroundColor: C.purple, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7 }}>
          <Text style={{ color: '#ffffff', fontWeight: '700', fontSize: 14 }}>Catch up</Text>
        </Pressable>
      )}
      {missed && !n.tonight && !n.catchUp && (
        <View style={[s.row, { gap: 4 }]}>
          <Star size={14} color={color} />
          <Text style={{ color, fontSize: 14 }}>{result(n).label.toLowerCase()}</Text>
        </View>
      )}
      {!(missed && n.catchUp) && <ChevronRight size={16} color={C.faint} />}
    </Pressable>
  );
}

// F34 WK-1: one week of nights, newest first, under its range and that week's Highlight rate from core ("3 of 5").
function WeekGroup({ ws, today, nights: list, openDates, open, onCatchUp }: { ws: PlanDate; today: PlanDate; nights: Night[]; openDates: PlanDate[]; open: (d: PlanDate) => void; onCatchUp: (d: PlanDate) => void }) {
  const hl = loadKpis(ws, ws === weekStart(today) ? today : addDays(ws, 6), openDates).highlight;
  return (
    <>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Kicker>{`${ws === weekStart(today) ? 'This week · ' : ''}${weekRange(ws)}`}</Kicker>
        <View style={[s.row, { gap: 4 }]}>
          <Star size={12} color={C.muted} />
          <Kicker>{`${hl.done} of ${hl.days}`}</Kicker>
        </View>
      </View>
      <View style={{ backgroundColor: C.s1, borderRadius: R.card, overflow: 'hidden', marginTop: -1 }}>
        {list.map((n) => (
          <NightRow key={n.date} n={n} onPress={() => open(n.date)} onCatchUp={() => onCatchUp(n.date)} />
        ))}
      </View>
    </>
  );
}

// F68 WK-5: one past date, read-only. That night's Reflect, then what happened, as in Action.
// F89 WK-5b (Q97 A): a night without a Reflect has a Catch up card on top instead, until its window closes.
function PastDay({ date, today, back, onCatchUp }: { date: PlanDate; today: PlanDate; back: () => void; onCatchUp: () => void }) {
  const plan = planOf(date);
  const reflection = repo.reflections(date, date)[0];
  const highlight = highlightOf(plan);
  const qiyam = repo.qiyam(date, date);
  const rest = repo.restDays().includes(date);
  const res = result({ rest, highlight });
  const open = !reflection && !rest && catchUpOpen(date, new Date(), systemClock.timeZone, fajrOf);
  return (
    <ScrollView style={{ backgroundColor: C.bg }} contentContainerStyle={[s.screen, { paddingBottom: TAB_INSET }]}>
      <View>
        <Pressable accessibilityRole="button" accessibilityLabel="Back to this week" onPress={back} style={[s.row, { gap: 2 }]}>
          <ChevronLeft size={14} color={C.muted} />
          <Kicker>This week</Kicker>
        </Pressable>
        <Text style={s.title}>{dayTitle(date)}</Text>
      </View>
      {open ? (
        <View style={{ backgroundColor: C.purple_dim, borderWidth: 1, borderColor: C.purple, borderRadius: R.card, padding: 16, gap: 6 }}>
          <View style={[s.row, { gap: 6 }]}>
            <Moon size={18} color={C.purple} />
            <Text style={[s.section, { color: C.purple }]}>No Reflect that night</Text>
          </View>
          <Text style={[s.body, { color: C.muted }]}>{`Catch up until ${dayTitle(catchUpUntil(date))}. It saves reasons, your rating, focus and Qiyam. The streak stays as it is.`}</Text>
          <Btn small kind="purple" title="Catch up" onPress={onCatchUp} style={{ alignSelf: 'flex-start', marginTop: 6 }} />
        </View>
      ) : (
      <View style={[s.card, { padding: 16, gap: 10 }]}>
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <View style={[s.row, { gap: 6 }]}>
            <Moon size={14} color={C.purple} />
            <Kicker color={C.purple}>Reflect</Kicker>
          </View>
          <Text style={{ color: res.color, fontWeight: '700' }}>{res.label}</Text>
        </View>
        {highlight && (
          <View style={[s.row, { gap: 6 }]}>
            <Star size={16} color={C.text} />
            <Text style={[s.section, { flex: 1 }]}>{highlight.title}</Text>
          </View>
        )}
        {!!reflection?.note && <Text style={[s.body, { color: C.muted }]}>{reflection.note}</Text>}
        {reflection && (
          <View style={[s.row, { justifyContent: 'space-between' }]}>
            <Text style={[s.body, { color: C.muted }]}>Focus</Text>
            <Dots n={reflection.focus} />
          </View>
        )}
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <Text style={[s.body, { color: C.muted }]}>Qiyam</Text>
          <Text style={[s.body, { color: C.muted }]}>{qiyam.length ? qiyam.map((q) => (q.minutes ? `${q.title} ${formatMin(q.minutes)}` : q.title)).join(', ') : 'Nothing'}</Text>
        </View>
      </View>
      )}
      <Kicker>What happened</Kicker>
      <ActionTab day={{ date, plan, today, save: () => undefined }} readOnly />
    </ScrollView>
  );
}

// F34 WK-1, F35 WK-2, F61 WK-4: this week's KPIs so far, a waiting review on top, then the Reflect history by
// week, paged into earlier weeks [S51-S54, D22]. Badges moved to their own screen (F69).
// F81: the title picks another week (its KPIs and nights); F80, F82: a KPI row pushes its chart.
// F34: pages also load by themselves until the list fills the screen or day 1 is in, so no touch is needed.
// Re-renders on `version` (app refresh) without remounting, so an open sheet survives [F9].
// F88 WK-8: a missed night's Catch up opens Reflect for it (`onCatchUp`, Q97 A).
export default function Week({ onMenu, onCatchUp }: { onMenu: () => void; onCatchUp: (date: PlanDate) => void; version: number }) {
  const [, bump] = useState(0);
  const [reviewing, setReviewing] = useState(false);
  const [past, setPast] = useState<PlanDate>();
  const [chart, setChart] = useState<KpiId>();
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<PlanDate>(); // an earlier week; none is this week
  const now = new Date();
  const today = localDate(now, systemClock.timeZone);
  const ws = picked ?? weekStart(today);
  const current = !picked;
  const open = openDatesNow(now);
  const review = pendingReview();
  const rws = review && reviewWeekStart(review);
  const firstDays = !repo.reflections('0000-01-01', today).length;
  const first = firstDay(repo);
  const fromOf = (w: number) => historyFrom(today, w);
  const more = (w: number) => current && !!first && fromOf(w) > first;
  // The next page: one more week, or more until a night shows up or day 1 is reached.
  const nextPage = (w: number) => {
    let n = w + 1;
    while (more(n) && !nights(fromOf(n), addDays(fromOf(w), -1)).length) n++;
    return n;
  };
  const [weeks, setWeeks] = useState(() => (nights(fromOf(1), today).length ? 1 : nextPage(1)));
  const history = current ? nights(fromOf(weeks), today) : nights(ws, addDays(ws, 6));
  const groups = [...new Set(history.map((n) => weekStart(n.date)))];
  const size = useRef({ screen: 0, content: 0 });
  const fill = () => more(weeks) && historyNeedsPage(today, weeks, first, size.current.content, size.current.screen) && setWeeks(nextPage(weeks));
  const k = loadKpis(ws, current ? today : addDays(ws, 6), open);

  if (past) return <PastDay date={past} today={today} back={() => setPast(undefined)} onCatchUp={() => onCatchUp(past)} />;
  if (chart) return <KpiScreen id={chart} k={k} ws={ws} today={today} openDates={open} back={() => setChart(undefined)} />;
  return (
    <ScrollView
      style={{ backgroundColor: C.bg }}
      contentContainerStyle={[s.screen, { paddingBottom: TAB_INSET }]}
      scrollEventThrottle={200}
      onLayout={(e) => {
        size.current.screen = e.nativeEvent.layout.height;
        fill();
      }}
      onContentSizeChange={(_, h) => {
        size.current.content = h;
        fill();
      }}
      onScroll={({ nativeEvent: e }) => {
        if (more(weeks) && e.contentOffset.y + e.layoutMeasurement.height >= e.contentSize.height - 300) setWeeks(nextPage(weeks));
      }}
    >
      <Header kicker={weekRange(ws)} title={weekName(ws, today)} onMenu={onMenu} onTitle={first ? () => setPicking(true) : undefined} />

      {review && rws && (
        // A review day without its review is offered here until done, with its own reminder [D35].
        <View style={{ backgroundColor: C.purple_dim, borderWidth: 1, borderColor: C.purple, borderRadius: R.card, padding: 16, gap: 6 }}>
          <Text style={[s.section, { color: C.purple }]}>Weekly review waiting</Text>
          <Text style={[s.body, { color: C.muted }]}>
            {rws === weekStart(today) ? 'This week' : 'Last week'}, {weekRange(rws)}
          </Text>
          <Btn small kind="purple" title="Review now" onPress={() => setReviewing(true)} style={{ marginTop: 6 }} />
        </View>
      )}

      {firstDays ? (
        // F61 WK-4: before the first Reflect
        <EmptyState
          kind="card"
          icon={LayoutGrid}
          color={C.orange}
          title="Your week fills in tonight"
          body="Highlight rate, tasks done, prayers on time and hours appear after your first Reflect. Trend lines start after 2 full weeks."
        />
      ) : (
        <KpiCard k={k} ws={ws} today={today} onTile={setChart} />
      )}

      {groups.length ? (
        <>
          {groups.map((g) => (
            <WeekGroup key={g} ws={g} today={today} nights={history.filter((n) => weekStart(n.date) === g)} openDates={open} open={setPast} onCatchUp={onCatchUp} />
          ))}
          {history.some((n) => n.catchUp) && <Text style={[s.body, { color: C.muted }]}>Catch up stays open for 2 days after the night you missed.</Text>}
        </>
      ) : (
        // F61: first days
        <>
          <Kicker>Reflect history</Kicker>
          <EmptyState icon={Moon} color={C.purple} title="No nights yet" body="Each evening Reflect adds a line here: your Highlight, focus and note." />
        </>
      )}

      {reviewing && review && rws && (
        <Sheet
          title="Weekly review"
          onCancel={() => setReviewing(false)}
          action={{
            label: 'Done',
            onPress: () => {
              repo.saveReview(review);
              refresh(repo);
              setReviewing(false);
              bump((n) => n + 1);
            },
          }}
        >
          <KpiCard k={loadKpis(rws, addDays(rws, 6), open)} ws={rws} today={today} closed />
          <Text style={s.caption}>Adjust next week in Templates, then close the week.</Text>
        </Sheet>
      )}
      {picking && first && (
        <WeekPicker
          first={first}
          today={today}
          value={ws}
          onClose={() => setPicking(false)}
          onOpen={(w) => {
            setPicking(false);
            setPicked(w === weekStart(today) ? undefined : w);
          }}
        />
      )}
    </ScrollView>
  );
}

// F69 BG-1: the jar grid on its own screen, opened from the drawer [D33]. Tap a jar for F36.
// F69 BG-1: pushed from the menu; Back returns to the open menu [D36].
export function Badges({ onBack }: { onBack: () => void }) {
  const [detail, setDetail] = useState<BadgeStatus>();
  const statuses = badgeStatuses();
  return (
    <ScrollView style={{ backgroundColor: C.bg }} contentContainerStyle={s.screen}>
      <View>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={[s.row, { gap: 2 }]}>
          <ChevronLeft size={14} color={C.muted} />
          <Kicker>Back</Kicker>
        </Pressable>
        <View style={[s.row, { justifyContent: 'space-between', alignItems: 'flex-end' }]}>
          <Text style={s.title}>Badges</Text>
          <Text style={[s.body, { color: C.muted }]}>{statuses.filter((b) => b.earned).length} earned</Text>
        </View>
      </View>
      <JarGrid statuses={statuses} onPick={setDetail} />
      <Text style={[s.body, { color: C.muted, textAlign: 'center' }]}>Tap a jar to see how to fill it.</Text>
      {detail && <BadgeSheet b={detail} close={() => setDetail(undefined)} />}
    </ScrollView>
  );
}

// F36 WK-3: tap a jar on the Badges screen for its rule, progress and the date earned.
function BadgeSheet({ b, close }: { b: BadgeStatus; close: () => void }) {
  const done = Math.round(b.progress * b.target);
  return (
    <Sheet title={b.name} onCancel={close} cancel={false} action={{ label: 'Done', onPress: close }}>
      <View style={{ alignItems: 'center', gap: 16, paddingVertical: 8 }}>
        <Jar b={b} size={150} />
        <Text style={[s.body, { fontSize: 16, textAlign: 'center' }]}>{b.rule}</Text>
        {b.earned ? (
          <Text style={[s.body, { color: C.gold }]}>Earned {dayTitle(b.earnedOn!)}</Text>
        ) : b.oneOff ? (
          <Text style={[s.body, { color: C.muted }]}>Not earned yet</Text>
        ) : (
          <>
            <View style={{ alignSelf: 'stretch', height: 8, borderRadius: 4, backgroundColor: C.s2, overflow: 'hidden' }}>
              <View style={{ width: `${b.progress * 100}%`, height: 8, backgroundColor: C.orange }} />
            </View>
            <Text style={[s.body, { color: C.muted }]}>
              {done} of {b.target} · {b.target - done} more
            </Text>
          </>
        )}
      </View>
    </Sheet>
  );
}

// F34, F36: a D34 jar in a 62-unit box. Liquid to the progress level with one slow sine wave that slides
// one wavelength every 2.6 s (native driver), still with Reduce Motion; a radial gold medal when earned [D33, D34].
const WAVE = 56 / 0.8; // 0.8 wavelength across the 56-unit liquid
const wavePath = (top: number) => {
  let d = `M0,${top}`;
  for (let x = 0; x <= 2 * WAVE; x += 2) d += ` L${x},${(top + 1.4 * Math.sin((2 * Math.PI * x) / WAVE)).toFixed(2)}`;
  return `${d} L${2 * WAVE},62 L0,62 Z`;
};

export function Jar({ b, size = 88 }: { b: BadgeStatus; size?: number }) {
  const Icon = ICON[b.id] ?? Medal;
  const k = size / 62;
  const [still, setStill] = useState(false);
  const [wave] = useState(() => new Animated.Value(0));
  const flowing = !b.earned && b.progress > 0;
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setStill);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setStill);
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (still || !flowing) return;
    const loop = Animated.loop(Animated.timing(wave, { toValue: 1, duration: 2600, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [still, flowing, wave]);

  const arc = <Path d="M13,11 A23,23 0 0 1 29,5" stroke="#ffffff55" strokeWidth={3} strokeLinecap="round" fill="none" />;
  const icon = (
    <View style={{ position: 'absolute', width: size, height: size, alignItems: 'center', justifyContent: 'center', opacity: b.earned ? 1 : 0.6 }}>
      <Icon size={size * 0.36} color={b.earned ? '#5a3e05' : C.text} />
    </View>
  );
  if (b.earned)
    return (
      <View style={{ width: size, height: size }}>
        <Svg width={size} height={size} viewBox="0 0 62 62">
          <Defs>
            <RadialGradient id="medal" cx="35%" cy="30%" r="75%">
              <Stop offset="0" stopColor="#ffe9a8" />
              <Stop offset="1" stopColor="#d79b12" />
            </RadialGradient>
          </Defs>
          <Circle cx={31} cy={31} r={29} fill="url(#medal)" stroke="#6b4c06" strokeWidth={3} />
          {arc}
        </Svg>
        {icon}
      </View>
    );
  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox="0 0 62 62" style={{ position: 'absolute' }}>
        <Circle cx={31} cy={31} r={29} fill="#1c2028" />
      </Svg>
      {flowing && (
        <View style={{ position: 'absolute', left: 3 * k, top: 3 * k, width: 56 * k, height: 56 * k, borderRadius: 28 * k, overflow: 'hidden' }}>
          <Animated.View style={{ position: 'absolute', left: 0, top: -3 * k, width: 2 * WAVE * k, height: 62 * k, transform: [{ translateX: wave.interpolate({ inputRange: [0, 1], outputRange: [0, -WAVE * k] }) }] }}>
            <Svg width={2 * WAVE * k} height={62 * k} viewBox={`0 0 ${2 * WAVE} 62`}>
              <Path d={wavePath((1 - b.progress) * 62)} fill="#ff8a3d" opacity={0.8} />
            </Svg>
          </Animated.View>
        </View>
      )}
      <Svg width={size} height={size} viewBox="0 0 62 62" style={{ position: 'absolute' }}>
        <Circle cx={31} cy={31} r={29} fill="none" stroke="#5b6270" strokeWidth={3} />
        {arc}
      </Svg>
      {icon}
    </View>
  );
}

// F69 BG-1: the trophy grid of jars.
function JarGrid({ statuses, onPick }: { statuses: BadgeStatus[]; onPick: (b: BadgeStatus) => void }) {
  return (
    <View style={[s.row, { justifyContent: 'space-between', rowGap: 16 }]}>
      {statuses.map((b) => (
        <Pressable
          key={b.id}
          accessibilityRole="button"
          accessibilityLabel={`${b.name}: ${b.earned ? 'earned' : label(b)}`}
          onPress={() => onPick(b)}
          style={{ width: '31%', alignItems: 'center', gap: 4 }}
        >
          <Jar b={b} />
          <Text style={{ color: b.earned ? C.text : C.muted, fontSize: 13, textAlign: 'center' }}>{b.name}</Text>
          {!b.earned && !b.oneOff && <Text style={{ color: C.orange, fontSize: 12 }}>{label(b)}</Text>}
        </Pressable>
      ))}
    </View>
  );
}
