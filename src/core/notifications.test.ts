import { addDays, atLocal } from './calendar';
import { seedLibrary } from './library';
import { planNotifications, type PlannerInput } from './notifications';
import type { DayPlan, PlanItem } from './plan';

const tz = 'Africa/Cairo';
const today = '2026-12-12';
const at = (date: string, hhmm: string) => atLocal(date, hhmm, tz);
const fajrOf = (date: string) => at(date, '05:00');

const item = (date: string, hhmm: string, fields: Partial<PlanItem> = {}): PlanItem => ({
  id: `${date}:${hhmm}`,
  planDate: date,
  title: `Task ${hhmm}`,
  plannedStart: at(date, hhmm),
  plannedEnd: at(date, hhmm),
  tz,
  isHighlight: false,
  unscheduled: false,
  editedByHand: false,
  moveCount: 0,
  snoozeCount: 0,
  outcome: 'pending',
  ...fields,
});
const plan = (date: string, items: PlanItem[]): DayPlan => ({ date, status: 'built', items, droppedEntryIds: [] });

const input = (plans: DayPlan[], now = at(today, '06:00')): PlannerInput => ({
  now,
  timeZone: tz,
  plans,
  lib: seedLibrary(),
  fajrOf,
  sounds: { task: 'S1', highlight: 'S5', reflect: 'S3' },
  reflectTime: '21:30',
  reflectedDates: [],
  weeklyReviewDay: 'fri',
  weeklyReviewTime: '21:30',
  reviewedDates: [],
  firstDay: today,
});

test('each task gets three alerts: heads-up -5, start with buttons, nudge +10', () => {
  const t = item(today, '09:00');
  const wanted = planNotifications(input([plan(today, [t])])).filter((w) => w.id.startsWith(t.id));
  expect(wanted.map((w) => [w.id, w.at.toISOString(), w.category])).toEqual([
    [`${t.id}:headsup:0`, at(today, '08:55').toISOString(), undefined],
    [`${t.id}:start:0`, at(today, '09:00').toISOString(), 'task'],
    [`${t.id}:nudge:0`, at(today, '09:10').toISOString(), 'task'],
  ]);
  // Started (no length here, so no end nudge), skipped or done tasks get none.
  for (const done of [{ actualStart: at(today, '08:59') }, { outcome: 'skipped' as const }])
    expect(planNotifications(input([plan(today, [item(today, '09:00', done)])])).some((w) => w.id.startsWith(t.id))).toBe(false);
});

test('a prayer gets two alerts: the adhan at its time, then a nudge +10 with the task sound [D75]', () => {
  const p = item(today, '11:50', { activityId: 'prayer-dhuhr' });
  const wanted = planNotifications(input([plan(today, [p])])).filter((w) => w.id.startsWith(p.id));
  expect(wanted.map((w) => [w.kind, w.at.toISOString(), w.soundId, w.category])).toEqual([
    ['start', at(today, '11:50').toISOString(), 'a1', 'task'],
    ['nudge', at(today, '12:00').toISOString(), 'S1', 'task'],
  ]);
});

test('no task alerts in the Qiyam slot: a heads-up before Fajr is dropped', () => {
  const ids = planNotifications(input([plan(today, [item(today, '05:02')])], at(today, '00:30'))).map((w) => w.id);
  expect(ids).toContain(`${today}:05:02:start:0`);
  expect(ids).not.toContain(`${today}:05:02:headsup:0`);
});

describe('64-pending budget', () => {
  // 5 days x (5 tasks x 3 alerts + 3 prayers x 2 alerts) + reminders, far over the budget.
  const prayerAt: Record<string, string> = { '11:00': 'prayer-dhuhr', '15:00': 'prayer-asr', '19:00': 'prayer-isha' };
  const plans = Array.from({ length: 5 }, (_, d) => {
    const date = addDays(today, d);
    return plan(date, ['07:00', '09:00', '11:00', '13:00', '15:00', '17:00', '19:00', '20:00'].map((h) => item(date, h, { activityId: prayerAt[h] })));
  });
  const wanted = planNotifications(input(plans));

  test('never more than 64, with slots kept free for snoozes', () => {
    expect(wanted.length).toBeLessThanOrEqual(64 - 3);
  });

  test('start alerts cover the window first; heads-ups and nudges only for ~36 h', () => {
    const horizon = at(today, '06:00').getTime() + 36 * 3600_000;
    expect(wanted.filter((w) => w.kind === 'headsup' || w.kind === 'nudge').every((w) => w.at.getTime() <= horizon)).toBe(true);
    expect(wanted.filter((w) => w.kind === 'start')).toHaveLength(5 * 8);
    expect(wanted.filter((w) => w.kind === 'reflect')).toHaveLength(5 + 1); // + tonight's 00:30 "still open" [D54]
    // The 14 slots left go to the earliest heads-ups and nudges.
    expect(wanted.filter((w) => w.kind === 'headsup' || w.kind === 'nudge')).toHaveLength(60 - 46);
    expect(wanted.some((w) => w.id === `${today}:07:00:headsup:0`)).toBe(true);
    expect(wanted.some((w) => w.kind === 'headsup' && Object.keys(prayerAt).some((h) => w.id.includes(`:${h}:`)))).toBe(false);
  });

  test('one "open Mustamer" warning, last', () => {
    expect(wanted.filter((w) => w.kind === 'warning')).toHaveLength(1);
    expect(wanted.at(-1)!.kind).toBe('warning');
  });
});

describe('end nudge [D50]', () => {
  const gym = (fields: Partial<PlanItem>) =>
    planNotifications(input([plan(today, [item(today, '16:00', { plannedEnd: at(today, '16:30'), ...fields })])], at(today, '16:11')))
      .filter((w) => w.id.startsWith(`${today}:16:00`));

  test('a started task gets one nudge at start + length with Done / Still going, never the adhan', () => {
    expect(gym({ actualStart: at(today, '16:10') }).map((w) => [w.id, w.at.toISOString(), w.category, w.soundId, w.title, w.body])).toEqual([
      [`${today}:16:00:end:0`, at(today, '16:40').toISOString(), 'task-end', 'S1', 'Task 16:00 · 30 min are up', 'Started 16:10. Tap Done when you finish.'],
    ]);
    expect(gym({ actualStart: at(today, '16:10'), activityId: 'prayer-asr' })).toEqual([]);
  });

  test('Still going asks once more 15 min later, then nothing more', () => {
    expect(gym({ actualStart: at(today, '16:10'), stillAt: at(today, '16:41') }).map((w) => [w.id, w.at.toISOString(), w.category])).toEqual([
      [`${today}:16:00:end:1`, at(today, '16:56').toISOString(), 'task-end-final'],
    ]);
    expect(gym({ actualStart: at(today, '16:10'), outcome: 'done' })).toEqual([]);
  });
});

describe('snooze chain', () => {
  const chain = (n: number) =>
    planNotifications(
      input([plan(today, [item(today, '09:00', { snoozeCount: n, snoozedAt: at(today, '09:00') })])], at(today, '09:01')),
    ).filter((w) => w.id.startsWith(`${today}:09:00`));

  test('the snoozed alert fires 10 min later and the nudge moves to 10 min after it', () => {
    expect(chain(1).map((w) => [w.id, w.at.toISOString(), w.category])).toEqual([
      [`${today}:09:00:snooze:1`, at(today, '09:10').toISOString(), 'task'],
      [`${today}:09:00:nudge:1`, at(today, '09:20').toISOString(), 'task'],
    ]);
  });

  test('a snoozed prayer plays the task sound; the adhan is only at the prayer time [D75]', () => {
    const snoozed = planNotifications(
      input([plan(today, [item(today, '11:50', { activityId: 'prayer-dhuhr', snoozeCount: 1, snoozedAt: at(today, '11:50') })])], at(today, '11:51')),
    ).filter((w) => w.id.startsWith(`${today}:11:50`));
    expect(snoozed.map((w) => [w.kind, w.soundId])).toEqual([
      ['snooze', 'S1'],
      ['nudge', 'S1'],
    ]);
  });

  test('the third snoozed alert has no Snooze button', () => {
    expect(chain(2).every((w) => w.category === 'task')).toBe(true);
    expect(chain(3).map((w) => w.category)).toEqual(['task-final', 'task-final']);
  });
});

test('an unanswered Reflect gets one more reminder at 00:30, until Fajr; Reflect done removes it [D54, F76]', () => {
  const sun = '2026-12-13';
  const late = (w: { id: string }) => w.id === `${sun}:reflect:1`;
  const evening = planNotifications(input([plan(sun, [])], at(sun, '22:00')));
  expect(evening.filter(late).map((w) => [w.at.toISOString(), w.title, w.category])).toEqual([
    [at('2026-12-14', '00:30').toISOString(), "Sunday's Reflect is still open until Fajr", 'reflect-open'],
  ]);
  expect(planNotifications({ ...input([plan(sun, [])], at(sun, '22:00')), reflectedDates: [sun] }).some(late)).toBe(false);
});
