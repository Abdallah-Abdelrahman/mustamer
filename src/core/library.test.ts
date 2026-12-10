import { atLocal } from './calendar';
import { addEntry, seedLibrary, type EntryCheck } from './library';
import type { Timing } from './prayer';

const tz = 'Africa/Cairo';
const date = '2026-12-12';
const t = (hhmm: string) => atLocal(date, hhmm, tz);
const check: EntryCheck = {
  date,
  timeZone: tz,
  prayers: { fajr: t('05:00'), sunrise: t('06:30'), dhuhr: t('11:50'), asr: t('14:40'), maghrib: t('17:00'), isha: t('18:20') },
};
const lib = seedLibrary('S1');
const entry = (timing: Timing) =>
  addEntry(lib, { weekday: 'sat', activityId: 'prayer-fajr', timing }, check);

test('template entries cannot start between midnight and Fajr', () => {
  expect(entry('03:00')).toMatch(/Qiyam/);
  expect(entry({ prayer: 'fajr', offsetMin: -30 })).toMatch(/Qiyam/);
  expect(entry({ prayer: 'isha', offsetMin: 6 * 60 })).toMatch(/Qiyam/); // 00:20, next date's Qiyam slot
  expect(typeof entry({ prayer: 'fajr', offsetMin: 0 })).toBe('object');
  expect(typeof entry('23:30')).toBe('object');
});
