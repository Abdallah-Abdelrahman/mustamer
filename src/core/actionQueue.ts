// A notification button tap, saved by the native delegate even while the app is closed (D55).
export type QueuedAction = {
  id: string; // notification ID `{planItemId}:{kind}:{n}`
  action: 'start' | 'snooze' | 'skip' | 'later' | 'done' | 'still'; // later: Reflect reminder pushed 30 min [D10]; done / still: the end nudge [D50]
  at: number; // epoch ms
};

// The core reads the queue on app open, saves the entries, then acks them so none are lost.
export type ActionQueuePort = {
  read(): QueuedAction[];
  ack(count: number): void;
};
