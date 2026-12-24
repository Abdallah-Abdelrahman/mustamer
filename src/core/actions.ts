import type { QueuedAction } from './actionQueue';
import { dayCutoff, formatMin, type PlanDate } from './calendar';
import { newId } from './library';
import type { DayPlan, PlanItem } from './plan';
import type { QiyamEntry } from './repository';

const MAX_SNOOZES = 3;
const MIN = 60_000;

// Start / Snooze / Skip / Done / Still going, from a notification button (via the queue) or the app [D19, D50, D55].
// n = snoozes so far, taken from the notification id; the app passes nothing.
export type TaskEvent =
  | { kind: 'start' | 'done' | 'still'; itemId: string; at: Date }
  | { kind: 'snooze'; itemId: string; at: Date; n?: number }
  | { kind: 'skip'; itemId: string; at: Date; reason?: string; note?: string }; // no reason from a notification [D20]

const open = (i: PlanItem) => i.outcome === 'pending';

// Every event is idempotent: a queue replayed after a crash changes nothing twice.
function apply(i: PlanItem, e: TaskEvent): PlanItem {
  switch (e.kind) {
    case 'start':
      return open(i) && !i.actualStart ? { ...i, actualStart: e.at } : i;
    case 'snooze': {
      const count = Math.min(MAX_SNOOZES, (e.n ?? i.snoozeCount) + 1);
      return open(i) && !i.actualStart && count > i.snoozeCount ? { ...i, snoozeCount: count, snoozedAt: e.at } : i;
    }
    case 'skip':
      return open(i) ? { ...i, outcome: 'skipped', skipReason: e.reason, skipNote: e.note } : i;
    case 'done':
      return open(i) ? { ...i, outcome: 'done', actualEnd: e.at } : i;
    case 'still': // the end nudge repeats once, 15 min after the first Still going [D50]
      return open(i) && i.actualStart && !i.stillAt ? { ...i, stillAt: e.at } : i;
  }
}

const update = (plan: DayPlan, itemId: string, f: (i: PlanItem) => PlanItem): DayPlan => ({
  ...plan,
  items: plan.items.map((i) => (i.id === itemId ? f(i) : i)),
});

export const applyEvent = (plan: DayPlan, e: TaskEvent): DayPlan => update(plan, e.itemId, (i) => apply(i, e));

// Queue entries carry the notification id `{planItemId}:{kind}:{n}`; plan item ids may contain ':' themselves.
export function drainQueue(plans: DayPlan[], queue: QueuedAction[]): DayPlan[] {
  return queue.reduce((ps, q) => {
    const parts = q.id.split(':');
    const e = { kind: q.action, itemId: parts.slice(0, -2).join(':'), at: new Date(q.at), n: Number(parts.at(-1)) } as TaskEvent;
    return ps.map((p) => (p.items.some((i) => i.id === e.itemId) ? applyEvent(p, e) : p));
  }, plans);
}

// Untapped by midnight means missed [D51]. A started task has no guessed end: it stays in progress
// until Done, the end nudge, or Reflect's "Still running" step [D50]. Items from before I started never miss [D56].
export function settle(plan: DayPlan, now: Date, timeZone: string): DayPlan {
  const midnight = now >= dayCutoff(plan.date, timeZone);
  return {
    ...plan,
    items: plan.items.map((i) => (open(i) && !i.actualStart && !i.before && midnight ? { ...i, outcome: 'missed' } : i)),
  };
}

// Reflect finished before midnight: tasks still untapped become missed now [D51].
export const missPending = (plan: DayPlan): DayPlan => ({
  ...plan,
  items: plan.items.map((i) => (open(i) && !i.actualStart && !i.before ? { ...i, outcome: 'missed' } : i)),
});

// Day one: what was planned before I started tracking is shown but not counted, missed or alerted [D56, F57].
export const markBefore = (plan: DayPlan, since: Date): DayPlan => ({
  ...plan,
  items: plan.items.map((i) => (open(i) && !i.actualStart && i.plannedStart && i.plannedStart < since ? { ...i, before: true } : i)),
});

// Due: today's pending item whose planned start has arrived, or already started. Task rows and the Highlight
// card use the same rule, so the Highlight gets Start, then Done until tapped [D24, D50].
export const isDue = (i: PlanItem, today: PlanDate, now: Date) =>
  i.planDate === today && i.outcome === 'pending' && !i.before && (!!i.actualStart || (!!i.plannedStart && i.plannedStart <= now));

// F7 timeline dot and pill [D50]: due and not started (Start, orange dot), started (Done, gold dot), or neither.
export const dueState = (i: PlanItem, today: PlanDate, now: Date): 'due' | 'started' | undefined =>
  isDue(i, today, now) ? (i.actualStart ? 'started' : 'due') : undefined;

// Started but never closed: what Reflect's "Still running" step lists [D50, F66].
export const running = (plan: DayPlan) => plan.items.filter((i) => open(i) && i.actualStart);
// Its end is never guessed silently, only prefilled for me to confirm: start + planned length.
export const prefilledEnd = (i: PlanItem) => new Date(+i.actualStart! + (+(i.plannedEnd ?? 0) - +(i.plannedStart ?? 0)));
// "Looks right": every running task with an end closes as done at that end.
export const closeRunning = (plan: DayPlan, ends: Record<string, Date>): DayPlan =>
  running(plan).reduce((p, i) => (ends[i.id] ? applyEvent(p, { kind: 'done', itemId: i.id, at: ends[i.id] }) : p), plan);

const mins = (ms: number) => Math.round(ms / MIN);

// One outcome per task; the sub-line says only how the start went: "started 12 min late" [D19, F9].
export function drift(i: PlanItem): string {
  if (!i.actualStart || !i.plannedStart) return '';
  const d = mins(i.actualStart.getTime() - i.plannedStart.getTime());
  return d === 0 ? 'started on time' : d < 0 ? `started ${formatMin(-d)} early` : `started ${formatMin(d)} ${d <= 5 ? 'after' : 'late'}`;
}

// Fix times or the outcome by hand in Action [D19].
export function correct(
  plan: DayPlan,
  itemId: string,
  fix: { actualStart?: Date; actualEnd?: Date; outcome?: 'done' | 'partly' | 'skipped' },
): DayPlan | string {
  const item = plan.items.find((i) => i.id === itemId);
  if (!item) return 'Task not found.';
  if (item.isHighlight && fix.outcome === 'partly') return 'Your Highlight is done or skipped, never partly.'; // D27, Q90
  const next = { ...item, ...fix };
  if (next.actualStart && next.actualEnd && next.actualEnd < next.actualStart) return 'End must be after start.';
  return update(plan, itemId, () => next);
}

// Qiyam is recorded, never planned: no outcome, never skipped, late or missed [D59, D60].
export function qiyamEntry(planDate: PlanDate, fields: { title: string; activityId?: string; minutes?: number }): QiyamEntry | string {
  if (!fields.title.trim()) return 'Pick an activity or type what you did.';
  if (fields.minutes !== undefined && (!Number.isInteger(fields.minutes) || fields.minutes <= 0)) return 'Minutes must be whole and above 0.';
  return { id: newId(), planDate, ...fields, title: fields.title.trim() };
}
