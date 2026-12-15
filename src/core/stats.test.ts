import { addDays, atLocal } from './calendar';
import type { DayPlan, PlanItem } from './plan';
import type { Reflection } from './repository';
import { weekKpis, type KpiInput } from './stats';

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
  // Sat: Highlight done, a task 6 min late. Sun: rest. Mon: Highlight partly, a task skipped. Tue: open (today).
  const plans = [
    plan(day(0), [done(day(0), 'Write', '09:00', 0, { isHighlight: true }), done(day(0), 'Read', '11:00', 6), fajr(day(0), 3)]),
    plan(day(1), [done(day(1), 'Gym', '10:00'), fajr(day(1), 0)]),
    plan(day(2), [item(day(2), 'Write', '09:00', { isHighlight: true, outcome: 'partly' }), item(day(2), 'Email', '11:00', { outcome: 'skipped', skipReason: 'overplanned' }), fajr(day(2), 0, 'missed')]),
    plan(day(3), [item(day(3), 'Write', '09:00', { isHighlight: true }), item(day(3), 'Old', '06:00', { before: true, outcome: 'missed' }), fajr(day(3), 6)]),
  ];
  const k = weekKpis(input({ until: day(3), openDates: [day(3)], plans, rest: new Set([day(1)]), reflections: [reflection(day(0), 4), reflection(day(2), 3)] }));

  test('Highlight rate: done 1, partly 0.5; a rest day and an open day are gaps, not 0', () => {
    expect(k.days.map((d) => d.highlight)).toEqual([1, null, 0.5, null, null, null, null]);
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
    expect(k.days[0].slipped).toEqual([{ title: 'Read', outcome: 'done', reason: undefined, lateMin: 6 }]);
    expect(k.days[2].slipped.map((s) => [s.title, s.outcome, s.reason])).toEqual([
      ['Write', 'partly', undefined],
      ['Email', 'skipped', 'overplanned'],
    ]);
    expect(k.worstDay).toBe(day(2));
  });

  test('Prayers on time: within 5 min of the adhan, and still counted on a rest day', () => {
    expect(k.days.map((d) => d.prayers && d.prayers.onTime)).toEqual([1, 1, 0, 0, null, null, null]);
    expect(k.prayers).toMatchObject({ planned: 4, done: 3, onTime: 2 });
  });

  test('Hours: planned vs done per day, a rest day is a gap', () => {
    expect(k.days.slice(0, 4).map((d) => d.hours)).toEqual([{ plannedMin: 180, doneMin: 180 }, null, { plannedMin: 180, doneMin: 0 }, { plannedMin: 120, doneMin: 60 }]);
    expect(k.hours).toMatchObject({ plannedMin: 480, doneMin: 240, vsPlan: '4 h under plan' });
  });

  test('Focus is the average nightly score; lines need 2 final days', () => {
    expect(k.focus).toBe(3.5);
    expect(k.lines).toBe(true); // Sat, Sun and Mon are final
    expect(weekKpis(input({ until: day(0), plans: plans.slice(0, 1) })).lines).toBe(false); // one final day
  });

  test('Change vs the same days of the week before, in plain words', () => {
    const before = [plan(addDays(ws, -7), [done(addDays(ws, -7), 'Write', '09:00', 0, { isHighlight: true }), fajr(addDays(ws, -7), 0)]), plan(addDays(ws, -6), [done(addDays(ws, -6), 'Write', '09:00', 0, { isHighlight: true })])];
    const c = weekKpis(input({ until: day(3), openDates: [day(3)], plans: [...before, ...plans], rest: new Set([day(1)]) }));
    expect([c.highlight.change, c.tasks.change, c.prayers.change, c.hours.change]).toEqual(['down 1 on last week', 'same as last week', 'up 1 on last week', 'up 1 h on last week']);
    expect(k.highlight.change).toBe(''); // no week before
  });
});
