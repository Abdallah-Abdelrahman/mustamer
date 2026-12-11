import { CalculationMethod, Coordinates, PrayerTimes as AdhanTimes } from 'adhan';
import { atLocal, type PlanDate } from './calendar';

export type Location = { latitude: number; longitude: number };
export type PrayerMethod = keyof typeof CalculationMethod;
export type Prayer = 'fajr' | 'sunrise' | 'dhuhr' | 'asr' | 'maghrib' | 'isha';
export type PrayerTimes = Record<Prayer, Date>;

// Template timing: fixed 'HH:MM' or relative to a prayer, e.g. 30 min after Asr [D12].
export type Timing = string | { prayer: Prayer; offsetMin: number };

// The method follows the country; anything else gets Muslim World League [D18, F2].
export const methodFor = (country: string | undefined): PrayerMethod =>
  country === 'Saudi Arabia' ? 'UmmAlQura' : country === 'Qatar' ? 'Qatar' : country === 'Egypt' || country === 'Sudan' ? 'Egyptian' : 'MuslimWorldLeague';

export function prayerTimes(date: PlanDate, location: Location, method: PrayerMethod): PrayerTimes {
  const [y, m, d] = date.split('-').map(Number);
  // adhan reads only the Date's local year/month/day and returns absolute instants.
  const t = new AdhanTimes(
    new Coordinates(location.latitude, location.longitude),
    new Date(y, m - 1, d),
    CalculationMethod[method](),
  );
  return { fajr: t.fajr, sunrise: t.sunrise, dhuhr: t.dhuhr, asr: t.asr, maghrib: t.maghrib, isha: t.isha };
}

export const resolveTiming = (date: PlanDate, timing: Timing, timeZone: string, prayers: PrayerTimes): Date =>
  typeof timing === 'string'
    ? atLocal(date, timing, timeZone)
    : new Date(prayers[timing.prayer].getTime() + timing.offsetMin * 60_000);
