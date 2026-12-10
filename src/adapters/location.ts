import { Accuracy, getCurrentPositionAsync, getLastKnownPositionAsync, requestForegroundPermissionsAsync } from 'expo-location';
import { localDate } from '../core/calendar';
import { prayerTimes, type Location, type PrayerTimes } from '../core/prayer';
import type { Repository } from '../core/repository';

// The phone's position for prayer times. Undefined if permission is refused or there's no fix:
// then the manual country + city list is used [D18].
export async function gpsLocation(): Promise<Location | undefined> {
  if (!(await requestForegroundPermissionsAsync()).granted) return undefined;
  const fix =
    (await getCurrentPositionAsync({ accuracy: Accuracy.Low }).catch(() => null)) ?? (await getLastKnownPositionAsync());
  return fix ? { latitude: fix.coords.latitude, longitude: fix.coords.longitude } : undefined;
}

// In GPS mode, re-read the position on open. It's saved (and the refresh re-plans) only when it moves a
// prayer time by a minute or more, so small drifts don't touch the plans [D18]. Manual mode: nothing.
export async function followGps(repo: Repository, now: Date, timeZone: string): Promise<void> {
  const st = repo.settings();
  if (st?.locationMode !== 'gps') return;
  const loc = await gpsLocation().catch(() => undefined);
  if (!loc) return;
  const date = localDate(now, timeZone);
  const was = prayerTimes(date, st.coordinates, st.prayerMethod);
  const is = prayerTimes(date, loc, st.prayerMethod);
  if ((Object.keys(was) as (keyof PrayerTimes)[]).some((k) => was[k].getTime() !== is[k].getTime()))
    repo.saveSettings({ ...st, coordinates: loc });
}
