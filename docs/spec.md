---
type: project-spec
project: make-time-app
app: Mustamer
status: approved v3.1 (D1-D67; 1-week build, manual testing)
source: decisions.md D1-D67
tags: [project, make-time-app, spec]
---

# Mustamer (مستمر) v1 spec

This spec is built from the grilling decision log (`decisions.md`, D1-D67). A `[D#]` tag points to the decision behind a statement. Mockups are in `mockups/` and sound samples in `mockups/sounds/`.

## Problem Statement

My days fill up with reactive work, and the thing that matters most often doesn't get done. I already plan around fixed anchors like the five prayers, the gym and work blocks. I have no tool that:

- holds one daily Highlight in front of me
- tells me, with sounds I chose, when each planned activity starts
- shows how far the day I lived drifted from the day I planned
- makes me look back each evening and each week at what I skipped and why

Generic reminder apps don't know about prayer times, don't compare the plan with what actually happened, and give me nothing that rewards staying consistent. I want an app that only I use, on my iPhone, with no account and no server.

## Solution

Mustamer is a personal iPhone app based on the *Make Time* method: Highlight, then Reflect. Laser and Energize come later [D5]. It's built with Expo / React Native, runs fully offline and keeps all data on the phone [D2, D8]. It's installed for free with iloader and a free Apple ID [D3].

- **Plan:** each weekday has a routine template built from a shared activity library [D11, D45]. Activities can be at a fixed time or tied to a prayer, for example "Gym 30 min after Asr". Prayer times are calculated offline from the phone's location [D12, D18]. Each evening I pick tomorrow's Highlight, and the app builds tomorrow's plan from the weekday template, the tasks I chose to move to tomorrow and the new Highlight [D6, D25].
- **Act:** every task sends a heads-up 5 minutes before, an alert at start time with Start / Snooze 10 min / Skip buttons, and one nudge 10 minutes after start if I haven't tapped Start [D7, D13]. That's at most three alerts per task, then silence. The buttons save my tap without opening the app, and a started task is marked done at its planned end [D50, D55]. Each activity plays its own sound, which can be built-in or imported from my phone [D9, D46, D49].
- **Review:** the Today board has three swipeable tabs [D14, D23]:
  - Plan: a timeline with the Highlight pinned at the top
  - Action: what actually happened, and how far it drifted from the plan
  - Review: what was skipped, why, and whether to move it to tomorrow
- **Reflect:** one evening flow at a time I choose [D10, D21]:
  1. review skipped tasks and their reasons (a Highlight never started is one of them)
  2. move tasks to tomorrow
  3. how did it go: rate the Highlight if it was done, and my focus
  4. record what happened in Qiyam (the midnight-to-Fajr slot), or that nothing did
  5. pick tomorrow's Highlight
  A Reflect any time before Fajr counts for the day before [D54, D59]. On Friday, the weekly review runs as the last step [D22, D35].
  A missed night can be caught up for 2 more days: reasons (moves go to today), how it went and Qiyam, with no tomorrow's Highlight and no streak or badge credit [D54, Q97 A].
- **Day boundary:** a day runs from Fajr to midnight. Midnight to Fajr is **Qiyam** (قيام): nothing is planned there, it's only recorded in Reflect [D52, D53, D58].
- **Keep going:**
  - a Highlight streak and a Reflect streak, with a weekly freeze and rest days [D27, D28]
  - about 10 badges, shown as round jars that fill with liquid as I make progress [D29, D33, D34]
  - a full-screen celebration with a sparkle sound when I earn a badge [D32, D44, D47]

## User Stories

### Setup and first run
1. As the user, I want to install Mustamer by sideloading an unsigned IPA with iloader from my laptop, so that I don't have to pay for an Apple developer account [D1, D3].
2. As the user, I want first-run setup to ask for notification permission and explain why, so that alerts work from day one.
3. As the user, I want first-run setup to ask for location permission for prayer times, with a manual country and city option if I decline, so that prayer-linked activities have correct times [D18].
4. As the user, I want to choose a prayer calculation method during setup, so that the times match my local masjid [D43].
5. As the user, I want to create my first activities during setup, each with a name, default duration and notification sound, so that templates can use them right away [D45].
6. As the user, I want to hear each sound while I choose it, so that I pick sounds I'll actually notice [D45, D49].
7. As the user, I want to set my evening Reflect time and weekly review day and time during setup, so that the evening flow starts on day one [D10, D35].
8. As the user, I want to skip any optional setup step and finish it later in Settings or Templates, so that setup never blocks me.

### Activity library and templates
9. As the user, I want to define an activity once, with its name, default duration and sound, so that I can reuse it across days [D45].
10. As the user, I want to edit an activity's sound or name in one place and have every template that uses it update, so that I don't edit seven days by hand [D45].
11. As the user, I want one routine template for each weekday, so that different days can have different routines [D11].
12. As the user, I want to add an activity to a weekday template at a fixed time, for example 13:00, so that fixed routines repeat [D11].
13. As the user, I want to add an activity at a prayer-relative time, for example "30 min after Asr" or "at Fajr", so that it follows the prayer schedule as it shifts [D12].
14. As the user, I want to override an activity's duration within one template, so that "Gym" can be 45 min on Saturday and 30 min on Monday [D45].
15. As the user, I want to copy one day's template to other days, so that similar days take seconds to set up [D11].
16. As the user, I want the five prayers as one built-in **Prayers block**, pinned on every weekday's template, that can't be deleted or copied away, so that I never have to set them up [D71]. In Plan and Action it expands into Fajr, Dhuhr, Asr, Maghrib and Isha at their calculated times [D72]. The length of each prayer is set inside the block (default 15 min) [D73]. On Fridays, Dhuhr is Jumu'ah at the same time, 45 min by default [D76]. The block's sound is the built-in Adhan by default and can be swapped for an imported clip [D74]. Other activities can still be placed around a prayer. Templates start empty apart from the block, and nothing else is pre-filled [D61]. Prayers count like tasks: Start, Skip, missed, Reflect, Zero-Skip Day and Fajr x7 [D77].
86. As the user, I want to delete an activity after a confirmation that shows where it's used (for example "used on Sat, Mon, Wed"), which removes it from those templates and future plans while past days keep it under its old name, so that cleanup never breaks my history or stats [D62].

### Daily plan (Plan tab)
17. As the user, I want tomorrow's plan built automatically when I finish Reflect, from the weekday template, the tasks I moved and the new Highlight, so that I only adjust the plan instead of building it [D25].
18. As the user, I want today's plan shown as a timeline with start and end times, so that I see my day at a glance [D14, D23].
19. As the user, I want the Highlight pinned at the top of Plan with its time slot, so that the day's priority is always visible [D24].
20. As the user, I want to see tasks moved from yesterday in an "unscheduled" area until I give them a time, so that they're never silently dropped [D20].
21. As the user, I want to add, edit, move or delete a single task in today's or tomorrow's plan without changing the template, so that one-off changes stay one-off [D25].
22. As the user, I want to add a one-off task that isn't in my activity library, so that unusual things fit in the plan [D61]. It uses the default task sound and normal alerts, and one tap saves it to the library for reuse [D62].
23. As the user, I want to mark tomorrow or any future day as a rest day, so that streaks aren't affected by travel or illness [D28].
24. As the user, I want to see the week strip card above the tabs, showing my Highlight and Reflect streak counts and each day of this Saturday-to-Friday week (done, freeze, rest, today), so that I see my consistency every time I open the app [D30, D31].
24b. As the user, I want to long-press a task on today's Plan timeline and drop it on another task to swap their times, so that I can reorder my day without opening two edit sheets [D80]. Each keeps its own length; both become plain times for today only (around-a-prayer timing cleared, template untouched), with Undo. Prayers, started or done tasks, "before you started" ones, unscheduled ones and a closed day can't be swapped [Q107]. A swap that overlaps opens the usual overlap choice first [D79].

### Notifications
25. As the user, I want a heads-up notification 5 minutes before each task, so that I can wrap up what I'm doing [D7]. Prayers have no heads-up: the adhan plays at the prayer time, and one nudge 10 min later uses the default task sound, so 2 alerts per prayer [D75].
26. As the user, I want an alert at each task's start time with Start, Snooze 10 min and Skip buttons that save my tap without opening the app, so that I can respond from the lock screen [D13, D55].
27. As the user, I want one nudge 10 minutes after start if I didn't tap Start, with Start, Snooze 10 min and Skip, and then no more alerts for that task, so that I don't silently miss tasks and I'm never nagged [D7, D13, D55]. See `mockups/q46-alerts.png`.
28. As the user, I want tapping Start or Skip to cancel that task's pending nudge, so that I'm not nagged after I've already acted.
29. As the user, I want Snooze 10 min to re-alert me 10 minutes later with the same buttons, up to 3 times per task, with the nudge moving along with it so I never get both, so that I can delay without losing the task [D13, D55].
30. As the user, I want each notification to play its activity's sound, so that I know what's starting without looking [D9, D45].
31. As the user, I want the Highlight's alert to use its own distinct sound (default S5 bright rise), so that the most important task stands out [D24, D49].
32. As the user, I want alerts to be scheduled several days ahead and refreshed whenever I open the app, so that they keep firing even if I don't open the app every day [D17].
33. As the user, I want one "open Mustamer" warning before the scheduled alerts run out, so that I'm never left without alerts without knowing [D17].
34. As the user, I want the app to keep alerting while I'm in a Focus mode, if I allow it in iOS settings, and setup should tell me how, so that alerts reach me [D15].
35. As the user, I accept that the silent switch mutes sounds on this free install while alerts still show and vibrate, and I want the app to say so once, so that I'm not surprised [D15].

### Action tab (what actually happened)
36. As the user, I want Start and Done taps to record the actual start and end times, so that the Action tab fills itself [D19]. Start works from a notification or the app. A started task is marked done automatically at its planned end, with no end-time alert; I fix the times in Action if needed [D50].
37. As the user, I want each task in Action to show how far it drifted from the plan, for example "started 12 min late, ran 20 min over", so that I learn how realistic my plans are [D19].
38. As the user, I want to correct actual start and end times by hand, so that the record stays accurate when I forget to tap [D19].
39. As the user, I want to set each task's outcome to done, partly or skipped, so that the day is recorded honestly [D19]. A task I never tapped becomes **missed** at midnight [D51].

### Review tab and skipped tasks
40. As the user, I want to give a one-tap reason when I skip a task (tired, interrupted, overplanned, forgot, or other with a note), so that patterns show up later [D20].
41. As the user, I want Review to list today's skipped and missed tasks with their reasons, so that I see what slipped [D14, D20, D51].
42. As the user, I want a "→ tomorrow" option on each skipped, missed or partly-done task, so that moving tasks is my choice and nothing moves automatically [D14, D20].
43. As the user, I want to see how many times a task has already been moved, so that I notice tasks I keep postponing [D22].

### Evening Reflect
44. As the user, I want one Reflect reminder at my configured time, so that I close each day [D10].
45. As the user, I want to move tonight's Reflect to another time without changing the default, so that late evenings don't break the habit [D10].
46. As the user, I want Reflect to walk me through skipped tasks and reasons, then moving tasks to tomorrow, then "how did it go?" (how my Highlight went from 1 to 3 if it was done, and focus from 1 to 5 with an optional one-line note), then what happened in Qiyam, then tomorrow's Highlight and its time slot, so that the whole evening is one short flow [D10, D21]. Reflect never asks whether I did the Highlight: never started means missed (it shows in the skipped step, starred, and needs a reason), started means done [Q89]. Every step after the first has Back beside Next, keeping what I entered [Q92].
47. As the user, I want tomorrow's plan to be built and its alerts scheduled the moment I finish Reflect, so that tomorrow is ready before I sleep [D25, D17].
48. As the user, I want my streak counters updated at the end of Reflect, so that I see the result of the day [D27].
49. As the user, I want a full-screen celebration with confetti, a large medal and the C2 sparkle burst sound when I earn a badge, with one tap to continue, so that consistency feels rewarding [D26, D32, D44, D47].
50. As the user, I want the celebration sound to follow the silent switch while the vibration always plays, so that it never embarrasses me in a quiet room [D47].

### Weekly review (Week tab)
51. As the user, I want the weekly review to run on Friday night, by default as the last step of Friday's Reflect, so that each Saturday-to-Friday week gets closed [D30, D35].
52. As the user, I want to change the weekly review day and time in Settings, so that it fits my schedule [D22, D43].
53. As the user, I want the weekly review to show:
    - skips grouped by reason
    - my most-skipped tasks
    - planned vs actual time
    - my Highlight hit rate (no overall average: different Highlights don't average) [Q103]
    - tasks moved 3 or more times
    - Qiyam: nights with anything recorded ("3 of 7") and time per activity [D57, D60]
    - what went well and what to change, from this week's Highlights: the best rated activity and the best window by done rate; a Highlight missed 3 or more times in a row in one window is always named, with the best window to try instead [Q102]
    so that I can adjust next week's templates [D22].
54. As the user, I want to open the Week tab at any time to see this week's numbers so far, so that I don't have to wait until Friday.
54b. As the user, I want every day from day 1 to today in the Week history, a missed night too (dashed moon, "No Reflect", its Highlight result, or "Catch up" while its window is open; today reads "Today · Reflect at HH:MM"), so that no day silently disappears. A tap opens the day read-only [D22, Q98].
55. As the user, I want all badges shown as a trophy grid of round jars on a Badges screen opened from the menu drawer [D33]. Earned badges show as gold medals. In-progress badges show as jars filled with liquid to their progress level, for example Fajr 5/7 is about 71% full. One-off badges stay as empty jars until earned. This way I see what's close to being earned [D33, D34].
56. As the user, I want the jar liquid to move in one slow, low wave (about a 2.6 s loop) with no sound, and to stay still when iOS Reduce Motion is on, so that the animation feels alive without being noisy [D34].

### Streaks
57. As the user, I want a Highlight streak that counts a day only when that day's Highlight is marked done. "Partly" doesn't count. This way the streak means I really did my most important thing [D27].
58. As the user, I want a Reflect streak that counts a day when I finished that day's evening flow, so that the habit of reflecting is visible [D27].
59. As the user, I want each streak to have its own freeze per Saturday-to-Friday week that covers one missed day automatically, so that one bad day doesn't erase a long streak [D28, D30, D56]. A freeze day keeps the streak alive but doesn't add to the count, and my first day using the app never counts as a miss [D56].
60. As the user, I want rest days to count neither for nor against a streak, so that planned breaks are fine [D28].
61. As the user, I want the week strip to show which day used the freeze and which days were rest days, so that I understand why a streak survived or broke [D31].

### Day boundary, late Reflect and Qiyam
79. As the user, I want each day to run from Fajr to midnight, so that the app matches how I live a day [D52].
80. As the user, I want a Reflect done after midnight but before Fajr to count for the day before, including the Reflect streak, and to set up the next day in the same flow, so that reflecting at midnight is normal [D54].
81. As the user, if I skipped last night's Reflect, I want an empty gold "Pick today's Highlight" slot at the top of Plan where I choose a task or type a new one with a time, so that the day still has a Highlight. If none is set by midnight, the Highlight streak counts a miss (the freeze can cover it) [D56].
82. As the user, I want nothing to be plannable between midnight and Fajr, with no tasks and no alerts there, because that time is Qiyam [D53, D58].
83. As the user, I want a "Qiyam last night" step in Reflect where I add what I did by picking from my activity library or typing it, with optional minutes, or tap "nothing happened", so that spontaneous night worship or work is recorded without being planned [D53, D59].
84. As the user, I want recorded Qiyam entries to show in that date's Action tab as unplanned "Qiyam" items that never count as skipped, late or missed, so that Qiyam stays pressure-free [D57, D60].
85. As the user, I want no streak, badge or alert for Qiyam, so that it never becomes a duty [D57].

### Badges (draft list, to be edited)
62. As the user, I want a fixed set of about 10 badges, with no points or levels, so that the rewards stay simple [D29]. The draft list is in Implementation Decisions.
63. As the user, I want each badge to show what it takes to earn it and my progress toward it when I tap the jar, so that I know what to aim for.

### Sounds
64. As the user, I want six built-in notification sounds: S1 soft chime, S2 marimba, S3 singing bowl, S4 wood knock, S5 bright rise and S6 glass ping. I also want the C2 sparkle burst for badges. This way I can start without importing anything [D49].
65. As the user, I want these defaults: tasks use S1, the Highlight uses S5 and Reflect uses S3. Each one should be changeable in Settings and per activity, so that everything fits my taste [D49].
66. As the user, I want to import any audio file from the Files app, such as a voice memo, a download or my own adhan recording, and assign it to an activity [D46, D48]. The app should convert it to a notification-ready format and trim it to the first 30 seconds, so that my own sounds work as alerts.
67. As the user, I want to give prayer activities an optional short adhan clip of up to 30 seconds, imported through D46, as their sound, while the default stays a normal sound [D48].
68. As the user, I want the app to tell me clearly that iPhone ringtones and Apple Music songs can't be used, so that I don't look for them [D46].

### Settings (⚙ top right on every tab)
69. As the user, I want Settings to contain only these, so that it stays simple [D36, D43]:
    - Reflect time
    - weekly review day and time
    - prayer calculation method and location
    - default sounds
    - rest days
    - backup export and import

### Backup
70. As the user, I want to export all my data to one backup file in Files or iCloud Drive, so that I can recover if the app is deleted or the sideload expires badly [D16].
71. As the user, I want to import a backup file and see a confirmation that says what will be replaced, so that I don't wipe data by accident [D16].
72. As the user, I want imported custom sounds included in the backup, so that a restore brings everything back [D16, D46].

### Look and navigation
73. As the user, I want bottom tabs Today, Week and Templates, with Badges and Settings in a push drawer behind the menu button left of each tab title, so that navigation stays minimal [D36].
74. As the user, I want an always-dark "night gold" look, so that the app feels the same everywhere [D38, D42]:
    - background #0f1115
    - gold for the Highlight
    - orange for streaks and jars
    - purple for Reflect
75. As the user, I want the app icon to be the Arabic letter م inside an almost-closed gold progress ring on a dark background, with the home-screen label "Mustamer" [D37, D39, D40].

### Reliability
76. As the user, I want the app to work fully offline, so that it never depends on a network [D8].
77. As the user, I want my data to survive re-signing with iloader every 7 days, so that refreshing never loses anything [D3, facts].
78. As the user, I want the app to deal with a day it was never opened (no Reflect done) without corrupting streaks or plans. It should apply the freeze or break the streak correctly the next time I open it.

## Implementation Decisions

### Platform and build
- Expo (managed workflow with prebuild) and React Native with TypeScript. iPhone only, single user, no backend [D2, D4, D8].
- CI is GitHub Actions on a macOS runner [D3].
  - It builds with `CODE_SIGNING_ALLOWED=NO`, packages `Payload/` as an `.ipa` and publishes it as a **release asset**. This gives a direct download link, unlike artifacts, which are zipped and need a login.
  - Builds run on tags or manual dispatch, not every push, because macOS minutes cost 10× on private repos.
  - I install it with iloader (Import IPA, over USB) using a free Apple ID.
- There's no paid entitlement: no critical alerts, no push notifications, local notifications only [D15]. A config plugin **removes the `aps-environment` push entitlement** that expo-notifications adds, because a free Apple ID can't sign it.
- Native capabilities come from Expo modules where they exist:
  - local notifications with categories and action buttons
  - SQLite storage
  - location
  - document picker
  - file system
  - haptics
  - audio preview
- **One small custom native module** (Expo Modules API, Swift) converts and trims imported audio to a ≤30 s `.caf` in the app's `Library/Sounds`. iOS only plays notification sounds from that folder or the bundle [D46, facts]. Together with the notification delegate (module 5), this is all the custom native code.
- Prayer times come from an offline calculation library (adhan-js or equivalent), driven by coordinates and a calculation method [D12, D18]. A small offline city list with coordinates is bundled for the manual country + city fallback.

### Modules: one deep core, thin shells
The design aim is one deep, pure TypeScript **core** that holds every rule. Platform adapters stay thin around it.

1. **Clock and calendar** (in core): all times are stored as local time plus an IANA time zone, using a time-zone-aware date library. Weeks run Saturday to Friday [D30]. Each item belongs to the date of its plan, not the calendar date it happens to fall on. A date has two parts: the **Qiyam slot** (00:00 to that date's Fajr) and the **day** (Fajr to 24:00) [D52, D53]. The **day cutoff is midnight**: pending tasks become missed then [D51]. The **Reflect window** for a date runs until the next Fajr [D54]. A plan day is **final** once its Reflect is done or the next Fajr has passed, whichever comes first. Between midnight and Fajr, Today shows the new date, and the previous date's Reflect stays available. When the time zone or location changes, the app re-plans the next time it opens. The weekday is resolved before the time, and a fixed time that falls in a DST gap moves to the next valid minute.
2. **Prayer resolver** (in core): `(date, location, method) → {fajr, sunrise, dhuhr, asr, maghrib, isha}`. Prayer-relative template entries resolve to absolute times here [D12].
3. **Plan builder** (in core): `(weekday template, activity library, moved tasks, Highlight, prayer times) → DayPlan` [D25]. Prayer-relative times are resolved, moved tasks land as unscheduled [D20], and the Highlight is pinned [D24].
   - **Built vs projected plans:** tomorrow's plan is *built* when Reflect finishes. Any later day, and tomorrow if Reflect was skipped, gets a *projected* plan from the weekday template so it still has alerts. The projected plan becomes built when that day's Reflect runs or the day starts. Moved tasks and a Highlight are added whenever they're set.
   - **Template edits** update projected plans right away. In built plans they update only items I haven't edited by hand.
   - **Overlaps:** all overlaps are flagged, not just ones with the Highlight.
   - **Swap** [D80]: `swapItems(plan, a, b, ctx)` exchanges the two start times, keeps each length, clears `timing` and sets `editedByHand` on both, so a template sync leaves them; it refuses locked items and returns the clash to resolve. `undoSwap` puts back exactly what the swap changed. `dropTarget` finds the other movable row under the lifted row's centre (none while it's still in its own slot), and `autoScrollStep` scrolls the page while the row is held within 60pt of the top or bottom edge, faster nearer it; both work in the timeline's content coordinates.
   - **No items in the Qiyam slot** [D58]: template entries and one-off tasks that would start between 00:00 and Fajr are rejected with a message. That includes prayer-relative offsets like "30 min before Fajr". Build detail: a task that starts before midnight may run past it. The Reflect reminder is the only alert allowed in that window.
4. **Notification planner** (in core, pure): `(plans for the next N days, now, budget) → wanted notifications`, each with a stable ID `{planItemId}:{kind}:{n}`. Each task has three notifications: heads-up at −5 min, the start alert, and a nudge at +10 min [D7, D13, D55]. After the nudge there are none for that task. Reflect and weekly-review reminders are added too.
   - **Budget (iOS allows 64 pending):** the planner first adds start alerts for every day in the window. It adds heads-ups and nudges only for roughly the next 36 hours. It keeps about 4 slots free for snoozes and the warning, then adds one "open Mustamer" warning at the end of the window [D17]. With 8 tasks a day, start alerts cover about 5 days.
   - A thin **notification adapter** compares wanted against pending by ID and schedules or cancels the difference. It runs on every app open, after Reflect, after any plan, template or sound edit, and after a backup restore.
5. **Action recorder** (in core): handles the events Start, Snooze, Skip and Done with a timestamp, from a notification action or the app. It updates actual times and outcome, cancels the task's nudge, and computes the drift text [D19].
   - **Taps while the app is closed** [D55]: a small Swift notification delegate writes each tap to an action queue file, cancels the nudge and schedules any snooze natively. The core drains the queue on the next app open through an **action-queue port**. This is the second piece of custom native code.
   - **Skip from a notification** is saved with no reason. The reason is asked in Reflect's skipped step [D20].
   - **Snooze** [D55]: re-alerts after 10 min with the same buttons and moves the nudge to 10 min after the snoozed alert, so only one is pending. Maximum 3 snoozes per task; the third snoozed alert has no Snooze button.
   - **Done** [D50]: a started task gets `actualEnd = plannedEnd` and outcome done automatically at its planned end, unless I already ended it or set an outcome. There's no end-time alert.
   - **Missed** [D51]: tasks with no tap at midnight become *missed*. If Reflect finishes before midnight, any still-pending later tasks become missed at that point.
   - **Qiyam entries** [D59, D60]: recorded in Reflect as unplanned items on the date they happened, with no outcome rules, never skipped/late/missed.
6. **Reflect flow** (in core): a state machine with these steps, matching story 46 [D21]:
   1. skipped and missed tasks, with reasons [D51]; a Highlight never started is missed and listed here [Q89]
   2. move tasks to tomorrow (skipped, missed or partly) [D51]
   3. how did it go: the Highlight rating (1 fell short, 2 as planned, 3 beyond it), asked only when the Highlight is done, then focus 1-5 and the one-line note [Q90, Q91]
   4. Qiyam: entries for the Qiyam slot of the date being reflected on, or "nothing happened" [D59]
   5. tomorrow's Highlight and its slot
   6. weekly review, if today is the review day
   7. badge celebrations
   8. done

   **Catch up** [D54, Q97 A]: a night with a plan and no Reflect, not a rest day, can be caught up once its own Reflect closed at the next Fajr, until the end of the second day after it (`catchUpOpen`; Sun 27 until Tue 29 23:59). It runs Still running, skipped, move (to today, the merge question applies), how and Qiyam; no tomorrow's Highlight, no weekly review. Finishing saves the Reflection with `caughtUpAt`, saves today if anything moved, and runs the notification refresh. It counts in Week (reasons, ratings, history) but never for the Reflect streak or badges.

   Started tasks with no Done come first ("Still running"), with their ends to confirm [D50]. Every step after the first has Back (`prev`), which returns to the previous step with the draft kept; X closes without saving [Q92].

   Finishing it writes the Reflection, builds tomorrow's plan, recomputes streaks and badges, and runs the notification refresh. If the weekly review day has no Reflect, or the review was missed, the review has its own reminder and is offered on the next app open. It always covers the most recent Saturday-to-Friday week, or the current week if run on Friday [D22, D35].
7. **Streak engine** (in core, pure): `(final days with Highlight outcome, Reflect done, rest flag) → {highlightStreak, reflectStreak, freezeUsage, week strip}`. Rules [D27, D28]:
   - A done Highlight counts.
   - Partly or no counts as a miss.
   - A day with no Highlight set counts as a miss.
   - A rest day is skipped entirely.
   - A missed day uses this week's freeze if it's unused; otherwise the streak resets to 0.
   - Freeze and day 1 [D56]:
     - each streak has its own freeze
     - a freeze day keeps the streak alive but doesn't add to the count
     - day 1 of using the app never counts as a miss
     - build detail: the freeze belongs to the Saturday-to-Friday week of the missed day; over a gap of several missed days, it covers the first miss only
   - A Highlight set from the Plan tab (skipped-Reflect fallback) counts like one set in Reflect [D56].
   - Rest days are specific dates, past today or in the future. A rest day still sends its alerts unless I remove its tasks.
   - Today, while not final, shows as "today" and never breaks a streak.
   - Worked examples for each rule become test cases.
8. **Badge engine** (in core, pure): `(history) → [{badgeId, progress 0..1, earned, earnedOn}]`.
   - Each badge has a stated timestamp source and progress formula. Times I correct by hand count.
   - Earned once in v1 (proposal).
   - A newly earned badge is queued for the celebration at the end of that evening's Reflect [D32]. Badges earned on days the app wasn't opened are celebrated on the next open.
9. **Weekly stats** (in core, pure): the D22 metrics for one Saturday-to-Friday week, plus Qiyam nights with any entry ("n of 7") and Qiyam minutes per activity [D57, D60]. Qiyam entries are excluded from planned-vs-actual and skip stats.
   - **Highlight breakdown** [Q101-Q105]: the tile reads "3 of 5 days" and "Last week 4 of 5" (same weekday rule), with no average. The chart is yes/no; a tapped day shows its rating word. `highlightBreakdown(week input)` covers the viewed week only (Sat to Fri, or Sat to today; rest and open days left out), reset each week. Every Highlight, done or not, counts in its activity row ("done X of Y", then the average rating when it has 2 or more that week) and its time-of-day row (the prayer window it started in, or was planned in: Fajr to Dhuhr, Dhuhr to Asr, Asr to Maghrib, Maghrib to Isha, after Isha; "done X of Y" only). Done under half shows orange. [Q110] Both groups are tables: the name column stays put, the other columns scroll sideways together. By activity: Done, Rating, Beyond, Planned, Short (counts of each rating), Took (average actual time of the done ones). By time of day: Done, Late (started more than 5 min after its time), Took. An empty cell stays empty. Rows sort by done rate, then count; all are listed. The review's "what went well" names the best rated activity and the best window; "what to change" names a run of 3 or more missed Highlight days in one window (rest days don't break it), else the worst rated activity. A sentence with nothing to say is left out.
10. **Repository** (adapter): SQLite with versioned migrations. The core talks to it only through a repository interface, so tests can use an in-memory version.
11. **Sound library** (adapter): built-ins S1-S6 and C2 are bundled as `.caf` (IMA4 or linear PCM) [D49]. Imported sounds go through the native module, with a name, length and ID stored in SQLite [D46].
    - The module converts with AVAssetReader/Writer to IMA4 or linear PCM `.caf`, trimmed to 29.5 s. iOS silently falls back to the default sound for AAC or for exactly 30 s.
    - Each file gets a unique name.
    - Changing a sound reschedules the pending alerts that use it, because a scheduled notification keeps its old sound.
12. **Backup** (adapter): a single `.mustamer` file, which is a zip of a JSON dump with a schema version plus the imported sound files. Import checks the schema version, migrates if needed, and replaces everything after confirmation [D16]. Restore then rewrites `Library/Sounds` and reschedules all alerts.
13. **UI** (React Native screens):
    - First run
    - Today (week strip card, then Plan / Action / Review swipe tabs)
    - Reflect flow (modal)
    - Badge celebration (full screen)
    - Week (stats and jar grid)
    - Templates (activity library and weekday templates)
    - Settings
    Jars use SVG with a reanimated wave, one low wave in a ~2.6 s loop, and respect Reduce Motion [D34].

### Data model (shape, not final schema)
- **Activity:** id, name, defaultDurationMin, soundId, isPrayerLinked, seeded (bool), deletedAt? (soft delete so history keeps the name) [D62]
- **TemplateEntry:** weekday (Sat-Fri), activityId, timing = fixed `HH:MM` | `{prayer, offsetMin}`, durationMin override
- **PlanItem:** id, planDate, activityId?, title, plannedStart?, plannedEnd?, tz, isHighlight, unscheduled, editedByHand, movedFromItemId?, moveCount, snoozeCount (max 3), actualStart?, actualEnd?, outcome (pending | done | partly | skipped | missed), skipReason?, skipNote?
- **QiyamEntry:** id, planDate, activityId?, title, minutes? [D59]
- **Highlight:** a PlanItem with `isHighlight`, which is the only place its outcome is stored. It can be free text or a library activity, and its duration is the time slot picked in Reflect. Reflect never asks for it: never started is missed, started is done [Q89]. The streak reads only that outcome, and an old `partly` Highlight reads as not done [Q90].
- **Reflection:** planDate, focus (1-5), highlightRating? (1-3, set when the Highlight was done) [D27], note, qiyamNothing (bool), completedAt, caughtUpAt? (a catch-up: no streak or badge credit) [D54, Q97 A]
- **DayMark:** date, kind = rest
- **BadgeAward:** badgeId, earnedOn, celebratedAt?
- **Sound:** id, kind (builtin | imported), name, file, durationSec
- **Settings:** reflectTime, reflectOverride {date, time}?, weeklyReviewDay, weeklyReviewTime, prayerMethod, locationMode (gps | manual), manualCity?, coordinates, defaultSounds {task, highlight, reflect} (the celebration sound is fixed to C2 [D47])

### Badge set (proposals, for Abdallah to edit) [D29]
D29 named the examples: first full week, 7/30/100-day Highlight streaks, zero-skip day, Fajr on time 7 days and comeback. Reflect 30, Focus 5, On Time ×50 and every threshold below are proposals.
1. **First Full Week:** Reflect finished every non-rest day of one Saturday-to-Friday week. Progress: days this week.
2. **Highlight 7:** 7-day Highlight streak.
3. **Highlight 30:** 30-day Highlight streak.
4. **Highlight 100:** 100-day Highlight streak.
5. **Reflect 30:** 30-day Reflect streak.
6. **Zero-Skip Day:** a day with 3 or more planned tasks and none skipped. One-off, shown as an empty jar.
7. **Fajr ×7:** a Fajr-linked activity started from its planned start up to 5 min after (not before), 7 non-rest days in a row. A day with no Fajr task breaks the run.
8. **Comeback:** after a broken Highlight streak of 7 or more days, a new streak reaches 3. One-off, shown as an empty jar.
9. **Focus 5:** focus rated 5/5 on 3 days in one week.
10. **On Time ×50:** 50 tasks started no more than 5 min after their planned start (early starts count), counted over all time.

### Specific interactions
- Notification categories:
  - **Task:** Start, Snooze 10 min, Skip
  - **Heads-up:** no buttons
  - **Nudge:** Start, Snooze 10 min, Skip [D55]
  - **Reflect:** opens the flow
- Notification buttons record taps without opening the app, using the native delegate in module 5 [D55]. Skip is saved with no reason, and the reason is asked in Reflect.
- Sounds: the heads-up, start alert and nudge all play the activity's sound. The Highlight always uses the Highlight sound (default S5), even if its activity has its own. An adhan clip plays only on the start alert, and the heads-up uses the default task sound.
- A Reflect done after midnight but before Fajr counts for the previous plan day, including the Reflect streak [D54].
- Tonight's Reflect time can be changed from a "Reflect at 21:30 ›" control on the Today header and from a "Later" action on the Reflect notification [D10].
- Visual references, as picked:
  - week strip: `mockups/q26-1-board.png` 1B [D31]
  - celebration: `q26-2-badge-moment.png` 2A [D32]
  - jars: `q37-jars-faster.gif` [D34]. The jars are **flat**, with no glass or realistic liquid.
  - look: `q30-1-look.png` 4A [D38]
  - icon: `q31-icon.png` 5C [D39]
  - alerts sequence: `q46-alerts.png` [D55]

## Testing Decisions

**Abdallah is the manual tester** by using the app daily; automated tests are cut to the minimum so v1 ships in one week [D66, D67].

- **Keep (fast Jest unit tests on the pure core only, Linux CI):** the rules that are hard to catch by hand:
  - day boundary: missed at midnight, Reflect after midnight counting for the day before, nothing planned in the Qiyam slot
  - notification planner: three alerts per task, the 64-pending budget, snooze chain (max 3)
  - streaks: freeze per streak, freeze adds 0, rest days, day 1, days never opened
- **Dropped:** Maestro UI smoke, DST time-zone matrix, backup round-trip test, adapter tests, per-badge and weekly-stats tests, prayer timetable fixtures (Abdallah checks prayer times against his masjid on day 1).
- **Manual test script for Abdallah** (a short checklist shipped with each build in the release notes):
  - alerts fire with the right sounds while the app is closed
  - Start / Snooze / Skip on the lock screen are recorded
  - a 3-day gap without opening the app
  - silent switch on and off, Focus mode
  - Re-signing with iloader keeps the data
  - export a backup and import it back

## Out of Scope

- Laser (distraction blocking) and Energize (habits) [D5]
- Server, account, cloud sync, Android, iPad, widgets, Apple Watch [D4, D8]
- Vault sync and the Reflect-to-vault link [D8, D41]
- Light theme [D42]
- Critical alerts or ringing through the silent switch, which need a paid entitlement [D15]
- iPhone ringtones, system alert tones and Apple Music tracks as sounds [D46]
- Points, levels, repeatable badges and leaderboards [D29]
- Paid Apple developer account and App Store or TestFlight distribution. That's an optional upgrade later [D3].

## Further Notes

- **Open questions:** none. Rounds 13-17 settled D50-D60; defaults D61; library D62; prayer seed D63; spec approved D64.
- **Defaults (confirmed as D61).** Small product choices, accepted with "defaults ok" except 11, which was changed:
  1. A template can override an activity's duration for one weekday.
  2. One-off tasks that aren't in the library are allowed.
  3. The Highlight always uses the Highlight sound. An adhan plays only on the start alert.
  4. Badges are earned once, and the badge list and thresholds above are proposals.
  5. Backup import replaces everything; there's no merge.
  6. Tonight's Reflect time can be changed from the Today header and from the notification.
  7. The one-line Reflect note is optional.
  8. "On time" means started no more than 5 min late.
  9. The UI is in English; only the name and icon are Arabic.
  10. There's no "back up now" reminder, because D43 keeps Settings minimal.
  11. Changed: the library is seeded with the **five mandatory prayers only** (Fajr, Dhuhr, Asr, Maghrib, Isha, linked to their times). No Qiyam prayer, Witr, Quran or Dhikr [D63]. Since D71 they are one Prayers block: not deletable, on every day.
- **Risk 1:** handling notification action buttons while the app is completely closed. Expo's JS listeners don't receive taps when the app is killed, so the native delegate in module 5 is required. The first ticket is a spike that proves Start, Snooze and Skip are recorded through the queue with the app killed. The fallback is for every button to open the app.
- **Risk 2:** audio conversion requires the custom native module, which needs a macOS build. Converting in CI isn't possible because imports happen on the phone.
- **Risk 3:** free Apple ID limits are 7-day expiry and 3 sideloaded apps. Data stays on the phone through refreshes but is lost if the app is deleted. Backup [D16] is the safety net.
- **Review log (2026-12-10):** two fresh-agent reviews were done. Goldfish read the spec only; elephant checked it against D1-D49. Their findings on build details are fixed in this version. Product questions became round 13 and "Defaults to confirm". Rounds 13-17 settled D50-D60 and were folded into v3; D61-D63 added; approved by Abdallah (D64).
- Tickets: GitHub issues #1-#19 in `Abdallah-Abdelrahman/mustamer` (spike → core → adapters → UI), PRs to `dev`. **Deadline: full v1 on the phone by Thu 17 Dec 2026** [D66].
