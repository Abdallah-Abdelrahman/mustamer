import { atLocal } from './calendar';
import { seedLibrary, type Library } from './library';
import { addTask, buildPlan, syncTemplate, type PlanContext } from './plan';

const tz = 'Africa/Cairo';
const date = '2026-12-12'; // Saturday
const t = (hhmm: string) => atLocal(date, hhmm, tz);
const prayers = { fajr: t('05:00'), sunrise: t('06:30'), dhuhr: t('11:50'), asr: t('14:40'), maghrib: t('17:00'), isha: t('18:20') };

describe('nothing is planned between 00:00 and Fajr', () => {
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

  test('a one-off 15 min after Maghrib follows Maghrib; added after its start, it is not counted [D12, D56]', () => {
    const ctx: PlanContext = { date, lib: seedLibrary(), prayers, timeZone: tz };
    const timing = { prayer: 'maghrib' as const, offsetMin: 15 };
    const plan = addTask(syncTemplate(undefined, ctx), ctx, { title: 'Walk', timing, start: t('17:15'), end: t('17:45') }, t('12:00'));
    if (typeof plan === 'string') throw new Error(plan);
    const walk = (p: typeof plan) => p.items.find((i) => i.title === 'Walk')!;
    expect(walk(plan).before).toBeUndefined();
    const moved = syncTemplate(plan, { ...ctx, prayers: { ...prayers, maghrib: t('17:10') } });
    expect([walk(moved).plannedStart, walk(moved).plannedEnd]).toEqual([t('17:25'), t('17:55')]);
    const late = addTask(plan, ctx, { title: 'Late', start: t('09:00'), end: t('09:30') }, t('12:00'));
    expect(typeof late !== 'string' && late.items.find((i) => i.title === 'Late')!.before).toBe(true);
  });
});
