import { applyEvent, missPending, settle } from './actions';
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
    expect(outcomes(settle(started, at(date, '23:59'), tz))).toEqual({ read: 'pending', gym: 'done', late: 'pending' });
    expect(outcomes(settle(started, at('2026-12-13', '00:00'), tz))).toEqual({ read: 'missed', gym: 'done', late: 'missed' });
  });

  test('a started task is done at its planned end, not missed', () => {
    const gym = settle(started, at('2026-12-13', '00:00'), tz).items.find((i) => i.id === 'gym')!;
    expect(gym.actualEnd).toEqual(at(date, '23:30'));
  });

  test('Reflect finished before midnight misses the tasks still untapped', () => {
    expect(outcomes(missPending(started))).toEqual({ read: 'missed', gym: 'pending', late: 'missed' });
  });
});
