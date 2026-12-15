import { addDays, formatMin, type PlanDate } from './calendar';
import { highlightOf, type DayPlan, type Outcome, type PlanItem } from './plan';
import type { QiyamEntry, Reflection } from './repository';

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

// D22 (F34, F80, F82): the weekly KPIs, per day Sat to Fri and in total. A day value is that day's own,
// never a running total. null is a gap: a rest day (prayers still count), a day with no plan or after `until`,
// and for the Highlight an open day too.
export type Count = { planned: number; done: number; onTime: number };
export type Slip = { title: string; outcome: Outcome; reason?: string; lateMin?: number };
export type KpiDay = {
  date: PlanDate;
  highlight: number | null; // 1 done, 0.5 partly, 0 not
  tasks: Count | null;
  prayers: Count | null;
  hours: { plannedMin: number; doneMin: number } | null;
  slipped: Slip[]; // tasks not done, or done but started late
};
export type WeekKpis = {
  days: KpiDay[];
  highlight: { done: number; days: number; change: string };
  tasks: Count & { change: string };
  prayers: Count & { change: string };
  hours: { plannedMin: number; doneMin: number; change: string; vsPlan: string }; // "2 h under plan"
  focus: number | null; // the week's average nightly score
  lines: boolean; // the small lines show once the week has 2 final days
  worstDay?: PlanDate; // lowest share of tasks done, when one fell short
};
export type KpiInput = {
  weekStart: PlanDate;
  until: PlanDate; // Friday for a closed week, today for "so far"
  openDates: PlanDate[];
  plans: DayPlan[]; // this week and the one before, for the change
  rest: Set<PlanDate>;
  reflections: Reflection[];
};

const ON_TIME_MIN = 5; // "on time": started no more than 5 min late [D61]
const lateMin = (i: PlanItem) => (i.actualStart && i.plannedStart ? Math.round((+i.actualStart - +i.plannedStart) / MIN) : undefined);
const isPrayer = (i: PlanItem) => !!i.activityId?.startsWith('prayer-');
const count = (items: PlanItem[]): Count => {
  const done = items.filter((i) => i.outcome === 'done');
  return { planned: items.length, done: done.length, onTime: done.filter((i) => (lateMin(i) ?? Infinity) <= ON_TIME_MIN).length };
};
const HIGHLIGHT: Partial<Record<Outcome, number>> = { done: 1, partly: 0.5 };

function kpiDay(s: KpiInput, date: PlanDate): KpiDay {
  const plan = s.plans.find((p) => p.date === date);
  const none = { date, highlight: null, tasks: null, prayers: null, hours: null, slipped: [] };
  if (!plan || date > s.until) return none;
  const items = plan.items.filter((i) => !i.before && i.plannedStart && !i.unscheduled); // not counted [D56]
  const prayers = count(items.filter(isPrayer));
  if (s.rest.has(date)) return { ...none, prayers };
  const tasks = items.filter((i) => !isPrayer(i));
  const h = highlightOf(plan);
  return {
    date,
    highlight: s.openDates.includes(date) ? null : (HIGHLIGHT[h?.outcome ?? 'missed'] ?? 0),
    tasks: count(tasks),
    prayers,
    hours: { plannedMin: items.reduce((n, i) => n + minutes(i.plannedStart, i.plannedEnd), 0), doneMin: items.reduce((n, i) => n + minutes(i.actualStart, i.actualEnd), 0) },
    slipped: tasks
      .filter((i) => ['skipped', 'missed', 'partly'].includes(i.outcome) || (i.outcome === 'done' && (lateMin(i) ?? 0) > ON_TIME_MIN))
      .map((i) => ({ title: i.title, outcome: i.outcome, reason: i.skipReason, lateMin: i.outcome === 'done' ? lateMin(i) : undefined })),
  };
}

const sum = <T,>(xs: (T | null)[], f: (x: T) => number) => xs.reduce((n, x) => n + (x === null ? 0 : f(x)), 0);
const totals = (days: KpiDay[]) => {
  const t = days.map((d) => d.tasks);
  const p = days.map((d) => d.prayers);
  const hl = days.map((d) => d.highlight).filter((v) => v !== null);
  return {
    highlight: { done: hl.filter((v) => v === 1).length, days: hl.length },
    tasks: { planned: sum(t, (x) => x.planned), done: sum(t, (x) => x.done), onTime: sum(t, (x) => x.onTime) },
    prayers: { planned: sum(p, (x) => x.planned), done: sum(p, (x) => x.done), onTime: sum(p, (x) => x.onTime) },
    hours: { plannedMin: sum(days.map((d) => d.hours), (x) => x.plannedMin), doneMin: sum(days.map((d) => d.hours), (x) => x.doneMin) },
  };
};
// "up 1 on last week", "same as last week"; nothing when last week has no plans.
const change = (now: number, before: number | undefined, fmt: (n: number) => string = String) =>
  before === undefined ? '' : now === before ? 'same as last week' : `${now > before ? 'up' : 'down'} ${fmt(Math.abs(now - before))} on last week`;

const vsPlan = (under: number) => (under > 0 ? `${formatMin(under)} under plan` : under < 0 ? `${formatMin(-under)} over plan` : 'On plan');

export function weekKpis(s: KpiInput): WeekKpis {
  const dates = [0, 1, 2, 3, 4, 5, 6].map((n) => addDays(s.weekStart, n));
  const days = dates.map((d) => kpiDay(s, d));
  const lastStart = addDays(s.weekStart, -7);
  const hadLast = s.plans.some((p) => p.date >= lastStart && p.date < s.weekStart);
  const prev = hadLast ? totals(dates.map((d) => kpiDay({ ...s, until: addDays(s.until, -7) }, addDays(d, -7)))) : undefined;
  const t = totals(days);
  const focus = s.reflections.filter((r) => r.planDate >= s.weekStart && r.planDate <= s.until).map((r) => r.focus);
  const share = (d: KpiDay) => (d.tasks?.planned ? d.tasks.done / d.tasks.planned : 1);
  const worst = days.reduce((a, d) => (share(d) < share(a) ? d : a));
  return {
    days,
    highlight: { ...t.highlight, change: change(t.highlight.done, prev?.highlight.done) },
    tasks: { ...t.tasks, change: change(t.tasks.done, prev?.tasks.done) },
    prayers: { ...t.prayers, change: change(t.prayers.onTime, prev?.prayers.onTime) },
    hours: { ...t.hours, change: change(t.hours.doneMin, prev?.hours.doneMin, formatMin), vsPlan: vsPlan(t.hours.plannedMin - t.hours.doneMin) },
    focus: focus.length ? focus.reduce((a, b) => a + b, 0) / focus.length : null,
    lines: dates.filter((d) => d <= s.until && !s.openDates.includes(d) && s.plans.some((p) => p.date === d)).length >= 2,
    worstDay: share(worst) < 1 ? worst.date : undefined,
  };
}
