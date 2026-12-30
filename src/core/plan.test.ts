import { atLocal, localTime } from './calendar';
import { seedLibrary, type Library } from './library';
import { addEveryWeek, addMoved, addOneOff, addTask, asksEveryWeek, buildPlan, editTask, everyWeek, highlightStart, newItem, overlaps, resolveClash, moveInto, setHighlight, swapItems, syncTemplate, templateCopyFor, undoSwap, type DayPlan, type PlanContext } from './plan';
import { startAt } from './library';

const tz = 'Africa/Cairo';
const date = '2026-12-12'; // Saturday
const t = (hhmm: string) => atLocal(date, hhmm, tz);
const prayers = { fajr: t('05:00'), sunrise: t('06:30'), dhuhr: t('11:50'), asr: t('14:40'), maghrib: t('17:00'), isha: t('18:20') };

describe('nothing is planned between 00:00 and Fajr', () => {
  test('a day is closed once its Reflect is saved: nothing new is added to it [D21, F75]', () => {
    const ctx: PlanContext = { date, lib: seedLibrary(), prayers, timeZone: tz };
    const plan = syncTemplate(undefined, ctx);
    const walk = { title: 'Walk', start: t('20:00'), end: t('20:30') };
    expect(typeof addTask(plan, ctx, walk, t('19:00'))).toBe('object');
    expect(addTask(plan, { ...ctx, final: true }, walk, t('19:00'))).toMatch(/closed/);
    expect(buildPlan(plan, { ...ctx, final: true }, [], walk)).toMatch(/closed/);
  });

  test('a template entry that drifted before Fajr is left out of the plan', () => {
    // 05:30 was after Fajr in summer; in this date's plan Fajr is 05:40.
    const read = { id: 'read', name: 'Read', defaultDurationMin: 20, soundId: 's1', seeded: false };
    const lib: Library = { activities: [...seedLibrary().activities, read], entries: [{ id: 'e1', weekday: 'sat', activityId: 'read', timing: '05:30' }] };
    const late = { ...prayers, fajr: t('05:40') };
    const items = (p: typeof prayers) => syncTemplate(undefined, { date, lib, prayers: p, timeZone: tz }).items;
    expect(items(late).filter((i) => i.entryId === 'e1')).toEqual([]);
    expect(items(prayers).filter((i) => i.entryId === 'e1')).toHaveLength(1);
    // The Prayers block starts at Fajr, never before it [D72].
    expect(items(late).filter((i) => i.activityId?.startsWith('prayer-')).map((i) => i.plannedStart!.getTime() >= late.fajr.getTime())).toEqual([true, true, true, true, true]);
  });

  test('one-off tasks and the Highlight cannot start in the Qiyam slot', () => {
    const ctx: PlanContext = { date, lib: seedLibrary(), prayers, timeZone: tz };
    const plan = syncTemplate(undefined, ctx);
    expect(addTask(plan, ctx, { title: 'Read', start: t('03:00'), end: t('03:30') }, t('01:00'))).toMatch(/Qiyam/);
    expect(buildPlan(plan, ctx, [], { title: 'Write', start: t('04:00'), end: t('05:00') })).toMatch(/Qiyam/);
    expect(typeof addTask(plan, ctx, { title: 'Read', start: t('23:30'), end: t('00:30') }, t('01:00'))).toBe('object');
  });

  test('a one-off 15 min after Maghrib ends follows Maghrib; added after its start, it is not counted [D12, D56]', () => {
    const ctx: PlanContext = { date, lib: seedLibrary(), prayers, timeZone: tz };
    const timing = { prayer: 'maghrib' as const, offsetMin: 15 };
    const plan = addTask(syncTemplate(undefined, ctx), ctx, { title: 'Walk', timing, start: t('17:15'), end: t('17:45') }, t('12:00'));
    if (typeof plan === 'string') throw new Error(plan);
    const walk = (p: typeof plan) => p.items.find((i) => i.title === 'Walk')!;
    expect(walk(plan).before).toBeUndefined();
    const moved = syncTemplate(plan, { ...ctx, prayers: { ...prayers, maghrib: t('17:10') } });
    // 17:10 + Maghrib's 15 min + 15 min: never on the prayer itself.
    expect([walk(moved).plannedStart, walk(moved).plannedEnd]).toEqual([t('17:40'), t('18:10')]);
    // Before: ends 15 min before the adhan, whatever its length (F71: 16:26 to 16:56 with Maghrib at 17:11).
    const before = { ...walk(plan), timing: { prayer: 'maghrib' as const, offsetMin: 15, before: true } };
    const ends = syncTemplate({ ...plan, items: [before] }, { ...ctx, prayers: { ...prayers, maghrib: t('17:11') } }).items[0];
    expect([ends.plannedStart, ends.plannedEnd]).toEqual([t('16:26'), t('16:56')]);
    const late = addTask(plan, ctx, { title: 'Late', start: t('09:00'), end: t('09:30') }, t('12:00'));
    expect(typeof late !== 'string' && late.items.find((i) => i.title === 'Late')!.before).toBe(true);
  });
});

// D79: overlaps are caught before Save; prayers are fixed (F72, F73).
describe('overlap check before Save', () => {
  const ctx: PlanContext = { date, lib: seedLibrary(), prayers, timeZone: tz }; // Dhuhr 11:50 to 12:05
  const task = (title: string, from: string, to: string, extra = {}) => newItem(date, tz, { title, plannedStart: t(from), plannedEnd: t(to), ...extra });
  const day = (...items: ReturnType<typeof task>[]): DayPlan => ({ ...syncTemplate(undefined, ctx), items: [...syncTemplate(undefined, ctx).items, ...items] });
  const times = (c?: { slide?: { title: string; plannedStart?: Date }[] }) => c?.slide?.map((i) => [i.title, i.plannedStart]);

  test('Slide pushes the later task past the new one, then anything it hits, lengths kept', () => {
    const c = resolveClash(day(task('Email batch', '13:00', '13:30'), task('Read', '13:30', '14:00')), task('Call mum', '12:45', '13:15'));
    expect(c?.with.title).toBe('Email batch');
    expect(times(c)).toEqual([['Email batch', t('13:15')], ['Read', t('13:45')]]);
  });

  test('a slid task that would hit a prayer moves to after the prayer ends', () => {
    expect(times(resolveClash(day(task('Email batch', '11:30', '12:00')), task('Call mum', '11:20', '11:45')))).toEqual([['Email batch', t('12:05')]]);
  });

  test('a started task never moves: no Slide', () => {
    const c = resolveClash(day(task('Email batch', '13:00', '13:30', { actualStart: t('13:00') })), task('Call mum', '12:45', '13:15'));
    expect([c?.with.title, c?.prayer, c?.slide]).toEqual(['Email batch', false, undefined]);
  });

  test('a prayer clash offers no Slide', () => {
    const c = resolveClash(day(), task('Walk', '11:40', '12:10'));
    expect([c?.with.title, c?.prayer, c?.slide]).toEqual(['Dhuhr', true, undefined]);
  });
});

// D24 (F30, F79): a named Highlight always has a time, fixed or around a prayer.
describe('tomorrow\'s Highlight', () => {
  const ctx: PlanContext = { date, lib: seedLibrary(), prayers, timeZone: tz };
  const ok = (r: DayPlan | string) => {
    if (typeof r === 'string') throw new Error(r);
    return r;
  };
  const highlight = (p: DayPlan) => p.items.find((i) => i.isHighlight)!;

  test('a named Highlight with no wheel touch is saved at the prefilled first free slot from 09:00', () => {
    const read = newItem(date, tz, { title: 'Read', plannedStart: t('09:00'), plannedEnd: t('09:30') });
    const plan: DayPlan = { ...syncTemplate(undefined, ctx), items: [...syncTemplate(undefined, ctx).items, read] };
    const named = newItem(date, tz, { title: 'Plan the week', plannedStart: t('09:00'), plannedEnd: t('10:00') });
    const start = highlightStart(plan, named, atLocal('2026-12-11', '21:30', tz), tz)!; // set in the evening Reflect
    const saved = highlight(ok(setHighlight(plan, ctx, { title: 'Plan the week', start, end: new Date(+start + 3600_000) })));
    expect([saved.title, saved.plannedStart, saved.plannedEnd]).toEqual(['Plan the week', t('09:30'), t('10:30')]);
  });

  test("today's prefill starts at the next minute when that is after 09:00", () => {
    const named = newItem(date, tz, { title: 'Call mum', plannedStart: t('09:00'), plannedEnd: t('09:30') });
    expect(highlightStart(syncTemplate(undefined, ctx), named, new Date(+t('09:40') + 20_000), tz)).toEqual(t('09:41'));
  });

  test('a full day gives no prefill: nothing free ends by midnight', () => {
    const busy = newItem(date, tz, { title: 'Trip', plannedStart: t('09:00'), plannedEnd: t('23:30') });
    const plan: DayPlan = { ...syncTemplate(undefined, ctx), items: [...syncTemplate(undefined, ctx).items, busy] };
    const named = newItem(date, tz, { title: 'Plan the week', plannedStart: t('09:00'), plannedEnd: t('10:00') });
    expect(highlightStart(plan, named, t('08:00'), tz)).toBeUndefined();
  });

  test('an around-prayer Highlight resolves from that day\'s prayer times and follows them', () => {
    const timing = { prayer: 'fajr' as const, offsetMin: 20 };
    const start = startAt(ctx.lib, ctx, timing, 120); // Fajr 05:00 + its 15 min + 20 = 05:35
    const plan = ok(setHighlight(syncTemplate(undefined, ctx), ctx, { title: 'Deep work', timing, start, end: new Date(+start + 120 * 60_000) }));
    expect([highlight(plan).plannedStart, highlight(plan).timing]).toEqual([t('05:35'), timing]);
    const moved = syncTemplate(plan, { ...ctx, prayers: { ...prayers, fajr: t('05:05') } });
    expect([highlight(moved).plannedStart, highlight(moved).plannedEnd]).toEqual([t('05:40'), t('07:40')]); // F79
  });
});

// D11 (F77): only this day, or every week.
describe('every week', () => {
  const ctx: PlanContext = { date, lib: seedLibrary(), prayers, timeZone: tz };
  const ok = <T,>(r: T | string): T => {
    if (typeof r === 'string') throw new Error(r);
    return r;
  };

  test('a new task, or a new time or length, asks; prayers, the Highlight and an unchanged slot never do', () => {
    const plan = syncTemplate(undefined, ctx);
    const fajr = plan.items.find((i) => i.activityId === 'prayer-fajr')!;
    const gym = newItem(date, tz, { title: 'Gym', plannedStart: t('18:00'), plannedEnd: t('18:45') });
    const slot = { start: t('18:00'), end: t('18:45') };
    expect(asksEveryWeek(undefined, slot)).toBe(true);
    expect(asksEveryWeek(gym, slot)).toBe(false);
    expect(asksEveryWeek(gym, { ...slot, end: t('19:00') })).toBe(true);
    expect(asksEveryWeek({ ...gym, isHighlight: true }, { ...slot, start: t('17:30') })).toBe(false);
    expect(asksEveryWeek(fajr, { start: t('05:10'), end: t('05:25') })).toBe(false);
  });

  test('Every Saturday saves a one-off to the library and the template; this date keeps its own item', () => {
    const plan = ok(addTask(syncTemplate(undefined, ctx), ctx, { title: 'Gym', start: t('18:00'), end: t('18:45') }, t('08:00')));
    const r = ok(everyWeek(plan, ctx, plan.items.at(-1)!.id, 's1'));
    const entry = r.lib.entries[0];
    expect([r.lib.activities.find((a) => a.id === entry.activityId)!.name, entry.weekday, entry.timing, entry.durationMin]).toEqual(['Gym', 'sat', '18:00', undefined]);
    const again = syncTemplate(r.plan, { ...ctx, lib: r.lib });
    expect(again.items.filter((i) => i.title === 'Gym')).toHaveLength(1);
    const nextSat = syncTemplate(undefined, { ...ctx, date: '2026-12-19', lib: r.lib });
    expect(nextSat.items.filter((i) => i.title === 'Gym')).toHaveLength(1);
  });

  test('Every again on the same task updates its entry, never adds a second one', () => {
    const plan = ok(addTask(syncTemplate(undefined, ctx), ctx, { title: 'Gym', start: t('18:00'), end: t('18:45') }, t('08:00')));
    const id = plan.items.at(-1)!.id;
    const first = ok(everyWeek(plan, ctx, id, 's1'));
    const c2 = { ...ctx, lib: first.lib };
    const moved = ok(editTask(first.plan, c2, id, { slot: { start: t('19:00'), end: t('20:00') } }));
    const second = ok(everyWeek(moved, c2, id, 's1'));
    expect(second.lib.entries.map((e) => [e.weekday, e.timing, e.durationMin])).toEqual([['sat', '19:00', 60]]);
    expect(syncTemplate(second.plan, { ...ctx, lib: second.lib }).items.filter((i) => i.title === 'Gym')).toHaveLength(1);
  });
});

// D24 (F7): the Highlight is one item, even once its activity is in the template.
describe('the Highlight is never a duplicate', () => {
  const c11y = { id: 'c11y', name: 'C11y', defaultDurationMin: 90, soundId: 's1', seeded: false };
  const withEntry: Library = { activities: [...seedLibrary().activities, c11y], entries: [{ id: 'e1', weekday: 'sat', activityId: 'c11y', timing: '06:00' }] };
  const noEntry: Library = { ...withEntry, entries: [] };
  const ok = (r: DayPlan | string) => {
    if (typeof r === 'string') throw new Error(r);
    return r;
  };
  const ctx = (lib: Library): PlanContext => ({ date, lib, prayers, timeZone: tz });
  // C11y set as the Highlight 06:00 to 07:30 before it was in the template.
  const picked = ok(setHighlight(syncTemplate(undefined, ctx(noEntry)), ctx(noEntry), { title: 'C11y', activityId: 'c11y', start: t('06:00'), end: t('07:30') }));
  const c11yItems = (p: DayPlan) => p.items.filter((i) => i.activityId === 'c11y');
  const hhmmOf = (d: Date) => localTime(d, tz);

  test('Highlight first, then the template entry: one item, linked, keeping its own time', () => {
    const synced = syncTemplate(picked, ctx(withEntry));
    expect(c11yItems(synced).map((i) => [i.isHighlight, i.entryId, i.plannedStart])).toEqual([[true, 'e1', t('06:00')]]);
    expect(c11yItems(syncTemplate(synced, ctx(withEntry)))).toHaveLength(1); // stays one on every sync
  });

  test('"Only this Saturday" and "Every Saturday" with the Highlight\'s activity add no second item', () => {
    const task = { title: 'C11y', activityId: 'c11y', start: t('18:00'), end: t('19:30') };
    expect(c11yItems(ok(addOneOff(picked, ctx(noEntry), task, t('05:00'))))).toHaveLength(1);
    expect(ok(addOneOff(picked, ctx(noEntry), { ...task, title: 'Read', activityId: undefined }, t('05:00'))).items).toHaveLength(picked.items.length + 1);
    const every = addEveryWeek(picked, ctx(noEntry), task, t('05:00'), 's1');
    if (typeof every === 'string') throw new Error(every);
    const linked = syncTemplate(every.plan, ctx(every.lib));
    expect(c11yItems(linked).map((i) => [i.isHighlight, i.entryId, i.plannedStart])).toEqual([[true, every.lib.entries[0].id, t('06:00')]]);
  });

  test('a hand-edited template copy and a moved task given a time survive the sync [D25]', () => {
    const edited = newItem(date, tz, { id: `${date}:e1`, entryId: 'e1', activityId: 'c11y', title: 'C11y', plannedStart: t('18:00'), plannedEnd: t('19:30'), editedByHand: true });
    const moved = addMoved(picked, [{ ...edited, id: 'yesterday', entryId: undefined, editedByHand: false }]);
    const timed = ok(editTask(moved, ctx(withEntry), moved.items.at(-1)!.id, { slot: { start: t('20:00'), end: t('21:00') } }));
    const synced = syncTemplate({ ...timed, items: [...timed.items, edited] }, ctx(withEntry));
    expect(c11yItems(synced).map((i) => [i.isHighlight, hhmmOf(i.plannedStart!)])).toEqual([
      [true, '06:00'],
      [false, '20:00'],
      [false, '18:00'],
    ]);
  });

  test('"Every Saturday" on an existing item of the Highlight\'s activity keeps it: a timed moved task, a started copy [D25]', () => {
    const every = (p: DayPlan, lib: Library, id: string) => {
      const r = everyWeek(ok(editTask(p, ctx(lib), id, { slot: { start: t('20:00'), end: t('21:00') } })), ctx(lib), id, 's1');
      if (typeof r === 'string') throw new Error(r);
      return r;
    };
    const moved = addMoved(picked, [newItem(date, tz, { id: 'yesterday', activityId: 'c11y', title: 'C11y' })]);
    const m = every(moved, noEntry, moved.items.at(-1)!.id);
    const kept = (p: DayPlan) => c11yItems(p).map((i) => [i.isHighlight, hhmmOf(i.plannedStart!)]);
    expect(kept(m.plan)).toEqual([
      [true, '06:00'],
      [false, '20:00'],
    ]);
    expect(kept(syncTemplate(m.plan, ctx(m.lib)))).toEqual(kept(m.plan));
    const started = newItem(date, tz, { id: `${date}:e1`, entryId: 'e1', activityId: 'c11y', title: 'C11y', plannedStart: t('18:00'), plannedEnd: t('19:30'), actualStart: t('18:01') });
    const s = every({ ...picked, items: [...picked.items, started] }, withEntry, started.id);
    expect(kept(syncTemplate(s.plan, ctx(s.lib)))).toEqual([
      [true, '06:00'],
      [false, '20:00'],
    ]);
  });

  test('a plan that already has the duplicate is healed; a started copy is kept', () => {
    const copy = newItem(date, tz, { id: `${date}:e1`, entryId: 'e1', activityId: 'c11y', title: 'C11y', plannedStart: t('06:00'), plannedEnd: t('07:30') });
    const dup: DayPlan = { ...picked, items: [...picked.items, copy] };
    expect(c11yItems(syncTemplate(dup, ctx(withEntry))).map((i) => i.isHighlight)).toEqual([true]);
    const started: DayPlan = { ...picked, items: [...picked.items, { ...copy, actualStart: t('06:02') }] };
    expect(c11yItems(syncTemplate(started, ctx(withEntry)))).toHaveLength(2);
  });

  test('the Highlight row never overlaps itself; a different activity at the same time still does', () => {
    const synced = syncTemplate(picked, ctx(withEntry));
    const h = synced.items.find((i) => i.isHighlight)!;
    expect(overlaps(synced).has(h.id)).toBe(false);
    const read = newItem(date, tz, { title: 'Read', plannedStart: t('06:30'), plannedEnd: t('07:00') });
    const both = overlaps({ ...synced, items: [...synced.items, read] });
    expect([both.has(h.id), both.has(read.id)]).toEqual([true, true]);
  });
});

// D20 (F85, F86): moving a task whose activity is already in the next day's plan from the template.
describe('move when the next day already has it', () => {
  const sun = '2026-12-13';
  const u = (hhmm: string) => atLocal(sun, hhmm, tz);
  const ps = { id: 'ps', name: 'Problem-solving', defaultDurationMin: 45, soundId: 's1', seeded: false };
  const lib: Library = { activities: [...seedLibrary().activities, ps], entries: [{ id: 'e1', weekday: 'sun', activityId: 'ps', timing: '12:15' }] };
  const next: PlanContext = { date: sun, lib, prayers: { fajr: u('05:00'), sunrise: u('06:30'), dhuhr: u('11:50'), asr: u('14:40'), maghrib: u('17:00'), isha: u('18:20') }, timeZone: tz };
  const src = newItem(date, tz, { id: 'src', activityId: 'ps', title: 'Problem-solving', moveCount: 1, outcome: 'missed' });
  const ok = (r: DayPlan | string) => {
    if (typeof r === 'string') throw new Error(r);
    return r;
  };
  const psItems = (p: DayPlan) => p.items.filter((i) => i.activityId === 'ps');

  test('Merge: one item, the template time and entry, moved 2x; a later sync adds no second copy', () => {
    expect(templateCopyFor(undefined, 'ps', next)).toEqual({ entryId: 'e1', start: u('12:15') });
    const merged = ok(buildPlan(undefined, next, [src], undefined, ['src']));
    const shape = (p: DayPlan) => psItems(p).map((i) => [i.entryId, i.plannedStart, i.unscheduled, i.movedFromItemId, i.moveCount]);
    expect(shape(merged)).toEqual([['e1', u('12:15'), false, 'src', 2]]);
    expect(shape(syncTemplate(merged, next))).toEqual(shape(merged));
  });

  test('Add a second session: two items, the moved one unscheduled', () => {
    expect(psItems(ok(buildPlan(undefined, next, [src]))).map((i) => [i.entryId, i.unscheduled])).toEqual([
      ['e1', false],
      [undefined, true],
    ]);
  });

  test('no template copy: no question, and the move lands unscheduled as before', () => {
    const read = { ...src, id: 'r', activityId: 'act-read', title: 'Read' };
    expect(templateCopyFor(undefined, 'act-read', next)).toBeUndefined();
    expect(templateCopyFor(undefined, undefined, next)).toBeUndefined();
    expect(ok(buildPlan(undefined, next, [read], undefined, ['r'])).items.filter((i) => i.movedFromItemId === 'r').map((i) => i.unscheduled)).toEqual([true]);
  });

  test('Merge from the task sheet into a saved but unsynced next-day plan still finds the template copy', () => {
    const stale: DayPlan = { date: sun, status: 'projected', items: [], droppedEntryIds: [] }; // saved before the entry existed
    expect(templateCopyFor(stale, 'ps', next)).toEqual({ entryId: 'e1', start: u('12:15') });
    expect(psItems(moveInto(stale, next, src, true)).map((i) => [i.entryId, i.plannedStart, i.unscheduled, i.movedFromItemId, i.moveCount])).toEqual([['e1', u('12:15'), false, 'src', 2]]);
  });

  test('two moves of the same activity, both Merge: one merged copy, one second session, both links kept', () => {
    const src2 = { ...src, id: 'src2', moveCount: 0 };
    const both = ok(buildPlan(undefined, next, [src, src2], undefined, ['src', 'src2']));
    expect(psItems(both).map((i) => [i.entryId, i.unscheduled, i.movedFromItemId, i.moveCount])).toEqual([
      ['e1', false, 'src', 2],
      [undefined, true, 'src2', 1],
    ]);
    expect(templateCopyFor(both, 'ps', next)).toBeUndefined(); // a later move is not asked again
  });

  test('a hand-edited or started template copy still counts as already planned', () => {
    const copy = syncTemplate(undefined, next).items.find((i) => i.entryId === 'e1')!;
    const withCopy = (fields: object): DayPlan => ({ ...syncTemplate(undefined, next), items: [...syncTemplate(undefined, next).items.filter((i) => i !== copy), { ...copy, ...fields }] });
    expect(templateCopyFor(withCopy({ editedByHand: true, plannedStart: u('15:00'), plannedEnd: u('15:45') }), 'ps', next)).toEqual({ entryId: 'e1', start: u('15:00') });
    expect(templateCopyFor(withCopy({ actualStart: u('12:20') }), 'ps', next)).toEqual({ entryId: 'e1', start: u('12:15') });
  });
});

// D80 (Q106-Q109): swap two of today's tasks by drag (F92, F93, F94).
describe('swap two tasks', () => {
  const read = { id: 'read', name: 'Read', defaultDurationMin: 45, soundId: 's1', seeded: false };
  const gym = { id: 'gym', name: 'Gym', defaultDurationMin: 60, soundId: 's1', seeded: false };
  const lib: Library = { activities: [...seedLibrary().activities, read, gym], entries: [{ id: 'e-read', weekday: 'sat', activityId: 'read', timing: '06:00' }, { id: 'e-gym', weekday: 'sat', activityId: 'gym', timing: '13:00' }] };
  const ctx: PlanContext = { date, lib, prayers, timeZone: tz }; // Dhuhr 11:50 to 12:05
  const base = syncTemplate(undefined, ctx);
  const id = (p: DayPlan, activityId: string) => p.items.find((i) => i.activityId === activityId)!.id;
  const span = (p: DayPlan, activityId: string) => {
    const i = p.items.find((x) => x.activityId === activityId)!;
    return [localTime(i.plannedStart!, tz), localTime(i.plannedEnd!, tz)];
  };
  const ok = <T,>(r: T | string): T => {
    if (typeof r === 'string') throw new Error(r);
    return r;
  };
  const swap = (p: DayPlan, a: string, b: string, c = ctx) => swapItems(p, id(p, a), id(p, b), c);

  test('starts swap, lengths kept; plain times that a template sync leaves; around a prayer cleared', () => {
    const r = ok(swap(base, 'read', 'gym'));
    expect([span(r.plan, 'read'), span(r.plan, 'gym'), r.clash]).toEqual([['13:00', '13:45'], ['06:00', '07:00'], undefined]);
    expect(r.plan.items.filter((i) => i.activityId === 'read' || i.activityId === 'gym').every((i) => i.editedByHand && !i.timing)).toBe(true);
    const synced = syncTemplate(r.plan, ctx);
    expect([span(synced, 'read'), span(synced, 'gym')]).toEqual([['13:00', '13:45'], ['06:00', '07:00']]);
    const walk = newItem(date, tz, { title: 'Walk', activityId: 'walk', plannedStart: t('17:15'), plannedEnd: t('17:45'), timing: { prayer: 'maghrib', offsetMin: 0 } });
    const w = ok(swap({ ...base, items: [...base.items, walk] }, 'walk', 'read')).plan.items.find((i) => i.title === 'Walk')!;
    expect([localTime(w.plannedStart!, tz), w.timing]).toEqual(['06:00', undefined]);
  });

  test('prayers, started or done, "before you started", unscheduled and closed-day items are refused', () => {
    const with_ = (activityId: string, f: object) => ({ ...base, items: base.items.map((i) => (i.activityId === activityId ? { ...i, ...f } : i)) });
    expect(swap(base, 'read', 'prayer-dhuhr')).toBe("That task can't be swapped.");
    expect(swap(with_('read', { actualStart: t('06:01') }), 'read', 'gym')).toBe("That task can't be swapped.");
    expect(swap(with_('gym', { outcome: 'done' }), 'read', 'gym')).toBe("That task can't be swapped.");
    expect(swap(with_('read', { before: true }), 'read', 'gym')).toBe("That task can't be swapped.");
    expect(swap(with_('gym', { unscheduled: true }), 'read', 'gym')).toBe("That task can't be swapped.");
    expect(swap(base, 'read', 'gym', { ...ctx, final: true })).toBe("That task can't be swapped.");
    expect(typeof swap(with_('gym', { isHighlight: true }), 'read', 'gym')).toBe('object'); // the Highlight can swap
  });

  test('a swap that overlaps returns the clash to resolve; a prayer comes first', () => {
    const email = newItem(date, tz, { title: 'Email', plannedStart: t('06:50'), plannedEnd: t('07:20') });
    const r = ok(swap({ ...base, items: [...base.items, email] }, 'read', 'gym'));
    expect([r.clash?.item.title, r.clash?.clash.with.title, r.clash?.clash.slide?.map((i) => [i.title, localTime(i.plannedStart!, tz)])]).toEqual(['Gym', 'Email', [['Email', '07:00']]]);
    const late = { ...base, items: base.items.map((i) => (i.activityId === 'read' ? { ...i, plannedStart: t('11:00'), plannedEnd: t('11:45') } : i)) };
    const p = ok(swap(late, 'read', 'gym'));
    expect([p.clash?.item.title, p.clash?.clash.prayer]).toEqual(['Gym', true]); // Gym 11:00 to 12:00 runs into Dhuhr
  });

  test('Undo puts both back exactly and keeps anything changed since', () => {
    const after = ok(swap(base, 'read', 'gym')).plan;
    const since = { ...after, items: after.items.map((i) => (i.activityId === 'prayer-fajr' ? { ...i, outcome: 'done' as const } : i)) };
    const undone = undoSwap(since, base, after);
    expect(undone.items.filter((i) => i.activityId === 'read' || i.activityId === 'gym')).toEqual(base.items.filter((i) => i.activityId === 'read' || i.activityId === 'gym'));
    expect(undone.items.find((i) => i.activityId === 'prayer-fajr')!.outcome).toBe('done');
  });
});
