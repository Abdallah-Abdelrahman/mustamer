import type { QueuedAction } from './actionQueue';
import { dayCutoff, type PlanDate } from './calendar';
import { newId } from './library';
import type { DayPlan, PlanItem } from './plan';
import type { QiyamEntry } from './repository';

const MAX_SNOOZES = 3;
const MIN = 60_000;

// Start / Snooze / Skip / Done, from a notification button (via the queue) or the app [D19, D55].
// n = snoozes so far, taken from the notification id; the app passes nothing.
export type TaskEvent =
  | { kind: 'start' | 'done'; itemId: string; at: Date }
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

// Run on every app open: a started task is done at its planned end [D50]; an untapped one is missed at midnight [D51].
export function settle(plan: DayPlan, now: Date, timeZone: string): DayPlan {
  const midnight = now >= dayCutoff(plan.date, timeZone);
  return {
    ...plan,
    items: plan.items.map((i) => {
      if (!open(i)) return i;
      if (i.actualStart && i.plannedEnd && now >= i.plannedEnd) return { ...i, outcome: 'done', actualEnd: i.actualEnd ?? i.plannedEnd };
      if (!i.actualStart && midnight) return { ...i, outcome: 'missed' };
      return i;
    }),
  };
}

// Reflect finished before midnight: tasks still untapped become missed now [D51].
export const missPending = (plan: DayPlan): DayPlan => ({
  ...plan,
  items: plan.items.map((i) => (open(i) && !i.actualStart ? { ...i, outcome: 'missed' } : i)),
});

const mins = (ms: number) => Math.round(ms / MIN);

// "started 12 min late, ran 20 min over" [D19].
export function drift(i: PlanItem): string {
  const parts: string[] = [];
  if (i.actualStart && i.plannedStart) {
    const d = mins(i.actualStart.getTime() - i.plannedStart.getTime());
    parts.push(d === 0 ? 'started on time' : `started ${Math.abs(d)} min ${d > 0 ? 'late' : 'early'}`);
  }
  if (i.actualStart && i.actualEnd && i.plannedStart && i.plannedEnd) {
    const d = mins(i.actualEnd.getTime() - i.actualStart.getTime() - (i.plannedEnd.getTime() - i.plannedStart.getTime()));
    if (d !== 0) parts.push(`ran ${Math.abs(d)} min ${d > 0 ? 'over' : 'short'}`);
  }
  return parts.join(' · ');
}

// Fix times or the outcome by hand in Action [D19].
export function correct(
  plan: DayPlan,
  itemId: string,
  fix: { actualStart?: Date; actualEnd?: Date; outcome?: 'done' | 'partly' | 'skipped' },
): DayPlan | string {
  const item = plan.items.find((i) => i.id === itemId);
  if (!item) return 'Task not found.';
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
