import type { QueuedAction } from '../core/actionQueue';
import { planNotifications } from '../core/notifications';
import { prepareWindow } from '../core/refresh';
import type { Repository } from '../core/repository';
import { BUILTIN_SOUNDS } from '../core/sounds';
import { actionQueue } from './actionQueue';
import { syncNotifications } from './notifications';
import { systemClock } from './systemClock';

let running: Promise<QueuedAction[]> = Promise.resolve([]);

// The notification refresh [spec module 4]: on every app open, after Reflect, after any plan,
// template, sound or settings edit and after a backup restore. Runs one at a time.
// Resolves to the notification taps it applied.
export function refresh(repo: Repository): Promise<QueuedAction[]> {
  running = running.then(
    () => run(repo),
    () => run(repo),
  );
  return running.catch((e) => {
    console.warn('refresh failed', e);
    return [];
  });
}

async function run(repo: Repository): Promise<QueuedAction[]> {
  const queue = actionQueue.read();
  const input = prepareWindow(repo, queue, systemClock.now(), systemClock.timeZone);
  if (!input) return [];
  actionQueue.ack(queue.length); // only after the plans with these taps are saved
  await syncNotifications(planNotifications(input), [...BUILTIN_SOUNDS, ...repo.sounds()]);
  return queue;
}
