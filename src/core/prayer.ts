import { CalculationMethod, Coordinates, PrayerTimes as AdhanTimes } from 'adhan';
import { atLocal, formatMin, type PlanDate } from './calendar';

export type Location = { latitude: number; longitude: number };
export type PrayerMethod = keyof typeof CalculationMethod;
export type Prayer = 'fajr' | 'sunrise' | 'dhuhr' | 'asr' | 'maghrib' | 'isha';
export type PrayerTimes = Record<Prayer, Date>;

// Template timing: fixed 'HH:MM' or around a prayer, e.g. 30 min after Asr ends [D12].
export type AroundPrayer = { prayer: Prayer; offsetMin: number; before?: boolean };
export type Timing = string | AroundPrayer;
// A negative offset was saved before D12 changed and still means before.
export const isBefore = (t: AroundPrayer) => !!t.before || t.offsetMin < 0;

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

// Around a prayer never overlaps it [D12]. After: starts offset min after the prayer ends (adhan + its length).
// Before: ends offset min before the adhan, so it starts the task's length earlier still.
export function resolveTiming(date: PlanDate, timing: Timing, timeZone: string, prayers: PrayerTimes, prayerMin = 0, lengthMin = 0): Date {
  if (typeof timing === 'string') return atLocal(date, timing, timeZone);
  const off = Math.abs(timing.offsetMin);
  const adhan = prayers[timing.prayer].getTime();
  return new Date(isBefore(timing) ? adhan - (off + lengthMin) * 60_000 : adhan + (prayerMin + off) * 60_000);
}

// "15 min after Maghrib ends", "ends 15 min before Maghrib" [D12, D78].
export function aroundText(t: AroundPrayer) {
  const name = t.prayer[0].toUpperCase() + t.prayer.slice(1);
  const m = Math.abs(t.offsetMin) ? formatMin(Math.abs(t.offsetMin)) : 'right';
  return isBefore(t) ? `ends ${m} before ${name}` : `${m} after ${name} ends`;
}
