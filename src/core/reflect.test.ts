import { addDays, atLocal, isFinal } from './calendar';
import { seedLibrary } from './library';
import type { DayPlan, PlanItem } from './plan';
import { changeTomorrowHighlight, finishReflect, historyNeedsPage, next, reflectBar, runningOf, setEnd, qiyamNothing, moveCopy, prev, setFocus, setNote, catchUpOpen, historyDays, steps, setHighlightRating, toExplain, setReason, startReflect, toggleMove, type ReflectContext, type ReflectDraft } from './reflect';
import { createRepository, memoryRows } from './repository';

const tz = 'Africa/Cairo';
const fri = '2026-12-18';
const sat = '2026-12-19';
const at = (d: string, hhmm: string) => atLocal(d, hhmm, tz);
const t = (d: string) => ({ fajr: at(d, '05:00'), sunrise: at(d, '06:30'), dhuhr: at(d, '11:50'), asr: at(d, '14:40'), maghrib: at(d, '17:00'), isha: at(d, '18:20') });

const item = (id: string, hhmm: string, isHighlight = false): PlanItem => ({
  id,
  planDate: fri,
  title: id,
  plannedStart: at(fri, hhmm),
  plannedEnd: at(fri, hhmm),
  tz,
  isHighlight,
  unscheduled: false,
  editedByHand: false,
  moveCount: 0,
  snoozeCount: 0,
  outcome: 'pending',
});

const ok = <T,>(r: T | string): T => {
  if (typeof r === 'string') throw new Error(r);
  return r;
};

test('a Reflect after midnight counts for the day before and sets up the next day', () => {
  const repo = createRepository(memoryRows());
  const write = { ...item('write', '10:00', true), outcome: 'done' as const, actualStart: at(fri, '10:04'), actualEnd: at(fri, '11:00') };
  const plan: DayPlan = { date: fri, status: 'built', droppedEntryIds: [], items: [item('read', '09:00'), write] };
  repo.savePlan(plan);
  const ctx: ReflectContext = { now: at(sat, '00:30'), timeZone: tz, lib: seedLibrary(), prayersOf: t, weeklyReviewDay: 'fri', firstDay: fri };
  const counted = { badges: 0, refresh: 0 };

  let d: ReflectDraft = ok(startReflect(repo, ctx));
  expect(d.date).toBe(fri);
  expect(d.step).toBe('skipped'); // 'read' was never tapped: missed
  expect(next(d, ctx, repo)).toMatch(/reason/);
  d = ok(next(setReason(d, 'read', 'tired'), ctx, repo));
  d = ok(next(toggleMove(d, 'read'), ctx, repo));
  expect(d.step).toBe('how'); // the done Highlight is rated with the focus on one step [Q90]
  expect(next(setFocus(d, 4), ctx, repo)).toBe('How did your Highlight go?');
  d = ok(next(setFocus(setHighlightRating(d, 3), 4), ctx, repo));
  d = ok(next(qiyamNothing(d), ctx, repo));
  expect(d.step).toBe('tomorrow');
  // D24, D79: a name with no slot, or whose slot overlaps, holds Next; an empty name skips; a free slot saves it.
  const base = d.tomorrow!;
  const ship = (from?: string, to?: string) => ok(changeTomorrowHighlight(d, ctx, base, { title: 'Ship T8', slot: from && to ? { start: at(sat, from), end: at(sat, to) } : undefined }));
  expect(next(ship(), ctx, repo)).toBe('Pick a time for your Highlight');
  expect(next(ship('05:00', '06:00'), ctx, repo)).toBe('Pick a time for your Highlight'); // overlaps Fajr
  expect(typeof next(ok(changeTomorrowHighlight(d, ctx, base, { title: ' ' })), ctx, repo)).toBe('object');
  d = ship('09:00', '10:00');
  d = ok(next(d, ctx, repo));
  expect(d.step).toBe('review'); // the reflected date is Friday, the review day
  d = ok(
    finishReflect(d, ctx, repo, {
      newBadges: () => (counted.badges++, []),
      refresh: () => void counted.refresh++,
    }),
  );

  expect(d.step).toBe('done');
  expect(repo.reflections(fri, sat).map((r) => [r.planDate, r.highlightRating, r.focus])).toEqual([[fri, 3, 4]]);
  expect(repo.plan(fri)!.items.map((i) => [i.id, i.outcome, i.skipReason])).toEqual([
    ['read', 'missed', 'tired'],
    ['write', 'done', undefined],
  ]);
  const tomorrow = repo.plan(sat)!;
  expect(tomorrow.status).toBe('built');
  expect(tomorrow.items.filter((i) => i.activityId?.startsWith('prayer-')).map((i) => i.title)).toEqual(['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha']);
  expect(tomorrow.items.filter((i) => !i.activityId?.startsWith('prayer-')).map((i) => [i.title, i.unscheduled, i.isHighlight])).toEqual([
    ['read', true, false],
    ['Ship T8', false, true],
  ]);
  expect(repo.reviews()).toEqual([fri]);
  expect(counted).toEqual({ badges: 1, refresh: 1 });
});

test('Reflect lists started tasks that never got a Done, ends prefilled with start + length [D50, F66]', () => {
  const repo = createRepository(memoryRows());
  const gym = { ...item('gym', '16:00'), plannedEnd: at(fri, '16:30'), actualStart: at(fri, '16:10') };
  repo.savePlan({ date: fri, status: 'built', droppedEntryIds: [], items: [gym] });
  const ctx: ReflectContext = { now: at(fri, '21:30'), timeZone: tz, lib: seedLibrary(), prayersOf: t, weeklyReviewDay: 'thu', firstDay: fri };
  let d: ReflectDraft = ok(startReflect(repo, ctx));
  expect([d.step, d.ends.gym]).toEqual(['running', at(fri, '16:40')]);
  d = ok(next(setEnd(d, 'gym', at(fri, '16:55')), ctx, repo));
  expect(d.step).toBe('skipped'); // always shown, empty here [F60]
  expect(d.plan.items.map((i) => [i.outcome, i.actualEnd])).toEqual([['done', at(fri, '16:55')]]);
});

test('a task started yesterday with no Done shows in today\'s Still running and closes with the prefilled end [D50]', () => {
  const repo = createRepository(memoryRows());
  const thu = '2026-12-17';
  const gym = { ...item('gym', '16:00'), planDate: thu, plannedStart: at(thu, '16:00'), plannedEnd: at(thu, '16:30'), actualStart: at(thu, '16:10') };
  repo.savePlan({ date: thu, status: 'built', droppedEntryIds: [], items: [gym] });
  repo.savePlan({ date: fri, status: 'built', droppedEntryIds: [], items: [] });
  const ctx: ReflectContext = { now: at(fri, '21:30'), timeZone: tz, lib: seedLibrary(), prayersOf: t, weeklyReviewDay: 'thu', firstDay: thu };
  let d: ReflectDraft = ok(startReflect(repo, ctx));
  expect([d.step, runningOf(d).map((i) => i.id), d.ends.gym]).toEqual(['running', ['gym'], at(thu, '16:40')]);
  d = ok(next(d, ctx, repo));
  expect(d.earlier[0].items.map((i) => [i.outcome, i.actualEnd])).toEqual([['done', at(thu, '16:40')]]);
});

test('Reflect history fills itself down to day 1 across the Saturday week start, no touch needed [D22, F34]', () => {
  // Two nights: Sat 12 Dec is on this week's page, day 1 (Fri 11 Dec) on last week's. A short list asks for
  // the next page by itself; once last week is in, day 1 is reached and loading stops.
  const today = '2026-12-12';
  const first = '2026-12-11';
  expect(historyNeedsPage(today, 1, first, 400, 800)).toBe(true);
  expect(historyNeedsPage(today, 2, first, 500, 800)).toBe(false);
  expect(historyNeedsPage('2026-12-19', 1, first, 2000, 800)).toBe(false); // already taller than the screen
});

test("at 02:59 on Monday the bar is Sunday's, open until Fajr, and Start reflects Sunday; at Fajr + 1 min it is gone [D54, F76]", () => {
  const sun = '2026-12-13';
  const mon = '2026-12-14';
  const repo = createRepository(memoryRows());
  repo.savePlan({ date: sun, status: 'built', droppedEntryIds: [], items: [] });
  const fajrOf = (d: string) => t(d).fajr;
  const bar = (now: Date) => reflectBar(now, tz, fajrOf, (d) => repo.reflections(d, d).length > 0, { reflectTime: '21:30' });
  expect(bar(at(mon, '02:59'))).toEqual({ date: sun, state: 'late', until: at(mon, '05:00') });
  const ctx: ReflectContext = { now: at(mon, '02:59'), timeZone: tz, lib: seedLibrary(), prayersOf: t, weeklyReviewDay: 'fri', firstDay: sun };
  expect(ok(startReflect(repo, ctx)).date).toBe(sun);
  expect(bar(at(mon, '05:01'))).toEqual({ date: mon, state: 'tonight' }); // Sunday's bar is gone
  expect(isFinal(sun, false, at(mon, '05:01'), fajrOf)).toBe(true);
});

test('two tasks of one activity: only the first Merge is offered; the second moves as a second session [D20, F85]', () => {
  const repo = createRepository(memoryRows());
  const ps = { id: 'ps', name: 'Problem-solving', defaultDurationMin: 45, soundId: 's1', seeded: false };
  const lib = { activities: [...seedLibrary().activities, ps], entries: [{ id: 'e1', weekday: 'sat' as const, activityId: 'ps', timing: '12:15' }] };
  const a = { ...item('a', '09:00'), activityId: 'ps' };
  const b = { ...item('b', '10:00'), activityId: 'ps' };
  repo.savePlan({ date: fri, status: 'built', droppedEntryIds: [], items: [a, b] });
  const ctx: ReflectContext = { now: at(fri, '21:30'), timeZone: tz, lib, prayersOf: t, weeklyReviewDay: 'thu', firstDay: fri };

  let d: ReflectDraft = ok(startReflect(repo, ctx));
  d = ok(next(setReason(setReason(d, 'a', 'tired'), 'b', 'tired'), ctx, repo));
  expect(d.step).toBe('move');
  expect(moveCopy(d, ctx, repo, 'a')).toEqual({ entryId: 'e1', start: at(sat, '12:15') });
  d = toggleMove(d, 'a', true);
  expect(moveCopy(d, ctx, repo, 'b')).toBeUndefined();
  d = ok(next(toggleMove(d, 'b'), ctx, repo));
  d = ok(next(setFocus(d, 3), ctx, repo)); // how
  d = ok(next(qiyamNothing(d), ctx, repo));
  expect(d.step).toBe('tomorrow');
  expect(d.tomorrow!.items.filter((i) => i.activityId === 'ps').map((i) => [i.entryId, i.plannedStart, i.unscheduled, i.movedFromItemId])).toEqual([
    ['e1', at(sat, '12:15'), false, 'a'],
    [undefined, undefined, true, 'b'],
  ]);
});

test('a Highlight never started is missed, listed in What slipped with a reason, and the How step asks only the focus [Q89, D21, F25]', () => {
  const repo = createRepository(memoryRows());
  repo.savePlan({ date: fri, status: 'built', droppedEntryIds: [], items: [item('write', '10:00', true)] });
  const ctx: ReflectContext = { now: at(fri, '21:30'), timeZone: tz, lib: seedLibrary(), prayersOf: t, weeklyReviewDay: 'thu', firstDay: fri };
  let d: ReflectDraft = ok(startReflect(repo, ctx));
  expect([d.step, toExplain(d).map((i) => [i.id, i.outcome])]).toEqual(['skipped', [['write', 'missed']]]);
  expect(next(d, ctx, repo)).toMatch(/reason/);
  d = ok(next(setReason(d, 'write', 'tired'), ctx, repo));
  d = ok(next(d, ctx, repo)); // move: left where it is
  expect(d.step).toBe('how');
  d = ok(next(setFocus(d, 2), ctx, repo)); // no rating asked
  d = ok(next(qiyamNothing(d), ctx, repo));
  d = ok(finishReflect(d, ctx, repo, { newBadges: () => [], refresh: () => {} }));
  expect(repo.reflections(fri, fri).map((r) => [r.highlightRating, r.focus])).toEqual([[undefined, 2]]);
});

test('Back returns to the previous step with the draft kept, tomorrow\'s Highlight too; the first step has no Back [Q92]', () => {
  const repo = createRepository(memoryRows());
  repo.savePlan({ date: fri, status: 'built', droppedEntryIds: [], items: [item('read', '09:00')] });
  const ctx: ReflectContext = { now: at(fri, '21:30'), timeZone: tz, lib: seedLibrary(), prayersOf: t, weeklyReviewDay: 'thu', firstDay: fri };
  let d: ReflectDraft = ok(startReflect(repo, ctx));
  expect(prev(d, ctx, repo)).toBe('This is the first step.');
  d = ok(next(setReason(d, 'read', 'tired'), ctx, repo));
  d = ok(next(d, ctx, repo)); // move: left
  d = ok(next(setNote(setFocus(d, 4), 'calm'), ctx, repo));
  d = ok(next(qiyamNothing(d), ctx, repo));
  d = ok(changeTomorrowHighlight(d, ctx, d.tomorrow!, { title: 'Ship', slot: { start: at(sat, '09:00'), end: at(sat, '10:00') } }));
  d = ok(prev(d, ctx, repo));
  expect(d.step).toBe('qiyam');
  d = ok(prev(ok(prev(d, ctx, repo)), ctx, repo));
  expect([d.step, d.plan.items[0].skipReason]).toEqual(['move', 'tired']);
  d = ok(next(ok(next(d, ctx, repo)), ctx, repo));
  expect([d.step, d.focus, d.note]).toEqual(['qiyam', 4, 'calm']);
  d = ok(next(d, ctx, repo));
  expect(d.tomorrow!.items.filter((i) => i.isHighlight).map((i) => i.title)).toEqual(['Ship']); // not rebuilt
});

test('a note typed on the How step, before any focus, is kept through Back and Next and saved trimmed [Q92]', () => {
  const repo = createRepository(memoryRows());
  repo.savePlan({ date: fri, status: 'built', droppedEntryIds: [], items: [item('read', '09:00')] });
  const ctx: ReflectContext = { now: at(fri, '21:30'), timeZone: tz, lib: seedLibrary(), prayersOf: t, weeklyReviewDay: 'thu', firstDay: fri };
  let d: ReflectDraft = ok(next(setReason(ok(startReflect(repo, ctx)), 'read', 'tired'), ctx, repo));
  d = ok(next(d, ctx, repo)); // move: left
  d = setNote(d, 'Calm day ');
  d = ok(next(ok(prev(d, ctx, repo)), ctx, repo));
  expect([d.step, d.note]).toEqual(['how', 'Calm day ']);
  d = ok(next(qiyamNothing(ok(next(setFocus(d, 4), ctx, repo))), ctx, repo));
  d = ok(finishReflect(d, ctx, repo, { newBadges: () => [], refresh: () => {} }));
  expect(repo.reflections(fri, fri).map((r) => r.note)).toEqual(['Calm day']);
});

test('an "other" note in What slipped is kept through Back and Next and saved trimmed [D20, Q92]', () => {
  const repo = createRepository(memoryRows());
  repo.savePlan({ date: fri, status: 'built', droppedEntryIds: [], items: [item('read', '09:00')] });
  const ctx: ReflectContext = { now: at(fri, '21:30'), timeZone: tz, lib: seedLibrary(), prayersOf: t, weeklyReviewDay: 'thu', firstDay: fri };
  let d: ReflectDraft = setReason(ok(startReflect(repo, ctx)), 'read', 'other', ' Phone call ');
  d = ok(prev(ok(next(d, ctx, repo)), ctx, repo));
  expect([d.step, d.plan.items[0].skipNote]).toEqual(['skipped', ' Phone call ']);
  d = ok(next(ok(next(d, ctx, repo)), ctx, repo)); // move, then How
  expect(d.step).toBe('how');
  d = ok(next(qiyamNothing(ok(next(setFocus(d, 3), ctx, repo))), ctx, repo));
  ok(finishReflect(d, ctx, repo, { newBadges: () => [], refresh: () => {} }));
  expect(repo.plan(fri)!.items.map((i) => [i.skipReason, i.skipNote])).toEqual([['other', 'Phone call']]);
});

describe('catch up a missed night [Q97 A, Q98, D54]', () => {
  const sun = '2026-12-13';
  const mon = '2026-12-14';
  const tue = '2026-12-15';
  const fajr = (d: string) => t(d).fajr;

  test('open from the next Fajr until the end of the second day after', () => {
    expect(catchUpOpen(sun, at(mon, '04:59'), tz, fajr)).toBe(false); // still its own late Reflect
    expect(catchUpOpen(sun, at(mon, '05:00'), tz, fajr)).toBe(true);
    expect(catchUpOpen(sun, at(tue, '23:59'), tz, fajr)).toBe(true);
    expect(catchUpOpen(sun, at('2026-12-16', '00:00'), tz, fajr)).toBe(false);
  });

  test('steps: no tomorrow, no review; moves land on today; saved with caughtUpAt, no badges, alerts refreshed', () => {
    const repo = createRepository(memoryRows());
    const read = { ...item('read', '09:00'), planDate: sun, plannedStart: at(sun, '09:00'), plannedEnd: at(sun, '10:00') };
    repo.savePlan({ date: sun, status: 'built', droppedEntryIds: [], items: [read] });
    repo.savePlan({ date: tue, status: 'built', droppedEntryIds: [], items: [] });
    const ctx: ReflectContext = { now: at(tue, '20:00'), timeZone: tz, lib: seedLibrary(), prayersOf: t, weeklyReviewDay: 'sun', firstDay: sun };
    let d: ReflectDraft = ok(startReflect(repo, ctx, sun));
    expect([d.date, d.catchUp, steps(d, ctx)]).toEqual([sun, tue, ['skipped', 'move', 'how', 'qiyam']]); // Sunday is the review day: no review either
    d = ok(next(toggleMove(ok(next(setReason(d, 'read', 'tired'), ctx, repo)), 'read'), ctx, repo));
    d = ok(next(setFocus(d, 3), ctx, repo));
    const ports = { badges: 0, refresh: 0 };
    d = ok(finishReflect(qiyamNothing(d), ctx, repo, { newBadges: () => (ports.badges++, []), refresh: () => void ports.refresh++ }));
    expect(repo.reflections(sun, sun).map((r) => [r.focus, r.caughtUpAt])).toEqual([[3, at(tue, '20:00')]]);
    expect(repo.plan(tue)!.items.filter((i) => !i.activityId?.startsWith('prayer-')).map((i) => [i.title, i.unscheduled, i.movedFromItemId])).toEqual([['read', true, 'read']]);
    expect(repo.plan(addDays(sun, 1))).toBeUndefined(); // nothing built for the Monday after
    expect(ports).toEqual({ badges: 0, refresh: 1 });
    expect(startReflect(repo, ctx, sun)).toBe('Reflect is already done for this day.');
    expect(startReflect(repo, { ...ctx, now: at('2026-12-16', '00:01') }, tue)).toBe('This night can no longer be caught up.'); // Tue is still tonight's own
  });

  test('every day with a plan has a history row; a missed one offers Catch up while open', () => {
    const plan = (d: string): DayPlan => ({ date: d, status: 'built', droppedEntryIds: [], items: [] });
    const reflection = { planDate: '2026-12-12', focus: 4 as const, note: '', qiyamNothing: false, completedAt: at('2026-12-12', '21:00') };
    const rows = historyDays('2026-12-12', tue, { plans: ['2026-12-12', sun, mon, tue].map(plan), reflections: [reflection], rest: [] }, { now: at(tue, '09:00'), timeZone: tz, fajrOf: fajr });
    expect(rows.map((r) => [r.date, !!r.reflection, r.tonight, r.catchUp])).toEqual([
      [tue, false, true, false],
      [mon, false, false, true],
      [sun, false, false, true],
      ['2026-12-12', true, false, false], // Sat: its window closed Mon 23:59, but it was reflected
    ]);
    const later = historyDays(sun, tue, { plans: [plan(sun)], reflections: [], rest: [] }, { now: at('2026-12-16', '09:00'), timeZone: tz, fajrOf: fajr });
    expect(later.map((r) => [r.date, r.catchUp])).toEqual([[sun, false]]); // after the window: read-only
  });
});
