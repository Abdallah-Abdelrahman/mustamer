import { canStartAt, weekday, type PlanDate } from './calendar';
import { blockEntries, entryDuration, newId, QIYAM_ERROR, type Library } from './library';
import { resolveTiming, type Prayer, type PrayerTimes } from './prayer';

export type Outcome = 'pending' | 'done' | 'partly' | 'skipped' | 'missed';

export type PlanItem = {
  id: string;
  planDate: PlanDate;
  entryId?: string; // template entry it came from
  activityId?: string;
  title: string;
  plannedStart?: Date;
  plannedEnd?: Date;
  tz: string;
  isHighlight: boolean;
  unscheduled: boolean;
  editedByHand: boolean;
  movedFromItemId?: string;
  moveCount: number;
  snoozeCount: number; // max 3 [D55]
  snoozedAt?: Date; // last Snooze tap; the snoozed alert fires 10 min later
  actualStart?: Date;
  actualEnd?: Date;
  outcome: Outcome;
  skipReason?: string;
  skipNote?: string;
  before?: boolean; // planned before I started tracking, or added after its start: not counted [D56]
  stillAt?: Date; // "Still going" on the end nudge [D50]
  timing?: { prayer: Prayer; offsetMin: number }; // a one-off "around a prayer": follows the prayer time [D12]
};

// Projected plans follow the template; a plan is built when Reflect finishes or its day starts [D25].
export type DayPlan = {
  date: PlanDate;
  status: 'projected' | 'built';
  items: PlanItem[];
  droppedEntryIds: string[]; // template items deleted by hand from this plan only
};

export type PlanContext = { date: PlanDate; lib: Library; prayers: PrayerTimes; timeZone: string };

export type Slot = { start: Date; end: Date };
// Tomorrow's Highlight: a task already in the plan, or free text / a library activity with a time slot.
export type HighlightPick = ({ itemId: string } | { title: string; activityId?: string }) & Slot;

const MIN = 60_000;

const newItem = (date: PlanDate, tz: string, fields: Partial<PlanItem> & Pick<PlanItem, 'title'>): PlanItem => ({
  id: newId(),
  planDate: date,
  tz,
  isHighlight: false,
  unscheduled: false,
  editedByHand: false,
  moveCount: 0,
  snoozeCount: 0,
  outcome: 'pending',
  ...fields,
});

const untouched = (i: PlanItem) => i.outcome === 'pending' && !i.actualStart;

const startsInDay = (ctx: PlanContext, start: Date) =>
  canStartAt(ctx.date, start, ctx.timeZone, () => ctx.prayers.fajr);

// A one-off around a prayer keeps its length and moves with the prayer, like a template entry [D12].
function around(ctx: PlanContext, timing: { prayer: Prayer; offsetMin: number }, i: PlanItem) {
  const start = resolveTiming(ctx.date, timing, ctx.timeZone, ctx.prayers);
  return { plannedStart: start, plannedEnd: new Date(start.getTime() + (i.plannedEnd!.getTime() - i.plannedStart!.getTime())) };
}

// (Re)apply the weekday template. Template items I haven't touched follow the template;
// hand edits, the Highlight, moved and one-off tasks and anything started are kept [D25].
export function syncTemplate(existing: DayPlan | undefined, ctx: PlanContext): DayPlan {
  const plan = existing ?? { date: ctx.date, status: 'projected', items: [], droppedEntryIds: [] };
  const deleted = new Set(ctx.lib.activities.filter((a) => a.deletedAt).map((a) => a.id));
  const kept = plan.items.filter(
    (i) =>
      !(i.activityId && deleted.has(i.activityId) && untouched(i)) && // deleted activities leave future plans [D62]
      (!i.entryId || i.editedByHand || i.isHighlight || !untouched(i)),
  ).map((i) => (i.timing && untouched(i) ? { ...i, ...around(ctx, i.timing, i) } : i));
  const keptIds = new Set(kept.map((i) => i.id));
  // The Prayers block expands into one item per prayer [D72]. A prayer already kept from a v1.0 prayer entry
  // (started or edited before the block existed) isn't added twice.
  const block = blockEntries(ctx.lib, weekday(ctx.date)).filter((e) => !kept.some((i) => i.entryId && i.activityId === e.activityId));
  const fromTemplate = [...ctx.lib.entries.filter((e) => e.weekday === weekday(ctx.date)), ...block]
    .filter((e) => !plan.droppedEntryIds.includes(e.id))
    .flatMap((e) => {
      const id = `${ctx.date}:${e.id}`;
      if (keptIds.has(id)) return [];
      const start = resolveTiming(ctx.date, e.timing, ctx.timeZone, ctx.prayers);
      // shortcut: an entry that drifted into the Qiyam slot (Fajr moves with the season) is left out silently,
      // upgrade to a visible notice if Abdallah misses it.
      if (!startsInDay(ctx, start)) return [];
      const old = plan.items.find((i) => i.id === id);
      return [
        {
          ...(old ?? newItem(ctx.date, ctx.timeZone, { title: '' })),
          id,
          entryId: e.id,
          activityId: e.activityId,
          title: ctx.lib.activities.find((a) => a.id === e.activityId)!.name,
          plannedStart: start,
          plannedEnd: new Date(start.getTime() + entryDuration(ctx.lib, e) * MIN),
        },
      ];
    });
  return { ...plan, items: [...kept, ...fromTemplate] };
}

// Moved tasks land unscheduled until I give them a time [D20].
export const addMoved = (plan: DayPlan, sources: PlanItem[]): DayPlan => ({
  ...plan,
  items: [
    ...plan.items,
    ...sources.map((s) =>
      newItem(plan.date, s.tz, {
        activityId: s.activityId,
        title: s.title,
        unscheduled: true,
        movedFromItemId: s.id,
        moveCount: s.moveCount + 1,
      }),
    ),
  ],
});

// One Highlight per plan, pinned with its time slot [D24]. Replaces any earlier pick.
export function setHighlight(plan: DayPlan, ctx: PlanContext, pick: HighlightPick): DayPlan | string {
  if (!startsInDay(ctx, pick.start)) return QIYAM_ERROR;
  const slot = { plannedStart: pick.start, plannedEnd: pick.end };
  const items = plan.items.map((i) => (i.isHighlight ? { ...i, isHighlight: false } : i));
  if ('itemId' in pick)
    return { ...plan, items: items.map((i) => (i.id === pick.itemId ? { ...i, ...slot, isHighlight: true, unscheduled: false } : i)) };
  if (!pick.title.trim()) return 'Title is required.';
  const item = newItem(plan.date, ctx.timeZone, { title: pick.title.trim(), activityId: pick.activityId, isHighlight: true, ...slot });
  return { ...plan, items: [...items, item] };
}

// Finishing Reflect builds tomorrow; a day start builds today with nothing added [D25].
export function buildPlan(
  existing: DayPlan | undefined,
  ctx: PlanContext,
  moved: PlanItem[] = [],
  highlight?: HighlightPick,
): DayPlan | string {
  const plan = addMoved({ ...syncTemplate(existing, ctx), status: 'built' }, moved);
  return highlight ? setHighlight(plan, ctx, highlight) : plan;
}

// Empty means the gold "Pick today's Highlight" slot shows (Reflect was skipped) [D56].
export const highlightOf = (plan: DayPlan) => plan.items.find((i) => i.isHighlight);

// Every pair of scheduled items that overlap is flagged, not just ones with the Highlight.
export function overlaps(plan: DayPlan): Set<string> {
  const timed = plan.items.filter((i) => i.plannedStart && i.plannedEnd && !i.unscheduled);
  const flagged = new Set<string>();
  for (const a of timed)
    for (const b of timed)
      if (a !== b && a.plannedStart! < b.plannedEnd! && b.plannedStart! < a.plannedEnd!) flagged.add(a.id);
  return flagged;
}

// One-off changes to today's or tomorrow's plan; the template is not touched [D25, D58].
// A task added after its start has passed is not counted, like day one's earlier tasks [D56].
export function addTask(
  plan: DayPlan,
  ctx: PlanContext,
  task: { title: string; activityId?: string; timing?: PlanItem['timing'] } & Slot,
  now: Date,
): DayPlan | string {
  if (!task.title.trim()) return 'Title is required.';
  if (!startsInDay(ctx, task.start)) return QIYAM_ERROR;
  const item = newItem(plan.date, ctx.timeZone, {
    title: task.title.trim(),
    activityId: task.activityId,
    plannedStart: task.start,
    plannedEnd: task.end,
    editedByHand: true,
    timing: task.timing,
    before: task.start < now || undefined,
  });
  return { ...plan, items: [...plan.items, item] };
}

export function editTask(
  plan: DayPlan,
  ctx: PlanContext,
  id: string,
  patch: { title?: string; slot?: Slot; timing?: PlanItem['timing'] },
): DayPlan | string {
  if (patch.title !== undefined && !patch.title.trim()) return 'Title is required.';
  if (patch.slot && !startsInDay(ctx, patch.slot.start)) return QIYAM_ERROR;
  const changes: Partial<PlanItem> = { editedByHand: true };
  if (patch.title) changes.title = patch.title.trim();
  if (patch.slot) Object.assign(changes, { plannedStart: patch.slot.start, plannedEnd: patch.slot.end, unscheduled: false, timing: patch.timing });
  return { ...plan, items: plan.items.map((i) => (i.id === id ? { ...i, ...changes } : i)) };
}

export function removeTask(plan: DayPlan, id: string): DayPlan {
  const item = plan.items.find((i) => i.id === id);
  return {
    ...plan,
    items: plan.items.filter((i) => i.id !== id),
    droppedEntryIds: item?.entryId ? [...plan.droppedEntryIds, item.entryId] : plan.droppedEntryIds,
  };
}
