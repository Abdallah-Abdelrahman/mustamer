import type { Clock } from '../core/clock';

export const systemClock: Clock = {
  now: () => new Date(),
  get timeZone() {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  },
};
