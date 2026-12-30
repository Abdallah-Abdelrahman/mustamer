import { addDays, atLocal, canStartAt, dayCutoff, localTime, weekday, type PlanDate } from './calendar';
import { blockEntries, entryDuration, newId, QIYAM_ERROR, startAt, toTemplate, type Library } from './library';
import { type AroundPrayer, type PrayerTimes } from './prayer';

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
  timing?: AroundPrayer; // a one-off "around a prayer": follows the prayer time [D12]
};

// Projected plans follow the template; a plan is built when Reflect finishes or its day starts [D25].
export type DayPlan = {
  date: PlanDate;
  status: 'projected' | 'built';
  items: PlanItem[];
  droppedEntryIds: string[]; // template items deleted by hand from this plan only
};

// `final`: that date's Reflect is saved (or its next Fajr passed), so nothing new is added to it [D21].
export type PlanContext = { date: PlanDate; lib: Library; prayers: PrayerTimes; timeZone: string; final?: boolean };
export const CLOSED_ERROR = "This day is closed. New tasks go on tomorrow's plan.";

export type Slot = { start: Date; end: Date };
// Tomorrow's Highlight: a task already in the plan, or free text / a library activity with a time slot.
// `timing`: around a prayer, so the slot follows that day's prayer times (D12, F79).
export type HighlightPick = ({ itemId: string } | { title: string; activityId?: string }) & Slot & { timing?: AroundPrayer };

const MIN = 60_000;

export const newItem = (date: PlanDate, tz: string, fields: Partial<PlanItem> & Pick<PlanItem, 'title'>): PlanItem => ({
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
function around(ctx: PlanContext, timing: AroundPrayer, i: PlanItem) {
  const length = (i.plannedEnd!.getTime() - i.plannedStart!.getTime()) / MIN;
  const start = startAt(ctx.lib, ctx, timing, length);
  return { plannedStart: start, plannedEnd: new Date(start.getTime() + length * MIN) };
}

// D24 (F7): the Highlight is one item. On sync, an untouched template copy of its activity is dropped and the
// Highlight takes that entry, keeping its own time; this also heals plans that already have the duplicate. Hand
// edits, one-offs, moved tasks, started or done copies and a second entry of that activity are kept [D25].
function highlightTakesEntry(plan: DayPlan): DayPlan {
  const h = highlightOf(plan);
  if (!h?.activityId) return plan;
  const same = plan.items.filter((i) => i !== h && i.activityId === h.activityId && i.entryId && !i.editedByHand && untouched(i));
  const entryId = h.entryId ?? same[0]?.entryId;
  const copies = same.filter((i) => i.entryId === entryId);
  if (!copies.length) return plan;
  return { ...plan, items: plan.items.filter((i) => !copies.includes(i)).map((i) => (i === h ? { ...i, entryId } : i)) };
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
      // The block's own prayers sit at the adhan; everything else around a prayer keeps clear of it [D12].
      const prayer = ctx.lib.activities.find((a) => a.id === e.activityId)?.prayer;
      const start = prayer ? ctx.prayers[prayer] : startAt(ctx.lib, ctx, e.timing, entryDuration(ctx.lib, e));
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
  return highlightTakesEntry({ ...plan, items: [...kept, ...fromTemplate] });
}

// D20 (F85, F86): the next day's template copy of an activity (a prayer never): hand-edited or started still counts.
// A copy that already carries a merged move is taken, so a second move of that activity is a second session.
const copyOf = (items: PlanItem[], activityId?: string) =>
  activityId ? items.find((i) => i.entryId && i.activityId === activityId && !i.unscheduled && !i.movedFromItemId && !isPrayerItem(i)) : undefined;
// Moving a task whose activity is already in that day's plan from the template asks first: its entry and time, or
// nothing. `next` is that day's saved plan, if any; `ctx` is that day's.
export function templateCopyFor(next: DayPlan | undefined, activityId: string | undefined, ctx: PlanContext): { entryId: string; start: Date } | undefined {
  const copy = copyOf(syncTemplate(next, ctx).items, activityId);
  return copy && { entryId: copy.entryId!, start: copy.plannedStart! };
}

// Moved tasks land unscheduled until I give them a time [D20]. D20 (F85, F86): a source in `mergeIds` ("Merge into
// <Weekday> HH:MM") instead links the template copy to it: one item, the template's time and entry, moved Nx.
export function addMoved(plan: DayPlan, sources: PlanItem[], mergeIds: string[] = []): DayPlan {
  let items = plan.items;
  for (const s of sources) {
    const link = { movedFromItemId: s.id, moveCount: s.moveCount + 1 };
    const copy = mergeIds.includes(s.id) ? copyOf(items, s.activityId) : undefined;
    items = copy
      ? items.map((i) => (i === copy ? { ...i, ...link } : i))
      : [...items, newItem(plan.date, s.tz, { activityId: s.activityId, title: s.title, unscheduled: true, ...link })];
  }
  return { ...plan, items };
}

// D20 (F86 SH-1h): a task's "Move to tomorrow". The next day's saved plan is synced once, the same plan
// templateCopyFor asked about, so a Merge always finds the copy it named.
export const moveInto = (next: DayPlan | undefined, ctx: PlanContext, item: PlanItem, merge: boolean): DayPlan =>
  addMoved(syncTemplate(next, ctx), [item], merge ? [item.id] : []);

// One Highlight per plan, pinned with its time slot [D24]. Replaces any earlier pick.
// A library pick that is already planned that day makes that item the Highlight, moved to the slot [D24].
export const plannedOf = (plan: DayPlan, activityId?: string) =>
  activityId ? plan.items.find((i) => i.activityId === activityId && i.outcome === 'pending') : undefined;
export function setHighlight(plan: DayPlan, ctx: PlanContext, pick: HighlightPick): DayPlan | string {
  if (!startsInDay(ctx, pick.start)) return QIYAM_ERROR;
  const slot = { plannedStart: pick.start, plannedEnd: pick.end, timing: pick.timing };
  const items = plan.items.map((i) => (i.isHighlight ? { ...i, isHighlight: false } : i));
  const planned = 'activityId' in pick ? plannedOf(plan, pick.activityId) : undefined;
  if ('itemId' in pick || planned) {
    const id = 'itemId' in pick ? pick.itemId : planned!.id;
    return { ...plan, items: items.map((i) => (i.id === id ? { ...i, ...slot, isHighlight: true, unscheduled: false } : i)) };
  }
  if (ctx.final) return CLOSED_ERROR;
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
  mergeIds: string[] = [], // moved items whose "Merge" was chosen when they were moved [D20]
): DayPlan | string {
  const plan = addMoved({ ...syncTemplate(existing, ctx), status: 'built' }, moved, mergeIds);
  return highlight ? setHighlight(plan, ctx, highlight) : plan;
}

// Empty means the gold "Pick today's Highlight" slot shows (Reflect was skipped) [D56].
export const highlightOf = (plan: DayPlan) => plan.items.find((i) => i.isHighlight);

// D24 (F30, F21): a named Highlight's prefilled start: the first start from 09:00, or from the next minute when
// that is later, where the candidate overlaps nothing. Each clash pushes the start to the end of the item it hit.
// None when no free slot of its length ends by midnight.
export function highlightStart(plan: DayPlan, candidate: PlanItem, now: Date, timeZone: string): Date | undefined {
  const length = +candidate.plannedEnd! - +candidate.plannedStart!;
  const nine = atLocal(plan.date, '09:00', timeZone);
  const soon = new Date(Math.ceil(+now / MIN) * MIN);
  let start = soon > nine ? soon : nine;
  for (let c; (c = resolveClash(plan, { ...candidate, plannedStart: start, plannedEnd: new Date(+start + length) })); ) start = c.with.plannedEnd!;
  return +start + length <= +dayCutoff(plan.date, timeZone) ? start : undefined;
}

// D24, D79 (F30, F21): a named Highlight is saved only with a slot that overlaps nothing; an empty name passes.
export const HIGHLIGHT_TIME_ERROR = 'Pick a time for your Highlight';
export const highlightTimeError = (plan: DayPlan, title: string, candidate?: PlanItem): string | null =>
  title.trim() && (!candidate || resolveClash(plan, candidate)) ? HIGHLIGHT_TIME_ERROR : null;

// Every pair of scheduled items that overlap is flagged, not just ones with the Highlight.
export function overlaps(plan: DayPlan): Set<string> {
  const timed = plan.items.filter((i) => i.plannedStart && i.plannedEnd && !i.unscheduled);
  const flagged = new Set<string>();
  for (const a of timed)
    for (const b of timed)
      if (a !== b && a.plannedStart! < b.plannedEnd! && b.plannedStart! < a.plannedEnd!) flagged.add(a.id);
  return flagged;
}

// D79 (F72, F73): the first item the candidate's picked time overlaps, a prayer first. Against a task, Slide
// moves the later-starting one to the earlier one's end, then anything that hits, in order, lengths kept,
// hopping prayers and items that never move (started, done or skipped). No slide past midnight or when the
// clash is with one of those. Prayers never move. `slide` lists the moved items, the first mover first.
export type Clash = { with: PlanItem; prayer: boolean; slide?: PlanItem[] };
const isPrayerItem = (i: PlanItem) => !!i.activityId?.startsWith('prayer-');
const stays = (i: PlanItem) => isPrayerItem(i) || i.outcome !== 'pending' || !!i.actualStart;

export function resolveClash(plan: DayPlan, candidate: PlanItem): Clash | undefined {
  const hit = (a: PlanItem, b: PlanItem) => a.plannedStart! < b.plannedEnd! && b.plannedStart! < a.plannedEnd!;
  const others = plan.items.filter((i) => i.id !== candidate.id && i.plannedStart && i.plannedEnd && !i.unscheduled);
  const hits = others.filter((i) => hit(candidate, i)).sort((a, b) => +a.plannedStart! - +b.plannedStart!);
  const first = hits.find(isPrayerItem) ?? hits[0];
  if (!first) return undefined;
  const noSlide = { with: first, prayer: isPrayerItem(first) };
  if (stays(first)) return noSlide;
  // The candidate keeps its time on a tie: it is the one just picked.
  const [anchor, mover] = first.plannedStart! < candidate.plannedStart! ? [first, candidate] : [candidate, first];
  if (stays(mover)) return noSlide;
  const placed = [anchor];
  const slide: PlanItem[] = [];
  const midnight = atLocal(addDays(plan.date, 1), '00:00', candidate.tz);
  for (let m: PlanItem | undefined = mover; m; ) {
    const length = +m.plannedEnd! - +m.plannedStart!;
    let start = Math.max(...placed.filter((p) => hit(p, m!)).map((p) => +p.plannedEnd!));
    for (let block; (block = [...others, ...placed].find((o) => o.id !== m!.id && (stays(o) || placed.includes(o)) && +o.plannedStart! < start + length && start < +o.plannedEnd!)); )
      start = +block.plannedEnd!;
    const moved = { ...m, plannedStart: new Date(start), plannedEnd: new Date(start + length) };
    if (moved.plannedEnd > midnight) return noSlide;
    placed.push(moved);
    slide.push(moved);
    const done = new Set(placed.map((p) => p.id));
    m = [candidate, ...others].filter((o) => !done.has(o.id) && !stays(o) && placed.some((p) => hit(p, o))).sort((a, b) => +a.plannedStart! - +b.plannedStart!)[0];
  }
  return { ...noSlide, slide };
}

// Slid items keep their new time: a hand edit, no longer following a prayer [D79].
export const applySlide = (plan: DayPlan, slide: PlanItem[]): DayPlan => ({
  ...plan,
  items: plan.items.map((i) => {
    const s = slide.find((x) => x.id === i.id);
    return s ? { ...i, plannedStart: s.plannedStart, plannedEnd: s.plannedEnd, editedByHand: true, timing: undefined } : i;
  }),
});

// D80 (Q107, F92): what a swap can lift or land on. Prayers, started or done items, "before you started" ones,
// unscheduled ones and anything on a closed day stay put; the Highlight and around-a-prayer tasks can swap.
export const swappable = (i: PlanItem, ctx: PlanContext) => !ctx.final && !isPrayerItem(i) && untouched(i) && !i.before && !i.unscheduled && !!i.plannedStart && !!i.plannedEnd;
export const SWAP_LOCKED = "That task can't be swapped.";
// The first of `ids` whose time now overlaps something, with the usual choice for it [D79, F94].
export type SwapClash = { item: PlanItem; clash: Clash };
export function swapClash(plan: DayPlan, ids: string[]): SwapClash | undefined {
  for (const id of ids) {
    const item = plan.items.find((i) => i.id === id)!;
    const clash = resolveClash(plan, item);
    if (clash) return { item, clash };
  }
  return undefined;
}

// D80 (Q106, Q108, F93): two tasks exchange start times, each keeping its own length. Both become plain times for
// that day: no longer around a prayer, and hand-edited so a template sync leaves them. The template is untouched.
export function swapItems(plan: DayPlan, aId: string, bId: string, ctx: PlanContext): { plan: DayPlan; clash?: SwapClash } | string {
  const [a, b] = [aId, bId].map((id) => plan.items.find((i) => i.id === id));
  if (!a || !b || a === b || !swappable(a, ctx) || !swappable(b, ctx)) return SWAP_LOCKED;
  const to = (i: PlanItem, start: Date): PlanItem => ({ ...i, plannedStart: start, plannedEnd: new Date(+start + +i.plannedEnd! - +i.plannedStart!), timing: undefined, editedByHand: true });
  const swapped: Record<string, PlanItem> = { [a.id]: to(a, b.plannedStart!), [b.id]: to(b, a.plannedStart!) };
  const next = { ...plan, items: plan.items.map((i) => swapped[i.id] ?? i) };
  return { plan: next, clash: swapClash(next, [aId, bId]) };
}

// Undo (F93): every item the swap changed (the two, and any it slid) goes back exactly; anything else since stays.
export function undoSwap(current: DayPlan, before: DayPlan, after: DayPlan): DayPlan {
  const was = new Map(before.items.map((i) => [i.id, i]));
  const changed = new Set(after.items.filter((i) => was.get(i.id) !== i).map((i) => i.id));
  return { ...current, items: current.items.map((i) => (changed.has(i.id) && was.has(i.id) ? was.get(i.id)! : i)) };
}

// One-off changes to today's or tomorrow's plan; the template is not touched [D25, D58].
// A task added after its start has passed is not counted, like day one's earlier tasks [D56].
export function addTask(
  plan: DayPlan,
  ctx: PlanContext,
  task: { title: string; activityId?: string; timing?: PlanItem['timing'] } & Slot,
  now: Date,
): DayPlan | string {
  if (ctx.final) return CLOSED_ERROR;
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

// D24 (F7, F77): "Only this <Weekday>". A one-off of the Highlight's activity adds no second item.
export function addOneOff(plan: DayPlan, ctx: PlanContext, task: Parameters<typeof addTask>[2], now: Date): DayPlan | string {
  const h = highlightOf(plan);
  return h && task.activityId && h.activityId === task.activityId ? plan : addTask(plan, ctx, task, now);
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

// F77 (D11): saving a new task, or a change to a task's time or length, asks "only this day or every week".
// Prayers and the Highlight never ask, and never go into a template.
export const asksEveryWeek = (item: PlanItem | undefined, slot: Slot) =>
  !item || (!isPrayerItem(item) && !item.isHighlight && (+slot.start !== +item.plannedStart! || +slot.end !== +item.plannedEnd!));

// "Every <Weekday>": the saved task also goes into that weekday's template, so future plans get it. The item is
// linked to its entry, so saving "Every" again updates that entry; a new entry is dropped from this date only,
// where the item already stands for it [D11, D25].
export function everyWeek(plan: DayPlan, ctx: PlanContext, itemId: string, soundId: string): { plan: DayPlan; lib: Library } | string {
  const i = plan.items.find((x) => x.id === itemId)!;
  const timing = i.timing ?? localTime(i.plannedStart!, ctx.timeZone);
  const r = toTemplate(ctx.lib, ctx, { entryId: i.entryId, activityId: i.activityId, title: i.title, timing, lengthMin: (+i.plannedEnd! - +i.plannedStart!) / MIN }, soundId);
  if (typeof r === 'string') return r;
  const items = plan.items.map((x) => (x.id === itemId ? { ...x, entryId: r.entryId, activityId: r.activityId } : x));
  const droppedEntryIds = r.entryId === i.entryId ? plan.droppedEntryIds : [...plan.droppedEntryIds, r.entryId];
  return { lib: r.lib, plan: { ...plan, items, droppedEntryIds } };
}

// D24 (F7, F77): "Every <Weekday>" for a new task. When it is the Highlight's activity, the Highlight takes the new
// entry and no second item is added. An existing item saved "Every" goes through everyWeek and is kept [D25].
export function addEveryWeek(plan: DayPlan, ctx: PlanContext, task: Parameters<typeof addTask>[2], now: Date, soundId: string): { plan: DayPlan; lib: Library } | string {
  const added = addTask(plan, ctx, task, now);
  if (typeof added === 'string') return added;
  const id = added.items.at(-1)!.id;
  const r = everyWeek(added, ctx, id, soundId);
  if (typeof r === 'string') return r;
  const h = highlightOf(plan);
  const linked = r.plan.items.find((x) => x.id === id)!;
  if (!h || h.activityId !== linked.activityId) return r;
  return { lib: r.lib, plan: { ...r.plan, items: r.plan.items.filter((x) => x.id !== id).map((x) => (x.id === h.id ? { ...x, entryId: x.entryId ?? linked.entryId } : x)) } };
}
