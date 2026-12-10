import { canStartAt, WEEKDAYS, type PlanDate, type Weekday } from './calendar';
import { resolveTiming, type Prayer, type PrayerTimes, type Timing } from './prayer';

export type Activity = {
  id: string;
  name: string;
  defaultDurationMin: number;
  soundId: string;
  prayer?: Prayer; // set for prayer-linked activities
  seeded: boolean;
  deletedAt?: string; // soft delete: past days keep the name [D62]
};

// Name and sound live only on the activity, so one edit reaches every template [D45].
export type TemplateEntry = {
  id: string;
  weekday: Weekday;
  activityId: string;
  timing: Timing;
  durationMin?: number; // per-weekday override [D45]
};

export type Library = { activities: Activity[]; entries: TemplateEntry[] };

// Where an entry is validated: the next date of its weekday, with that date's prayer times.
export type EntryCheck = { date: PlanDate; timeZone: string; prayers: PrayerTimes };

// shortcut: not collision-proof across devices, fine for a single-user offline app.
export const QIYAM_ERROR =
  'Midnight to Fajr is Qiyam: nothing can be planned there. Pick a time after Fajr and before midnight.';

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

const PRAYERS = [
  ['fajr', 'Fajr'],
  ['dhuhr', 'Dhuhr'],
  ['asr', 'Asr'],
  ['maghrib', 'Maghrib'],
  ['isha', 'Isha'],
] as const;

// First run: the five mandatory prayers, empty templates, nothing else [D61, D63].
export const seedLibrary = (soundId: string): Library => ({
  activities: PRAYERS.map(([prayer, name]) => ({
    id: `prayer-${prayer}`,
    name,
    defaultDurationMin: 15,
    soundId,
    prayer,
    seeded: true,
  })),
  entries: [],
});

export const liveActivities = (lib: Library) => lib.activities.filter((a) => !a.deletedAt);

type ActivityFields = Pick<Activity, 'name' | 'defaultDurationMin' | 'soundId'>;

function activityError(a: ActivityFields): string | null {
  if (!a.name.trim()) return 'Name is required.';
  if (!Number.isInteger(a.defaultDurationMin) || a.defaultDurationMin <= 0) return 'Duration must be whole minutes above 0.';
  return null;
}

export function addActivity(lib: Library, fields: ActivityFields): { lib: Library; activity: Activity } | string {
  const error = activityError(fields);
  if (error) return error;
  const activity: Activity = { ...fields, name: fields.name.trim(), id: newId(), seeded: false };
  return { lib: { ...lib, activities: [...lib.activities, activity] }, activity };
}

export function updateActivity(lib: Library, id: string, patch: Partial<ActivityFields>): Library | string {
  const current = lib.activities.find((a) => a.id === id && !a.deletedAt);
  if (!current) return 'Activity not found.';
  const next = { ...current, ...patch, name: (patch.name ?? current.name).trim() };
  const error = activityError(next);
  if (error) return error;
  return { ...lib, activities: lib.activities.map((a) => (a.id === id ? next : a)) };
}

// Weekdays whose template uses the activity, Sat-Fri, for the delete confirmation [D62].
export const usedOn = (lib: Library, activityId: string): Weekday[] =>
  WEEKDAYS.filter((d) => lib.entries.some((e) => e.weekday === d && e.activityId === activityId));

// Soft delete: drops it from every template; past plan items keep their own title.
export const deleteActivity = (lib: Library, id: string, now: Date): Library => ({
  activities: lib.activities.map((a) => (a.id === id ? { ...a, deletedAt: now.toISOString() } : a)),
  entries: lib.entries.filter((e) => e.activityId !== id),
});

// One tap saves a one-off task to the library; it keeps the default task sound [D62].
export const saveOneOff = (lib: Library, title: string, durationMin: number, defaultSoundId: string) =>
  addActivity(lib, { name: title, defaultDurationMin: durationMin, soundId: defaultSoundId });

export const entryDuration = (lib: Library, entry: TemplateEntry): number =>
  entry.durationMin ?? lib.activities.find((a) => a.id === entry.activityId)!.defaultDurationMin;

function entryError(lib: Library, e: Omit<TemplateEntry, 'id'>, check: EntryCheck): string | null {
  if (!lib.activities.some((a) => a.id === e.activityId && !a.deletedAt)) return 'Activity not found.';
  if (e.durationMin !== undefined && (!Number.isInteger(e.durationMin) || e.durationMin <= 0))
    return 'Duration must be whole minutes above 0.';
  const start = resolveTiming(check.date, e.timing, check.timeZone, check.prayers);
  // Nothing starts between midnight and Fajr, including offsets like "30 min before Fajr" [D58].
  if (!canStartAt(check.date, start, check.timeZone, () => check.prayers.fajr))
    return QIYAM_ERROR;
  return null;
}

export function addEntry(lib: Library, entry: Omit<TemplateEntry, 'id'>, check: EntryCheck): Library | string {
  return entryError(lib, entry, check) ?? { ...lib, entries: [...lib.entries, { ...entry, id: newId() }] };
}

export function updateEntry(lib: Library, id: string, patch: Partial<Omit<TemplateEntry, 'id'>>, check: EntryCheck): Library | string {
  const current = lib.entries.find((e) => e.id === id);
  if (!current) return 'Entry not found.';
  const next = { ...current, ...patch };
  return entryError(lib, next, check) ?? { ...lib, entries: lib.entries.map((e) => (e.id === id ? next : e)) };
}

export const removeEntry = (lib: Library, id: string): Library => ({ ...lib, entries: lib.entries.filter((e) => e.id !== id) });

// Copy one weekday's template over other weekdays (their old entries are replaced) [D11].
export const copyDay = (lib: Library, from: Weekday, to: Weekday[]): Library => ({
  ...lib,
  entries: [
    ...lib.entries.filter((e) => !to.includes(e.weekday) || e.weekday === from),
    ...to
      .filter((d) => d !== from)
      .flatMap((d) => lib.entries.filter((e) => e.weekday === from).map((e) => ({ ...e, id: newId(), weekday: d }))),
  ],
});
