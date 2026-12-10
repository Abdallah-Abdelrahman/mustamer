import { addDays, atLocal, dayCutoff, weekday, type FajrOf, type PlanDate, type Weekday } from './calendar';
import { reviewCounts } from './reflect';
import type { Library } from './library';
import type { DayPlan, PlanItem } from './plan';

export type NotificationKind = 'headsup' | 'start' | 'nudge' | 'snooze' | 'reflect' | 'review' | 'warning';

// Categories are registered natively (T1): `task` = Start / Snooze 10 min / Skip, `task-final` = no Snooze.
export type Category = 'task' | 'task-final' | 'reflect';

export type WantedNotification = {
  id: string; // `{planItemId}:{kind}:{n}`, n = snoozes so far; reminders use the plan date as the id
  kind: NotificationKind;
  at: Date;
  title: string;
  body: string;
  soundId: string;
  category?: Category; // none = no buttons (heads-up, review, warning)
};

export type PlannerInput = {
  now: Date;
  timeZone: string;
  plans: DayPlan[]; // the window: today and the next days (about 5 with 8 tasks a day)
  lib: Library;
  fajrOf: FajrOf;
  importedSoundIds: string[]; // an imported sound on a prayer activity is an adhan clip [D48]
  sounds: { task: string; highlight: string; reflect: string };
  reflectTime: string; // 'HH:MM'
  reflectOverride?: { date: PlanDate; time: string };
  reflectedDates: PlanDate[]; // Reflect already done, no reminder
  weeklyReviewDay: Weekday;
  weeklyReviewTime: string;
  reviewedDates: PlanDate[]; // weekly review already done on that date
  firstDay: PlanDate | undefined; // day 1: no review reminder for a week before it
  overdueReview?: PlanDate; // a review day that passed without its review (dueReview in reflect.ts)
  budget?: number;
};

const MIN = 60_000;
const SNOOZE_MIN = 10;
const MAX_SNOOZES = 3;
const EXTRAS_HOURS = 36; // heads-ups and nudges only this far ahead [D17]
const RESERVE = 4; // free slots for snoozes and the warning [D17]

const plus = (d: Date, min: number) => new Date(d.getTime() + min * MIN);

function taskAlerts(item: PlanItem, input: PlannerInput): WantedNotification[] {
  if (!item.plannedStart || item.unscheduled || item.outcome !== 'pending' || item.actualStart) return [];
  const activity = input.lib.activities.find((a) => a.id === item.activityId);
  const own = activity?.soundId ?? input.sounds.task;
  const adhan = !!activity?.prayer && input.importedSoundIds.includes(own);
  // The Highlight always uses its own sound; an adhan plays only on the start alert [D24, D48].
  const sound = (kind: NotificationKind) =>
    item.isHighlight ? input.sounds.highlight : adhan && kind !== 'start' ? input.sounds.task : own;
  const alert = (kind: NotificationKind, n: number, at: Date, body: string, category?: Category): WantedNotification => ({
    id: `${item.id}:${kind}:${n}`,
    kind,
    at,
    title: item.title,
    body,
    soundId: sound(kind),
    category,
  });

  const n = item.snoozeCount;
  if (n > 0) {
    // Snooze chain [D55]: the snoozed alert 10 min after the tap, the nudge 10 min after that.
    // Same ids and times the native delegate schedules, so the refresh keeps them.
    if (!item.snoozedAt) return [];
    const snoozed = plus(item.snoozedAt, SNOOZE_MIN);
    return [
      alert('snooze', n, snoozed, 'Snoozed: time to start', n >= MAX_SNOOZES ? 'task-final' : 'task'),
      alert('nudge', n, plus(snoozed, SNOOZE_MIN), 'Did you start?', n >= MAX_SNOOZES ? 'task-final' : 'task'),
    ];
  }
  const start = item.plannedStart;
  return [
    alert('headsup', 0, plus(start, -5), 'Starts in 5 min'),
    alert('start', 0, start, 'Time to start', 'task'),
    alert('nudge', 0, plus(start, 10), 'Did you start?', 'task'),
  ];
}

// Reflect reminder for each date not yet reflected; a time after midnight belongs to that evening [D10, D54].
function reminders(input: PlannerInput): WantedNotification[] {
  const { timeZone: tz, sounds } = input;
  return input.plans.flatMap((p) => {
    const out: WantedNotification[] = [];
    const time = input.reflectOverride?.date === p.date ? input.reflectOverride.time : input.reflectTime;
    let reflectAt = atLocal(p.date, time, tz);
    if (reflectAt < input.fajrOf(p.date)) reflectAt = atLocal(addDays(p.date, 1), time, tz);
    if (!input.reflectedDates.includes(p.date))
      out.push({ id: `${p.date}:reflect:0`, kind: 'reflect', at: reflectAt, title: 'Reflect', body: 'Close your day', soundId: sounds.reflect, category: 'reflect' });
    // The review normally runs as Reflect's last step; it gets its own reminder only at a different time [D35].
    if (weekday(p.date) === input.weeklyReviewDay && !input.reviewedDates.includes(p.date) && reviewCounts(p.date, input.firstDay)) {
      const reviewAt = atLocal(p.date, input.weeklyReviewTime, tz);
      if (reviewAt.getTime() !== reflectAt.getTime() || input.reflectedDates.includes(p.date))
        out.push({ id: `${p.date}:review:0`, kind: 'review', at: reviewAt, title: 'Weekly review', body: 'Close your week', soundId: sounds.reflect });
    }
    return out;
  }).concat(overdueReminder(input));
}

// Fallback: a missed weekly review gets its own reminder at the next review time in the window [D35].
function overdueReminder(input: PlannerInput): WantedNotification[] {
  if (!input.overdueReview) return [];
  const at = input.plans.map((p) => atLocal(p.date, input.weeklyReviewTime, input.timeZone)).find((t) => t > input.now);
  return at
    ? [{ id: `${input.overdueReview}:review:1`, kind: 'review', at, title: 'Weekly review', body: 'Last week is still open', soundId: input.sounds.reflect }]
    : [];
}

// Pure: what should be pending right now. The adapter diffs it against iOS by id [D17].
export function planNotifications(input: PlannerInput): WantedNotification[] {
  const budget = (input.budget ?? 64) - RESERVE;
  const byTime = (a: WantedNotification, b: WantedNotification) => a.at.getTime() - b.at.getTime();
  const tasks = input.plans.flatMap((p) =>
    p.items.flatMap((item) =>
      taskAlerts(item, input)
        .filter((w) => w.at > input.now)
        // Task alerts stay inside their date's day, Fajr to midnight: only the Reflect reminder may fire in Qiyam [D58].
        // A snooze chain I started myself may run past midnight.
        .filter((w) => item.snoozeCount > 0 || (w.at >= input.fajrOf(p.date) && w.at < dayCutoff(p.date, input.timeZone)))
        .map((w) => ({ ...w, chain: item.snoozeCount > 0 })),
    ),
  );
  const chains = tasks.filter((w) => w.chain);
  // Start alerts and reminders for every day in the window first, then heads-ups and nudges for ~36 h [D17].
  const horizon = plus(input.now, EXTRAS_HOURS * 60);
  const extra = (w: WantedNotification) => w.kind === 'headsup' || w.kind === 'nudge';
  const rest = [...tasks.filter((w) => !w.chain), ...reminders(input).filter((w) => w.at > input.now)];
  const picked = [
    ...rest.filter((w) => !extra(w)).sort(byTime),
    ...rest.filter((w) => extra(w) && w.at <= horizon).sort(byTime),
  ].slice(0, Math.max(0, budget - chains.length));

  const wanted: WantedNotification[] = [...chains, ...picked]
    .sort(byTime)
    .map(({ id, kind, at, title, body, soundId, category }) => ({ id, kind, at, title, body, soundId, category }));
  const last = wanted.at(-1);
  // One "open Mustamer" warning with the last alert, so I know when they run out [D17].
  if (last)
    wanted.push({
      id: `${input.plans.at(-1)!.date}:warning:0`,
      kind: 'warning',
      at: last.at,
      title: 'Open Mustamer',
      body: 'Alerts run out after this. Open the app to schedule more.',
      soundId: input.sounds.task,
    });
  return wanted;
}
