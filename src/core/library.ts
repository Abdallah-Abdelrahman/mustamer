import { addDays, canStartAt, localTime, weekday, WEEKDAYS, weekStart, type PlanDate, type Weekday } from './calendar';
import type { DayPlan, PlanItem } from './plan';
import type { Settings } from './repository';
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

export const ADHAN_SOUND = 'a1';
export const JUMUAH_ID = 'prayer-jumuah';

// The Prayers block [D71-D76]: the five prayers plus Jumu'ah, kept as hidden activities so history and
// Fajr x7 keep their ids. Default sound is the adhan; Jumu'ah replaces Dhuhr on Fridays.
const prayerActivities = (): Activity[] => [
  ...PRAYERS.map(([prayer, name]) => ({ id: `prayer-${prayer}`, name, defaultDurationMin: 15, soundId: ADHAN_SOUND, prayer, seeded: true })),
  { id: JUMUAH_ID, name: "Jumu'ah", defaultDurationMin: 45, soundId: ADHAN_SOUND, prayer: 'dhuhr', seeded: true },
];

// First run: the Prayers block, empty templates, nothing else [D61, D71].
export const seedLibrary = (): Library => ({ activities: prayerActivities(), entries: [] });

// The block's prayers in time order, as that weekday has them [D72, D76].
export const prayersOn = (lib: Library, day: Weekday): Activity[] =>
  lib.activities.filter((a) => a.prayer && a.id !== (day === 'fri' ? 'prayer-dhuhr' : JUMUAH_ID));

// The block on every weekday, as template entries at each prayer's own time. Not in `entries`, so it
// can't be removed from a template or copied [D71].
export const blockEntries = (lib: Library, day: Weekday): TemplateEntry[] =>
  prayersOn(lib, day).map((a) => ({ id: a.id, weekday: day, activityId: a.id, timing: { prayer: a.prayer!, offsetMin: 0 } }));

// v1.0 libraries had the five prayers as plain activities with template entries [D63]. Their entries fold
// into the block, the adhan becomes the block sound and Jumu'ah is added; past plan items are untouched.
export function foldPrayers(lib: Library): Library {
  const stale = (e: TemplateEntry) => lib.activities.some((a) => a.id === e.activityId && a.prayer);
  const entries = lib.entries.filter((e) => !stale(e));
  if (lib.activities.some((a) => a.id === JUMUAH_ID)) return entries.length === lib.entries.length ? lib : { ...lib, entries };
  const block = prayerActivities().map((p) => ({ ...p, ...lib.activities.find((a) => a.id === p.id), soundId: ADHAN_SOUND, deletedAt: undefined }));
  return { activities: [...block, ...lib.activities.filter((a) => !a.prayer)], entries };
}

// A prayer's length from the Prayers block; Jumu'ah's on Fridays [D12, D76].
export const prayerLength = (lib: Library, date: PlanDate, prayer: Prayer) =>
  prayersOn(lib, weekday(date)).find((a) => a.prayer === prayer)?.defaultDurationMin ?? 0;

// Where a fixed or around-a-prayer time starts on that date, for a task of `lengthMin` [D12].
export const startAt = (lib: Library, check: EntryCheck, timing: Timing, lengthMin: number) =>
  resolveTiming(check.date, timing, check.timeZone, check.prayers, typeof timing === 'object' ? prayerLength(lib, check.date, timing.prayer) : 0, lengthMin);

// Your own activities: the Prayers block is shown as one item of its own [D71].
export const liveActivities = (lib: Library) => lib.activities.filter((a) => !a.deletedAt && !a.prayer);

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

export const entryDuration = (lib: Library, entry: Pick<TemplateEntry, 'activityId' | 'durationMin'>): number =>
  entry.durationMin ?? lib.activities.find((a) => a.id === entry.activityId)!.defaultDurationMin;

function entryError(lib: Library, e: Omit<TemplateEntry, 'id'>, check: EntryCheck): string | null {
  if (!lib.activities.some((a) => a.id === e.activityId && !a.deletedAt)) return 'Activity not found.';
  if (e.durationMin !== undefined && (!Number.isInteger(e.durationMin) || e.durationMin <= 0))
    return 'Duration must be whole minutes above 0.';
  const start = startAt(lib, check, e.timing, entryDuration(lib, e));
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

// D11 (F77, F78): a task into its weekday's template: its own entry is updated, or a new one added. A task not in
// the library takes the activity of the same name, or is saved to the library first [D62]. The length is a
// per-weekday override only when it differs from the activity's [D45].
export type TemplateTask = { entryId?: string; activityId?: string; title: string; timing: Timing; lengthMin: number };
export function toTemplate(lib: Library, check: EntryCheck, t: TemplateTask, soundId: string): { lib: Library; entryId: string; activityId: string } | string {
  let next = lib;
  let activityId = t.activityId ?? liveActivities(lib).find((a) => a.name === t.title.trim())?.id;
  if (!activityId) {
    const r = saveOneOff(lib, t.title, t.lengthMin, soundId);
    if (typeof r === 'string') return r;
    [next, activityId] = [r.lib, r.activity.id];
  }
  const own = next.activities.find((a) => a.id === activityId)?.defaultDurationMin;
  const fields = { weekday: weekday(check.date), activityId, timing: t.timing, durationMin: t.lengthMin === own ? undefined : t.lengthMin };
  const entry = next.entries.find((e) => e.id === t.entryId);
  const r = entry ? updateEntry(next, entry.id, fields, check) : addEntry(next, fields, check);
  return typeof r === 'string' ? r : { lib: r, entryId: entry?.id ?? r.entries.at(-1)!.id, activityId };
}

// D11 (F78): week 1 is the first full Saturday-to-Friday week from day 1 [D30].
export const weekOne = (firstDay: PlanDate): PlanDate => (weekday(firstDay) === 'sat' ? firstDay : addDays(weekStart(firstDay), 7));

const MIN = 60_000;
const span = (from?: Date, to?: Date) => (from && to ? Math.round((+to - +from) / MIN) : 0);
const keyOf = (i: PlanItem) => i.activityId ?? i.title.trim();

// D11 (F78): a weekday's routine from what was started on it in week 1, with its time and length (around a prayer
// kept). Ticked, except one-offs started only once that week. Prayers, the Highlight and template items are left out.
export type RoutineRow = TemplateTask & { ticked: boolean };
export function routineFrom(week: DayPlan[], day: Weekday, timeZone: string): RoutineRow[] {
  const started = week.flatMap((p) => p.items).filter((i) => i.actualStart && !i.activityId?.startsWith('prayer-') && !i.isHighlight && !i.entryId);
  return started
    .filter((i) => weekday(i.planDate) === day)
    .map((i) => ({
      activityId: i.activityId,
      title: i.title,
      timing: i.timing ?? localTime(i.actualStart!, timeZone),
      lengthMin: span(i.actualStart, i.actualEnd) || span(i.plannedStart, i.plannedEnd) || 30,
      ticked: !!i.activityId || started.filter((x) => keyOf(x) === keyOf(i)).length > 1,
    }));
}

// Add N: the ticked rows go into that weekday's template.
export const addRoutine = (lib: Library, check: EntryCheck, rows: RoutineRow[], soundId: string): Library | string =>
  rows
    .filter((r) => r.ticked)
    .reduce<Library | string>((l, r) => {
      if (typeof l === 'string') return l;
      const out = toTemplate(l, check, r, soundId);
      return typeof out === 'string' ? out : out.lib;
    }, lib);

// F78 (D11): the routine is offered once week 1 is over (its Friday is final), for each weekday not yet answered,
// when something was started on it. `from` is that weekday's date in week 1.
export function routineOffer(
  day: Weekday,
  firstDay: PlanDate | undefined,
  seen: Weekday[] = [],
  isFinal: (d: PlanDate) => boolean,
  plansOf: (from: PlanDate, to: PlanDate) => DayPlan[],
  timeZone: string,
): { from: PlanDate; rows: RoutineRow[] } | undefined {
  if (!firstDay || seen.includes(day)) return undefined;
  const start = weekOne(firstDay);
  const fri = addDays(start, 6);
  if (!isFinal(fri)) return undefined;
  const rows = routineFrom(plansOf(start, fri), day, timeZone);
  return rows.length ? { from: addDays(start, WEEKDAYS.indexOf(day)), rows } : undefined;
}

// Add or Cancel answers a weekday's routine for good.
export const routineAnswered = (st: Settings, day: Weekday): Settings => ({ ...st, routineSeen: [...(st.routineSeen ?? []), day] });
