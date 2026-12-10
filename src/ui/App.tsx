import { Asset } from 'expo-asset';
import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { AppState, Button, FlatList, StyleSheet, Text, View } from 'react-native';
import { actionQueue, installSound } from '../adapters/actionQueue';
import type { QueuedAction } from '../core/actionQueue';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

const SOUND = 's1-soft-chime.caf';

// T1 test: a task alert in 1 min (Start / Snooze 10 min / Skip) and its nudge 10 min later.
async function scheduleTestTask() {
  await Notifications.requestPermissionsAsync();
  const [sound] = await Asset.loadAsync(require('../../assets/sounds/s1-soft-chime.caf'));
  installSound(sound.localUri!, SOUND);
  const item = `test${Date.now()}`;
  const alert = { title: 'Test task', body: 'Time to start. 30 min.', sound: SOUND, categoryIdentifier: 'task' };
  const nudge = { ...alert, title: "Test task hasn't started", body: "You're 10 min late. Start now, snooze, or skip?" };
  const after = (seconds: number) => ({ type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds }) as const;
  await Notifications.scheduleNotificationAsync({ identifier: `${item}:start:0`, content: alert, trigger: after(60) });
  await Notifications.scheduleNotificationAsync({ identifier: `${item}:nudge:0`, content: nudge, trigger: after(660) });
}

// T1 test screen, replaced by Today (T16). Shows the queue without acking: nothing saves it yet.
export default function App() {
  const [taps, setTaps] = useState<QueuedAction[]>(() => actionQueue.read());
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => state === 'active' && setTaps(actionQueue.read()));
    return () => sub.remove();
  }, []);

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Mustamer</Text>
      <Button title="Schedule test task (alert in 1 min)" onPress={scheduleTestTask} />
      <Button
        title="Clear recorded taps"
        onPress={() => {
          actionQueue.ack(taps.length);
          setTaps(actionQueue.read());
        }}
      />
      <FlatList
        data={[...taps].reverse()}
        keyExtractor={(t) => `${t.id}-${t.at}`}
        ListEmptyComponent={<Text>No taps recorded yet.</Text>}
        renderItem={({ item }) => (
          <Text>
            {new Date(item.at).toLocaleTimeString()} · {item.action} · {item.id}
          </Text>
        )}
      />
      <StatusBar style="auto" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff', paddingTop: 80, paddingHorizontal: 16, gap: 8 },
  title: { fontSize: 24, fontWeight: '600' },
});
