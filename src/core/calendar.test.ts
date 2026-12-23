import { atLocal, canStartAt, dayCutoff, dayDate, dayName, formatHours, formatMin, isFinal, pickerMonth, reflectDate, weekStart, weekday } from './calendar';

const tz = 'Africa/Cairo';
const fajrOf = (date: string) => atLocal(date, '05:00', tz);
const at = (date: string, hhmm: string) => atLocal(date, hhmm, tz);

test('durations read as h and min, no space before the unit [D78]', () => {
  expect([0, 45, 60, 90, 578].map(formatMin)).toEqual(['0min', '45min', '1h', '1h 30min', '9h 38min']);
  expect([0, 29, 30, 2265, 1285].map(formatHours)).toEqual(['0h', '0h', '1h', '38h', '21h']); // F34: whole hours
});

test('weeks run Saturday to Friday', () => {
  expect(weekday('2026-12-12')).toBe('sat');
  expect(weekday('2026-12-18')).toBe('fri');
  expect(weekStart('2026-12-18')).toBe('2026-12-12');
  expect(weekStart('2026-12-12')).toBe('2026-12-12');
});

describe('missed at midnight', () => {
  test('the cutoff is local midnight at the end of the date', () => {
    expect(dayCutoff('2026-12-10', tz)).toEqual(at('2026-12-11', '00:00'));
    expect(dayCutoff('2026-12-10', tz).toISOString()).toBe('2026-12-10T22:00:00.000Z');
  });

  test('when midnight falls in a DST gap the cutoff is the next valid minute', () => {
    // Egypt jumps 00:00 -> 01:00 on the last Friday of April.
    expect(dayCutoff('2026-04-23', tz).toISOString()).toBe('2026-04-23T22:00:00.000Z');
  });
});

describe('Reflect after midnight counts for the day before', () => {
  test('evening Reflect counts for today', () => {
    expect(reflectDate(at('2026-12-10', '21:30'), tz, fajrOf)).toBe('2026-12-10');
  });

  test('a Reflect between midnight and Fajr counts for the previous date', () => {
    expect(reflectDate(at('2026-12-11', '00:30'), tz, fajrOf)).toBe('2026-12-10');
    expect(reflectDate(at('2026-12-11', '04:59'), tz, fajrOf)).toBe('2026-12-10');
  });

  test('from Fajr on, it counts for the new date', () => {
    expect(reflectDate(at('2026-12-11', '05:00'), tz, fajrOf)).toBe('2026-12-11');
  });

  test('a day is final once Reflected or once the next Fajr passes', () => {
    expect(isFinal('2026-12-10', false, at('2026-12-11', '04:59'), fajrOf)).toBe(false);
    expect(isFinal('2026-12-10', true, at('2026-12-10', '21:30'), fajrOf)).toBe(true);
    expect(isFinal('2026-12-10', false, at('2026-12-11', '05:00'), fajrOf)).toBe(true);
  });
});

test('nothing is planned between 00:00 and Fajr', () => {
  const d = '2026-12-10';
  expect(canStartAt(d, at(d, '00:00'), tz, fajrOf)).toBe(false);
  expect(canStartAt(d, at(d, '04:30'), tz, fajrOf)).toBe(false);
  expect(canStartAt(d, at(d, '05:00'), tz, fajrOf)).toBe(true);
  expect(canStartAt(d, at(d, '23:59'), tz, fajrOf)).toBe(true);
  // After midnight is the next date's Qiyam slot.
  expect(canStartAt(d, at('2026-12-11', '00:10'), tz, fajrOf)).toBe(false);
});

test('the week picker: Sat to Fri rows from the week of day 1 up to this week; months from day 1 to now [D30, F81]', () => {
  // Day 1 is Wed 25 Nov 2026, today is Tue 15 Dec.
  const dec = pickerMonth('2026-12', '2026-11-25', '2026-12-15');
  expect(dec.weeks.map((w) => [w.start, w.open])).toEqual([
    ['2026-11-28', true],
    ['2026-12-05', true],
    ['2026-12-12', true], // this week
    ['2026-12-19', false], // after this week
    ['2026-12-26', false],
  ]);
  expect([dec.prev, dec.next]).toEqual(['2026-11', undefined]);
  const nov = pickerMonth('2026-11', '2026-11-25', '2026-12-15');
  expect(nov.weeks.map((w) => w.open)).toEqual([false, false, false, true, true]); // the week holding day 1 opens
  expect([nov.prev, nov.next]).toEqual([undefined, '2026-12']);
});

test('day names never come from Intl: Hermes on iOS has none ("null 20 null") [D31, F84]', () => {
  const real = Intl.DateTimeFormat;
  const spy = jest.spyOn(Intl, 'DateTimeFormat').mockImplementation(((...args: ConstructorParameters<typeof Intl.DateTimeFormat>) => {
    const f = new real(...args);
    // Like Hermes: the numbers work, the names don't.
    return Object.assign(Object.create(f), { formatToParts: (d?: Date) => f.formatToParts(d).map((p) => (['weekday', 'month'].includes(p.type) ? { ...p, value: null } : p)) });
  }) as unknown as typeof Intl.DateTimeFormat);
  try {
    expect([dayDate('2026-12-20'), dayDate('2026-12-17'), dayName('2026-12-19')]).toEqual(['Sun 20 Dec', 'Thu 17 Dec', 'Saturday']);
  } finally {
    spy.mockRestore();
  }
});
