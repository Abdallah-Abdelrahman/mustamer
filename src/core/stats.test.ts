import { addDays, atLocal } from './calendar';
import type { DayPlan, PlanItem } from './plan';
import type { Reflection } from './repository';
import { dayDetail, weekKpis, yAxis, type KpiInput, type WeekKpis } from './stats';

// Week Sat 2026-12-12 .. Fri 2026-12-18; the week before starts Sat 2026-12-05.
const tz = 'Africa/Cairo';
const ws = '2026-12-12';
const day = (n: number) => addDays(ws, n);
const at = (d: string, hhmm: string) => atLocal(d, hhmm, tz);
const item = (d: string, title: string, start: string, fields: Partial<PlanItem> = {}): PlanItem => ({
  id: `${d}:${title}`,
  planDate: d,
  title,
  plannedStart: at(d, start),
  plannedEnd: new Date(+at(d, start) + 60 * 60_000),
  tz,
  isHighlight: false,
  unscheduled: false,
  editedByHand: false,
  moveCount: 0,
  snoozeCount: 0,
  outcome: 'pending',
  ...fields,
});
// Done, started `late` minutes after its time, and an hour long.
const done = (d: string, title: string, start: string, late = 0, fields: Partial<PlanItem> = {}) => {
  const actualStart = new Date(+at(d, start) + late * 60_000);
  return item(d, title, start, { outcome: 'done', actualStart, actualEnd: new Date(+actualStart + 60 * 60_000), ...fields });
};
const plan = (d: string, items: PlanItem[]): DayPlan => ({ date: d, status: 'built', items, droppedEntryIds: [] });
const fajr = (d: string, late = 0, outcome: PlanItem['outcome'] = 'done') =>
  outcome === 'done' ? done(d, 'Fajr', '05:00', late, { activityId: 'prayer-fajr' }) : item(d, 'Fajr', '05:00', { activityId: 'prayer-fajr', outcome });
const reflection = (d: string, focus: Reflection['focus']): Reflection => ({ planDate: d, focus, note: '', qiyamNothing: false, completedAt: at(d, '21:00') });

const input = (fields: Partial<KpiInput>): KpiInput => ({ weekStart: ws, until: day(6), openDates: [], plans: [], rest: new Set(), reflections: [], ...fields });

describe('weekly KPIs [D22]', () => {
  // Sat: Highlight done, a task 6 min late. Sun: rest. Mon: an old partly Highlight (reads as not done, Q90), a task skipped. Tue: open (today).
  const plans = [
    plan(day(0), [done(day(0), 'Write', '09:00', 0, { isHighlight: true }), done(day(0), 'Read', '11:00', 6), fajr(day(0), 3)]),
    plan(day(1), [done(day(1), 'Gym', '10:00'), fajr(day(1), 0)]),
    plan(day(2), [item(day(2), 'Write', '09:00', { isHighlight: true, outcome: 'partly' }), item(day(2), 'Email', '11:00', { outcome: 'skipped', skipReason: 'overplanned' }), fajr(day(2), 0, 'missed')]),
    plan(day(3), [item(day(3), 'Write', '09:00', { isHighlight: true }), item(day(3), 'Old', '06:00', { before: true, outcome: 'missed' }), fajr(day(3), 6)]),
  ];
  const k = weekKpis(input({ until: day(3), openDates: [day(3)], plans, rest: new Set([day(1)]), reflections: [reflection(day(0), 4), reflection(day(2), 3)] }));

  test('Highlight rate: done 1, an old partly 0; a rest day and an open day are gaps, not 0', () => {
    expect(k.days.map((d) => d.highlight)).toEqual([1, null, 0, null, null, null, null]);
    expect(k.highlight).toMatchObject({ done: 1, days: 2 });
  });

  test('Tasks done: prayers and "before you started" items left out; 6 min late is not on time', () => {
    expect(k.days.map((d) => d.tasks)).toEqual([
      { planned: 2, done: 2, onTime: 1 },
      null,
      { planned: 2, done: 0, onTime: 0 },
      { planned: 1, done: 0, onTime: 0 },
      null,
      null,
      null,
    ]);
    expect(k.tasks).toMatchObject({ planned: 5, done: 2, onTime: 1 });
    expect(k.worstDay).toBe(day(2));
  });

  test('Prayers on time: within 5 min of the adhan, and still counted on a rest day', () => {
    expect(k.days.map((d) => d.prayers && d.prayers.onTime)).toEqual([1, 1, 0, 0, null, null, null]);
    expect(k.prayers).toMatchObject({ planned: 4, done: 3, onTime: 2 });
  });

  test('Hours: planned vs done per day, a rest day is a gap', () => {
    expect(k.days.slice(0, 4).map((d) => d.hours)).toEqual([{ plannedMin: 180, doneMin: 180 }, null, { plannedMin: 180, doneMin: 0 }, { plannedMin: 120, doneMin: 60 }]);
    expect(k.hours).toMatchObject({ plannedMin: 480, doneMin: 240, value: '4h of 8h' });
  });

  test('Focus is the average nightly score; lines need 2 final days', () => {
    expect(k.focus).toBe(3.5);
    expect(k.lines).toBe(true); // Sat, Sun and Mon are final
    expect(weekKpis(input({ until: day(0), plans: plans.slice(0, 1) })).lines).toBe(false); // one final day
  });

  test('Last week counts up to the same weekday; no data there reads "First week" [F34, Q86 B]', () => {
    const before = [plan(addDays(ws, -7), [done(addDays(ws, -7), 'Write', '09:00', 0, { isHighlight: true }), fajr(addDays(ws, -7), 0)]), plan(addDays(ws, -6), [done(addDays(ws, -6), 'Write', '09:00', 0, { isHighlight: true })])];
    const lastFri = plan(addDays(ws, -1), [done(addDays(ws, -1), 'Gym', '10:00')]); // after Tue: left out of "so far, Sat to Tue"
    const c = weekKpis(input({ until: day(3), openDates: [day(3)], plans: [...before, lastFri, ...plans], rest: new Set([day(1)]) }));
    const shown = (x: WeekKpis) => [x.highlight, x.tasks, x.prayers, x.hours].map((v) => [v.value, v.last]);
    expect(shown(c)).toEqual([
      ['1 of 2 days', 'Last week 2 of 2'],
      ['2 of 5', 'Last week 2 of 2'],
      ['2 of 4', 'Last week 1 of 1'],
      ['4h of 8h', 'Last week 3h of 3h'],
    ]);
    // Only last Friday had a plan: nothing on Sat to Tue, so never "up N" from nothing.
    expect(weekKpis(input({ until: day(3), openDates: [day(3)], plans: [lastFri, ...plans], rest: new Set([day(1)]) })).tasks.last).toBe('First week');
    // A closed week compares with all of last week.
    expect(weekKpis(input({ plans: [...before, lastFri, ...plans], rest: new Set([day(1)]) })).tasks.last).toBe('Last week 3 of 3');
  });

  test('a tapped day lists what slipped, with times; an empty list means all on time [F80, F83]', () => {
    const rows = (n: number, id: Parameters<typeof dayDetail>[1]) => dayDetail(k.days[n], id, tz);
    expect(rows(0, 'tasks')).toEqual({ value: '2 of 2 done', rows: [{ title: 'Read', text: '11:00 · done, 6min late' }] });
    expect(rows(2, 'tasks')!.rows.map((r) => r.text)).toEqual(['09:00 · partly', '11:00 · skipped, Overplanned']);
    expect(rows(2, 'prayers')).toEqual({ value: '0 of 1 prayed', rows: [{ title: 'Fajr', text: '05:00 · missed' }] });
    expect(rows(3, 'prayers')!.rows).toEqual([{ title: 'Fajr', text: '05:00 · started 05:06, 6min late' }]);
    expect(rows(1, 'prayers')!.rows).toEqual([]); // rest day, prayed on time
    expect(rows(0, 'hours')!.rows[0]).toEqual({ title: 'Fajr', text: '05:00 · 1h of 1h' });
    expect(rows(2, 'highlight')).toEqual({ value: 'not done', rows: [{ title: 'Write', text: '09:00 · not done' }] });
    expect(rows(1, 'tasks')).toBeUndefined(); // a rest day is a gap
  });

  test('done with no recorded start is not on time, and the tapped day lists it [F80, F83]', () => {
    const d = day(4);
    const noStart = { outcome: 'done' as const };
    const p = plan(d, [item(d, 'Fajr', '05:00', { activityId: 'prayer-fajr', ...noStart }), item(d, 'Write', '09:00', { isHighlight: true, ...noStart })]);
    const w = weekKpis(input({ until: d, plans: [p] }));
    expect(w.days[4].tasks).toEqual({ planned: 1, done: 1, onTime: 0 });
    expect(w.days[4].prayers).toEqual({ planned: 1, done: 1, onTime: 0 });
    expect(dayDetail(w.days[4], 'tasks', tz)!.rows).toEqual([{ title: 'Write', text: '09:00 · done, start not recorded' }]);
    expect(dayDetail(w.days[4], 'prayers', tz)!.rows).toEqual([{ title: 'Fajr', text: '05:00 · done, start not recorded' }]);
  });

  test("the Highlight's Last week leaves out the same open weekdays [F34]", () => {
    // Today is Mon (open); every other day, this week and last, is reflected with its Highlight done.
    const hl = (d: string) => plan(d, [done(d, 'Write', '09:00', 0, { isHighlight: true })]);
    const all = [-7, -6, -5, 0, 1, 2].map((n) => hl(day(n)));
    const w = weekKpis(input({ until: day(2), openDates: [day(2)], plans: all }));
    expect([w.highlight.value, w.highlight.last]).toEqual(['2 of 2 days', 'Last week 2 of 2']);
  });
});

test('a KPI chart has at most 4 y labels; the top rounds up to the step [D22, F82]', () => {
  const labels = (peak: number) => {
    const { step, top } = yAxis(peak);
    return Array.from({ length: top / step + 1 }, (_, n) => n * step);
  };
  expect(labels(6)).toEqual([0, 2, 4, 6]);
  expect(labels(12)).toEqual([0, 4, 8, 12]);
  expect(labels(9)).toEqual([0, 3, 6, 9]);
  expect(labels(7)).toEqual([0, 3, 6, 9]);
  expect(labels(9.5)).toEqual([0, 4, 8, 12]); // hours with minutes
  expect(labels(1)).toEqual([0, 1]);
  expect(labels(40).length).toBe(4); // beyond the list, still 4
});
