import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Alert, AppState, Button, Modal, Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { actionQueue } from '../adapters/actionQueue';
import { importSound, previewSound } from '../adapters/sounds';
import type { QueuedAction } from '../core/actionQueue';
import type { Sound } from '../core/repository';
import { BUILTIN_SOUNDS, IMPORT_NOTE } from '../core/sounds';
import { repo } from './db';
import FirstRun from './FirstRun';
import Settings from './Settings';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

// Test: a task alert in 1 min (Start / Snooze 10 min / Skip) and its nudge 10 min later, with the chosen sound.
async function scheduleTestTask(sound: Sound) {
  await Notifications.requestPermissionsAsync();
  const item = `test${Date.now()}`;
  const alert = { title: `Test task (${sound.name})`, body: 'Time to start. 30 min.', sound: sound.file, categoryIdentifier: 'task' };
  const nudge = { ...alert, title: "Test task hasn't started", body: "You're 10 min late. Start now, snooze, or skip?" };
  const after = (seconds: number) => ({ type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds }) as const;
  await Notifications.scheduleNotificationAsync({ identifier: `${item}:start:0`, content: alert, trigger: after(60) });
  await Notifications.scheduleNotificationAsync({ identifier: `${item}:nudge:0`, content: nudge, trigger: after(660) });
}

// Test screen for T1 and T13, replaced by Today (T16). Shows the tap queue without acking: nothing saves it yet.
function TestScreen({ onSettings }: { onSettings: () => void }) {
  const [taps, setTaps] = useState<QueuedAction[]>(() => actionQueue.read());
  const [sounds, setSounds] = useState<Sound[]>(() => [...BUILTIN_SOUNDS, ...repo.sounds()]);
  const [chosen, setChosen] = useState<Sound>(BUILTIN_SOUNDS[0]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => state === 'active' && setTaps(actionQueue.read()));
    return () => sub.remove();
  }, []);

  const onImport = async () => {
    try {
      const sound = await importSound(repo);
      if (!sound) return;
      setSounds((s) => [...s, sound]);
      setChosen(sound);
    } catch (e) {
      Alert.alert("Can't import this file", e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>Mustamer</Text>
      <Button title="⚙ Settings" onPress={onSettings} />
      <Text style={styles.heading}>Sounds (tap to hear and choose)</Text>
      {sounds.map((s) => (
        <Pressable
          key={s.id}
          accessibilityRole="button"
          onPress={() => {
            setChosen(s);
            previewSound(s);
          }}
        >
          <Text style={s.id === chosen.id && styles.chosen}>
            {s.id === chosen.id ? '● ' : '○ '}
            {s.name} · {s.durationSec.toFixed(1)} s{s.kind === 'imported' ? ' · imported' : ''}
          </Text>
        </Pressable>
      ))}
      <Button title="Import a sound from Files" onPress={onImport} />
      <Text style={styles.note}>{IMPORT_NOTE}</Text>
      <Button title={`Schedule test task with ${chosen.name} (alert in 1 min)`} onPress={() => scheduleTestTask(chosen)} />
      <Text style={styles.heading}>Recorded taps</Text>
      <Button
        title="Clear recorded taps"
        onPress={() => {
          actionQueue.ack(taps.length);
          setTaps(actionQueue.read());
        }}
      />
      {taps.length === 0 && <Text>No taps recorded yet.</Text>}
      {[...taps].reverse().map((t) => (
        <Text key={`${t.id}-${t.at}`}>
          {new Date(t.at).toLocaleTimeString()} · {t.action} · {t.id}
        </Text>
      ))}
      <StatusBar style="dark" />
    </ScrollView>
  );
}

// First run until settings exist [S1-S8]; Settings opens from the gear [D36].
export default function App() {
  const [ready, setReady] = useState(() => !!repo.settings());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [generation, setGeneration] = useState(0);
  if (!ready) return <FirstRun onDone={() => setReady(true)} />;
  return (
    <>
      <TestScreen key={generation} onSettings={() => setSettingsOpen(true)} />
      <Modal visible={settingsOpen} animationType="slide" onRequestClose={() => setSettingsOpen(false)}>
        <Settings
          onClose={() => setSettingsOpen(false)}
          onRestored={() => {
            setSettingsOpen(false);
            setGeneration((g) => g + 1);
            setReady(!!repo.settings());
            Alert.alert('Backup restored');
          }}
        />
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  container: { backgroundColor: '#fff', paddingTop: 80, paddingHorizontal: 16, paddingBottom: 40, gap: 8 },
  title: { fontSize: 24, fontWeight: '600' },
  heading: { fontSize: 17, fontWeight: '600', marginTop: 12 },
  chosen: { fontWeight: '600' },
  note: { color: '#666', fontSize: 13 },
});
