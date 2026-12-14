import { DateTime } from 'luxon';
import { addDays, atLocal, dayCutoff, formatMin, weekday, type FajrOf, type PlanDate, type Weekday } from './calendar';
import { reviewCounts } from './reflect';
import { ADHAN_SOUND, type Library } from './library';
import type { DayPlan, PlanItem } from './plan';
import { aroundText } from './prayer';

export type NotificationKind = 'headsup' | 'start' | 'nudge' | 'snooze' | 'end' | 'reflect' | 'review' | 'warning';

// Categories are registered natively (T1): `task` = Start / Snooze 10 min / Skip, `task-final` = no Snooze,
// `task-end` = Done / Still going, `task-end-final` = Done only [D50, F65].
export type Category = 'task' | 'task-final' | 'task-end' | 'task-end-final' | 'reflect' | 'reflect-open';

export type WantedNotification = {
  id: string; // `{planItemId}:{kind}:{n}`, n = snoozes so far; reminders use the plan date as the id
  kind: NotificationKind;
  at: Date;
  title: string;
  body: string;
  soundId: string;
  category?: Category; // none = no buttons (heads-up, review, warning)
  end?: { minutes: number; title: string; soundId: string }; // on Start alerts: the native delegate schedules the end nudge on a Start tap
};

export type PlannerInput = {
  now: Date;
  timeZone: string;
  plans: DayPlan[]; // the window: today and the next days (about 5 with 8 tasks a day)
  lib: Library;
  fajrOf: FajrOf;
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
const STILL_MIN = 15; // "Still going" asks once more 15 min later [D50]
const MAX_SNOOZES = 3;
const EXTRAS_HOURS = 36; // heads-ups and nudges only this far ahead [D17]
const RESERVE = 4; // free slots for snoozes and the warning [D17]

const plus = (d: Date, min: number) => new Date(d.getTime() + min * MIN);
const fmt = (d: Date, tz: string, f = 'HH:mm') => DateTime.fromJSDate(d, { zone: tz }).setLocale('en-GB').toFormat(f);

function taskAlerts(item: PlanItem, input: PlannerInput): WantedNotification[] {
  if (!item.plannedStart || item.unscheduled || item.outcome !== 'pending' || item.before) return [];
  const activity = input.lib.activities.find((a) => a.id === item.activityId);
  const length = Math.round(((item.plannedEnd ?? item.plannedStart).getTime() - item.plannedStart.getTime()) / MIN);
  // F65: no guessed end. One nudge at start + length, Still going repeats it once; prayers get none [D50].
  const endTitle = `${item.title} · ${formatMin(length)} are up`;
  const end = !activity?.prayer && length > 0 ? { minutes: length, title: endTitle, soundId: input.sounds.task } : undefined;
  if (item.actualStart) {
    if (!end) return [];
    const body = `Started ${fmt(item.actualStart, input.timeZone)}. Tap Done when you finish.`;
    const base = { kind: 'end' as const, title: endTitle, body, soundId: input.sounds.task };
    return [
      item.stillAt
        ? { ...base, id: `${item.id}:end:1`, at: plus(item.stillAt, STILL_MIN), category: 'task-end-final' as const }
        : { ...base, id: `${item.id}:end:0`, at: plus(item.actualStart, length), category: 'task-end' as const },
    ];
  }
  const own = activity?.soundId ?? input.sounds.task;
  const prayer = !!activity?.prayer && !item.isHighlight;
  // The Highlight always uses its own sound; a prayer's adhan plays only on the start alert [D24, D48, D75].
  const sound = (kind: NotificationKind) =>
    item.isHighlight ? input.sounds.highlight : prayer && kind !== 'start' ? input.sounds.task : own;
  const alert = (kind: NotificationKind, n: number, at: Date, title: string, body: string, category?: Category): WantedNotification => ({
    id: `${item.id}:${kind}:${n}`,
    kind,
    at,
    title,
    body,
    soundId: sound(kind),
    category,
    end: category ? end : undefined,
  });

  // Wording from the frames F49-F51; the Highlight leads with its name [D78].
  const start = item.plannedStart;
  const hm = (d: Date) => fmt(d, input.timeZone);
  const range = `${hm(start)} to ${hm(item.plannedEnd ?? start)}`;
  const name = item.isHighlight ? 'Highlight' : item.title;
  const timing = input.lib.entries.find((e) => e.id === item.entryId)?.timing ?? item.timing;
  // "15 min after Maghrib ends", "ends 15 min before Maghrib" [D12].
  const around = typeof timing === 'object' ? ` · ${aroundText(timing)}` : '';
  const now = prayer ? `${own === ADHAN_SOUND ? 'Adhan' : 'Prayer'} · ${hm(start)}` : item.isHighlight ? `${item.title} · until ${hm(item.plannedEnd ?? start)}` : range;
  const nudge = `Still on for ${item.title}?`;

  const n = item.snoozeCount;
  if (n > 0) {
    // Snooze chain [D55]: the snoozed alert 10 min after the tap, the nudge 10 min after that.
    // Same ids and times the native delegate schedules, so the refresh keeps them.
    if (!item.snoozedAt) return [];
    const snoozed = plus(item.snoozedAt, SNOOZE_MIN);
    return [
      alert('snooze', n, snoozed, `${name} · now`, `Snoozed · ${now}`, n >= MAX_SNOOZES ? 'task-final' : 'task'),
      alert('nudge', n, plus(snoozed, SNOOZE_MIN), nudge, 'Snoozed 10 min ago.', n >= MAX_SNOOZES ? 'task-final' : 'task'),
    ];
  }
  // A prayer has no heads-up: the adhan at its time, then the nudge [D75].
  return [
    ...(prayer ? [] : [alert('headsup', 0, plus(start, -5), `${name} in 5 min`, item.isHighlight ? `${item.title} · ${range}` : `${range}${around}`)]),
    alert('start', 0, start, `${name} · now`, now, 'task'),
    alert('nudge', 0, plus(start, 10), nudge, 'Started 10 min ago on your plan.', 'task'),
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
    if (!input.reflectedDates.includes(p.date)) {
      out.push({ id: `${p.date}:reflect:0`, kind: 'reflect', at: reflectAt, title: 'Time to reflect', body: "2 min to close today and pick tomorrow's Highlight.", soundId: sounds.reflect, category: 'reflect' });
      // F76: one more at 00:30 while the date is still open until Fajr; Reflect done removes both [D54].
      // Only within the heads-up horizon (tonight's), so far nights don't take budget slots [D17].
      const late = atLocal(addDays(p.date, 1), '00:30', tz);
      if (late > reflectAt && late < input.fajrOf(addDays(p.date, 1)) && late.getTime() <= input.now.getTime() + EXTRAS_HOURS * 3600_000)
        out.push({ id: `${p.date}:reflect:1`, kind: 'reflect', at: late, title: `${fmt(atLocal(p.date, '12:00', tz), tz, 'cccc')}'s Reflect is still open until Fajr`, body: "Close the day and pick tomorrow's Highlight.", soundId: sounds.reflect, category: 'reflect-open' });
    }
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
        // A snooze chain or an end nudge follows a tap of mine, so it may run past midnight.
        .map((w) => ({ ...w, chain: item.snoozeCount > 0 || w.kind === 'end' }))
        .filter((w) => w.chain || (w.at >= input.fajrOf(p.date) && w.at < dayCutoff(p.date, input.timeZone))),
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
    .map(({ id, kind, at, title, body, soundId, category, end }) => ({ id, kind, at, title, body, soundId, category, end }));
  const last = wanted.at(-1);
  // One "open Mustamer" warning with the last alert, so I know when they run out [D17].
  if (last)
    wanted.push({
      id: `${input.plans.at(-1)!.date}:warning:0`,
      kind: 'warning',
      at: last.at,
      title: 'Open Mustamer',
      body: `Alerts run out after ${fmt(last.at, input.timeZone, 'cccc')}. Open the app to keep them coming.`,
      soundId: input.sounds.task,
    });
  return wanted;
}
