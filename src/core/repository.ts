import type { PlanDate, Weekday } from './calendar';
import type { Library } from './library';
import type { DayPlan } from './plan';
import type { Location, PrayerMethod } from './prayer';

// Data model from the spec that earlier modules don't define yet.
export type QiyamEntry = { id: string; planDate: PlanDate; activityId?: string; title: string; minutes?: number }; // [D59]
// D27 (F27, Q91): how the done Highlight went: 1 Fell short, 2 As planned, 3 Beyond it.
export type HighlightRating = 1 | 2 | 3;
// highlightRating: set when that day's Highlight was done, required then [D21, D27].
// caughtUpAt: saved by a catch-up after the night (Q97 A); it counts in Week, never for the Reflect streak or badges.
export type Reflection = { planDate: PlanDate; focus: 1 | 2 | 3 | 4 | 5; highlightRating?: HighlightRating; note: string; qiyamNothing: boolean; completedAt: Date; caughtUpAt?: Date };
export type BadgeAward = { badgeId: string; earnedOn: PlanDate; celebratedAt?: Date };
export type Sound = { id: string; kind: 'builtin' | 'imported'; name: string; file: string; durationSec: number };
export type Settings = {
  reflectTime: string; // 'HH:MM'
  reflectOverride?: { date: PlanDate; time: string };
  weeklyReviewDay: Weekday;
  weeklyReviewTime: string;
  prayerMethod: PrayerMethod;
  locationMode: 'gps' | 'manual';
  manualCity?: string;
  coordinates: Location;
  defaultSounds: { task: string; highlight: string; reflect: string }; // celebration is fixed to C2 [D47]
  installedAt?: Date; // end of first run: day one's earlier tasks are not counted [D56]
  routineSeen?: Weekday[]; // F78: weekdays whose week-1 routine was added or dismissed [D11]
};

// Storage port: JSON rows by table and key. SQLite in the app, a Map in tests.
// Date-keyed tables use 'YYYY-MM-DD' keys, so a key range is a date range.
export type Rows = {
  list(table: string, from?: string, to?: string): string[]; // data ordered by key, keys within [from, to]
  put(table: string, key: string, data: string): void;
  remove(table: string, key: string): void;
  dump(): Row[]; // every row, for the backup
  replaceAll(rows: Row[]): void; // restore: all or nothing
};
export type Row = [table: string, key: string, data: string];

export type Repository = ReturnType<typeof createRepository>;

const DATE_FIELDS = new Set(['plannedStart', 'plannedEnd', 'actualStart', 'actualEnd', 'snoozedAt', 'stillAt', 'installedAt', 'completedAt', 'celebratedAt', 'caughtUpAt']);
const parse = <T>(json: string): T => JSON.parse(json, (k, v) => (DATE_FIELDS.has(k) && typeof v === 'string' ? new Date(v) : v));

export function createRepository(rows: Rows) {
  const all = <T>(table: string, from?: string, to?: string) => rows.list(table, from, to).map((d) => parse<T>(d));
  const one = <T>(table: string, key: string): T | undefined => all<T>(table, key, key)[0];
  const put = (table: string, key: string, value: unknown) => rows.put(table, key, JSON.stringify(value));

  return {
    // Activities (soft-deleted ones included) and weekday templates; undefined before first run.
    library: () => one<Library>('library', 'main'),
    saveLibrary: (lib: Library) => put('library', 'main', lib),

    plan: (date: PlanDate) => one<DayPlan>('plans', date),
    plans: (from: PlanDate, to: PlanDate) => all<DayPlan>('plans', from, to),
    savePlan: (plan: DayPlan) => put('plans', plan.date, plan),

    qiyam: (from: PlanDate, to: PlanDate) => all<QiyamEntry[]>('qiyam', from, to).flat(),
    saveQiyam: (date: PlanDate, entries: QiyamEntry[]) => put('qiyam', date, entries), // replaces that date's entries

    reflections: (from: PlanDate, to: PlanDate) => all<Reflection>('reflections', from, to),
    saveReflection: (r: Reflection) => put('reflections', r.planDate, r),

    // DayMark: only kind 'rest' exists, so a rest day is just a key.
    restDays: () => all<PlanDate>('restDays'),
    setRestDay: (date: PlanDate, rest: boolean) => (rest ? put('restDays', date, date) : rows.remove('restDays', date)),

    // Weekly reviews done, keyed by the review day's date [D35].
    reviews: () => all<PlanDate>('reviews'),
    saveReview: (date: PlanDate) => put('reviews', date, date),

    badges: () => all<BadgeAward>('badges'),
    saveBadge: (a: BadgeAward) => put('badges', a.badgeId, a),

    sounds: () => all<Sound>('sounds'),
    saveSound: (s: Sound) => put('sounds', s.id, s),
    deleteSound: (id: string) => rows.remove('sounds', id),

    settings: () => one<Settings>('settings', 'main'),
    saveSettings: (s: Settings) => put('settings', 'main', s),
  };
}

// In-memory twin of the SQLite rows, for tests.
export function memoryRows(): Rows {
  const tables = new Map<string, Map<string, string>>();
  const table = (name: string) => tables.get(name) ?? tables.set(name, new Map()).get(name)!;
  return {
    list: (name, from = '', to = '￿') =>
      [...table(name)].filter(([k]) => k >= from && k <= to).sort(([a], [b]) => (a < b ? -1 : 1)).map(([, d]) => d),
    put: (name, key, data) => void table(name).set(key, data),
    remove: (name, key) => void table(name).delete(key),
    dump: () => [...tables].flatMap(([name, t]) => [...t].map(([k, d]): Row => [name, k, d])),
    replaceAll: (rows) => {
      tables.clear();
      for (const [name, k, d] of rows) table(name).set(k, d);
    },
  };
}
