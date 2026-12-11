import { AlarmClock, Flame, LayoutGrid, Medal, Moon, Repeat, Sparkles, Sunrise, Trophy, Zap, type LucideIcon } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, ScrollView, Text, View } from 'react-native';
import Svg, { Circle, Defs, Path, RadialGradient, Stop } from 'react-native-svg';
import { refresh } from '../adapters/refresh';
import { systemClock } from '../adapters/systemClock';
import { badges, BADGES, loadHistory, type BadgeStatus } from '../core/badges';
import { addDays, formatMin, isFinal, localDate, weekday, weekStart, type PlanDate } from '../core/calendar';
import type { DayPlan } from '../core/plan';
import { prayerTimes } from '../core/prayer';
import { dueReview, firstDay, reviewCounts, reviewWeekStart } from '../core/reflect';
import type { QiyamEntry } from '../core/repository';
import { weeklyStats } from '../core/stats';
import { repo } from './db';
import { Btn, EmptyState, Header, Sheet, TAB_INSET } from './kit';
import { C, R, s } from './theme';
import { dayTitle } from './Today';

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

// "Sat 5 to Fri 11 Dec"
export const weekRange = (ws: PlanDate) => `${dayTitle(ws).replace(/ \w+$/, '')} to ${dayTitle(addDays(ws, 6))}`;

// F34: the D22 numbers for one Sat-Fri week [S53]. The three headline rows, then the details that have something.
export function StatsCard(p: { weekStart: PlanDate; until: PlanDate; openDates: PlanDate[]; plans: DayPlan[]; qiyam: QiyamEntry[] }) {
  const st = weeklyStats({ ...p, rest: new Set(repo.restDays()) });
  const items = p.plans.filter((d) => d.date <= p.until && !p.openDates.includes(d.date)).flatMap((d) => d.items);
  const count = (o: string) => items.filter((i) => i.outcome === o).length;
  const big = (label: string, value: string) => (
    <View key={label} style={[s.row, { justifyContent: 'space-between' }]}>
      <Text style={[s.body, { fontSize: 17 }]}>{label}</Text>
      <Text style={[s.body, { fontSize: 17, fontWeight: '700' }]}>{value}</Text>
    </View>
  );
  const small = (label: string, value: string) =>
    value ? (
      <Text key={label} style={s.caption}>
        {label}: {value}
      </Text>
    ) : null;
  return (
    <View style={[s.card, { padding: 16, gap: 10 }]}>
      {big('Highlights', `${st.highlightHits} / ${st.highlightDays}`)}
      {big('Planned vs actual', `${formatMin(st.plannedMin)} / ${formatMin(st.actualMin)}`)}
      {big('Skipped · missed', `${count('skipped')} · ${count('missed')}`)}
      {small('Skips by reason', Object.entries(st.skipsByReason).map(([r, n]) => `${r} ${n}`).join(', '))}
      {small('Most skipped', st.mostSkipped.slice(0, 3).map((m) => `${m.title} ${m.count}x`).join(', '))}
      {small('Moved 3 or more times', st.movedOften.map((m) => `${m.title} ${m.moveCount}x`).join(', '))}
      {small('Qiyam', st.qiyamNights ? `${st.qiyamNights} of 7 nights${st.qiyamMinutes.length ? ` · ${st.qiyamMinutes.map((q) => `${q.title} ${formatMin(q.minutes)}`).join(', ')}` : ''}` : '')}
    </View>
  );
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

// F34 WK-1, F35 WK-2: this week's numbers so far, a waiting review on top, and the jar grid [S51-S56].
// Re-renders on `version` (app refresh) without remounting, so an open sheet survives [F9].
export default function Week({ onSettings }: { onSettings: () => void; version: number }) {
  const [, bump] = useState(0);
  const [reviewing, setReviewing] = useState(false);
  const [detail, setDetail] = useState<BadgeStatus>();
  const now = new Date();
  const today = localDate(now, systemClock.timeZone);
  const ws = weekStart(today);
  const open = openDatesNow(now);
  const review = pendingReview();
  const h = loadHistory(repo, repo.library()!, today, open);
  const statuses: BadgeStatus[] = h ? badges(h, repo.badges()) : BADGES.map((b) => ({ ...b, progress: 0, earned: false }));
  const rws = review && reviewWeekStart(review);
  const firstDays = !repo.reflections('0000-01-01', today).length;

  return (
    <ScrollView style={{ backgroundColor: C.bg }} contentContainerStyle={[s.screen, { paddingBottom: TAB_INSET }]}>
      <Header kicker={weekRange(ws)} title="This week" onSettings={onSettings} />

      {review && rws && (
        // A review day without its review is offered here until done, with its own reminder [D35].
        <View style={{ backgroundColor: C.purple_dim, borderWidth: 1, borderColor: C.purple, borderRadius: R.card, padding: 16, gap: 6 }}>
          <Text style={[s.section, { color: C.purple }]}>Weekly review waiting</Text>
          <Text style={[s.body, { color: C.muted }]}>
            {rws === ws ? 'This week' : 'Last week'}, {weekRange(rws)}
          </Text>
          <Btn small kind="purple" title="Review now" onPress={() => setReviewing(true)} style={{ marginTop: 6 }} />
        </View>
      )}

      {firstDays ? (
        // F61 WK-4: before the first Reflect
        <EmptyState kind="card" icon={LayoutGrid} color={C.orange} title="Your week fills in tonight" body="Highlights, planned vs actual time and skips appear after your first Reflect." />
      ) : (
        <StatsCard weekStart={ws} until={today} openDates={open} plans={repo.plans(ws, today)} qiyam={repo.qiyam(ws, today)} />
      )}

      <View style={[s.row, { justifyContent: 'space-between', marginTop: 12 }]}>
        <Text style={[s.section, { fontSize: 20 }]}>Badges</Text>
        <Text style={[s.body, { color: C.muted }]}>{statuses.filter((b) => b.earned).length} earned</Text>
      </View>
      <JarGrid statuses={statuses} onPick={setDetail} />
      {firstDays && <Text style={[s.body, { color: C.muted, textAlign: 'center' }]}>Tap a jar to see how to fill it.</Text>}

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
          <Text style={[s.body, { color: C.muted }]}>{weekRange(rws)}</Text>
          <StatsCard weekStart={rws} until={addDays(rws, 6)} openDates={open} plans={repo.plans(rws, addDays(rws, 6))} qiyam={repo.qiyam(rws, addDays(rws, 6))} />
          <Text style={s.caption}>Adjust next week in Templates, then close the week.</Text>
        </Sheet>
      )}
      {detail && <BadgeSheet b={detail} close={() => setDetail(undefined)} />}
    </ScrollView>
  );
}

// F36 WK-3: tap a jar for its rule, progress and the date earned.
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

// F34 WK-1: the trophy grid of jars.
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
