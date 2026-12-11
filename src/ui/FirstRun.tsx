import * as Notifications from 'expo-notifications';
import { Bell, Moon, Music } from 'lucide-react-native';
import { useState } from 'react';
import { Image, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { formatMin, localDate } from '../core/calendar';
import { addActivity, liveActivities, seedLibrary, type Library } from '../core/library';
import { nearestCity } from '../core/cities';
import { methodFor, prayerTimes } from '../core/prayer';
import type { Settings } from '../core/repository';
import { BUILTIN_SOUNDS, DEFAULT_SOUNDS } from '../core/sounds';
import { previewSound } from '../adapters/sounds';
import { systemClock } from '../adapters/systemClock';
import { repo } from './db';
import { countryOf, DAY_OPTIONS, groupOnScreen, hhmm, LocationField, MethodSheet, methodName, PickSheet, PickRow, type Place } from './fields';
import { Btn, ErrorText, Group, Kicker, Row, TimeRow } from './kit';
import { C, s } from './theme';
import { PrayersCard } from './Templates';

type Draft = Omit<Settings, 'coordinates'> & Place;

const DEFAULTS: Draft = {
  reflectTime: '21:30',
  weeklyReviewDay: 'fri', // last step of Friday's Reflect by default [D35]
  weeklyReviewTime: '21:30',
  prayerMethod: 'MuslimWorldLeague',
  locationMode: 'gps',
  defaultSounds: DEFAULT_SOUNDS,
};

// F1, F2, F5, F6: the method is not a step, it follows the country [D18].
const STEPS = 4;
const soundName = (id: string) => BUILTIN_SOUNDS.find((x) => x.id === id)?.name ?? 'Custom sound';

// Setup on first open [S1-S8], frames F1-F6. Only the location is required: every day starts at Fajr.
export default function FirstRun({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<Draft>(DEFAULTS);
  const [lib, setLib] = useState<Library>(() => repo.library() ?? seedLibrary()); // the Prayers block [D71]
  const [name, setName] = useState('');
  const [minutes, setMinutes] = useState('');
  const [sound, setSound] = useState(DEFAULT_SOUNDS.task);
  const [picking, setPicking] = useState(false);
  const [method, setMethod] = useState<'auto' | 'open' | 'mine'>('auto');
  const [error, setError] = useState('');
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const countryOfPlace = (p: Place) => (p.manualCity ? p.manualCity.split(', ')[1] : p.coordinates && countryOf(nearestCity(p.coordinates)));
  const country = countryOfPlace(draft);
  // A new place brings its country's method, unless I picked one in F4.
  const place = (p: Place) => set(method === 'mine' ? p : { ...p, prayerMethod: methodFor(countryOfPlace(p)) });

  const finish = () => {
    repo.saveLibrary(lib);
    repo.saveSettings({ ...draft, coordinates: draft.coordinates!, installedAt: new Date() }); // day one starts now [D56]
    onDone();
  };
  const next = () => (step === STEPS - 1 ? finish() : setStep(step + 1));
  const blocked = step >= 1 && !draft.coordinates; // can't skip past location
  const times = draft.coordinates && prayerTimes(localDate(new Date(), systemClock.timeZone), draft.coordinates, draft.prayerMethod);

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentContainerStyle={[s.screen, { paddingBottom: 24 }]} keyboardShouldPersistTaps="handled">
        <View style={{ flexDirection: 'row', gap: 6, marginBottom: 8 }}>
          {Array.from({ length: STEPS }, (_, i) => (
            <View key={i} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: i <= step ? C.gold : C.s2 }} />
          ))}
        </View>
        {step > 0 && (
          <View style={{ gap: 6 }}>
            <Kicker>{`Step ${step + 1} of ${STEPS}`}</Kicker>
            <Text style={[s.title, { fontSize: 30 }]}>{['', 'Prayer times', 'Your activities', 'Evenings'][step]}</Text>
            <Text style={[s.body, { color: C.muted }]}>
              {
                [
                  '',
                  'Calculated on your phone from where you are. No internet needed.',
                  'Things you do often. You place them on weekdays in Templates.',
                  'One short Reflect closes each day. The weekly review closes each Sat to Fri week.',
                ][step]
              }
            </Text>
          </View>
        )}

        {/* F1 FR-1 */}
        {step === 0 && (
          <View style={{ gap: 16, alignItems: 'center', paddingTop: 32 }}>
            <Image source={require('../../assets/icon.png')} accessibilityIgnoresInvertColors style={{ width: 96, height: 96, borderRadius: 22, borderWidth: 1, borderColor: C.line }} />
            <Text style={[s.title, { fontSize: 30 }]}>Mustamer</Text>
            <Text style={[s.body, { color: C.muted, textAlign: 'center' }]}>Plan one Highlight a day, get a nudge when each task starts, reflect each evening.</Text>
            <View style={[s.card, { alignSelf: 'stretch' }]}>
              <View style={s.row}>
                <Bell size={16} color={C.text} />
                <Text style={s.headline}>Alerts for every task</Text>
              </View>
              <Text style={[s.body, { color: C.muted }]}>5 min before, at the start, and one nudge if you haven&apos;t started. Start, Snooze and Skip work from the lock screen.</Text>
            </View>
          </View>
        )}

        {/* F2 FR-2, F3 FR-2b */}
        {step === 1 && (
          <>
            <LocationField value={draft} onChange={place} />
            {draft.coordinates && (
              <View style={[s.card, { flexDirection: 'row', alignItems: 'center' }]}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Kicker>Method</Kicker>
                  <Text style={s.body}>
                    {methodName(draft.prayerMethod)}
                    {country && methodFor(country) === draft.prayerMethod ? `, used in ${country}` : ''}
                  </Text>
                </View>
                <Btn small kind="text" title="Change" onPress={() => setMethod('open')} />
              </View>
            )}
            {method === 'open' && (
              <MethodSheet
                value={draft.prayerMethod}
                location={draft.coordinates}
                onCancel={() => setMethod('auto')}
                onDone={(m) => {
                  set({ prayerMethod: m });
                  setMethod('mine');
                }}
              />
            )}
            {times && (
              <>
                <Kicker>Today</Kicker>
                <Group style={groupOnScreen}>
                  {(['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const).map((p) => (
                    <Row key={p} label={p[0].toUpperCase() + p.slice(1)} value={hhmm(times[p])} />
                  ))}
                </Group>
              </>
            )}
          </>
        )}

        {/* F5 FR-4 */}
        {step === 2 && (
          <>
            <PrayersCard lib={lib} />
            {liveActivities(lib).length > 0 && (
              <Group style={groupOnScreen}>
                {liveActivities(lib).map((a) => (
                  <Row key={a.id} label={a.name} value={`${formatMin(a.defaultDurationMin)} · ${soundName(a.soundId)}`} />
                ))}
              </Group>
            )}
            <View style={s.card}>
              <TextInput style={s.input} placeholder="Name, like Gym" placeholderTextColor={C.muted} value={name} onChangeText={setName} accessibilityLabel="Activity name" />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TextInput style={[s.input, { flex: 1 }]} placeholder="Minutes" placeholderTextColor={C.muted} value={minutes} onChangeText={setMinutes} keyboardType="number-pad" accessibilityLabel="Default length in minutes" />
                <Pressable accessibilityRole="button" accessibilityLabel="Sound" onPress={() => setPicking(true)} style={[s.input, { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 }]}>
                  <Music size={16} color={C.text} />
                  <Text style={s.body}>{soundName(sound)}</Text>
                </Pressable>
              </View>
              <ErrorText>{error}</ErrorText>
              <Btn
                title="+ Add activity"
                onPress={() => {
                  const r = addActivity(lib, { name, defaultDurationMin: Number(minutes || 30), soundId: sound });
                  if (typeof r === 'string') return setError(r);
                  setLib(r.lib);
                  setName('');
                  setMinutes('');
                  setError('');
                }}
              />
            </View>
            {picking && (
              <PickSheet
                title="Sound"
                options={BUILTIN_SOUNDS.map((x) => [x.id, x.name] as [string, string])}
                value={sound}
                onTap={(id) => previewSound(BUILTIN_SOUNDS.find((x) => x.id === id)!)}
                onCancel={() => setPicking(false)}
                onPick={(id) => {
                  setSound(id);
                  setPicking(false);
                }}
              />
            )}
          </>
        )}

        {/* F6 FR-5 */}
        {step === 3 && (
          <>
            <Kicker>Daily</Kicker>
            <Group style={groupOnScreen}>
              <TimeRow label="Evening Reflect" icon={Moon} value={draft.reflectTime} onChange={(v) => set({ reflectTime: v })} />
            </Group>
            <Kicker>Weekly review</Kicker>
            <Group style={groupOnScreen}>
              <PickRow label="Day" options={DAY_OPTIONS} value={draft.weeklyReviewDay} onChange={(d) => set({ weeklyReviewDay: d })} />
              <TimeRow label="Time" sheetTitle="Weekly review" value={draft.weeklyReviewTime} onChange={(v) => set({ weeklyReviewTime: v })} />
            </Group>
          </>
        )}
      </ScrollView>

      {/* One primary button, pinned at the bottom. */}
      <View style={{ paddingHorizontal: 16, paddingBottom: 40, gap: 12 }}>
        {step === 0 ? (
          <>
            <Btn title="Allow notifications" kind="primary" onPress={() => Notifications.requestPermissionsAsync().finally(next)} />
            <Btn title="Not now" kind="text" onPress={next} />
          </>
        ) : blocked ? (
          <>
            <Btn title="Next" onPress={() => undefined} style={{ opacity: 0.5 }} />
            <Text style={[s.caption, { textAlign: 'center', fontSize: 13 }]}>Set a location to continue</Text>
          </>
        ) : (
          <>
            <Btn title={step === STEPS - 1 ? 'Finish' : 'Next'} kind="primary" onPress={next} />
            {step === 2 && <Btn title="Skip" kind="text" onPress={next} />}
          </>
        )}
      </View>
    </View>
  );
}
