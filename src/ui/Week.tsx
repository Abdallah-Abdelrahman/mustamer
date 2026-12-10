import { useEffect, useState } from 'react';
import { AccessibilityInfo, Alert, Animated, Pressable, ScrollView, Text, View } from 'react-native';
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
import { Btn } from './fields';
import { C, s } from './theme';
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

// The D22 numbers for one Sat-Fri week [S53].
export function StatsCard(p: { weekStart: PlanDate; until: PlanDate; openDates: PlanDate[]; plans: DayPlan[]; qiyam: QiyamEntry[] }) {
  const st = weeklyStats({ ...p, rest: new Set(repo.restDays()) });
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
        {dayTitle(p.weekStart)} – {dayTitle(addDays(p.weekStart, 6))}
      </Text>
      {line('Highlight', `${st.highlightHits} of ${st.highlightDays} days`)}
      {line('Planned vs actual', `${st.plannedMin} min vs ${st.actualMin} min`)}
      {line('Skips by reason', reasons || 'none')}
      {line('Most skipped', st.mostSkipped.slice(0, 3).map((m) => `${m.title} ×${m.count}`).join(', ') || 'none')}
      {line('Moved 3+ times', st.movedOften.map((m) => `${m.title} (${m.moveCount}×)`).join(', ') || 'none')}
      {line('Qiyam', `${st.qiyamNights} of 7 nights${st.qiyamMinutes.length ? ' · ' + st.qiyamMinutes.map((q) => `${q.title} ${q.minutes} min`).join(', ') : ''}`)}
    </View>
  );
}

const ICON: Record<string, string> = {
  'first-full-week': '🏅',
  'highlight-7': '🔥',
  'highlight-30': '🔥',
  'highlight-100': '💯',
  'reflect-30': '🌙',
  'zero-skip': '✨',
  'fajr-7': '🌅',
  comeback: '🔁',
  'focus-5': '⚡',
  'on-time-50': '⏱',
};

// Week tab [S51-S56]: this week's numbers so far, a waiting review, and the jar grid.
export default function Week({ onSettings }: { onSettings: () => void }) {
  const [, bump] = useState(0);
  const now = new Date();
  const today = localDate(now, systemClock.timeZone);
  const ws = weekStart(today);
  const open = openDatesNow(now);
  const review = pendingReview();
  const h = loadHistory(repo, repo.library()!, today, open);
  const statuses: BadgeStatus[] = h ? badges(h, repo.badges()) : BADGES.map((b) => ({ ...b, progress: 0, earned: false }));

  return (
    <ScrollView contentContainerStyle={s.screen}>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <View>
          <Text style={s.kicker}>Weekly review · Badges · {statuses.filter((b) => b.earned).length} earned</Text>
          <Text style={s.h1}>This week</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Settings" onPress={onSettings} style={{ backgroundColor: C.card, borderRadius: 20, padding: 10 }}>
          <Text style={{ color: C.text, fontSize: 18 }}>⚙</Text>
        </Pressable>
      </View>

      {review && (
        // A review day without its review is offered here, with its own reminder [D35].
        <View style={{ gap: 8 }}>
          <Text style={[s.h2, { color: C.purple }]}>Weekly review waiting</Text>
          <StatsCard
            weekStart={reviewWeekStart(review)}
            until={addDays(reviewWeekStart(review), 6)}
            openDates={open}
            plans={repo.plans(reviewWeekStart(review), addDays(reviewWeekStart(review), 6))}
            qiyam={repo.qiyam(reviewWeekStart(review), addDays(reviewWeekStart(review), 6))}
          />
          <Text style={s.note}>Adjust next week in Templates, then close the week.</Text>
          <Btn
            title="Done reviewing"
            kind="primary"
            onPress={() => {
              repo.saveReview(review);
              refresh(repo);
              bump((n) => n + 1);
            }}
          />
        </View>
      )}

      <Text style={s.h2}>So far</Text>
      <StatsCard weekStart={ws} until={today} openDates={open} plans={repo.plans(ws, today)} qiyam={repo.qiyam(ws, today)} />

      <Text style={s.h2}>Badges</Text>
      <JarGrid statuses={statuses} />
    </ScrollView>
  );
}

const SIZE = 88;

// Trophy grid of flat round jars: gold medals when earned, liquid to the progress level otherwise [S55, S56, D33, D34].
function JarGrid({ statuses }: { statuses: BadgeStatus[] }) {
  const [still, setStill] = useState(false);
  const [wave] = useState(() => new Animated.Value(0));
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setStill);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setStill);
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (still) return wave.setValue(0.5);
    // One slow, low wave, ~2.6 s per loop, no sound.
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
          onPress={() =>
            Alert.alert(b.name, `${b.rule}\n\n${b.earned ? `Earned ${dayTitle(b.earnedOn!)}` : b.oneOff ? 'Not earned yet.' : `Progress: ${label(b)}`}`)
          }
          style={{ width: '31%', alignItems: 'center', gap: 4 }}
        >
          {b.earned ? (
            <View style={{ width: SIZE, height: SIZE, borderRadius: SIZE / 2, backgroundColor: C.gold, borderWidth: 4, borderColor: '#8a6a12', alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontSize: 36 }}>{ICON[b.id]}</Text>
            </View>
          ) : (
            <View style={{ width: SIZE, height: SIZE, borderRadius: SIZE / 2, backgroundColor: C.card, borderWidth: 3, borderColor: C.line, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
              {b.progress > 0 && (
                <>
                  <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: b.progress * SIZE, backgroundColor: C.orange }} />
                  <Animated.View
                    style={{
                      position: 'absolute',
                      bottom: b.progress * SIZE - 5,
                      width: SIZE * 2,
                      height: 10,
                      borderRadius: 5,
                      backgroundColor: C.orange,
                      transform: [{ translateX: wave.interpolate({ inputRange: [0, 1], outputRange: [-SIZE * 0.35, SIZE * 0.35] }) }, { scaleY: 0.8 }],
                    }}
                  />
                </>
              )}
              <Text style={{ fontSize: 32, opacity: 0.7 }}>{ICON[b.id]}</Text>
            </View>
          )}
          <Text style={{ color: b.earned ? C.text : C.muted, fontSize: 13, textAlign: 'center' }}>{b.name}</Text>
          {!b.earned && !b.oneOff && <Text style={{ color: C.orange, fontSize: 12 }}>{label(b)}</Text>}
        </Pressable>
      ))}
    </View>
  );
}

const label = (b: BadgeStatus) => `${Math.round(b.progress * b.target)}/${b.target}`;
