import { DateTime } from 'luxon';

// A plan's date, 'YYYY-MM-DD'. Items belong to their plan's date, not the calendar date they fall on.
export type PlanDate = string;

// Weeks run Saturday to Friday [D30].
export const WEEKDAYS = ['sat', 'sun', 'mon', 'tue', 'wed', 'thu', 'fri'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

// Fajr of a plan date, as an instant. Callers pass one built from the prayer resolver.
export type FajrOf = (date: PlanDate) => Date;

const naive = (date: PlanDate) => DateTime.fromISO(date, { zone: 'utc' });

export const localDate = (instant: Date, timeZone: string): PlanDate =>
  DateTime.fromJSDate(instant, { zone: timeZone }).toISODate()!;

// "06:12": the wall-clock time of an instant in a zone.
export const localTime = (instant: Date, timeZone: string): string => DateTime.fromJSDate(instant, { zone: timeZone }).toFormat('HH:mm');

export const addDays = (date: PlanDate, days: number): PlanDate =>
  naive(date).plus({ days }).toISODate()!;

// Luxon weekdays are Mon=1..Sun=7; shift so Sat=0.
export const weekday = (date: PlanDate): Weekday => WEEKDAYS[(naive(date).weekday + 1) % 7];

export const weekStart = (date: PlanDate): PlanDate =>
  addDays(date, -WEEKDAYS.indexOf(weekday(date)));

// Wall-clock time on a date in a zone. The weekday is resolved first (the date is given);
// a time that falls in a DST gap moves to the next valid minute.
export function atLocal(date: PlanDate, hhmm: string, timeZone: string): Date {
  for (let wall = DateTime.fromISO(`${date}T${hhmm}`, { zone: 'utc' }); ; wall = wall.plus({ minutes: 1 })) {
    const text = wall.toFormat("yyyy-MM-dd'T'HH:mm");
    const t = DateTime.fromISO(text, { zone: timeZone });
    if (t.toFormat("yyyy-MM-dd'T'HH:mm") === text) return t.toJSDate();
  }
}

// Day cutoff is midnight: pending tasks of `date` become missed at this instant [D51].
export const dayCutoff = (date: PlanDate, timeZone: string): Date =>
  atLocal(addDays(date, 1), '00:00', timeZone);

// A date is the Qiyam slot (00:00-Fajr) plus the day (Fajr-24:00). Items may only start in the day [D52, D53, D58].
export const canStartAt = (date: PlanDate, start: Date, timeZone: string, fajrOf: FajrOf): boolean =>
  start >= fajrOf(date) && start < dayCutoff(date, timeZone);

// Which plan date a Reflect done now counts for: before today's Fajr it is still the day before [D54].
export function reflectDate(now: Date, timeZone: string, fajrOf: FajrOf): PlanDate {
  const today = localDate(now, timeZone);
  return now < fajrOf(today) ? addDays(today, -1) : today;
}

// A plan day is final once its Reflect is done or the next Fajr has passed.
export const isFinal = (date: PlanDate, reflectDone: boolean, now: Date, fajrOf: FajrOf): boolean =>
  reflectDone || now >= fajrOf(addDays(date, 1));

// Names come from these tables, not Intl: Hermes on iOS gives Luxon null names ("null 20 null") [D31, F84].
const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']; // Luxon weekday 1..7
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// "Thursday", in English whatever the phone's locale.
export const dayName = (d: PlanDate): string => DAY_NAMES[DateTime.fromISO(d).weekday - 1];
// "Thu 17 Dec", in English whatever the phone's locale.
export const dayDate = (d: PlanDate): string => {
  const t = DateTime.fromISO(d);
  return `${DAY_NAMES[t.weekday - 1].slice(0, 3)} ${t.day} ${MONTHS[t.month - 1]}`;
};

// Every duration in UI text, no space before the unit: "45min", "1h 30min", "2h" [D78, F9].
export const formatMin = (min: number): string => {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h === 0 ? `${m}min` : m === 0 ? `${h}h` : `${h}h ${m}min`;
};
// F34 (D22): the Hours tile in whole hours, rounded: "38h". Exact minutes stay in the chart.
export const formatHours = (min: number): string => `${Math.round(min / 60)}h`;

// F81 (D30): one month of the week picker. Each row is a Sat to Fri week; weeks from the one holding day 1 up to
// this week can be picked. `prev` / `next` are the months the arrows go to, from day 1's month to this month.
export function pickerMonth(month: string, firstDay: PlanDate, today: PlanDate) {
  const m = DateTime.fromISO(`${month}-01`, { zone: 'utc' });
  const end = m.endOf('month').toISODate()!;
  const thisWeek = weekStart(today);
  const weeks: { start: PlanDate; open: boolean }[] = [];
  for (let w = weekStart(`${month}-01`); w <= end; w = addDays(w, 7)) weeks.push({ start: w, open: w <= thisWeek && addDays(w, 6) >= firstDay });
  const shift = (n: number) => m.plus({ months: n }).toFormat('yyyy-MM');
  return { weeks, prev: month > firstDay.slice(0, 7) ? shift(-1) : undefined, next: month < today.slice(0, 7) ? shift(1) : undefined };
}
