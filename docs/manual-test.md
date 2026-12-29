# Mustamer manual test script

Unsigned IPA, signed and installed with iloader (free Apple ID). Abdallah is the tester [D66, D67]. Tick each item on the phone.

**Install:** download `Mustamer.ipa` from this release on the laptop, plug the iPhone in, then iloader › Import IPA. It installs over the old app and keeps the data. On day 1, compare the prayer times on the setup screen with your masjid.

- [ ] **Alerts fire with the right sounds while the app is closed.** Add a task 6 min from now, swipe the app away, lock the phone. Heads-up at −5 min, the alert at start, the nudge at +10 min, each with the activity's sound (the Highlight plays S5).
- [ ] **Start / Snooze / Skip on the lock screen are recorded.** Long-press an alert: Snooze brings it back 10 min later with no nudge in between; Start or Skip stops the nudge. Open the app: Today › Action shows the start time or the skip.
- [ ] **A 3-day gap without opening the app.** Don't open Mustamer for 3 days. Alerts keep coming, then one "Open Mustamer" warning at the end. On opening: untapped tasks are missed, the streak used its freeze once and then broke, and the queued taps are in Action.
- [ ] **Silent switch on and off, Focus mode.** Silent on: alerts show and vibrate without sound. In a Focus, alerts come through once Mustamer is allowed in iOS Settings › Focus › Apps.
- [ ] **Re-signing keeps the data.** Import the IPA again with iloader before the 7 days are up. Plans, streaks, badges and imported sounds are all still there.
- [ ] **Export a backup and import it back.** Settings › Export backup › Save to Files. Change something, then Settings › Import backup › pick the file › Replace. Everything is back as exported, including imported sounds, and alerts are rescheduled.
