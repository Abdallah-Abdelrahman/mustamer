import { addDays, weekStart, type PlanDate } from './calendar';

// Week strip states [D31]. 'none' = day 1 without a hit: never a miss [D56].
export type Mark = 'done' | 'freeze' | 'rest' | 'miss' | 'today' | 'none';

export type StreakInput = {
  firstDay: PlanDate; // day 1 of using the app
  today: PlanDate;
  openDates: PlanDate[]; // not final yet (today, and yesterday until Fajr): never break a streak
  rest: Set<PlanDate>;
};

export type Streak = {
  count: number;
  marks: Map<PlanDate, Mark>;
  countOn: Map<PlanDate, number>; // count after each day, for badges
  freezeUsedThisWeek: boolean;
};

// Every date from day 1 is walked, so a day the app was never opened is simply a miss [S78].
export function streak(input: StreakInput, hits: Set<PlanDate>): Streak {
  const marks = new Map<PlanDate, Mark>();
  const countOn = new Map<PlanDate, number>();
  const frozenWeeks = new Set<PlanDate>();
  let count = 0;
  let afterFreeze = false;
  for (let d = input.firstDay; d <= input.today; d = addDays(d, 1)) {
    const open = input.openDates.includes(d);
    let mark: Mark;
    if (input.rest.has(d)) mark = 'rest'; // skipped entirely [D28]
    else if (hits.has(d)) {
      count++;
      afterFreeze = false;
      mark = open ? 'today' : 'done';
    } else if (open) mark = 'today';
    else if (d === input.firstDay) mark = 'none';
    // One freeze per streak per Sat-Fri week of the missed day; it adds 0, and covers only the first miss of a gap [D56].
    else if (count > 0 && !afterFreeze && !frozenWeeks.has(weekStart(d))) {
      frozenWeeks.add(weekStart(d));
      afterFreeze = true;
      mark = 'freeze';
    } else {
      count = 0;
      afterFreeze = false;
      mark = 'miss';
    }
    marks.set(d, mark);
    countOn.set(d, count);
  }
  return { count, marks, countOn, freezeUsedThisWeek: frozenWeeks.has(weekStart(input.today)) };
}
