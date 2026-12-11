import { DateTime } from 'luxon';
import { drainQueue, markBefore, settle } from './actions';
import type { QueuedAction } from './actionQueue';
import { addDays, localDate, type PlanDate } from './calendar';
import { foldPrayers } from './library';
import type { PlannerInput } from './notifications';
import { buildPlan, syncTemplate, type DayPlan } from './plan';
import { prayerTimes } from './prayer';
import { dueReview, firstDay, reviewCounts } from './reflect';
import type { Repository } from './repository';

const WINDOW_DAYS = 7; // today + 6; the 64-alert budget trims the far end [D17]
const PAST_DAYS = 7; // queued taps and missed tasks of days the app wasn't opened
export const LATER_MIN = 30; // "Later" on the Reflect reminder [D10]

// Runs on every app open and after any edit: applies queued taps, settles past days, keeps the
// window's plans current and saves them, then returns the notification planner's input.
// Undefined before first run (nothing is read from the queue then).
export function prepareWindow(repo: Repository, queue: QueuedAction[], now: Date, timeZone: string): PlannerInput | undefined {
  const settings = repo.settings();
  const stored = repo.library();
  if (!settings || !stored) return undefined;
  const lib = foldPrayers(stored); // v1.0 prayers into the Prayers block, once [D71]
  if (lib !== stored) repo.saveLibrary(lib);
  const prayersOn = (date: PlanDate) => prayerTimes(date, settings.coordinates, settings.prayerMethod);
  const today = localDate(now, timeZone);

  // A "Later" tap moves that date's Reflect reminder; the native delegate already rescheduled it.
  for (const q of queue.filter((q) => q.action === 'later')) {
    const time = DateTime.fromMillis(q.at + LATER_MIN * 60_000, { zone: timeZone }).toFormat('HH:mm');
    settings.reflectOverride = { date: q.id.split(':')[0], time };
    repo.saveSettings(settings);
  }

  const window = Array.from({ length: WINDOW_DAYS }, (_, i) => addDays(today, i)).map((date) => {
    const ctx = { date, lib, prayers: prayersOn(date), timeZone };
    const existing = repo.plan(date);
    // Template edits reach every plan's untouched items; today's projected plan is built when the day starts [D25].
    return date === today && existing?.status !== 'built' ? (buildPlan(existing, ctx) as DayPlan) : syncTemplate(existing, ctx);
  });
  const past = repo.plans(addDays(today, -PAST_DAYS), addDays(today, -1));
  const installed = settings.installedAt && localDate(settings.installedAt, timeZone);
  const plans = drainQueue([...past, ...window], queue.filter((q) => q.action !== 'later'))
    .map((p) => (p.date === installed ? markBefore(p, settings.installedAt!) : p)) // day one [D56]
    .map((p) => settle(p, now, timeZone));
  plans.forEach((p) => repo.savePlan(p));

  const reviewed = repo.reviews();
  const due = dueReview(today, settings.weeklyReviewDay, reviewed);
  const first = firstDay(repo);
  return {
    now,
    timeZone,
    plans: plans.filter((p) => p.date >= addDays(today, -1)), // yesterday: a Reflect reminder after midnight
    lib,
    fajrOf: (date) => prayersOn(date).fajr,
    sounds: settings.defaultSounds,
    reflectTime: settings.reflectTime,
    reflectOverride: settings.reflectOverride,
    reflectedDates: repo.reflections(addDays(today, -1), addDays(today, WINDOW_DAYS)).map((r) => r.planDate),
    weeklyReviewDay: settings.weeklyReviewDay,
    weeklyReviewTime: settings.weeklyReviewTime,
    reviewedDates: reviewed,
    firstDay: first,
    overdueReview: due && reviewCounts(due, first) ? due : undefined,
  };
}
