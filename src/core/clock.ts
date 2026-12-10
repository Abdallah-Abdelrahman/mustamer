// The core never reads the system time; "now" and the time zone are injected.
export type Clock = {
  now(): Date;
  timeZone: string; // IANA, e.g. "Africa/Cairo"
};

export const fixedClock = (iso: string, timeZone: string): Clock => ({
  now: () => new Date(iso),
  timeZone,
});
