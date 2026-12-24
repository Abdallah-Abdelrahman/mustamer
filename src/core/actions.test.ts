import { applyEvent, correct, dueState, isDue, markBefore, missPending, settle } from './actions';
import { atLocal } from './calendar';
import type { DayPlan, PlanItem } from './plan';

const tz = 'Africa/Cairo';
const date = '2026-12-12';
const at = (d: string, hhmm: string) => atLocal(d, hhmm, tz);
const item = (id: string, start: string, end: string): PlanItem => ({
  id,
  planDate: date,
  title: id,
  plannedStart: at(date, start),
  plannedEnd: at(date, end),
  tz,
  isHighlight: false,
  unscheduled: false,
  editedByHand: false,
  moveCount: 0,
  snoozeCount: 0,
  outcome: 'pending',
});
const plan: DayPlan = {
  date,
  status: 'built',
  droppedEntryIds: [],
  items: [item('read', '09:00', '09:30'), item('gym', '22:00', '23:30'), item('late', '23:00', '23:45')],
};
const outcomes = (p: DayPlan) => Object.fromEntries(p.items.map((i) => [i.id, i.outcome]));

describe('missed at midnight', () => {
  const started = applyEvent(plan, { kind: 'start', itemId: 'gym', at: at(date, '22:05') });

  test('untapped tasks stay pending until midnight, then become missed', () => {
    expect(outcomes(settle(started, at(date, '23:59'), tz))).toEqual({ read: 'pending', gym: 'pending', late: 'pending' });
    expect(outcomes(settle(started, at('2026-12-13', '00:00'), tz))).toEqual({ read: 'missed', gym: 'pending', late: 'missed' });
  });

  test('no guessed end: a task started after its planned end stays in progress until Done [D50]', () => {
    const lateStart = applyEvent(plan, { kind: 'start', itemId: 'read', at: at(date, '10:00') });
    const read = settle(lateStart, at('2026-12-13', '00:30'), tz).items.find((i) => i.id === 'read')!;
    expect([read.outcome, read.actualEnd]).toEqual(['pending', undefined]);
    const done = applyEvent(lateStart, { kind: 'done', itemId: 'read', at: at(date, '10:40') }).items.find((i) => i.id === 'read')!;
    expect([done.outcome, done.actualEnd]).toEqual(['done', at(date, '10:40')]);
  });

  test('the Highlight is due by the same rule as a task, and Start then Done records its real duration [D24, D50]', () => {
    const p: DayPlan = { ...plan, items: [{ ...item('write', '09:00', '11:00'), isHighlight: true }] };
    const write = (x: DayPlan) => x.items[0];
    expect([at(date, '08:59'), at(date, '09:00')].map((now) => isDue(write(p), date, now))).toEqual([false, true]);
    const started = applyEvent(p, { kind: 'start', itemId: 'write', at: at(date, '09:05') });
    expect(isDue(write(started), date, at(date, '12:00'))).toBe(true); // stays due, with Done, past its planned end
    const done = applyEvent(started, { kind: 'done', itemId: 'write', at: at(date, '09:45') });
    expect([write(done).outcome, (+write(done).actualEnd! - +write(done).actualStart!) / 60_000]).toEqual(['done', 40]);
    expect(isDue(write(done), date, at(date, '12:00'))).toBe(false);
  });

  test('the timeline dot: due and not started, then started, and a future task is neither [D50, F7]', () => {
    const p: DayPlan = { ...plan, items: [item('write', '09:00', '11:00')] };
    const started = applyEvent(p, { kind: 'start', itemId: 'write', at: at(date, '09:05') });
    expect([dueState(p.items[0], date, at(date, '08:59')), dueState(p.items[0], date, at(date, '09:00')), dueState(started.items[0], date, at(date, '09:10'))]).toEqual([undefined, 'due', 'started']);
  });

  test('day one: tasks before I started are never missed, and one tap records them [D56]', () => {
    const dayOne = markBefore(plan, at(date, '13:20'));
    expect(dayOne.items.map((i) => i.before)).toEqual([true, undefined, undefined]);
    expect(outcomes(settle(dayOne, at('2026-12-13', '00:00'), tz))).toEqual({ read: 'pending', gym: 'missed', late: 'missed' });
    expect(outcomes(missPending(dayOne)).read).toBe('pending');
    expect(outcomes(applyEvent(dayOne, { kind: 'done', itemId: 'read', at: at(date, '13:25') })).read).toBe('done');
  });

  test('Reflect finished before midnight misses the tasks still untapped', () => {
    expect(outcomes(missPending(started))).toEqual({ read: 'missed', gym: 'pending', late: 'missed' });
  });
});

test('the fix sheet never sets a Highlight to partly; a task can be [D27, Q90]', () => {
  const p: DayPlan = { ...plan, items: [{ ...item('write', '10:00', '11:00'), isHighlight: true }, item('read', '09:00', '09:30')] };
  expect(correct(p, 'write', { outcome: 'partly' })).toBe('Your Highlight is done or skipped, never partly.');
  expect(outcomes(correct(p, 'write', { outcome: 'done' }) as DayPlan).write).toBe('done');
  expect(outcomes(correct(p, 'read', { outcome: 'partly' }) as DayPlan).read).toBe('partly');
});
