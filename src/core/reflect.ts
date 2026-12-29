import { closeRunning, missPending, prefilledEnd, qiyamEntry, running, settle } from './actions';
import { addDays, atLocal, dayCutoff, localDate, reflectDate, weekday, weekStart, type PlanDate, type Weekday } from './calendar';
import type { Library } from './library';
import { buildPlan, HIGHLIGHT_TIME_ERROR, highlightOf, highlightTimeError, newItem, plannedOf, setHighlight, templateCopyFor, type DayPlan, type HighlightPick, type PlanContext, type PlanItem, type Slot } from './plan';
import type { AroundPrayer, PrayerTimes } from './prayer';
import type { BadgeAward, HighlightRating, QiyamEntry, Reflection, Repository } from './repository';

// Story 46 order [D21]. Steps with nothing to show are passed over; 'skipped' always shows (F60 when empty).
// 'running' comes first when a started task never got a Done [D50, F66].
// 'how' (F27, Q90): the Highlight rating, when it was done, and focus with the note, in one step [D21, D27].
export type ReflectStep = 'running' | 'skipped' | 'move' | 'how' | 'qiyam' | 'tomorrow' | 'review' | 'celebrate' | 'done';
const INPUT_STEPS: ReflectStep[] = ['running', 'skipped', 'move', 'how', 'qiyam', 'tomorrow', 'review'];

export const SKIP_REASONS = ['tired', 'interrupted', 'overplanned', 'forgot', 'other'] as const; // [D20]
export type SkipReason = (typeof SKIP_REASONS)[number];

export type ReflectContext = {
  now: Date;
  timeZone: string;
  lib: Library;
  prayersOf: (date: PlanDate) => PrayerTimes;
  weeklyReviewDay: Weekday;
  firstDay: PlanDate | undefined; // no review for a week before it
};

// In-memory until finish; nothing is saved if I close Reflect halfway.
export type ReflectDraft = {
  date: PlanDate; // the plan date being reflected on
  step: ReflectStep;
  plan: DayPlan;
  earlier: DayPlan[]; // earlier dates with a task still running: closed in the same step, saved on finish
  ends: Record<string, Date>; // "Still running": end per unclosed task, prefilled with start + planned length
  moveIds: string[];
  mergeIds: string[]; // moves where "Merge into <Weekday> HH:MM" was chosen; applied when tomorrow is built [D20]
  focus?: 1 | 2 | 3 | 4 | 5;
  highlightRating?: HighlightRating; // asked only when the Highlight is done [D27]
  note: string;
  qiyam: QiyamEntry[];
  qiyamNothing: boolean;
  tomorrow?: DayPlan; // built when the tomorrow step opens, so its Highlight can be one of its tasks
  tomorrowFor?: string; // the moves it was built with: Back and Next keep it (and its Highlight) unless they changed
  heldHighlight?: string; // a named Highlight not saved yet: no slot, or its overlap warning is still open
  celebrations: BadgeAward[];
  catchUp?: PlanDate; // Q97 A: a missed night caught up today (this date): moves land here; no tomorrow, no review
};

const fajrOf = (ctx: ReflectContext) => (d: PlanDate) => ctx.prayersOf(d).fajr;
const planCtx = (ctx: ReflectContext, date: PlanDate): PlanContext => ({ date, lib: ctx.lib, prayers: ctx.prayersOf(date), timeZone: ctx.timeZone });
// Where moves land: the next day, or today for a catch-up (F90).
export const moveDate = (d: ReflectDraft) => d.catchUp ?? addDays(d.date, 1);
const tomorrowOf = moveDate;

// D21, Q89 (F25): the Highlight is inferred, never asked. Never started, it is missed and explained here like any task.
export const toExplain = (d: ReflectDraft) => d.plan.items.filter((i) => i.outcome === 'skipped' || i.outcome === 'missed');
// Started means done (Still running closes it first), so only a done Highlight is rated [D27, F27].
export const highlightDone = (d: ReflectDraft) => highlightOf(d.plan)?.outcome === 'done';
export const movable = (d: ReflectDraft) => d.plan.items.filter((i) => ['skipped', 'missed', 'partly'].includes(i.outcome));

const applies = (d: ReflectDraft, ctx: ReflectContext, s: ReflectStep) =>
  d.catchUp && (s === 'tomorrow' || s === 'review') ? false // F90: that day has passed
  : s === 'running' ? runningOf(d).length > 0
  : s === 'move' ? movable(d).length > 0
  : s === 'review' ? weekday(d.date) === ctx.weeklyReviewDay && reviewCounts(d.date, ctx.firstDay)
  : true;

export const steps = (d: ReflectDraft, ctx: ReflectContext) => INPUT_STEPS.filter((s) => applies(d, ctx, s));

// The day moves land on, with them added; no Highlight yet: never an error.
const withMoves = (d: ReflectDraft, ctx: ReflectContext, repo: Repository) =>
  buildPlan(repo.plan(tomorrowOf(d)), planCtx(ctx, tomorrowOf(d)), d.plan.items.filter((i) => d.moveIds.includes(i.id)), undefined, d.mergeIds) as DayPlan;

function enter(d: ReflectDraft, ctx: ReflectContext, step: ReflectStep, repo: Repository): ReflectDraft {
  const moves = JSON.stringify([d.moveIds, d.mergeIds]);
  if (step !== 'tomorrow' || (d.tomorrow && d.tomorrowFor === moves)) return { ...d, step };
  return { ...d, step, tomorrow: withMoves(d, ctx, repo), tomorrowFor: moves };
}

// Q97 A (D54, F88, F89): once a night's own Reflect closed at the next Fajr, it can be caught up until the end of
// the second day after it (Sun 27 until Tue 29 23:59).
export const catchUpUntil = (date: PlanDate) => addDays(date, 2);
export const catchUpOpen = (date: PlanDate, now: Date, timeZone: string, fajr: (d: PlanDate) => Date) =>
  reflectDate(now, timeZone, fajr) > date && now < dayCutoff(catchUpUntil(date), timeZone);

// A Reflect before Fajr counts for the day before [D54]. Untapped tasks are missed now, so I can explain and move them [D51].
// `missed`: catch up that night instead (Q97 A), not a rest day, while its window is open.
export function startReflect(repo: Repository, ctx: ReflectContext, missed?: PlanDate): ReflectDraft | string {
  if (missed && (!catchUpOpen(missed, ctx.now, ctx.timeZone, fajrOf(ctx)) || repo.restDays().includes(missed))) return 'This night can no longer be caught up.';
  const date = missed ?? reflectDate(ctx.now, ctx.timeZone, fajrOf(ctx));
  const saved = repo.plan(date);
  if (!saved) return 'There is no plan to reflect on.';
  // A second Reflect would move tasks and build tomorrow twice.
  if (repo.reflections(date, date).length) return 'Reflect is already done for this day.';
  const plan = missPending(settle(saved, ctx.now, ctx.timeZone));
  const earlier = runningBefore(repo, date);
  const ends = Object.fromEntries([...earlier, plan].flatMap(running).map((i) => [i.id, prefilledEnd(i)]));
  const d: ReflectDraft = { date, step: 'skipped', plan, earlier, ends, moveIds: [], mergeIds: [], note: '', qiyam: [], qiyamNothing: false, celebrations: [], ...(missed && { catchUp: localDate(ctx.now, ctx.timeZone) }) };
  return enter(d, ctx, steps(d, ctx)[0], repo);
}

export const isLast = (d: ReflectDraft, ctx: ReflectContext) => steps(d, ctx).at(-1) === d.step;
export const isFirst = (d: ReflectDraft, ctx: ReflectContext) => steps(d, ctx)[0] === d.step;

function stepError(d: ReflectDraft): string | null {
  if (d.step === 'running' && runningOf(d).some((i) => d.ends[i.id] < i.actualStart!)) return 'An end must be after its start.';
  if (d.step === 'skipped' && toExplain(d).some((i) => !i.skipReason)) return 'Give each skipped or missed task a reason.';
  if (d.step === 'how' && highlightDone(d) && !d.highlightRating) return 'How did your Highlight go?';
  if (d.step === 'tomorrow' && d.heldHighlight) return HIGHLIGHT_TIME_ERROR;
  if (d.step === 'how' && !d.focus) return 'Rate your focus from 1 to 5.';
  if (d.step === 'qiyam' && !d.qiyam.length && !d.qiyamNothing) return 'Add what you did, or tap "nothing happened".';
  return null;
}

export function next(d: ReflectDraft, ctx: ReflectContext, repo: Repository): ReflectDraft | string {
  const error = stepError(d);
  if (error) return error;
  const all = steps(d, ctx);
  const after = all[all.indexOf(d.step) + 1];
  // "Looks right" closes every unclosed task with its end [F66].
  const closed = d.step === 'running' ? { ...d, plan: closeRunning(d.plan, d.ends), earlier: d.earlier.map((p) => closeRunning(p, d.ends)) } : d;
  return after ? enter(closed, ctx, after, repo) : 'This is the last step: finish Reflect.';
}

// Q92 (every Reflect frame): Back returns to the previous step that applies, with the draft kept as it is.
export function prev(d: ReflectDraft, ctx: ReflectContext, repo: Repository): ReflectDraft | string {
  const all = steps(d, ctx);
  const before = all[all.indexOf(d.step) - 1];
  return before ? enter(d, ctx, before, repo) : 'This is the first step.';
}

// Plans before `date` with a task started and never closed: in Reflect, and on app open if Reflect hasn't run [D50].
export const runningBefore = (repo: Repository, date: PlanDate) => repo.plans('0000-01-01', addDays(date, -1)).filter((p) => running(p).length);
// "Still running" rows from any date up to the one reflected, oldest first.
export const runningOf = (d: ReflectDraft) => [...d.earlier, d.plan].flatMap(running).sort((a, b) => +a.actualStart! - +b.actualStart!);

// "Still running": tap a time to change when it ended.
export const setEnd = (d: ReflectDraft, itemId: string, end: Date): ReflectDraft => ({ ...d, ends: { ...d.ends, [itemId]: end } });

const updateItem = (d: ReflectDraft, id: string, fields: object): ReflectDraft => ({
  ...d,
  plan: { ...d.plan, items: d.plan.items.map((i) => (i.id === id ? { ...i, ...fields } : i)) },
});

// Step 1 [D20, D51]
export const setReason = (d: ReflectDraft, itemId: string, reason: SkipReason, note?: string) =>
  updateItem(d, itemId, { skipReason: reason, skipNote: reason === 'other' ? note : undefined });

// Step 2: moving is always my choice [D20]. `merge`: "Merge into <Weekday> HH:MM" was picked (F85).
export const toggleMove = (d: ReflectDraft, itemId: string, merge = false): ReflectDraft =>
  d.moveIds.includes(itemId)
    ? { ...d, moveIds: d.moveIds.filter((id) => id !== itemId), mergeIds: d.mergeIds.filter((id) => id !== itemId) }
    : { ...d, moveIds: [...d.moveIds, itemId], mergeIds: merge ? [...d.mergeIds, itemId] : d.mergeIds };
// F85 RF-2b: turning Move on asks first when tomorrow's template already has this activity. Once another task of
// that activity took the copy with Merge, the next one is not asked and moves as a second session [D20].
export function moveCopy(d: ReflectDraft, ctx: ReflectContext, repo: Repository, itemId: string) {
  const activityId = d.plan.items.find((i) => i.id === itemId)?.activityId;
  const taken = d.plan.items.some((i) => i.id !== itemId && d.mergeIds.includes(i.id) && i.activityId === activityId);
  return taken ? undefined : templateCopyFor(repo.plan(tomorrowOf(d)), activityId, planCtx(ctx, tomorrowOf(d)));
}

// Step 3, F27 (Q91, Q95): how the done Highlight went, 1 Fell short, 2 As planned, 3 Beyond it; then focus.
export const setHighlightRating = (d: ReflectDraft, highlightRating: HighlightRating): ReflectDraft => ({ ...d, highlightRating });
export const setFocus = (d: ReflectDraft, focus: 1 | 2 | 3 | 4 | 5): ReflectDraft => ({ ...d, focus });
// Q92: the note goes into the draft on every change, so Back and Next keep it; trimmed when saved.
export const setNote = (d: ReflectDraft, note: string): ReflectDraft => ({ ...d, note });

// Step 5: Qiyam of the date being reflected on, recorded, never planned [D59]
export function addQiyam(d: ReflectDraft, fields: { title: string; activityId?: string; minutes?: number }): ReflectDraft | string {
  const entry = qiyamEntry(d.date, fields);
  return typeof entry === 'string' ? entry : { ...d, qiyam: [...d.qiyam, entry], qiyamNothing: false };
}
export const removeQiyam = (d: ReflectDraft, id: string): ReflectDraft => ({ ...d, qiyam: d.qiyam.filter((q) => q.id !== id) });
export const qiyamNothing = (d: ReflectDraft): ReflectDraft => ({ ...d, qiyam: [], qiyamNothing: true });

// Step 6: tomorrow's Highlight and its slot [D24]
export function pickTomorrowHighlight(d: ReflectDraft, ctx: ReflectContext, pick: HighlightPick): ReflectDraft | string {
  const tomorrow = setHighlight(d.tomorrow!, planCtx(ctx, tomorrowOf(d)), pick);
  return typeof tomorrow === 'string' ? tomorrow : { ...d, tomorrow, heldHighlight: undefined };
}

// D24, D79 (F30, F79): each pick applies to `base`, tomorrow as the step opened it. A name with no slot, or whose
// slot overlaps, saves nothing and holds Next and Finish; an empty name skips.
export type TomorrowPick = { title: string; activityId?: string; timing?: AroundPrayer; slot?: Slot };
export function changeTomorrowHighlight(d: ReflectDraft, ctx: ReflectContext, base: DayPlan, pick: TomorrowPick): ReflectDraft | string {
  const { slot, ...rest } = pick;
  const held = { ...d, tomorrow: base, heldHighlight: pick.title.trim() || undefined };
  const item = plannedOf(base, pick.activityId) ?? newItem(base.date, ctx.timeZone, { title: pick.title });
  const candidate = slot && { ...item, plannedStart: slot.start, plannedEnd: slot.end };
  return !slot || !held.heldHighlight || highlightTimeError(base, pick.title, candidate) ? held : pickTomorrowHighlight(held, ctx, { ...rest, ...slot });
}

// Step 7 covers the most recent Saturday-to-Friday week, or this week when run on Friday [D22, D35].
export const reviewWeekStart = (reviewDay: PlanDate): PlanDate =>
  weekday(reviewDay) === 'fri' ? weekStart(reviewDay) : addDays(weekStart(reviewDay), -7);

// A review day is offered only if the week it covers ends on or after day 1 of using the app.
export const reviewCounts = (reviewDay: PlanDate, firstDay: PlanDate | undefined): boolean =>
  !!firstDay && addDays(reviewWeekStart(reviewDay), 6) >= firstDay;
// Day 1 is the date of the first plan; undefined before first run.
export const firstDay = (repo: Repository): PlanDate | undefined => repo.plans('0000-01-01', '9999-12-31')[0]?.date;

// F14, F76: the Today bar follows the date Reflect would close [D54]. Between midnight and Fajr with the
// day before not reflected it is that day's late bar, open until Fajr; after Reflect time it is ready;
// before, tonight's. Gone once that date is reflected (and so after Fajr, when the date moves on).
type ReflectTimes = { reflectTime: string; reflectOverride?: { date: PlanDate; time: string } };
// A Reflect time changed from its notification applies only to its own date [D10].
export const reflectTimeOf = (date: PlanDate, t: ReflectTimes) => (t.reflectOverride?.date === date ? t.reflectOverride.time : t.reflectTime);

export function reflectBar(now: Date, timeZone: string, fajrOf: (d: PlanDate) => Date, reflected: (d: PlanDate) => boolean, times: ReflectTimes) {
  const date = reflectDate(now, timeZone, fajrOf);
  if (reflected(date)) return undefined;
  const today = localDate(now, timeZone);
  if (date !== today) return { date, state: 'late' as const, until: fajrOf(today) };
  return { date, state: now >= atLocal(date, reflectTimeOf(date, times), timeZone) ? ('ready' as const) : ('tonight' as const) };
}

// F34 Reflect history [D22]: page `w` reaches back to the Saturday w - 1 weeks before this week's. Pages keep
// loading by themselves while the list is shorter than the screen plus 300 px and day 1 isn't in yet.
export const historyFrom = (today: PlanDate, w: number) => addDays(weekStart(today), -7 * (w - 1));
export const historyNeedsPage = (today: PlanDate, w: number, first: PlanDate | undefined, contentH: number, screenH: number) =>
  !!first && historyFrom(today, w) > first && contentH < screenH + 300;

// Q98 (D22, F88, F91): every day from `from` to `to` that has a plan, a Reflect or a rest day, newest first.
// Today waits for tonight; a past day without a Reflect offers Catch up while its window is open.
export type HistoryDay = { date: PlanDate; reflection?: Reflection; rest: boolean; highlight?: PlanItem; tonight: boolean; catchUp: boolean };
export function historyDays(
  from: PlanDate,
  to: PlanDate,
  data: { plans: DayPlan[]; reflections: Reflection[]; rest: PlanDate[] },
  at: { now: Date; timeZone: string; fajrOf: (d: PlanDate) => Date },
): HistoryDay[] {
  const today = localDate(at.now, at.timeZone);
  const within = (d: PlanDate) => d >= from && d <= to;
  const dates = [...new Set([...data.plans.map((p) => p.date), ...data.reflections.map((r) => r.planDate), ...data.rest].filter(within))].sort().reverse();
  return dates.map((date) => {
    const plan = data.plans.find((p) => p.date === date);
    const reflection = data.reflections.find((r) => r.planDate === date);
    const rest = data.rest.includes(date);
    const missed = !reflection && !rest && !!plan;
    return { date, reflection, rest, highlight: plan && highlightOf(plan), tonight: missed && date === today, catchUp: missed && catchUpOpen(date, at.now, at.timeZone, at.fajrOf) };
  });
}

// A review day in the last week that passed without its review: offered on app open, with its own reminder [D35].
export function dueReview(today: PlanDate, reviewDay: Weekday, reviewed: PlanDate[]): PlanDate | undefined {
  const last = [1, 2, 3, 4, 5, 6, 7].map((n) => addDays(today, -n)).find((d) => weekday(d) === reviewDay)!;
  return reviewed.includes(last) ? undefined : last;
}

export type FinishPorts = {
  newBadges(): BadgeAward[]; // recomputes streaks and badges, returns the ones to celebrate
  refresh(): void; // notification refresh
};

// Finishing writes the Reflection, the day, Qiyam and tomorrow's built plan, then streaks, badges and alerts [D25].
export function finishReflect(d: ReflectDraft, ctx: ReflectContext, repo: Repository, ports: FinishPorts): ReflectDraft | string {
  if (!isLast(d, ctx)) return 'Finish the remaining steps first.';
  const error = stepError(d);
  if (error) return error;
  // A catch-up saves today only when something moved there (F90).
  const tomorrow = d.catchUp ? (d.moveIds.length ? withMoves(d, ctx, repo) : undefined) : d.tomorrow!;
  // After midnight the untapped tasks are already missed; before it, missPending did it at start [D51].
  const settled = ctx.now >= dayCutoff(d.date, ctx.timeZone) ? settle(d.plan, ctx.now, ctx.timeZone) : d.plan;
  // The "other" note goes into the draft on every change, so it is trimmed here, as the How note is [D20].
  const plan = { ...settled, items: settled.items.map((i) => (i.skipNote === undefined ? i : { ...i, skipNote: i.skipNote.trim() })) };
  d.earlier.forEach((p) => repo.savePlan(p));
  repo.savePlan(plan);
  repo.saveQiyam(d.date, d.qiyam);
  repo.saveReflection({ planDate: d.date, focus: d.focus!, ...(highlightDone(d) && { highlightRating: d.highlightRating }), note: d.note.trim(), qiyamNothing: d.qiyamNothing, completedAt: ctx.now, ...(d.catchUp && { caughtUpAt: ctx.now }) });
  if (tomorrow) repo.savePlan(tomorrow);
  if (d.step === 'review') repo.saveReview(d.date);
  const celebrations = d.catchUp ? [] : ports.newBadges(); // Q97 A: no badges for a caught-up night
  ports.refresh();
  return { ...d, plan, celebrations, step: celebrations.length ? 'celebrate' : 'done' };
}

// Step 8 -> 9: one tap continues; mark them celebrated [D32].
export function celebrated(d: ReflectDraft, repo: Repository, now: Date): ReflectDraft {
  for (const b of d.celebrations) repo.saveBadge({ ...b, celebratedAt: now });
  return { ...d, step: 'done' };
}
