import { addDays, type PlanDate } from './calendar';
import { highlightOf, type DayPlan, type PlanItem } from './plan';
import type { QiyamEntry } from './repository';

export type WeeklyStats = {
  skipsByReason: Record<string, number>; // skipped and missed tasks; 'no reason' when none was given
  mostSkipped: { title: string; count: number }[]; // most first
  plannedMin: number;
  actualMin: number;
  highlightHits: number;
  highlightDays: number; // non-rest final days so far
  movedOften: { title: string; moveCount: number }[]; // moved 3 or more times
  qiyamNights: number; // "n of 7"
  qiyamMinutes: { title: string; minutes: number }[]; // per activity, most first
};

export type StatsInput = {
  weekStart: PlanDate; // a Saturday
  until: PlanDate; // last date to include: Friday for a closed week, today for "this week so far" [S54]
  openDates: PlanDate[]; // not final yet: left out of the Highlight hit rate
  plans: DayPlan[];
  qiyam: QiyamEntry[];
  rest: Set<PlanDate>;
};

const MIN = 60_000;
const minutes = (from?: Date, to?: Date) => (from && to ? Math.round((to.getTime() - from.getTime()) / MIN) : 0);
const key = (i: { activityId?: string; title: string }) => i.activityId ?? i.title;

function tally<T extends { activityId?: string; title: string }>(rows: T[], amount: (r: T) => number) {
  const out = new Map<string, { title: string; n: number }>();
  for (const r of rows) {
    const cur = out.get(key(r)) ?? { title: r.title, n: 0 };
    out.set(key(r), { title: cur.title, n: cur.n + amount(r) });
  }
  return [...out.values()].sort((a, b) => b.n - a.n);
}

// Pure: the D22 metrics for one Saturday-to-Friday week, plus Qiyam [D57, D60].
// Qiyam entries are separate records with no outcome, so they never reach the skip or planned-vs-actual numbers.
export function weeklyStats(s: StatsInput): WeeklyStats {
  const dates = [0, 1, 2, 3, 4, 5, 6].map((n) => addDays(s.weekStart, n)).filter((d) => d <= s.until);
  const plans = s.plans.filter((p) => dates.includes(p.date));
  const items = plans.flatMap((p) => p.items).filter((i) => !i.before); // not counted [D56]
  const skipped = items.filter((i) => i.outcome === 'skipped' || i.outcome === 'missed');

  const skipsByReason: Record<string, number> = {};
  for (const i of skipped) {
    const reason = i.skipReason ?? 'no reason';
    skipsByReason[reason] = (skipsByReason[reason] ?? 0) + 1;
  }

  const highlightDates = dates.filter((d) => !s.rest.has(d) && !s.openDates.includes(d));
  const qiyam = s.qiyam.filter((q) => dates.includes(q.planDate));
  const moved = new Map<string, PlanItem>();
  for (const i of items.filter((x) => x.moveCount >= 3))
    if ((moved.get(key(i))?.moveCount ?? 0) < i.moveCount) moved.set(key(i), i);

  return {
    skipsByReason,
    mostSkipped: tally(skipped, () => 1).map(({ title, n }) => ({ title, count: n })),
    plannedMin: items.reduce((sum, i) => sum + minutes(i.plannedStart, i.plannedEnd), 0),
    actualMin: items.reduce((sum, i) => sum + minutes(i.actualStart, i.actualEnd), 0),
    highlightHits: plans.filter((p) => highlightDates.includes(p.date) && highlightOf(p)?.outcome === 'done').length,
    highlightDays: highlightDates.length,
    movedOften: [...moved.values()].map((i) => ({ title: i.title, moveCount: i.moveCount })),
    qiyamNights: new Set(qiyam.map((q) => q.planDate)).size,
    qiyamMinutes: tally(qiyam, (q) => q.minutes ?? 0).map(({ title, n }) => ({ title, minutes: n })),
  };
}
