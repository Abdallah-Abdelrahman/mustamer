import { addDays, dayDate, formatMin, weekStart, type PlanDate } from './calendar';
import type { Library } from './library';
import { highlightOf, type DayPlan, type PlanItem } from './plan';
import type { BadgeAward, Reflection, Repository } from './repository';
import { streak, type Mark, type Streak, type StreakInput } from './streaks';

// Draft list [D29]; thresholds are proposals Abdallah can edit. `target` is for the jar's "n/target" label.
export const BADGES = [
  { id: 'first-full-week', name: 'First Full Week', rule: 'Reflect every non-rest day of one Saturday-to-Friday week.', oneOff: false, target: 7 },
  { id: 'highlight-7', name: 'Highlight 7', rule: 'A 7-day Highlight streak.', oneOff: false, target: 7 },
  { id: 'highlight-30', name: 'Highlight 30', rule: 'A 30-day Highlight streak.', oneOff: false, target: 30 },
  { id: 'highlight-100', name: 'Highlight 100', rule: 'A 100-day Highlight streak.', oneOff: false, target: 100 },
  { id: 'reflect-30', name: 'Reflect 30', rule: 'A 30-day Reflect streak.', oneOff: false, target: 30 },
  { id: 'zero-skip', name: 'Zero-Skip Day', rule: 'A day with 3 or more planned tasks and none skipped or missed.', oneOff: true, target: 1 },
  { id: 'fajr-7', name: 'Fajr x7', rule: 'A Fajr task started at its time or up to 5min after, 7 non-rest days in a row.', oneOff: false, target: 7 },
  { id: 'comeback', name: 'Comeback', rule: 'After losing a Highlight streak of 7 or more, reach 3 again.', oneOff: true, target: 1 },
  { id: 'focus-5', name: 'Focus 5', rule: 'Focus rated 5/5 on 3 days in one week.', oneOff: false, target: 3 },
  { id: 'on-time-50', name: 'On Time x50', rule: '50 tasks started no more than 5min after their time.', oneOff: false, target: 50 },
] as const;
export type BadgeId = (typeof BADGES)[number]['id'];

export type BadgeStatus = (typeof BADGES)[number] & { progress: number; earned: boolean; earnedOn?: PlanDate };

export type History = { input: StreakInput; plans: DayPlan[]; reflections: Reflection[]; lib: Library };

export const highlightStreak = (h: History) =>
  streak(h.input, new Set(h.plans.filter((p) => highlightOf(p)?.outcome === 'done').map((p) => p.date)));
// Q97 A (D54): a caught-up night counts for neither the Reflect streak nor any badge.
const counted = (h: History) => h.reflections.filter((r) => !r.caughtUpAt);
export const reflectStreak = (h: History) => streak(h.input, new Set(counted(h).map((r) => r.planDate)));

const MIN = 60_000;
const startDelay = (i: PlanItem) => (i.actualStart && i.plannedStart ? (i.actualStart.getTime() - i.plannedStart.getTime()) / MIN : undefined);

function dates(h: History): PlanDate[] {
  const out: PlanDate[] = [];
  for (let d = h.input.firstDay; d <= h.input.today; d = addDays(d, 1)) out.push(d);
  return out;
}

// First date a streak reaches n, and the progress of the current one.
const streakBadge = (s: Streak, n: number) => ({
  earnedOn: [...s.countOn].find(([, c]) => c >= n)?.[0],
  progress: s.count / n,
});

// Pure: every badge with progress 0..1 [module 8]. Hand-corrected times count, since they are the actual times.
export function badges(h: History, stored: BadgeAward[] = []): BadgeStatus[] {
  const hs = highlightStreak(h);
  const rs = reflectStreak(h);
  const all = dates(h);
  const final = all.filter((d) => !h.input.openDates.includes(d));
  const plan = new Map(h.plans.map((p) => [p.date, p]));
  const reflected = new Set(counted(h).map((r) => r.planDate));
  const thisWeek = weekStart(h.input.today);

  // 1. First Full Week, earned on that week's Friday.
  const week = (ws: PlanDate) => [0, 1, 2, 3, 4, 5, 6].map((n) => addDays(ws, n)).filter((d) => !h.input.rest.has(d));
  const fullWeek = [...new Set(all.map(weekStart))]
    .map((ws) => addDays(ws, 6))
    .find((fri) => fri <= h.input.today && week(weekStart(fri)).length > 0 && week(weekStart(fri)).every((d) => reflected.has(d)));
  const thisWeekDays = week(thisWeek);

  // 6. Zero-Skip Day, final days only.
  const zeroSkip = final.find((d) => {
    const planned = plan.get(d)?.items.filter((i) => i.plannedStart && !i.unscheduled && !i.before) ?? [];
    return planned.length >= 3 && planned.every((i) => i.outcome !== 'skipped' && i.outcome !== 'missed');
  });

  // 7. Fajr ×7: a non-rest final day without an on-time Fajr task breaks the run. A prayer can't count before its time.
  let fajrRun = 0;
  let fajrOn: PlanDate | undefined;
  for (const d of final.filter((x) => !h.input.rest.has(x))) {
    const onTime = plan.get(d)?.items.some((i) => {
      const delay = startDelay(i);
      return h.lib.activities.find((a) => a.id === i.activityId)?.prayer === 'fajr' && delay !== undefined && delay >= 0 && delay <= 5;
    });
    fajrRun = onTime ? fajrRun + 1 : 0;
    if (fajrRun >= 7) fajrOn ??= d;
  }

  // 8. Comeback: a Highlight streak of 7+ breaks, then a new one reaches 3.
  let prev = 0;
  let armed = false;
  let comeback: PlanDate | undefined;
  for (const d of all) {
    const c = hs.countOn.get(d)!;
    if (hs.marks.get(d) === 'miss' && prev >= 7) armed = true;
    if (armed && c >= 3) comeback ??= d;
    prev = c;
  }

  // 9. Focus 5: three 5/5 days in one week, earned on the third.
  const fives = counted(h).filter((r) => r.focus === 5).map((r) => r.planDate).sort();
  const focusOn = fives.find((d) => fives.filter((x) => weekStart(x) === weekStart(d) && x <= d).length >= 3);

  // 10. On Time ×50: started no more than 5 min late, early counts, over all time; earned on the 50th.
  const onTime = h.plans
    .flatMap((p) => p.items.filter((i) => (startDelay(i) ?? Infinity) <= 5).map(() => p.date))
    .sort();

  const computed: Record<BadgeId, { earnedOn?: PlanDate; progress: number }> = {
    'first-full-week': {
      earnedOn: fullWeek,
      progress: thisWeekDays.length ? thisWeekDays.filter((d) => reflected.has(d)).length / thisWeekDays.length : 0,
    },
    'highlight-7': streakBadge(hs, 7),
    'highlight-30': streakBadge(hs, 30),
    'highlight-100': streakBadge(hs, 100),
    'reflect-30': streakBadge(rs, 30),
    'zero-skip': { earnedOn: zeroSkip, progress: 0 },
    'fajr-7': { earnedOn: fajrOn, progress: fajrRun / 7 },
    comeback: { earnedOn: comeback, progress: 0 },
    'focus-5': { earnedOn: focusOn, progress: fives.filter((d) => weekStart(d) === thisWeek).length / 3 },
    'on-time-50': { earnedOn: onTime[49], progress: onTime.length / 50 },
  };

  // Earned once: a stored award stays even if later corrections would undo it.
  return BADGES.map((b) => {
    const earnedOn = stored.find((a) => a.badgeId === b.id)?.earnedOn ?? computed[b.id].earnedOn;
    return { ...b, earned: !!earnedOn, earnedOn, progress: earnedOn ? 1 : Math.min(1, computed[b.id].progress) };
  });
}

// Everything since day 1 from the repository; undefined before the first plan exists.
export function loadHistory(repo: Repository, lib: Library, today: PlanDate, openDates: PlanDate[]): History | undefined {
  const plans = repo.plans('0000-01-01', today);
  if (!plans.length) return undefined;
  const input = { firstDay: plans[0].date, today, openDates, rest: new Set(repo.restDays()) };
  return { input, plans, reflections: repo.reflections('0000-01-01', today), lib };
}

// Saves newly earned badges and returns every one not celebrated yet: at the end of Reflect,
// or on the next open for days the app wasn't opened [D32]. This is Reflect's `newBadges` port.
export function awardBadges(repo: Repository, h: History | undefined): BadgeAward[] {
  const stored = repo.badges();
  if (!h) return stored.filter((a) => !a.celebratedAt);
  for (const b of badges(h, stored))
    if (b.earned && !stored.some((a) => a.badgeId === b.id)) repo.saveBadge({ badgeId: b.id, earnedOn: b.earnedOn! });
  return repo.badges().filter((a) => !a.celebratedAt);
}

// D31 (F84): the note under a tapped streak dot: what happened that day (bold) and what it did to the streak.
// `kind` names the streak, so the Reflect streak reads "Reflect" where the Highlight one reads "Highlight".
export type StreakNote = { mark: Mark | 'before'; title: string; text: string };
export function streakNote(h: History | undefined, kind: 'Highlight' | 'Reflect', d: PlanDate): StreakNote {
  const s = h && (kind === 'Highlight' ? highlightStreak(h) : reflectStreak(h));
  const mark = s?.marks.get(d);
  if (!h || !s || !mark) return { mark: 'before', title: 'Before you started using Mustamer.', text: '' };
  const day = dayDate(d);
  if (mark === 'rest') return { mark, title: `${day}: rest day.`, text: 'You turned it on, so it neither counts nor breaks the streak, and the freeze stays unused.' };
  const plan = h.plans.find((p) => p.date === d);
  const hl = plan && highlightOf(plan);
  const hit = kind === 'Highlight' ? hl?.outcome === 'done' : counted(h).some((r) => r.planDate === d);
  if (hit) {
    const [a, b] = hl?.actualStart && hl.actualEnd ? [hl.actualStart, hl.actualEnd] : [hl?.plannedStart, hl?.plannedEnd];
    const what = kind === 'Highlight' ? `${hl!.title} for ${formatMin(Math.round((+b! - +a!) / MIN))}. ` : '';
    return { mark: 'done', title: `${day}: ${kind} done.`, text: `${what}Streak +1.` };
  }
  if (mark === 'today') return { mark, title: `${d === h.input.today ? 'Today' : day}: still open.`, text: `Do your ${kind} before midnight to keep the streak.` };
  // D56: day 1 without a hit is never a miss.
  if (mark === 'none') return { mark, title: `${day}: ${kind} not done.`, text: 'Day 1 never counts as a miss, so the streak just starts later.' };
  if (mark === 'freeze')
    return { mark, title: `${day}: freeze used.`, text: `${kind} not done; the streak kept going but did not grow. One freeze a week, so the next miss before Sat resets it.` };
  const freezeOn = [...s.marks].find(([x, m]) => m === 'freeze' && x < d && weekStart(x) === weekStart(d))?.[0];
  const running = (s.countOn.get(addDays(d, -1)) ?? 0) > 0;
  return {
    mark: 'miss',
    title: `${day}: missed.`,
    text: freezeOn && running ? `${kind} not done, and this week's freeze was already used on ${dayDate(freezeOn).slice(0, 3)}, so the streak restarted at 0.` : `${kind} not done.`,
  };
}
