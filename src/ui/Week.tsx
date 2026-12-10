import { AlarmClock, Flame, Medal, Moon, Repeat, Sparkles, Sunrise, Trophy, Zap, type LucideIcon } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Pressable, ScrollView, Text, View } from 'react-native';
import { refresh } from '../adapters/refresh';
import { systemClock } from '../adapters/systemClock';
import { badges, BADGES, loadHistory, type BadgeStatus } from '../core/badges';
import { addDays, isFinal, localDate, weekday, weekStart, type PlanDate } from '../core/calendar';
import type { DayPlan } from '../core/plan';
import { prayerTimes } from '../core/prayer';
import { dueReview, firstDay, reviewCounts, reviewWeekStart } from '../core/reflect';
import type { QiyamEntry } from '../core/repository';
import { weeklyStats } from '../core/stats';
import { repo } from './db';
import { Btn, Header, Sheet } from './kit';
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
const hours = (min: number) => (min < 60 ? `${min}m` : `${Math.round(min / 60)}h`);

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
      {big('Planned vs actual', `${hours(st.plannedMin)} / ${hours(st.actualMin)}`)}
      {big('Skipped · missed', `${count('skipped')} · ${count('missed')}`)}
      {small('Skips by reason', Object.entries(st.skipsByReason).map(([r, n]) => `${r} ${n}`).join(', '))}
      {small('Most skipped', st.mostSkipped.slice(0, 3).map((m) => `${m.title} ${m.count}x`).join(', '))}
      {small('Moved 3 or more times', st.movedOften.map((m) => `${m.title} ${m.moveCount}x`).join(', '))}
      {small('Qiyam', st.qiyamNights ? `${st.qiyamNights} of 7 nights${st.qiyamMinutes.length ? ` · ${st.qiyamMinutes.map((q) => `${q.title} ${q.minutes} min`).join(', ')}` : ''}` : '')}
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
export default function Week({ onSettings }: { onSettings: () => void }) {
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

  return (
    <ScrollView style={{ backgroundColor: C.bg }} contentContainerStyle={s.screen}>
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

      <StatsCard weekStart={ws} until={today} openDates={open} plans={repo.plans(ws, today)} qiyam={repo.qiyam(ws, today)} />

      <View style={[s.row, { justifyContent: 'space-between', marginTop: 12 }]}>
        <Text style={[s.section, { fontSize: 20 }]}>Badges</Text>
        <Text style={[s.body, { color: C.muted }]}>{statuses.filter((b) => b.earned).length} earned</Text>
      </View>
      <JarGrid statuses={statuses} onPick={setDetail} />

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

// One flat round jar: a gold medal when earned, liquid to the progress level otherwise [S55, S56, D33, D34].
export function Jar({ b, size = 88, wave }: { b: BadgeStatus; size?: number; wave?: Animated.Value }) {
  const Icon = ICON[b.id] ?? Medal;
  if (b.earned)
    return (
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: C.gold, borderWidth: 4, borderColor: '#8a6a12', alignItems: 'center', justifyContent: 'center' }}>
        <Icon size={size * 0.38} color={C.gold_dim} />
      </View>
    );
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: C.s1, borderWidth: 3, borderColor: C.line, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
      {b.progress > 0 && (
        <>
          <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: b.progress * size, backgroundColor: C.orange }} />
          {wave && (
            <Animated.View
              style={{
                position: 'absolute',
                bottom: b.progress * size - 5,
                width: size * 2,
                height: 10,
                borderRadius: 5,
                backgroundColor: C.orange,
                transform: [{ translateX: wave.interpolate({ inputRange: [0, 1], outputRange: [-size * 0.35, size * 0.35] }) }, { scaleY: 0.8 }],
              }}
            />
          )}
        </>
      )}
      <Icon size={size * 0.38} color={b.progress > 0.5 ? C.gold_dim : C.muted} />
    </View>
  );
}

// Trophy grid of jars with one slow, low wave (~2.6 s), still with Reduce Motion [D34].
function JarGrid({ statuses, onPick }: { statuses: BadgeStatus[]; onPick: (b: BadgeStatus) => void }) {
  const [still, setStill] = useState(false);
  const [wave] = useState(() => new Animated.Value(0));
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setStill);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setStill);
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (still) return wave.setValue(0.5);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(wave, { toValue: 1, duration: 1300, useNativeDriver: true }),
        Animated.timing(wave, { toValue: 0, duration: 1300, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [still, wave]);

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
          <Jar b={b} wave={wave} />
          <Text style={{ color: b.earned ? C.text : C.muted, fontSize: 13, textAlign: 'center' }}>{b.name}</Text>
          {!b.earned && !b.oneOff && <Text style={{ color: C.orange, fontSize: 12 }}>{label(b)}</Text>}
        </Pressable>
      ))}
    </View>
  );
}
