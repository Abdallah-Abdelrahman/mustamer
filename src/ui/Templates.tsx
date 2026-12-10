import { useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { refresh } from '../adapters/refresh';
import { importSound } from '../adapters/sounds';
import { systemClock } from '../adapters/systemClock';
import { addDays, localDate, weekday, WEEKDAYS, type Weekday } from '../core/calendar';
import {
  addActivity,
  addEntry,
  copyDay,
  deleteActivity,
  entryDuration,
  JUMUAH_ID,
  liveActivities,
  removeEntry,
  updateActivity,
  updateEntry,
  usedOn,
  type Activity,
  type EntryCheck,
  type Library,
  type TemplateEntry,
} from '../core/library';
import { prayerTimes, resolveTiming, type Prayer, type Timing } from '../core/prayer';
import { BUILTIN_SOUNDS, IMPORT_NOTE } from '../core/sounds';
import { repo } from './db';
import { Btn, Chip, DayChoice, hhmm, SoundChoice, TimeField } from './fields';
import { C, s } from './theme';

const DAY: Record<Weekday, string> = { sat: 'Sat', sun: 'Sun', mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri' };
const DAY_FULL: Record<Weekday, string> = { sat: 'Saturday', sun: 'Sunday', mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday' };
const soundName = (id: string) => [...BUILTIN_SOUNDS, ...repo.sounds()].find((x) => x.id === id)?.name ?? 'sound';
const PRAYERS: [Prayer, string][] = [
  ['fajr', 'Fajr'],
  ['dhuhr', 'Dhuhr'],
  ['asr', 'Asr'],
  ['maghrib', 'Maghrib'],
  ['isha', 'Isha'],
];

// Entries are checked against the next date of their weekday, with that date's prayer times [D58].
function checkFor(day: Weekday): EntryCheck {
  const st = repo.settings()!;
  const today = localDate(new Date(), systemClock.timeZone);
  const date = [0, 1, 2, 3, 4, 5, 6].map((n) => addDays(today, n)).find((d) => weekday(d) === day)!;
  return { date, timeZone: systemClock.timeZone, prayers: prayerTimes(date, st.coordinates, st.prayerMethod) };
}

const timingText = (t: Timing) => {
  if (typeof t === 'string') return t;
  const name = PRAYERS.find(([p]) => p === t.prayer)?.[1] ?? t.prayer;
  return t.offsetMin === 0 ? `at ${name}` : `${Math.abs(t.offsetMin)} min ${t.offsetMin > 0 ? 'after' : 'before'} ${name}`;
};

// Templates tab [S9-S16, S86]: weekday templates built from one activity library.
export default function Templates({ onSettings }: { onSettings: () => void }) {
  const [lib, setLib] = useState<Library>(() => repo.library()!);
  const [day, setDay] = useState<Weekday>(() => weekday(localDate(new Date(), systemClock.timeZone)));
  const [activity, setActivity] = useState<Activity | 'new'>();
  const [entry, setEntry] = useState<TemplateEntry | 'new'>();
  const [copyTo, setCopyTo] = useState<Weekday[]>([]);
  const [libraryOpen, setLibraryOpen] = useState(false);
  // Every change saves and refreshes plans and alerts [spec module 4].
  const save = (r: Library | string) => {
    if (typeof r === 'string') {
      Alert.alert(r);
      return false;
    }
    repo.saveLibrary(r);
    setLib(r);
    refresh(repo);
    return true;
  };

  const check = checkFor(day);
  const entries = lib.entries
    .filter((e) => e.weekday === day)
    .map((e) => ({ e, at: resolveTiming(check.date, e.timing, check.timeZone, check.prayers) }))
    .sort((a, b) => +a.at - +b.at);
  const nameOf = (id: string) => lib.activities.find((a) => a.id === id)?.name ?? '?';

  return (
    <ScrollView contentContainerStyle={s.screen} keyboardShouldPersistTaps="handled">
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <View>
          <Text style={s.kicker}>Routine</Text>
          <Text style={s.h1}>Templates</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Settings" onPress={onSettings} style={{ backgroundColor: C.card, borderRadius: 20, padding: 10 }}>
          <Text style={{ color: C.text, fontSize: 18 }}>⚙</Text>
        </Pressable>
      </View>

      <DayChoice
        value={day}
        onChange={(d) => {
          setDay(d);
          setCopyTo([]);
        }}
      />
      <PrayersBlock lib={lib} save={save} />
      <Text style={s.kicker}>{DAY_FULL[day]}</Text>
      {entries.map(({ e, at }) => (
        <Pressable key={e.id} accessibilityRole="button" onPress={() => setEntry(e)} style={s.card}>
          <Text style={s.text}>{nameOf(e.activityId)}</Text>
          <Text style={s.note}>
            {timingText(e.timing)}
            {typeof e.timing === 'string' ? '' : ` (${hhmm(at)} this ${DAY[day]})`} · {entryDuration(lib, e)} min{e.durationMin ? ' (this day)' : ''}
          </Text>
        </Pressable>
      ))}
      {entries.length === 0 && <Text style={s.note}>Nothing on {DAY[day]} yet.</Text>}
      <Btn title={`+ Add to ${DAY[day]}`} onPress={() => setEntry('new')} />

      {entries.length > 0 && (
        // Copy this day over other days [S15, D11].
        <View style={s.card}>
          <Text style={s.text}>Copy {DAY[day]} to</Text>
          <View style={s.row}>
            {WEEKDAYS.filter((d) => d !== day).map((d) => (
              <Chip key={d} label={DAY[d]} on={copyTo.includes(d)} onPress={() => setCopyTo(copyTo.includes(d) ? copyTo.filter((x) => x !== d) : [...copyTo, d])} />
            ))}
          </View>
          {copyTo.length > 0 && (
            <Btn
              title={`Copy (replaces ${copyTo.map((d) => DAY[d]).join(', ')})`}
              onPress={() => {
                save(copyDay(lib, day, copyTo));
                setCopyTo([]);
              }}
            />
          )}
        </View>
      )}

      {/* F37: the library is one row here and opens its own screen (F41). */}
      <Pressable accessibilityRole="button" onPress={() => setLibraryOpen(true)} style={[s.card, s.row, { justifyContent: 'space-between' }]}>
        <Text style={s.text}>Activity library</Text>
        <Text style={s.note}>{liveActivities(lib).length}</Text>
      </Pressable>

      <Modal visible={libraryOpen} animationType="slide" onRequestClose={() => setLibraryOpen(false)}>
        {/* F41: the Prayers block is one item, then your activities with length and sound [D71]. */}
        <ScrollView contentContainerStyle={s.screen}>
          <Text style={s.kicker}>Templates</Text>
          <Text style={s.h1}>Library</Text>
          <PrayersBlock lib={lib} save={save} />
          <Text style={s.kicker}>Activities</Text>
          {liveActivities(lib).map((a) => (
            <Pressable key={a.id} accessibilityRole="button" onPress={() => setActivity(a)} style={s.card}>
              <Text style={s.text}>{a.name}</Text>
              <Text style={s.note}>
                {a.defaultDurationMin}m · {soundName(a.soundId)}
              </Text>
            </Pressable>
          ))}
          <Btn title="+ New activity" onPress={() => setActivity('new')} />
          <Btn title="Close" onPress={() => setLibraryOpen(false)} />
        </ScrollView>
        <Modal visible={!!activity} animationType="slide" onRequestClose={() => setActivity(undefined)}>
          {activity && <ActivityEditor lib={lib} activity={activity === 'new' ? undefined : activity} save={save} close={() => setActivity(undefined)} />}
        </Modal>
      </Modal>
      <Modal visible={!!entry} animationType="slide" onRequestClose={() => setEntry(undefined)}>
        {entry && <EntryEditor lib={lib} day={day} entry={entry === 'new' ? undefined : entry} save={save} close={() => setEntry(undefined)} />}
      </Modal>
    </ScrollView>
  );
}

type Save = (r: Library | string) => boolean;

// F37 / F41: the pinned Prayers block card. It opens the block sheet (F44); it has no delete [D71].
function PrayersBlock({ lib, save }: { lib: Library; save: Save }) {
  const [open, setOpen] = useState(false);
  const sound = lib.activities.find((a) => a.prayer)?.soundId ?? '';
  return (
    <>
      <Pressable accessibilityRole="button" onPress={() => setOpen(true)} style={[s.card, { borderLeftWidth: 3, borderLeftColor: C.purple }]}>
        <Text style={[s.text, { fontWeight: '700' }]}>Prayers</Text>
        <Text style={s.note}>5 at their times · {soundName(sound)} · every day</Text>
      </Pressable>
      <Modal visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
        {open && <PrayersSheet lib={lib} save={save} close={() => setOpen(false)} />}
      </Modal>
    </>
  );
}

// F44: length per prayer, Jumu'ah on Fridays, one alert sound for all five. The adhan plays at the prayer
// time with no heads-up; the nudge 10 min later uses the default task sound [D73-D76].
function PrayersSheet({ lib, save, close }: { lib: Library; save: Save; close: () => void }) {
  const prayers = lib.activities.filter((a) => a.prayer);
  const [minutes, setMinutes] = useState<Record<string, string>>(() => Object.fromEntries(prayers.map((a) => [a.id, String(a.defaultDurationMin)])));
  const [sound, setSound] = useState(prayers[0]?.soundId ?? '');
  const [sounds, setSounds] = useState(() => [...BUILTIN_SOUNDS, ...repo.sounds()]);
  const st = repo.settings()!;
  const times = prayerTimes(localDate(new Date(), systemClock.timeZone), st.coordinates, st.prayerMethod);
  const submit = () => {
    let next: Library | string = lib;
    for (const a of prayers) if (typeof next !== 'string') next = updateActivity(next, a.id, { defaultDurationMin: Number(minutes[a.id]), soundId: sound });
    if (save(next)) close();
  };

  return (
    <ScrollView contentContainerStyle={s.screen} keyboardShouldPersistTaps="handled">
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Btn title="Cancel" onPress={close} />
        <Text style={s.h2}>Prayers</Text>
        <Btn title="Save" kind="primary" onPress={submit} />
      </View>
      <Text style={s.note}>On every day at the calculated times.</Text>
      {prayers.map((a) => (
        <View key={a.id} style={[s.card, s.row, { justifyContent: 'space-between', alignItems: 'center' }]}>
          <Text style={s.text}>{a.id === JUMUAH_ID ? `${a.name} (Fri)` : a.name}</Text>
          <View style={[s.row, { alignItems: 'center' }]}>
            <Text style={s.note}>{a.id === JUMUAH_ID ? 'replaces Dhuhr' : hhmm(times[a.prayer!])}</Text>
            <TextInput
              style={[s.input, { width: 56 }]}
              value={minutes[a.id]}
              onChangeText={(v) => setMinutes({ ...minutes, [a.id]: v })}
              keyboardType="number-pad"
              accessibilityLabel={`${a.name} length in minutes`}
            />
            <Text style={s.note}>m</Text>
          </View>
        </View>
      ))}
      <Text style={s.text}>Alert sound (tap to hear)</Text>
      <SoundChoice value={sound} sounds={sounds} onChange={setSound} />
      {/* An imported clip can replace the adhan [D46, D74]. */}
      <Btn
        title="Import a sound from Files"
        onPress={() =>
          importSound(repo)
            .then((snd) => {
              if (!snd) return;
              setSounds([...BUILTIN_SOUNDS, ...repo.sounds()]);
              setSound(snd.id);
            })
            .catch((e) => Alert.alert(String(e?.message ?? e)))
        }
      />
      <View style={[s.card, s.row, { justifyContent: 'space-between' }]}>
        <Text style={s.text}>Nudge if not started</Text>
        <Text style={s.note}>{soundName(st.defaultSounds.task)}</Text>
      </View>
    </ScrollView>
  );
}

// Name, duration and sound live on the activity, so one edit reaches every weekday [S9, S10, D45].
function ActivityEditor({ lib, activity, save, close }: { lib: Library; activity?: Activity; save: Save; close: () => void }) {
  const [name, setName] = useState(activity?.name ?? '');
  const [minutes, setMinutes] = useState(String(activity?.defaultDurationMin ?? 30));
  const [sound, setSound] = useState(activity?.soundId ?? repo.settings()!.defaultSounds.task);
  const [sounds, setSounds] = useState(() => [...BUILTIN_SOUNDS, ...repo.sounds()]);
  const fields = { name, defaultDurationMin: Number(minutes), soundId: sound };

  return (
    <ScrollView contentContainerStyle={s.screen} keyboardShouldPersistTaps="handled">
      <Text style={s.h1}>{activity ? 'Edit activity' : 'New activity'}</Text>
      <TextInput style={s.input} value={name} onChangeText={setName} placeholder="Name, like Gym" placeholderTextColor={C.muted} accessibilityLabel="Activity name" />
      <TextInput
        style={s.input}
        value={minutes}
        onChangeText={setMinutes}
        keyboardType="number-pad"
        placeholder="Minutes"
        placeholderTextColor={C.muted}
        accessibilityLabel="Default duration in minutes"
      />
      <Text style={s.note}>Sound (tap to hear)</Text>
      <SoundChoice value={sound} sounds={sounds} onChange={setSound} />
      {/* Any audio from Files [S66, S67, D46]. */}
      <Btn
        title="Import a sound from Files"
        onPress={() =>
          importSound(repo)
            .then((snd) => {
              if (!snd) return;
              setSounds([...BUILTIN_SOUNDS, ...repo.sounds()]);
              setSound(snd.id);
            })
            .catch((e) => Alert.alert(String(e?.message ?? e)))
        }
      />
      <Text style={s.note}>{IMPORT_NOTE}</Text>
      <Btn
        title="Save"
        kind="primary"
        onPress={() => {
          if (activity) return save(updateActivity(lib, activity.id, fields)) && close();
          const r = addActivity(lib, fields);
          if (save(typeof r === 'string' ? r : r.lib)) close();
        }}
      />
      {activity && (
        // Shows where it's used; past days keep it under its old name [S86, D62].
        <Btn
          title="Delete activity"
          kind="danger"
          onPress={() => {
            const days = usedOn(lib, activity.id).map((d) => DAY[d]);
            Alert.alert(
              `Delete ${activity.name}?`,
              `${days.length ? `Used on ${days.join(', ')}. ` : ''}It leaves those templates and future plans. Past days keep it.`,
              [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Delete', style: 'destructive', onPress: () => save(deleteActivity(lib, activity.id, new Date())) && close() },
              ],
            );
          }}
        />
      )}
      <Btn title="Cancel" onPress={close} />
    </ScrollView>
  );
}

// A fixed time or relative to a prayer, with an optional duration for this weekday only [S11-S14, D11, D12, D45].
function EntryEditor({ lib, day, entry, save, close }: { lib: Library; day: Weekday; entry?: TemplateEntry; save: Save; close: () => void }) {
  const t = entry?.timing;
  const [activityId, setActivityId] = useState(entry?.activityId);
  const [prayer, setPrayer] = useState<Prayer | undefined>(typeof t === 'object' ? t.prayer : undefined);
  const [fixed, setFixed] = useState(typeof t === 'string' ? t : '');
  const [offset, setOffset] = useState(typeof t === 'object' ? String(Math.abs(t.offsetMin)) : '0');
  const [after, setAfter] = useState(typeof t === 'object' ? t.offsetMin >= 0 : true);
  const [duration, setDuration] = useState(entry?.durationMin ? String(entry.durationMin) : '');

  const submit = () => {
    if (!activityId) return Alert.alert('Pick an activity.');
    let timing: Timing;
    if (prayer) {
      const n = Number(offset || 0);
      if (!Number.isInteger(n) || n < 0) return Alert.alert('Minutes must be a whole number.');
      timing = { prayer, offsetMin: after ? n : -n };
    } else if (/^([01]\d|2[0-3]):[0-5]\d$/.test(fixed)) timing = fixed;
    else return Alert.alert('Set a time, or pick a prayer.');
    const fields = { weekday: day, activityId, timing, durationMin: duration ? Number(duration) : undefined };
    if (save(entry ? updateEntry(lib, entry.id, fields, checkFor(day)) : addEntry(lib, fields, checkFor(day)))) close();
  };

  return (
    <ScrollView contentContainerStyle={s.screen} keyboardShouldPersistTaps="handled">
      <Text style={s.h1}>
        {entry ? 'Edit' : 'Add to'} {DAY[day]}
      </Text>
      <Text style={s.text}>Activity</Text>
      <View style={s.row}>
        {liveActivities(lib).map((a) => (
          <Chip
            key={a.id}
            label={a.name}
            on={activityId === a.id}
            onPress={() => setActivityId(a.id)}
          />
        ))}
      </View>
      <Text style={s.text}>When</Text>
      <View style={s.row}>
        <Chip label="Fixed time" on={!prayer} onPress={() => setPrayer(undefined)} />
        {PRAYERS.map(([p, name]) => (
          <Chip key={p} label={name} on={prayer === p} onPress={() => setPrayer(p)} />
        ))}
      </View>
      {prayer ? (
        <View style={s.row}>
          <TextInput
            style={[s.input, { width: 80 }]}
            value={offset}
            onChangeText={setOffset}
            keyboardType="number-pad"
            accessibilityLabel="Minutes from the prayer"
          />
          <Text style={s.text}>min</Text>
          <Chip label="before" on={!after} onPress={() => setAfter(false)} />
          <Chip label="after" on={after} onPress={() => setAfter(true)} />
        </View>
      ) : (
        <TimeField label="Start" value={fixed} onChange={setFixed} />
      )}
      <TextInput
        style={s.input}
        value={duration}
        onChangeText={setDuration}
        keyboardType="number-pad"
        placeholder={`Minutes on ${DAY[day]} (default ${lib.activities.find((a) => a.id === activityId)?.defaultDurationMin ?? '—'})`}
        placeholderTextColor={C.muted}
        accessibilityLabel="Duration on this day"
      />
      <Btn title="Save" kind="primary" onPress={submit} />
      {entry && <Btn title={`Remove from ${DAY[day]}`} kind="danger" onPress={() => save(removeEntry(lib, entry.id)) && close()} />}
      <Btn title="Cancel" onPress={close} />
    </ScrollView>
  );
}
