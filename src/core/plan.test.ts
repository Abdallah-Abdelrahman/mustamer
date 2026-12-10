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
    const lib: Library = { ...seedLibrary('S1'), entries: [{ id: 'e1', weekday: 'sat', activityId: 'prayer-fajr', timing: '05:30' }] };
    const late = { ...prayers, fajr: t('05:40') };
    expect(syncTemplate(undefined, { date, lib, prayers: late, timeZone: tz }).items).toEqual([]);
    expect(syncTemplate(undefined, { date, lib, prayers, timeZone: tz }).items).toHaveLength(1);
  });

  test('one-off tasks and the Highlight cannot start in the Qiyam slot', () => {
    const ctx: PlanContext = { date, lib: seedLibrary('S1'), prayers, timeZone: tz };
    const plan = syncTemplate(undefined, ctx);
    expect(addTask(plan, ctx, { title: 'Read', start: t('03:00'), end: t('03:30') })).toMatch(/Qiyam/);
    expect(buildPlan(plan, ctx, [], { title: 'Write', start: t('04:00'), end: t('05:00') })).toMatch(/Qiyam/);
    expect(typeof addTask(plan, ctx, { title: 'Read', start: t('23:30'), end: t('00:30') })).toBe('object');
  });
});
