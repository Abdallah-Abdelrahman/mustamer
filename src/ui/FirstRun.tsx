import * as Notifications from 'expo-notifications';
import { useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { addActivity, liveActivities, seedLibrary, type Library } from '../core/library';
import type { Settings } from '../core/repository';
import { BUILTIN_SOUNDS, DEFAULT_SOUNDS } from '../core/sounds';
import { repo } from './db';
import { Btn, DayChoice, LocationField, MethodChoice, SoundChoice, TimeField, type Place } from './fields';
import { C, s } from './theme';

type Draft = Omit<Settings, 'coordinates'> & Place;

const DEFAULTS: Draft = {
  reflectTime: '21:30',
  weeklyReviewDay: 'fri', // last step of Friday's Reflect by default [D35]
  weeklyReviewTime: '21:30',
  prayerMethod: 'MuslimWorldLeague',
  locationMode: 'gps',
  defaultSounds: DEFAULT_SOUNDS,
};

const STEPS = ['Alerts', 'Location', 'Prayer times', 'Activities', 'Evening'] as const;

// Setup on first open [S1-S8]. Only the location is required: every day starts at Fajr.
export default function FirstRun({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<Draft>(DEFAULTS);
  const [lib, setLib] = useState<Library>(() => repo.library() ?? seedLibrary()); // five prayers [D63]
  const [alerts, setAlerts] = useState('');
  const [name, setName] = useState('');
  const [minutes, setMinutes] = useState('30');
  const [sound, setSound] = useState(DEFAULT_SOUNDS.task);
  const [error, setError] = useState('');
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  const finish = () => {
    repo.saveLibrary(lib);
    repo.saveSettings({ ...draft, coordinates: draft.coordinates! });
    onDone();
  };
  const last = step === STEPS.length - 1;
  const blocked = step >= 1 && !draft.coordinates; // can't skip past location

  return (
    <ScrollView contentContainerStyle={s.screen} keyboardShouldPersistTaps="handled">
      <Text style={s.kicker}>
        Setup {step + 1} of {STEPS.length}
      </Text>
      <Text style={s.h1}>{STEPS[step]}</Text>

      {step === 0 && (
        <View style={{ gap: 12 }}>
          <Text style={s.text}>
            Mustamer alerts you 5 min before each task, at its start and once more 10 min later. The buttons on the alert save your tap
            without opening the app.
          </Text>
          <Btn
            title="Allow notifications"
            kind="primary"
            onPress={async () => {
              const { granted } = await Notifications.requestPermissionsAsync();
              setAlerts(granted ? 'Notifications are on.' : 'Notifications are off. Turn them on in iOS Settings › Mustamer › Notifications.');
            }}
          />
          {!!alerts && <Text style={s.text}>{alerts}</Text>}
          <Text style={s.note}>
            Focus modes: to keep alerts during a Focus, open iOS Settings › Focus › (your Focus) › Apps and add Mustamer.
          </Text>
          <Text style={s.note}>
            The silent switch mutes alert sounds on this free install. Alerts still show and vibrate.
          </Text>
        </View>
      )}

      {step === 1 && (
        <View style={{ gap: 12 }}>
          <Text style={s.text}>Prayer times are calculated on your phone from your location, with no internet.</Text>
          <LocationField value={draft} onChange={set} />
        </View>
      )}

      {step === 2 && (
        <View style={{ gap: 12 }}>
          <Text style={s.text}>Pick the method your mosque uses. Compare today&apos;s times below.</Text>
          <MethodChoice value={draft.prayerMethod} location={draft.coordinates} onChange={(m) => set({ prayerMethod: m })} />
        </View>
      )}

      {step === 3 && (
        <View style={{ gap: 12 }}>
          <Text style={s.note}>The Prayers block is ready: the five prayers at their times, every day. Add the things you do; you place them on weekdays in Templates.</Text>
          {liveActivities(lib).map((a) => (
            <Text key={a.id} style={s.text}>
              {a.name} · {a.defaultDurationMin} min · {BUILTIN_SOUNDS.find((x) => x.id === a.soundId)?.name ?? 'custom sound'}
            </Text>
          ))}
          <View style={s.card}>
            <TextInput style={s.input} placeholder="Name, like Gym" placeholderTextColor={C.muted} value={name} onChangeText={setName} accessibilityLabel="Activity name" />
            <TextInput
              style={s.input}
              placeholder="Minutes"
              placeholderTextColor={C.muted}
              value={minutes}
              onChangeText={setMinutes}
              keyboardType="number-pad"
              accessibilityLabel="Default duration in minutes"
            />
            <Text style={s.note}>Sound (tap to hear)</Text>
            <SoundChoice value={sound} sounds={BUILTIN_SOUNDS} onChange={setSound} />
            {!!error && <Text style={s.error}>{error}</Text>}
            <Btn
              title="Add activity"
              onPress={() => {
                const r = addActivity(lib, { name, defaultDurationMin: Number(minutes), soundId: sound });
                if (typeof r === 'string') return setError(r);
                setLib(r.lib);
                setName('');
                setError('');
              }}
            />
          </View>
        </View>
      )}

      {step === 4 && (
        <View style={{ gap: 12 }}>
          <TimeField label="Evening Reflect at" value={draft.reflectTime} onChange={(v) => set({ reflectTime: v })} />
          <Text style={s.text}>Weekly review day</Text>
          <DayChoice value={draft.weeklyReviewDay} onChange={(d) => set({ weeklyReviewDay: d })} />
          <TimeField label="Weekly review at" value={draft.weeklyReviewTime} onChange={(v) => set({ weeklyReviewTime: v })} />
        </View>
      )}

      {blocked && <Text style={s.error}>Set your location to continue.</Text>}
      <View style={[s.row, { marginTop: 12 }]}>
        {step > 0 && <Btn title="Back" onPress={() => setStep(step - 1)} />}
        <View style={{ flex: 1 }}>
          <Btn
            title={last ? 'Finish' : step === 1 ? 'Next' : 'Next (or skip)'}
            kind="primary"
            onPress={() => (blocked ? undefined : last ? finish() : setStep(step + 1))}
          />
        </View>
      </View>
    </ScrollView>
  );
}
