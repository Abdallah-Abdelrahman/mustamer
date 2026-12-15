import { Check, ChevronLeft, ChevronRight, List, Mosque as MasjidIcon, Music, Play, Plus } from 'lucide-react-native';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { refresh } from '../adapters/refresh';
import { importSound, previewSound } from '../adapters/sounds';
import { systemClock } from '../adapters/systemClock';
import { addDays, atLocal, formatMin, isFinal, localDate, weekday, WEEKDAYS, type Weekday } from '../core/calendar';
import {
  addActivity,
  addEntry,
  addRoutine,
  copyDay,
  deleteActivity,
  entryDuration,
  JUMUAH_ID,
  liveActivities,
  removeEntry,
  routineFrom,
  startAt,
  updateActivity,
  updateEntry,
  usedOn,
  weekOne,
  type Activity,
  type EntryCheck,
  type Library,
  type RoutineRow,
  type TemplateEntry,
} from '../core/library';
import { newItem, resolveClash, syncTemplate, type PlanItem, type Slot } from '../core/plan';
import { aroundText, isBefore, prayerTimes, type Prayer, type Timing } from '../core/prayer';
import { firstDay } from '../core/reflect';
import type { Sound } from '../core/repository';
import { BUILTIN_SOUNDS, IMPORT_NOTE } from '../core/sounds';
import { repo } from './db';
import { DAY_NAMES, DAY_OPTIONS, groupOnScreen, hhmm, PickSheet, PRAYERS } from './fields';
import { Btn, Chip, confirm, EmptyState, ErrorText, Group, Header, Kicker, nextFreeSlot, Row, Segmented, Sheet, SlotPicker, TAB_INSET } from './kit';
import { C, s } from './theme';
import { ClashNote, offsetText } from './TaskSheet';
import { dayTitle } from './Today';

const DAY: Record<Weekday, string> = { sat: 'Sat', sun: 'Sun', mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri' };
const SHORT = WEEKDAYS.map((d) => DAY[d]);
const allSounds = () => [...BUILTIN_SOUNDS, ...repo.sounds()];
const soundName = (id: string) => allSounds().find((x) => x.id === id)?.name ?? 'sound';

// Entries are checked against the next date of their weekday, with that date's prayer times [D58].
function checkFor(day: Weekday): EntryCheck {
  const st = repo.settings()!;
  const today = localDate(new Date(), systemClock.timeZone);
  const date = [0, 1, 2, 3, 4, 5, 6].map((n) => addDays(today, n)).find((d) => weekday(d) === day)!;
  return { date, timeZone: systemClock.timeZone, prayers: prayerTimes(date, st.coordinates, st.prayerMethod) };
}

// F37: "06:00", "30 min after Asr ends", "ends 15 min before Maghrib" [D12].
const timingText = (t: Timing) => (typeof t === 'string' ? t : aroundText(t));

type Save = (r: Library | string) => string | undefined;

// F78 TP-10: once week 1 is over (its Friday is final), each weekday not yet answered offers its routine [D11].
function routineOf(day: Weekday): { from: string; rows: RoutineRow[] } | undefined {
  const st = repo.settings()!;
  const first = firstDay(repo);
  if (!first || st.routineSeen?.includes(day)) return undefined;
  const start = weekOne(first);
  const fri = addDays(start, 6);
  const fajrOf = (d: string) => prayerTimes(d, st.coordinates, st.prayerMethod).fajr;
  if (!isFinal(fri, repo.reflections(fri, fri).length > 0, new Date(), fajrOf)) return undefined;
  const rows = routineFrom(repo.plans(start, fri), day, systemClock.timeZone);
  return rows.length ? { from: addDays(start, WEEKDAYS.indexOf(day)), rows } : undefined;
}

// F37 TP-1, F62 TP-8: weekday templates built from one activity library [S9-S16, S86].
export default function Templates({ onMenu }: { onMenu: () => void }) {
  const [lib, setLib] = useState<Library>(() => repo.library()!);
  const [day, setDay] = useState<Weekday>(() => weekday(localDate(new Date(), systemClock.timeZone)));
  const [entry, setEntry] = useState<TemplateEntry | 'new'>();
  const [copying, setCopying] = useState<'to' | 'from'>();
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [, bump] = useState(0);
  const routine = routineOf(day);
  // Every change saves and refreshes plans and alerts [spec module 4]; a refused change returns its message.
  const save: Save = (r) => {
    if (typeof r === 'string') return r;
    repo.saveLibrary(r);
    setLib(r);
    refresh(repo);
  };

  const check = checkFor(day);
  const entries = lib.entries
    .filter((e) => e.weekday === day)
    .map((e) => ({ e, at: startAt(lib, check, e.timing, entryDuration(lib, e)) }))
    .sort((a, b) => +a.at - +b.at);
  const nameOf = (id: string) => lib.activities.find((a) => a.id === id)?.name ?? '?';

  return (
    <ScrollView style={{ backgroundColor: C.bg }} contentContainerStyle={[s.screen, { paddingBottom: TAB_INSET }]} keyboardShouldPersistTaps="handled">
      <Header kicker="Routine" title="Templates" onMenu={onMenu} />
      <Segmented options={SHORT} value={DAY[day]} onChange={(d) => setDay(WEEKDAYS[SHORT.indexOf(d)])} />
      <PrayersCard lib={lib} save={save} />
      {entries.length > 0 ? (
        <>
          <Kicker>{DAY_NAMES[day]}</Kicker>
          <Group style={groupOnScreen}>
            {entries.map(({ e }) => (
              <Row key={e.id} label={nameOf(e.activityId)} value={`${timingText(e.timing)} · ${formatMin(entryDuration(lib, e))}`} onPress={() => setEntry(e)} />
            ))}
          </Group>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Btn title={`+ Add to ${DAY[day]}`} onPress={() => setEntry('new')} style={{ flex: 1, backgroundColor: C.s1 }} />
            <Btn title={`Copy ${DAY_NAMES[day]}`} onPress={() => setCopying('to')} style={{ flex: 1, backgroundColor: C.s1 }} />
          </View>
        </>
      ) : (
        <EmptyState
          icon={List}
          title={`Nothing else on ${DAY_NAMES[day]}`}
          body={`Add what you do every ${DAY_NAMES[day]}, or copy a similar day. After your first week, Mustamer suggests one from what you did.`}
          action={{ label: `+ Add to ${DAY_NAMES[day]}`, onPress: () => setEntry('new') }}
          text={{ label: 'Copy from another day', onPress: () => setCopying('from') }}
        />
      )}
      <Group style={groupOnScreen}>
        <Row label="Activity library" value={String(liveActivities(lib).length)} onPress={() => setLibraryOpen(true)} />
      </Group>

      {routine && <RoutineSheet key={day} lib={lib} day={day} {...routine} save={save} close={() => bump((n) => n + 1)} />}
      {copying === 'to' && <CopySheet lib={lib} day={day} save={save} close={() => setCopying(undefined)} />}
      {copying === 'from' && (
        <PickSheet
          title={`Copy to ${DAY_NAMES[day]} from`}
          options={DAY_OPTIONS.filter(([d]) => d !== day)}
          value={day}
          onCancel={() => setCopying(undefined)}
          onPick={(from) => {
            if (from !== day) save(copyDay(lib, from, [day]));
            setCopying(undefined);
          }}
        />
      )}
      {entry && (
        <EntrySheet
          lib={lib}
          day={day}
          entry={entry === 'new' ? undefined : entry}
          taken={entries.filter(({ e }) => e !== entry).map(({ e, at }) => [hhmm(at), hhmm(new Date(+at + entryDuration(lib, e) * 60_000))])}
          save={save}
          close={() => setEntry(undefined)}
        />
      )}
      <Modal visible={libraryOpen} animationType="slide" onRequestClose={() => setLibraryOpen(false)}>
        <LibraryScreen lib={lib} save={save} close={() => setLibraryOpen(false)} />
      </Modal>
    </ScrollView>
  );
}

// F38 TP-2: pick days; the button names what gets replaced (copy replaces) [S15, D11].
// F78 TP-10: "Your <Weekday> routine" from week 1. Add writes the ticked rows into the template; Cancel dismisses
// it for that weekday for good. Nothing is added without Add [D11].
function RoutineSheet({ lib, day, from, rows, save, close }: { lib: Library; day: Weekday; from: string; rows: RoutineRow[]; save: Save; close: () => void }) {
  const [ticks, setTicks] = useState(() => rows.map((r) => r.ticked));
  const [error, setError] = useState('');
  const n = ticks.filter(Boolean).length;
  const answered = () => {
    const st = repo.settings()!;
    repo.saveSettings({ ...st, routineSeen: [...(st.routineSeen ?? []), day] });
    close();
  };
  const add = () => {
    const err = save(addRoutine(lib, checkFor(day), rows.map((r, i) => ({ ...r, ticked: ticks[i] })), repo.settings()!.defaultSounds.task));
    if (err) return setError(err);
    answered();
  };
  return (
    <Sheet title={`Your ${DAY_NAMES[day]} routine`} onCancel={answered} action={n ? { label: `Add ${n}`, onPress: add } : undefined}>
      <Text style={[s.body, { color: C.muted, fontSize: 15 }]}>
        From {dayTitle(from)}. Tick what you do every {DAY_NAMES[day]}.
      </Text>
      <Group>
        {rows.map((r, i) => (
          <Pressable
            key={i}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: ticks[i] }}
            onPress={() => setTicks(ticks.map((t, j) => (j === i ? !t : t)))}
            style={[s.row, { flexWrap: 'nowrap', paddingHorizontal: 14, paddingVertical: 14 }]}
          >
            <View style={{ width: 26, height: 26, borderRadius: 7, alignItems: 'center', justifyContent: 'center', backgroundColor: ticks[i] ? C.gold : undefined, borderWidth: ticks[i] ? 0 : 2, borderColor: C.faint }}>
              {ticks[i] && <Check size={16} color={C.bg} />}
            </View>
            <Text style={[s.body, { fontSize: 16 }]}>{r.title}</Text>
            <Text style={[s.body, { flex: 1, textAlign: 'right', color: C.muted }]}>{`${timingText(r.timing)} · ${formatMin(r.lengthMin)}`}</Text>
          </Pressable>
        ))}
      </Group>
      <ErrorText>{error}</ErrorText>
      <Text style={[s.body, { color: C.muted }]}>One-offs like a dentist visit stay unticked. You can change all of it later.</Text>
    </Sheet>
  );
}

function CopySheet({ lib, day, save, close }: { lib: Library; day: Weekday; save: Save; close: () => void }) {
  const [to, setTo] = useState<Weekday[]>([]);
  const names = to.map((d) => DAY_NAMES[d]);
  return (
    <Sheet title={`Copy ${DAY_NAMES[day]} to`} onCancel={close}>
      <View style={s.row}>
        {WEEKDAYS.filter((d) => d !== day).map((d) => (
          <Chip key={d} label={DAY[d]} on={to.includes(d)} onPress={() => setTo(to.includes(d) ? to.filter((x) => x !== d) : [...to, d])} />
        ))}
      </View>
      {to.length > 0 && (
        <>
          <Text style={[s.body, { color: C.muted }]}>
            {names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]} will be replaced.
          </Text>
          <Btn
            kind="primary"
            title={`Copy (replaces ${to.map((d) => DAY[d]).join(', ')})`}
            onPress={() => {
              save(copyDay(lib, day, to));
              close();
            }}
          />
        </>
      )}
    </Sheet>
  );
}

// F41 TP-4, F63 TP-9: the Prayers block is one item, then your activities with length and sound [D71].
function LibraryScreen({ lib, save, close }: { lib: Library; save: Save; close: () => void }) {
  const [activity, setActivity] = useState<Activity | 'new'>();
  return (
    <ScrollView style={{ backgroundColor: C.bg }} contentContainerStyle={s.screen}>
      <View style={[s.row, { justifyContent: 'space-between', alignItems: 'flex-end' }]}>
        <View>
          <Pressable accessibilityRole="button" accessibilityLabel="Back to Templates" onPress={close} style={[s.row, { gap: 2 }]}>
            <ChevronLeft size={14} color={C.muted} />
            <Kicker>Templates</Kicker>
          </Pressable>
          <Text style={s.title}>Library</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="New activity" onPress={() => setActivity('new')} style={{ backgroundColor: C.s1, borderRadius: 999, padding: 9 }}>
          <Plus size={18} color={C.muted} />
        </Pressable>
      </View>
      <PrayersCard lib={lib} save={save} />
      <Kicker>Activities</Kicker>
      {liveActivities(lib).length ? (
        <Group style={groupOnScreen}>
          {liveActivities(lib).map((a) => (
            <Row key={a.id} label={a.name} value={`${formatMin(a.defaultDurationMin)} · ${soundName(a.soundId)}`} onPress={() => setActivity(a)} />
          ))}
        </Group>
      ) : (
        <EmptyState
          icon={Music}
          title="No activities yet"
          body="Add things you do often, like Gym or Read. Each gets a length and its own alert sound."
          action={{ label: '+ New activity', onPress: () => setActivity('new') }}
        />
      )}
      {activity && <ActivitySheet lib={lib} activity={activity === 'new' ? undefined : activity} save={save} close={() => setActivity(undefined)} />}
    </ScrollView>
  );
}

// F5, F37, F41: the pinned Prayers block card. It opens the block sheet (F44); it has no delete [D71].
export function PrayersCard({ lib, save }: { lib: Library; save?: Save }) {
  const [open, setOpen] = useState(false);
  const sound = lib.activities.find((a) => a.prayer)?.soundId ?? '';
  return (
    <>
      <Pressable
        accessibilityRole={save ? 'button' : undefined}
        disabled={!save}
        onPress={() => setOpen(true)}
        style={[s.card, { borderLeftWidth: 3, borderLeftColor: C.purple, flexDirection: 'row', alignItems: 'center' }]}
      >
        <View style={{ flex: 1, gap: 2 }}>
          <View style={[s.row, { gap: 6 }]}>
            <MasjidIcon size={16} color={C.text} />
            <Text style={[s.headline, { fontSize: 15 }]}>Prayers</Text>
          </View>
          <Text style={s.caption}>5 at their times · {soundName(sound)} · every day</Text>
        </View>
        {save && <ChevronRight size={16} color={C.faint} />}
      </Pressable>
      {open && save && <PrayersSheet lib={lib} save={save} close={() => setOpen(false)} />}
    </>
  );
}

// Minutes typed into a small sheet (lengths and prayer offsets), with an optional before/after switch.
function MinutesSheet({ title, value, after, onDone, onCancel }: { title: string; value: string; after?: boolean; onDone: (m: number, after: boolean) => void; onCancel: () => void }) {
  const [v, setV] = useState(value);
  const [a, setA] = useState(after ?? true);
  const [error, setError] = useState('');
  return (
    <Sheet
      title={title}
      onCancel={onCancel}
      action={{
        label: 'Done',
        onPress: () => (/^\d+$/.test(v) ? onDone(Number(v), a) : setError('Minutes must be a whole number.')),
      }}
    >
      <TextInput style={s.input} value={v} onChangeText={setV} keyboardType="number-pad" autoFocus placeholder="Minutes" placeholderTextColor={C.muted} accessibilityLabel="Minutes" />
      <ErrorText>{error}</ErrorText>
      {after !== undefined && <Segmented options={['before', 'after'] as const} value={a ? 'after' : 'before'} onChange={(x) => setA(x === 'after')} />}
    </Sheet>
  );
}

// Sound list with play buttons; tap to hear and choose; imported sounds say so [S6, S66, D46].
function SoundList({ value, sounds, onPick }: { value: string; sounds: Sound[]; onPick: (id: string) => void }) {
  return (
    <Group>
      {sounds.map((x) => (
        <Row
          key={x.id}
          icon={Play}
          label={x.name}
          value={x.kind === 'imported' ? 'imported' : undefined}
          check={x.id === value}
          onPress={() => {
            onPick(x.id);
            previewSound(x);
          }}
        />
      ))}
    </Group>
  );
}

const importInto = (setSounds: (s: Sound[]) => void, pick: (id: string) => void, setError: (e: string) => void) =>
  importSound(repo)
    .then((snd) => {
      if (!snd) return;
      setSounds(allSounds());
      pick(snd.id);
    })
    .catch((e) => setError(String(e?.message ?? e)));

// F44 TP-7: length per prayer, Jumu'ah on Fridays, one alert sound for all five. The adhan plays at the prayer
// time with no heads-up; the nudge 10 min later uses the default task sound [D73-D76].
function PrayersSheet({ lib, save, close }: { lib: Library; save: Save; close: () => void }) {
  const prayers = lib.activities.filter((a) => a.prayer);
  const [minutes, setMinutes] = useState<Record<string, number>>(() => Object.fromEntries(prayers.map((a) => [a.id, a.defaultDurationMin])));
  const [sound, setSound] = useState(prayers[0]?.soundId ?? '');
  const [sounds, setSounds] = useState(allSounds);
  const [editing, setEditing] = useState<Activity | 'sound'>();
  const [error, setError] = useState('');
  const st = repo.settings()!;
  const times = prayerTimes(localDate(new Date(), systemClock.timeZone), st.coordinates, st.prayerMethod);
  const submit = () => {
    let next: Library | string = lib;
    for (const a of prayers) if (typeof next !== 'string') next = updateActivity(next, a.id, { defaultDurationMin: minutes[a.id], soundId: sound });
    const err = save(next);
    if (err) setError(err);
    else close();
  };

  return (
    <Sheet
      title={
        <View style={[s.row, { gap: 6 }]}>
          <MasjidIcon size={16} color={C.text} />
          <Text style={[s.headline, { fontSize: 15 }]}>Prayers</Text>
        </View>
      }
      onCancel={close}
      action={{ label: 'Save', onPress: submit }}
    >
      <Text style={[s.body, { color: C.muted }]}>On every day at the calculated times.</Text>
      <Group>
        {prayers.map((a) => (
          <Row
            key={a.id}
            label={a.id === JUMUAH_ID ? `${a.name} (Fri)` : a.name}
            value={`${a.id === JUMUAH_ID ? 'replaces Dhuhr' : hhmm(times[a.prayer!])} · ${formatMin(minutes[a.id])}`}
            onPress={() => setEditing(a)}
          />
        ))}
      </Group>
      <ErrorText>{error}</ErrorText>
      <Group>
        <Row label="Alert sound" value={soundName(sound)} valueColor={C.gold} onPress={() => setEditing('sound')} />
        <Row label="Nudge if not started" value={soundName(st.defaultSounds.task)} />
      </Group>
      {editing && editing !== 'sound' && (
        <MinutesSheet
          title={editing.name}
          value={String(minutes[editing.id])}
          onCancel={() => setEditing(undefined)}
          onDone={(m) => {
            setMinutes({ ...minutes, [editing.id]: m });
            setEditing(undefined);
          }}
        />
      )}
      {editing === 'sound' && (
        <Sheet title="Alert sound" onCancel={() => setEditing(undefined)} action={{ label: 'Done', onPress: () => setEditing(undefined) }}>
          <SoundList value={sound} sounds={sounds} onPick={setSound} />
          {/* An imported clip can replace the adhan [D46, D74]. */}
          <Btn title="Import from Files" onPress={() => importInto(setSounds, setSound, setError)} />
          <ErrorText>{error}</ErrorText>
        </Sheet>
      )}
    </Sheet>
  );
}

// F42 TP-5, F43 TP-6: name, length and sound live on the activity, so one edit reaches every weekday [S9, S10, D45].
function ActivitySheet({ lib, activity, save, close }: { lib: Library; activity?: Activity; save: Save; close: () => void }) {
  const [name, setName] = useState(activity?.name ?? '');
  const [minutes, setMinutes] = useState(String(activity?.defaultDurationMin ?? 30));
  const [sound, setSound] = useState(activity?.soundId ?? repo.settings()!.defaultSounds.task);
  const [sounds, setSounds] = useState(allSounds);
  const [error, setError] = useState('');
  const fields = { name, defaultDurationMin: Number(minutes), soundId: sound };
  const submit = () => {
    let r: Library | string;
    if (activity) r = updateActivity(lib, activity.id, fields);
    else {
      const added = addActivity(lib, fields);
      r = typeof added === 'string' ? added : added.lib;
    }
    const err = save(r);
    if (err) setError(err);
    else close();
  };

  return (
    <Sheet title={activity ? activity.name : 'New activity'} onCancel={close} action={{ label: 'Save', onPress: submit }}>
      <TextInput style={s.input} value={name} onChangeText={setName} placeholder="Name, like Gym" placeholderTextColor={C.muted} accessibilityLabel="Activity name" />
      <View style={[s.input, { flexDirection: 'row', alignItems: 'center', paddingVertical: 0 }]}>
        <TextInput style={{ color: C.text, fontSize: 13.5, paddingVertical: 12, minWidth: 24 }} value={minutes} onChangeText={setMinutes} keyboardType="number-pad" accessibilityLabel="Default length in minutes" />
        <Text style={s.body}> min</Text>
      </View>
      <ErrorText>{error}</ErrorText>
      <Kicker>Sound</Kicker>
      <SoundList value={sound} sounds={sounds} onPick={setSound} />
      {/* Any audio from Files [S66, S67, D46]. */}
      <Btn title="Import from Files" onPress={() => importInto(setSounds, setSound, setError)} />
      <Text style={s.caption}>{IMPORT_NOTE}</Text>
      {activity && (
        // Shows where it's used; past days keep it under its old name [S86, D62].
        <Btn
          kind="text"
          title="Delete activity"
          style={{ alignSelf: 'center' }}
          onPress={() => {
            const days = usedOn(lib, activity.id).map((d) => DAY[d]);
            confirm(
              `Delete ${activity.name}?`,
              `${days.length ? `Used on ${days.join(', ')}. It's removed from those days and from upcoming plans. ` : ''}Past days keep it.`,
              'Delete',
              () => {
                save(deleteActivity(lib, activity.id, new Date()));
                close();
              },
            );
          }}
        />
      )}
    </Sheet>
  );
}

// F39 TP-3, F40 TP-3b: an activity, then a fixed time (the D79 picker) or minutes before/after a prayer,
// with an optional length for this weekday only [S11-S14, D11, D12, D45]. F72, F73: a fixed time is checked
// against that weekday's entries and prayers before Save [D79].
function EntrySheet({ lib, day, entry, taken, save, close }: { lib: Library; day: Weekday; entry?: TemplateEntry; taken: [string, string][]; save: Save; close: () => void }) {
  const t = entry?.timing;
  const [activityId, setActivityId] = useState(entry?.activityId);
  const own = lib.activities.find((a) => a.id === activityId)?.defaultDurationMin;
  const [prayerMode, setPrayerMode] = useState(typeof t === 'object');
  const [prayer, setPrayer] = useState<Prayer>(typeof t === 'object' ? t.prayer : 'fajr');
  const [fixed, setFixed] = useState(typeof t === 'string' ? t : '');
  const [offset, setOffset] = useState(typeof t === 'object' ? Math.abs(t.offsetMin) : 0);
  const [before, setBefore] = useState(typeof t === 'object' && isBefore(t));
  const [duration, setDuration] = useState(entry?.durationMin);
  const [editing, setEditing] = useState<'offset' | 'length'>();
  const [error, setError] = useState('');
  const length = duration ?? own ?? 30;
  const check = checkFor(day);
  const week = syncTemplate(undefined, { ...check, lib });
  const at = fixed && !prayerMode ? atLocal(check.date, fixed, check.timeZone) : undefined;
  const candidate = at && {
    ...newItem(check.date, check.timeZone, { title: lib.activities.find((a) => a.id === activityId)?.name ?? 'This', ...(entry && { id: `${check.date}:${entry.id}` }) }),
    plannedStart: at,
    plannedEnd: new Date(+at + length * 60_000),
  };
  const clash = candidate && resolveClash(week, candidate);

  // `sl`: a time picked from the overlap warning; `slide`: entries Slide moves to a fixed time, lengths kept [D79].
  const submit = (sl?: Slot, slide: PlanItem[] = []) => {
    if (!activityId) return setError('Pick an activity.');
    if (!prayerMode && !fixed) return setError('Set a start time.');
    const timing: Timing = prayerMode ? { prayer, offsetMin: offset, before: before || undefined } : sl ? hhmm(sl.start) : fixed;
    const fields = { weekday: day, activityId, timing, durationMin: duration && duration !== own ? duration : undefined };
    let next: Library | string = lib;
    for (const m of slide) if (typeof next !== 'string') next = updateEntry(next, m.entryId!, { timing: hhmm(m.plannedStart!) }, check);
    if (typeof next === 'string') return setError(next);
    const err = save(entry ? updateEntry(next, entry.id, fields, check) : addEntry(next, fields, check));
    if (err) setError(err);
    else close();
  };

  return (
    <Sheet title={`${entry ? 'Edit' : 'Add to'} ${DAY_NAMES[day]}`} onCancel={close} action={clash ? undefined : { label: 'Save', onPress: () => submit() }}>
      <Kicker>Activity</Kicker>
      <View style={s.row}>
        {liveActivities(lib).map((a) => (
          <Chip
            key={a.id}
            label={a.name}
            on={activityId === a.id}
            onPress={() => {
              setActivityId(a.id);
              setDuration(undefined);
              setError('');
            }}
          />
        ))}
      </View>
      <Kicker>When</Kicker>
      <Segmented options={['Fixed time', 'Around a prayer'] as const} value={prayerMode ? 'Around a prayer' : 'Fixed time'} onChange={(v) => setPrayerMode(v === 'Around a prayer')} />
      {prayerMode ? (
        <>
          <View style={s.row}>
            {PRAYERS.map(([p, name]) => (
              <Chip key={p} label={name} on={prayer === p} onPress={() => setPrayer(p)} />
            ))}
          </View>
          <Group>
            <Row label={before ? 'Ends' : 'Starts'} value={offsetText({ prayer, offsetMin: offset, before })} valueColor={C.gold} onPress={() => setEditing('offset')} />
            <Row label={`Length on ${DAY[day]}`} value={`${formatMin(length)}${own !== undefined ? ` (default ${formatMin(own)})` : ''}`} onPress={() => setEditing('length')} />
          </Group>
          <ErrorText>{error}</ErrorText>
        </>
      ) : (
        <SlotPicker
          start={fixed}
          length={length}
          own={own}
          suggest={nextFreeSlot('06:00', taken)}
          error={error}
          onChange={(st, len) => {
            setFixed(st);
            setDuration(len);
            setError('');
          }}
        />
      )}
      {clash && (
        <ClashNote
          plan={week}
          candidate={candidate}
          clash={clash}
          suggest={nextFreeSlot('06:00', taken)}
          onSave={submit}
          onMove={(v) => {
            setFixed(v);
            setError('');
          }}
        />
      )}
      {entry && (
        <Btn
          kind="destructive"
          title={`Remove from ${DAY_NAMES[day]}`}
          onPress={() => {
            save(removeEntry(lib, entry.id));
            close();
          }}
        />
      )}
      {editing === 'offset' && (
        <MinutesSheet
          title={before ? 'Ends' : 'Starts'}
          value={String(offset)}
          after={!before}
          onCancel={() => setEditing(undefined)}
          onDone={(m, after) => {
            setOffset(m);
            setBefore(!after);
            setEditing(undefined);
          }}
        />
      )}
      {editing === 'length' && (
        <MinutesSheet
          title={`Length on ${DAY[day]}`}
          value={String(length)}
          onCancel={() => setEditing(undefined)}
          onDone={(m) => {
            setDuration(m);
            setEditing(undefined);
          }}
        />
      )}
    </Sheet>
  );
}
