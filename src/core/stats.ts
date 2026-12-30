import { addDays, formatHours, formatMin, localTime, type PlanDate } from './calendar';
import { highlightOf, type DayPlan, type Outcome, type PlanItem } from './plan';
import type { HighlightRating, QiyamEntry, Reflection } from './repository';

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
export type KpiDay = {
  date: PlanDate;
  highlight: number | null; // 1 done, 0 not (Q90: no partly)
  rating?: HighlightRating; // a done Highlight's rating from that night's Reflect [D27]
  tasks: Count | null;
  prayers: Count | null;
  hours: { plannedMin: number; doneMin: number } | null;
  items: PlanItem[]; // the day's counted items, for its detail list
};
// F34 (Q86 B): each tile's value and "Last week <value>", or "First week" when last week has no data.
type Shown = { value: string; last: string };
export type WeekKpis = {
  days: KpiDay[];
  highlight: { done: number; days: number } & Shown; // Q103: no overall average
  tasks: Count & Shown;
  prayers: Count & Shown;
  hours: { plannedMin: number; doneMin: number } & Shown;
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
// One "on time" rule for the charts and the tapped-day list: done with no recorded start is not on time.
const onTime = (i: PlanItem) => i.outcome === 'done' && (lateMin(i) ?? Infinity) <= ON_TIME_MIN;
const count = (items: PlanItem[]): Count => ({ planned: items.length, done: items.filter((i) => i.outcome === 'done').length, onTime: items.filter(onTime).length });
const HIGHLIGHT: Partial<Record<Outcome, number>> = { done: 1 }; // Q90: a Highlight has no partly; an old one reads as not done

function kpiDay(s: KpiInput, date: PlanDate): KpiDay {
  const plan = s.plans.find((p) => p.date === date);
  const none = { date, highlight: null, tasks: null, prayers: null, hours: null, items: [] };
  if (!plan || date > s.until) return none;
  const items = plan.items.filter((i) => !i.before && i.plannedStart && !i.unscheduled).sort((a, b) => +a.plannedStart! - +b.plannedStart!); // not counted [D56]
  const prayers = count(items.filter(isPrayer));
  if (s.rest.has(date)) return { ...none, prayers, items: items.filter(isPrayer) };
  const tasks = items.filter((i) => !isPrayer(i));
  const h = highlightOf(plan);
  return {
    date,
    highlight: s.openDates.includes(date) ? null : (HIGHLIGHT[h?.outcome ?? 'missed'] ?? 0),
    rating: h?.outcome === 'done' && !s.openDates.includes(date) ? s.reflections.find((r) => r.planDate === date)?.highlightRating : undefined,
    tasks: count(tasks),
    prayers,
    hours: { plannedMin: items.reduce((n, i) => n + minutes(i.plannedStart, i.plannedEnd), 0), doneMin: items.reduce((n, i) => n + minutes(i.actualStart, i.actualEnd), 0) },
    items,
  };
}

const sum = <T,>(xs: (T | null)[], f: (x: T) => number) => xs.reduce((n, x) => n + (x === null ? 0 : f(x)), 0);
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : undefined);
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
const show = <T,>(now: T, before: T | undefined, fmt: (x: T) => string): Shown => ({ value: fmt(now), last: before === undefined ? 'First week' : `Last week ${fmt(before)}` });

export function weekKpis(s: KpiInput): WeekKpis {
  const dates = [0, 1, 2, 3, 4, 5, 6].map((n) => addDays(s.weekStart, n));
  const days = dates.map((d) => kpiDay(s, d));
  // Last week up to the same weekday (all of it for a closed week), so like is compared with like.
  const last = { ...s, until: addDays(s.until, -7), openDates: s.openDates.map((d) => addDays(d, -7)) }; // same weekdays left open
  const before = dates.map((d) => kpiDay(last, addDays(d, -7)));
  const prev = before.some((d) => d.tasks?.planned || d.prayers?.planned) ? totals(before) : undefined;
  const t = totals(days);
  const focus = s.reflections.filter((r) => r.planDate >= s.weekStart && r.planDate <= s.until).map((r) => r.focus);
  const share = (d: KpiDay) => (d.tasks?.planned ? d.tasks.done / d.tasks.planned : 1);
  const worst = days.reduce((a, d) => (share(d) < share(a) ? d : a));
  return {
    days,
    // Q103 (F34): "3 of 5 days", "Last week 4 of 5"; no average across different Highlights.
    highlight: { ...t.highlight, ...show(t.highlight, prev?.highlight, (x) => `${x.done} of ${x.days}`), value: `${t.highlight.done} of ${t.highlight.days} days` },
    tasks: { ...t.tasks, ...show(t.tasks, prev?.tasks, (x) => `${x.done} of ${x.planned}`) },
    prayers: { ...t.prayers, ...show(t.prayers, prev?.prayers, (x) => `${x.onTime} of ${x.planned}`) },
    hours: { ...t.hours, ...show(t.hours, prev?.hours, (x) => `${formatHours(x.doneMin)} of ${formatHours(x.plannedMin)}`) }, // F34: whole hours in the tile
    focus: focus.length ? focus.reduce((a, b) => a + b, 0) / focus.length : null,
    lines: dates.filter((d) => d <= s.until && !s.openDates.includes(d) && s.plans.some((p) => p.date === d)).length >= 2,
    worstDay: share(worst) < 1 ? worst.date : undefined,
  };
}

// D22 (F82): a KPI chart's y axis has at most 4 labels: 0, the top and up to 2 between. The step is the first
// that needs 3 or fewer; the top rounds up to it (12h: 0, 4h, 8h, 12h). Gridlines stay on every unit.
export function yAxis(peak: number): { step: number; top: number } {
  const step = [1, 2, 3, 4, 5, 6, 10, 12].find((n) => peak / n <= 3) ?? Math.ceil(peak / 3);
  return { step, top: Math.ceil(peak / step) * step };
}

// D22 (F80, F83): a tapped day's value and its list, with times. Tasks: not done or late; prayers: missed or late;
// hours: each item's done of planned; the Highlight and its result. undefined on a gap.
export type KpiId = 'highlight' | 'tasks' | 'prayers' | 'hours';
const cap = (w: string) => w[0].toUpperCase() + w.slice(1);
const doneLate = (i: PlanItem) => i.outcome === 'done' && !onTime(i);
const RESULT: Partial<Record<Outcome, string>> = { done: 'done' };
export const RATING_WORDS: Record<HighlightRating, string> = { 1: 'Fell short', 2: 'As planned', 3: 'Beyond it' }; // [D27, Q95]
export function dayDetail(d: KpiDay, id: KpiId, timeZone: string): { value: string; rows: { title: string; text: string }[] } | undefined {
  const at = (i: PlanItem) => localTime(i.plannedStart!, timeZone);
  const row = (i: PlanItem, what: string) => ({ title: i.title, text: `${at(i)} · ${what}` });
  const missed = (i: PlanItem) => ['skipped', 'missed'].includes(i.outcome);
  const why = (i: PlanItem) => [i.outcome, i.skipReason && cap(i.skipReason)].filter(Boolean).join(', ');
  const lateText = (i: PlanItem) =>
    lateMin(i) === undefined ? 'done, start not recorded' : `${isPrayer(i) ? `started ${localTime(i.actualStart!, timeZone)}` : 'done'}, ${formatMin(lateMin(i)!)} late`;
  if (id === 'tasks' && d.tasks)
    return {
      value: `${d.tasks.done} of ${d.tasks.planned} done`,
      rows: d.items.filter((i) => !isPrayer(i) && (missed(i) || i.outcome === 'partly' || doneLate(i))).map((i) => row(i, doneLate(i) ? lateText(i) : why(i))),
    };
  if (id === 'prayers' && d.prayers)
    return {
      value: `${d.prayers.done} of ${d.prayers.planned} prayed`,
      rows: d.items
        .filter((i) => isPrayer(i) && (missed(i) || doneLate(i)))
        .map((i) => row(i, doneLate(i) ? lateText(i) : i.outcome)),
    };
  if (id === 'hours' && d.hours)
    return {
      value: `${formatMin(d.hours.doneMin)} of ${formatMin(d.hours.plannedMin)}`,
      rows: d.items.map((i) => row(i, `${formatMin(minutes(i.actualStart, i.actualEnd))} of ${formatMin(minutes(i.plannedStart, i.plannedEnd))}`)),
    };
  if (id === 'highlight' && d.highlight !== null) {
    const h = d.items.find((i) => i.isHighlight);
    const result = RESULT[h?.outcome ?? 'missed'] ?? 'not done';
    return { value: result, rows: h ? [row(h, d.rating ? RATING_WORDS[d.rating] : result)] : [] }; // F87: its rating word
  }
  return undefined;
}

// Q101-Q105 (F87, F31): the viewed week's Highlights (Sat to `until`; rest and open days left out), done or not,
// by activity and by the prayer window they started in (planned in, when not started). Reset each week.
type Window = 'fajr' | 'dhuhr' | 'asr' | 'maghrib' | 'isha';
const WINDOWS: Record<Window, { label: string; when: string; best: string }> = {
  fajr: { label: 'Fajr to Dhuhr', when: 'before Dhuhr', best: 'Mornings before Dhuhr' },
  dhuhr: { label: 'Dhuhr to Asr', when: 'after Dhuhr', best: 'Afternoons after Dhuhr' },
  asr: { label: 'Asr to Maghrib', when: 'after Asr', best: 'Late afternoons after Asr' },
  maghrib: { label: 'Maghrib to Isha', when: 'after Maghrib', best: 'Evenings after Maghrib' },
  isha: { label: 'After Isha', when: 'after Isha', best: 'Nights after Isha' },
};
const PRAYER_WINDOW: Record<string, Window> = { 'prayer-fajr': 'fajr', 'prayer-dhuhr': 'dhuhr', 'prayer-jumuah': 'dhuhr', 'prayer-asr': 'asr', 'prayer-maghrib': 'maghrib', 'prayer-isha': 'isha' };
// rating: the activity's average from 2 ratings that week; a window never has one.
// Q110 (F87, F95): the rating counts (Beyond, As planned, Fell short) only once the row has a rating; `late` (started
// more than 5 min after its time) only once one started; `tookMin` the average actual time of the done ones.
export type BreakdownRow = { key: string; name: string; done: number; count: number; rating?: number; beyond?: number; asPlanned?: number; short?: number; late?: number; tookMin?: number };
export type HighlightBreakdown = { activities: BreakdownRow[]; windows: BreakdownRow[]; best?: string; well?: string; change?: string };

// The window from that day's prayer times; before Fajr (Qiyam) reads as after Isha.
function windowOf(plan: DayPlan, at?: Date): Window | undefined {
  if (!at) return undefined;
  const prayers = plan.items.filter((i) => PRAYER_WINDOW[i.activityId ?? ''] && i.plannedStart && +i.plannedStart <= +at);
  const last = prayers.sort((a, b) => +a.plannedStart! - +b.plannedStart!).at(-1);
  return last ? PRAYER_WINDOW[last.activityId!] : 'isha';
}

type Day = { item: PlanItem; done: boolean; rating?: HighlightRating; window?: Window };
// Every row with a Highlight, best done rate first, then the most Highlights.
function rows(days: Day[], keyOf: (d: Day) => string | undefined, nameOf: (d: Day) => string, rated: boolean): BreakdownRow[] {
  const out = new Map<string, Day[]>();
  for (const d of days) {
    const k = keyOf(d);
    if (k) out.set(k, [...(out.get(k) ?? []), d]);
  }
  return [...out]
    .map(([k, ds]) => {
      const r = ds.flatMap((d) => d.rating ?? []);
      const of = (n: HighlightRating) => (r.length ? r.filter((x) => x === n).length : undefined);
      const started = ds.flatMap((d) => lateMin(d.item) ?? []);
      const took = mean(ds.filter((d) => d.done && d.item.actualStart && d.item.actualEnd).map((d) => (+d.item.actualEnd! - +d.item.actualStart!) / MIN));
      return {
        key: k,
        name: nameOf(ds[0]),
        done: ds.filter((d) => d.done).length,
        count: ds.length,
        ...(rated ? { rating: r.length >= 2 ? mean(r) : undefined, beyond: of(3), asPlanned: of(2), short: of(1) } : { late: started.length ? started.filter((m) => m > ON_TIME_MIN).length : undefined }),
        tookMin: took === undefined ? undefined : Math.round(took),
      };
    })
    .sort((a, b) => b.done / b.count - a.done / a.count || b.count - a.count);
}

const times = (n: number) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);

export function highlightBreakdown(s: KpiInput): HighlightBreakdown {
  const days = [0, 1, 2, 3, 4, 5, 6]
    .map((n) => addDays(s.weekStart, n))
    .filter((d) => d <= s.until && !s.rest.has(d) && !s.openDates.includes(d))
    .flatMap((date): Day[] => {
      const plan = s.plans.find((p) => p.date === date);
      const item = plan && highlightOf(plan);
      if (!item) return [];
      const done = item.outcome === 'done';
      return [{ item, done, rating: done ? s.reflections.find((r) => r.planDate === date)?.highlightRating : undefined, window: windowOf(plan, item.actualStart ?? item.plannedStart) }];
    });
  const acts = rows(days, (d) => key(d.item), (d) => d.item.title, true);
  const wins = rows(days, (d) => d.window, (d) => WINDOWS[d.window!].label, false);
  const ratings = (k: string) => days.filter((d) => key(d.item) === k && d.rating);
  const rated = acts.filter((r) => r.rating !== undefined).sort((x, y) => y.rating! - x.rating!);
  const a = rated[0];
  const beyond = a ? ratings(a.key).filter((d) => d.rating === 3).length : 0;
  const bw = wins.find((r) => r.done > 0); // the best window by done rate
  const w = bw && WINDOWS[bw.key as Window];
  // Q102: missed 3 or more Highlight days in a row in one window (rest days are not Highlight days, so they don't break it).
  let run: { window?: Window; n: number } = { n: 0 };
  let missed: typeof run | undefined;
  for (const d of days) {
    run = d.done || !d.window ? { n: 0 } : { window: d.window, n: run.window === d.window ? run.n + 1 : 1 };
    if (run.n >= 3 && run.n > (missed?.n ?? 0)) missed = run;
  }
  // Otherwise the worst rated activity; its window is named only when all its shorts fell in it.
  const z = rated.length > 1 && rated.at(-1)!.rating! < a.rating! ? rated.at(-1)! : undefined;
  const shorts = z ? ratings(z.key).filter((d) => d.rating === 1) : [];
  const zw = new Set(shorts.map((d) => d.window)).size === 1 ? shorts[0].window : undefined;
  const sentence = (parts: (string | false | undefined)[]) => parts.filter(Boolean).join(' ') || undefined;
  return {
    activities: acts,
    windows: wins,
    best: a || w ? `Best: ${[a?.name, w && w.best[0].toLowerCase() + w.best.slice(1)].filter(Boolean).join(', and ')}.` : undefined,
    // Q102 (F31): what went well and what to change; a sentence with nothing to say is left out.
    well: sentence([
      a && (beyond ? `${a.name} went beyond plan ${beyond} of ${ratings(a.key).length} times.` : `${a.name} went best (${a.rating!.toFixed(1)} of 3).`),
      w && `${w.best}: done ${bw.done} of ${bw.count}.`,
    ]),
    change: missed
      ? sentence([`Your Highlight ${WINDOWS[missed.window!].when} was missed ${missed.n} times in a row.`, w && bw.key !== missed.window && `Try it ${w.when}, where you got it done ${bw.done} of ${bw.count}.`])
      : shorts.length
        ? sentence([`${z!.name}${zw ? ` ${WINDOWS[zw].when}` : ''} fell short ${times(shorts.length)}.`, w && zw && zw !== bw.key && `Try it ${w.when}.`])
        : undefined,
  };
}
