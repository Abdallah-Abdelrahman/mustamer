import { requireNativeModule } from 'expo';
import type { ActionQueuePort, QueuedAction } from '../core/actionQueue';

// Swift module in modules/action-queue.
const native = requireNativeModule<{
  read(): QueuedAction[];
  ack(count: number): void;
}>('ActionQueue');

export const actionQueue: ActionQueuePort = {
  read: () => native.read(),
  ack: (count) => native.ack(count),
};

