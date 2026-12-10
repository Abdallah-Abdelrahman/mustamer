import { Accuracy, getCurrentPositionAsync, getLastKnownPositionAsync, requestForegroundPermissionsAsync } from 'expo-location';
import type { Location } from '../core/prayer';

// The phone's position for prayer times. Undefined if permission is refused or there's no fix:
// then the manual country + city list is used [D18].
export async function gpsLocation(): Promise<Location | undefined> {
  if (!(await requestForegroundPermissionsAsync()).granted) return undefined;
  const fix =
    (await getCurrentPositionAsync({ accuracy: Accuracy.Low }).catch(() => null)) ?? (await getLastKnownPositionAsync());
  return fix ? { latitude: fix.coords.latitude, longitude: fix.coords.longitude } : undefined;
}
