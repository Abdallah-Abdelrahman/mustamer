import * as Notifications from 'expo-notifications';
import type { WantedNotification } from '../core/notifications';
import type { Sound } from '../core/repository';

// Makes iOS's pending alerts match the wanted list, by id [D17]. Each alert carries a signature of
// its time and content in `data`, because iOS doesn't report a custom sound's name back: a changed
// time, text or sound (same id) is scheduled again, which replaces the old one.
export async function syncNotifications(wanted: WantedNotification[], sounds: Sound[]) {
  const pending = await Notifications.getAllScheduledNotificationsAsync();
  const wantedIds = new Set(wanted.map((w) => w.id));
  for (const r of pending)
    // shortcut: alerts from the T1/T13 test screen (`test…`) are left alone, drop this with that screen in T16.
    if (!wantedIds.has(r.identifier) && !r.identifier.startsWith('test')) await Notifications.cancelScheduledNotificationAsync(r.identifier);

  const have = new Map(pending.map((r) => [r.identifier, r.content.data?.sig]));
  for (const w of wanted) {
    const sound = sounds.find((s) => s.id === w.soundId)?.file ?? 'default';
    const sig = JSON.stringify([w.at.getTime(), w.title, w.body, sound, w.category ?? '']);
    if (have.get(w.id) === sig) continue;
    try {
      await Notifications.scheduleNotificationAsync({
        identifier: w.id,
        content: { title: w.title, body: w.body, sound, categoryIdentifier: w.category, data: { sig } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: w.at },
      });
    } catch (e) {
      console.warn(`alert ${w.id} not scheduled`, e); // one bad alert (its time just passed) must not stop the rest
    }
  }
}
