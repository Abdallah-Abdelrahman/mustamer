import { requireNativeModule } from 'expo';
import type { ActionQueuePort, QueuedAction } from '../core/actionQueue';

// Swift module in modules/action-queue.
const native = requireNativeModule<{
  read(): QueuedAction[];
  ack(count: number): void;
  installSound(fromUri: string, name: string): void;
}>('ActionQueue');

export const actionQueue: ActionQueuePort = {
  read: () => native.read(),
  ack: (count) => native.ack(count),
};

// Copies a sound file into Library/Sounds, where iOS can play it as a notification sound.
export const installSound = (fromUri: string, name: string) => native.installSound(fromUri, name);
