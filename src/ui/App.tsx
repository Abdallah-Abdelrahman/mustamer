import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Alert, AppState, Button, Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { actionQueue } from '../adapters/actionQueue';
import { exportBackup, pickBackup, restoreBackup } from '../adapters/backup';
import { gpsLocation } from '../adapters/location';
import { importSound, previewSound } from '../adapters/sounds';
import { openRows } from '../adapters/sqliteRows';
import type { QueuedAction } from '../core/actionQueue';
import { describeBackup } from '../core/backup';
import { COUNTRIES } from '../core/cities';
import { createRepository, type Sound } from '../core/repository';
import { BUILTIN_SOUNDS, IMPORT_NOTE } from '../core/sounds';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

const rows = openRows();
const repo = createRepository(rows);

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

// Test screen for T1, T13 and T14, replaced by Today (T16). Shows the tap queue without acking: nothing saves it yet.
export default function App() {
  const [taps, setTaps] = useState<QueuedAction[]>(() => actionQueue.read());
  const [sounds, setSounds] = useState<Sound[]>(() => [...BUILTIN_SOUNDS, ...repo.sounds()]);
  const [chosen, setChosen] = useState<Sound>(BUILTIN_SOUNDS[0]);
  const [where, setWhere] = useState('');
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

  const fail = (title: string) => (e: unknown) => Alert.alert(title, e instanceof Error ? e.message : String(e));

  const onLocate = () =>
    gpsLocation()
      .then((loc) =>
        setWhere(loc ? `${loc.latitude.toFixed(4)}, ${loc.longitude.toFixed(4)}` : `No GPS: the city list (${COUNTRIES.length} countries) is the fallback`),
      )
      .catch(fail('Location failed'));

  const onImportBackup = async () => {
    const picked = await pickBackup();
    if (!picked) return;
    if (typeof picked === 'string') return Alert.alert("Can't use this file", picked);
    Alert.alert('Replace all data?', `${describeBackup(picked.backup)}\n\nEverything in Mustamer now is replaced. This can't be undone.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Replace',
        style: 'destructive',
        onPress: () =>
          restoreBackup(rows, picked)
            .then(() => {
              setSounds([...BUILTIN_SOUNDS, ...repo.sounds()]);
              setChosen(BUILTIN_SOUNDS[0]);
              Alert.alert('Backup restored');
            })
            .catch(fail('Restore failed')),
      },
    ]);
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>Mustamer</Text>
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
      <Text style={styles.heading}>Location</Text>
      <Button title="Use my location (GPS)" onPress={onLocate} />
      {!!where && <Text>{where}</Text>}
      <Text style={styles.heading}>Backup</Text>
      <Button title="Export backup" onPress={() => exportBackup(rows).catch(fail('Export failed'))} />
      <Button title="Import backup" onPress={() => onImportBackup().catch(fail('Import failed'))} />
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
      <StatusBar style="auto" />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { backgroundColor: '#fff', paddingTop: 80, paddingHorizontal: 16, paddingBottom: 40, gap: 8 },
  title: { fontSize: 24, fontWeight: '600' },
  heading: { fontSize: 17, fontWeight: '600', marginTop: 12 },
  chosen: { fontWeight: '600' },
  note: { color: '#666', fontSize: 13 },
});
