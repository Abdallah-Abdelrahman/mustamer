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
