import { atLocal } from './calendar';
import { seedLibrary, type Library } from './library';
import { addTask, buildPlan, newItem, resolveClash, syncTemplate, type DayPlan, type PlanContext } from './plan';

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
