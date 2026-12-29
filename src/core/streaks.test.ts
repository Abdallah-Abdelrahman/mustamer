import { addDays } from './calendar';
import { badges, reflectStreak, streakNote, type History } from './badges';
import { newItem, type DayPlan } from './plan';
import { streak, type StreakInput } from './streaks';

// Week of Sat 2026-12-12 .. Fri 2026-12-18, then Sat 2026-12-19.
const day = (n: number) => addDays('2026-12-12', n);
const input = (lastDay: number, fields: Partial<StreakInput> = {}): StreakInput => ({
  firstDay: day(0),
  today: day(lastDay),
  openDates: [],
  rest: new Set(),
  ...fields,
});
const hits = (...ns: number[]) => new Set(ns.map(day));
const marks = (s: ReturnType<typeof streak>) => [...s.marks.values()];

test('day 1 never counts as a miss', () => {
  const s = streak(input(2), hits(1, 2));
  expect(marks(s)).toEqual(['none', 'done', 'done']);
  expect(s.count).toBe(2);
  expect(s.freezeUsedThisWeek).toBe(false);
});

test('a freeze keeps the streak alive but adds 0', () => {
  const s = streak(input(4), hits(0, 1, 3, 4));
  expect(marks(s)).toEqual(['done', 'done', 'freeze', 'done', 'done']);
  expect(s.count).toBe(4);
});

test('one freeze per Sat-Fri week: a second miss that week resets', () => {
  const s = streak(input(5), hits(0, 1, 3, 5));
  expect(marks(s)).toEqual(['done', 'done', 'freeze', 'done', 'miss', 'done']);
  expect(s.count).toBe(1);
});

test('a new week brings a new freeze', () => {
  // Miss on Thu (freeze of week 1), hit Fri, miss Sat (freeze of week 2).
  const s = streak(input(8), hits(0, 1, 2, 3, 4, 6, 8));
  expect(s.marks.get(day(5))).toBe('freeze');
  expect(s.marks.get(day(7))).toBe('freeze');
  expect(s.count).toBe(7);
});

test('each streak has its own freeze', () => {
  const i = input(3);
  const highlight = streak(i, hits(0, 1, 3)); // misses day 2
  const reflect = streak(i, hits(0, 2, 3)); // misses day 1
  expect([highlight.marks.get(day(2)), reflect.marks.get(day(1))]).toEqual(['freeze', 'freeze']);
  expect([highlight.count, reflect.count]).toEqual([3, 3]);
});

test('rest days count neither for nor against, and do not use the freeze', () => {
  const s = streak(input(4, { rest: new Set([day(1), day(2)]) }), hits(0, 3, 4));
  expect(marks(s)).toEqual(['done', 'rest', 'rest', 'done', 'done']);
  expect(s.count).toBe(3);
  expect(s.freezeUsedThisWeek).toBe(false);
});

test('days the app was never opened: the freeze covers the first miss of the gap only', () => {
  // Opened Sat-Tue, then nothing until the next Sunday (days 4-8 have no data at all).
  const s = streak(input(9), hits(0, 1, 2, 3, 9));
  expect(marks(s).slice(4, 9)).toEqual(['freeze', 'miss', 'miss', 'miss', 'miss']);
  expect(s.count).toBe(1);
});

test('the freeze covers the first miss of a gap only, even across a new week', () => {
  // Miss Fri (week 1 freeze) and Sat (new week): Sat still breaks.
  const s = streak(input(7), hits(0, 1, 2, 3, 4, 5));
  expect(marks(s).slice(6)).toEqual(['freeze', 'miss']);
  expect(s.count).toBe(0);
});

test('today, while not final, never breaks the streak', () => {
  const s = streak(input(3, { openDates: [day(3)] }), hits(0, 1, 2));
  expect(s.marks.get(day(3))).toBe('today');
  expect(s.count).toBe(3);
});

test('Fajr ×7 counts starts from the Fajr time to 5 min after, never before', () => {
  const lib = { activities: [{ id: 'fajr', name: 'Fajr', defaultDurationMin: 15, soundId: 's', prayer: 'fajr' as const, seeded: true }], entries: [] };
  const plan = (n: number, delayMin: number): DayPlan => {
    const plannedStart = new Date(`${day(n)}T02:00:00Z`);
    const item = { id: `${n}`, planDate: day(n), activityId: 'fajr', title: 'Fajr', plannedStart, tz: 'Asia/Qatar', isHighlight: false,
      unscheduled: false, editedByHand: false, moveCount: 0, snoozeCount: 0, outcome: 'done' as const,
      actualStart: new Date(plannedStart.getTime() + delayMin * 60_000) };
    return { date: day(n), status: 'built', items: [item], droppedEntryIds: [] };
  };
  const fajr = (delays: number[]) =>
    badges({ input: input(delays.length - 1), plans: delays.map((d, n) => plan(n, d)), reflections: [], lib }).find((b) => b.id === 'fajr-7')!;
  expect(fajr([0, 5, 1, 2, 3, 4, 5]).earned).toBe(true);
  expect(fajr([0, 5, 1, -2, 3, 4, 5]).earned).toBe(false); // 2 min early breaks the run
  expect(fajr([0, 5, 1, 2, 3, 4, 6]).progress).toBe(0);
});

describe('a tapped streak dot explains its day [D31, F84]', () => {
  // Sat done (30min), Sun rest, Mon done, Tue freeze, Wed missed, Thu done, Fri today (open). Reflect only on Sat.
  const at = (n: number, hhmm: string) => new Date(`${day(n)}T${hhmm}:00Z`);
  const plan = (n: number, done: boolean): DayPlan => ({
    date: day(n),
    status: 'built',
    droppedEntryIds: [],
    items: [newItem(day(n), 'UTC', { title: 'Quran', isHighlight: true, plannedStart: at(n, '06:00'), plannedEnd: at(n, '06:30'), ...(done && { outcome: 'done', actualStart: at(n, '06:05'), actualEnd: at(n, '06:50') }) })],
  });
  const h: History = {
    input: { firstDay: day(0), today: day(6), openDates: [day(6)], rest: new Set([day(1)]) },
    plans: [0, 1, 2, 3, 4, 5, 6].map((n) => plan(n, [0, 2, 5].includes(n))),
    reflections: [{ planDate: day(0), focus: 4, note: '', qiyamNothing: false, completedAt: at(0, '21:00') }],
    lib: { activities: [], entries: [] },
  };
  const note = (kind: 'Highlight' | 'Reflect', n: number) => streakNote(h, kind, day(n));

  test('done, rest, freeze, missed after the freeze, today still open, before day 1', () => {
    expect(note('Highlight', 0)).toEqual({ mark: 'done', title: 'Sat 12 Dec: Highlight done.', text: 'Quran for 45min. Streak +1.' });
    expect(note('Highlight', 1)).toEqual({ mark: 'rest', title: 'Sun 13 Dec: rest day.', text: 'You turned it on, so it neither counts nor breaks the streak, and the freeze stays unused.' });
    expect(note('Highlight', 3)).toEqual({
      mark: 'freeze',
      title: 'Tue 15 Dec: freeze used.',
      text: 'Highlight not done; the streak kept going but did not grow. One freeze a week, so the next miss before Sat resets it.',
    });
    expect(note('Highlight', 4)).toEqual({ mark: 'miss', title: 'Wed 16 Dec: missed.', text: "Highlight not done, and this week's freeze was already used on Tue, so the streak restarted at 0." });
    expect(note('Highlight', 6)).toEqual({ mark: 'today', title: 'Today: still open.', text: 'Do your Highlight before midnight to keep the streak.' });
    expect(note('Highlight', -1)).toEqual({ mark: 'before', title: 'Before you started using Mustamer.', text: '' });
  });

  test('the Reflect streak reads "Reflect"; a miss with no streak running is just "not done"', () => {
    expect(note('Reflect', 0)).toEqual({ mark: 'done', title: 'Sat 12 Dec: Reflect done.', text: 'Streak +1.' });
    expect(note('Reflect', 2).title).toBe('Mon 14 Dec: freeze used.');
    expect(note('Reflect', 3).text).toBe("Reflect not done, and this week's freeze was already used on Mon, so the streak restarted at 0.");
    expect(note('Reflect', 4)).toEqual({ mark: 'miss', title: 'Wed 16 Dec: missed.', text: 'Reflect not done.' });
  });

  test('day 1 without a hit is never "missed", for both streaks [D56]', () => {
    const late: History = { ...h, input: { ...h.input, firstDay: day(1), rest: new Set() } }; // day 1 = Sun, no Highlight, no Reflect
    expect(streakNote(late, 'Highlight', day(1))).toEqual({ mark: 'none', title: 'Sun 13 Dec: Highlight not done.', text: 'Day 1 never counts as a miss, so the streak just starts later.' });
    expect(streakNote(late, 'Reflect', day(1))).toEqual({ mark: 'none', title: 'Sun 13 Dec: Reflect not done.', text: 'Day 1 never counts as a miss, so the streak just starts later.' });
  });
});

test('a caught-up Reflect counts for neither the Reflect streak nor a badge [Q97 A, D54]', () => {
  const r = (n: number, caught = false) => ({ planDate: day(n), focus: 5 as const, note: '', qiyamNothing: false, completedAt: new Date(0), ...(caught && { caughtUpAt: new Date(0) }) });
  const h: History = { input: input(2), plans: [], reflections: [r(0), r(1, true), r(2)], lib: { activities: [], entries: [] } };
  expect(marks(reflectStreak(h))).toEqual(['done', 'freeze', 'done']); // day 1 caught up: a miss, the freeze holds it
  expect(reflectStreak(h).count).toBe(2);
  expect(badges(h).find((b) => b.id === 'focus-5')!.earned).toBe(false); // only 2 of the three 5/5 nights count
  expect(streakNote(h, 'Reflect', day(1)).mark).toBe('freeze');
});
