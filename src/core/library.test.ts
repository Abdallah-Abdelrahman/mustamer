import { addDays, atLocal } from './calendar';
import { addEntry, addRoutine, routineFrom, routineOffer, seedLibrary, weekOne, type EntryCheck } from './library';
import type { DayPlan, PlanItem } from './plan';
import type { Timing } from './prayer';

const tz = 'Africa/Cairo';
const date = '2026-12-12';
const t = (hhmm: string) => atLocal(date, hhmm, tz);
const check: EntryCheck = {
  date,
  timeZone: tz,
  prayers: { fajr: t('05:00'), sunrise: t('06:30'), dhuhr: t('11:50'), asr: t('14:40'), maghrib: t('17:00'), isha: t('18:20') },
};
const lib = seedLibrary();
const entry = (timing: Timing) =>
  addEntry(lib, { weekday: 'sat', activityId: 'prayer-fajr', timing }, check);

test('template entries cannot start between midnight and Fajr', () => {
  expect(entry('03:00')).toMatch(/Qiyam/);
  // Around a prayer [D12]: before ends that many minutes before the adhan, after starts once the prayer ends.
  expect(entry({ prayer: 'fajr', offsetMin: 0, before: true })).toMatch(/Qiyam/); // 04:45 to 05:00
  expect(entry({ prayer: 'fajr', offsetMin: -30 })).toMatch(/Qiyam/); // saved before D12 changed: still before
  expect(entry({ prayer: 'isha', offsetMin: 6 * 60 })).toMatch(/Qiyam/); // 18:20 + 15 + 6 h = 00:35, next date's Qiyam slot
  expect(typeof entry({ prayer: 'isha', offsetMin: 5 * 60 })).toBe('object'); // 23:35
  expect(typeof entry({ prayer: 'fajr', offsetMin: 0 })).toBe('object'); // right after Fajr ends, 05:15
  expect(typeof entry('23:30')).toBe('object');
});

// D11 (F78): the routine offered from week 1.
describe('routine from week 1', () => {
  const ws = '2026-12-12'; // Sat
  const started = (d: string, title: string, start: string, min: number, fields: Partial<PlanItem> = {}): PlanItem => ({
    id: `${d}:${title}`,
    planDate: d,
    title,
    plannedStart: atLocal(d, '09:00', tz),
    plannedEnd: atLocal(d, '10:00', tz),
    actualStart: atLocal(d, start, tz),
    actualEnd: new Date(+atLocal(d, start, tz) + min * 60_000),
    tz,
    isHighlight: false,
    unscheduled: false,
    editedByHand: true,
    moveCount: 0,
    snoozeCount: 0,
    outcome: 'done',
    ...fields,
  });
  const sun = addDays(ws, 1);
  const gym = { prayer: 'asr' as const, offsetMin: 30 };
  const week: DayPlan[] = [
    { date: sun, status: 'built', droppedEntryIds: [], items: [
      started(sun, 'Read', '06:12', 25, { activityId: 'read' }),
      started(sun, 'Gym', '15:25', 45, { timing: gym }),
      started(sun, 'Call mum', '19:00', 20),
      started(sun, 'Fajr', '05:00', 15, { activityId: 'prayer-fajr' }),
      started(sun, 'Write', '09:00', 60, { isHighlight: true }),
      started(sun, 'Walk', '07:00', 30, { entryId: 'e1', activityId: 'walk' }),
    ] },
    { date: addDays(ws, 2), status: 'built', droppedEntryIds: [], items: [started(addDays(ws, 2), 'Gym', '15:25', 45, { timing: gym })] },
  ];

  test('week 1 is the first full Saturday-to-Friday week', () => {
    expect(weekOne(ws)).toBe(ws);
    expect(weekOne('2026-12-09')).toBe(ws); // installed on a Wednesday
  });

  test('what was started that weekday, with time and length; one-offs started once stay unticked', () => {
    expect(routineFrom(week, 'sun', tz).map((r) => [r.title, r.timing, r.lengthMin, r.ticked])).toEqual([
      ['Read', '06:12', 25, true],
      ['Gym', gym, 45, true], // a one-off, but started twice that week
      ['Call mum', '19:00', 20, false],
    ]);
  });

  test('offered once week 1 is over, for a weekday not yet answered', () => {
    const offer = (fridayFinal: boolean, seen: ('sat' | 'sun')[] = []) => routineOffer('sun', ws, seen, () => fridayFinal, () => week, tz);
    expect(offer(false)).toBeUndefined(); // week 1 not over
    expect(offer(true, ['sun'])).toBeUndefined(); // already added or dismissed
    expect(offer(true)).toMatchObject({ from: sun, rows: [{ title: 'Read' }, { title: 'Gym' }, { title: 'Call mum' }] });
    expect(routineOffer('sun', undefined, [], () => true, () => week, tz)).toBeUndefined(); // no day 1 yet
  });

  test('Add writes only the ticked rows into that weekday, one-offs saved to the library', () => {
    const read = { id: 'read', name: 'Read', defaultDurationMin: 20, soundId: 's1', seeded: false };
    const sunCheck = { ...check, date: sun };
    const out = addRoutine({ ...lib, activities: [...lib.activities, read] }, sunCheck, routineFrom(week, 'sun', tz), 's1');
    if (typeof out === 'string') throw new Error(out);
    expect(out.entries.map((e) => [out.activities.find((a) => a.id === e.activityId)!.name, e.weekday, e.timing, e.durationMin])).toEqual([
      ['Read', 'sun', '06:12', 25],
      ['Gym', 'sun', gym, undefined],
    ]);
  });
});
