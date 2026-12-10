import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Alert, AppState, Modal, Pressable, Text, View } from 'react-native';
import { followGps } from '../adapters/location';
import { refresh } from '../adapters/refresh';
import { systemClock } from '../adapters/systemClock';
import type { BadgeAward } from '../core/repository';
import { repo } from './db';
import FirstRun from './FirstRun';
import Reflect, { Celebration, pastCelebrations } from './Reflect';
import Settings from './Settings';
import Templates from './Templates';
import { C } from './theme';
import Today from './Today';
import Week, { pendingReview } from './Week';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

// Bottom tabs Today, Week and Templates; Settings is the gear at the top right [S73, D36].
const TABS = ['Today', 'Week', 'Templates'] as const;
type Tab = (typeof TABS)[number];

// First run until settings exist [S1-S8].
export default function App() {
  const [ready, setReady] = useState(() => !!repo.settings());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [generation, setGeneration] = useState(0);
  const [version, setVersion] = useState(0);
  const [reflectOpen, setReflectOpen] = useState(false);
  const [celebrations, setCelebrations] = useState<BadgeAward[]>([]);
  // A weekly review still waiting is offered on open [D35].
  const [tab, setTab] = useState<Tab>(() => (pendingReview() ? 'Week' : 'Today'));
  // The notification refresh on every open [spec module 4]; it also applies the queued taps.
  // Badges earned on days the app wasn't opened are celebrated now [module 8]. GPS mode re-reads the position first [D18].
  const sync = () =>
    followGps(repo, systemClock.now(), systemClock.timeZone)
      .then(() => refresh(repo))
      .then(() => {
        setVersion((v) => v + 1);
        if (repo.settings()) setCelebrations(pastCelebrations());
      });
  useEffect(() => {
    sync();
    const sub = AppState.addEventListener('change', (state) => state === 'active' && sync());
    return () => sub.remove();
  }, []);

  // Tapping the Reflect reminder opens the flow, the review reminder opens Week; also when the tap launched the app.
  useEffect(() => {
    const open = (r: Notifications.NotificationResponse | null) => {
      if (!r || r.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
      const id = r.notification.request.identifier;
      if (/:reflect:\d+$/.test(id)) setReflectOpen(true);
      if (/:review:\d+$/.test(id)) setTab('Week');
    };
    Notifications.getLastNotificationResponseAsync().then((r) => {
      open(r);
      Notifications.clearLastNotificationResponseAsync();
    });
    const sub = Notifications.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
  }, []);

  if (!ready)
    return (
      <FirstRun
        onDone={() => {
          setReady(true);
          sync();
        }}
      />
    );
  return (
    <>
      <StatusBar style="light" />
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        {tab === 'Today' && <Today key={generation} onSettings={() => setSettingsOpen(true)} onReflect={() => setReflectOpen(true)} version={version} />}
        {tab === 'Week' && <Week key={`${generation}:${version}`} onSettings={() => setSettingsOpen(true)} />}
        {tab === 'Templates' && <Templates key={generation} onSettings={() => setSettingsOpen(true)} />}
      </View>
      <View style={{ flexDirection: 'row', backgroundColor: C.card, borderTopWidth: 1, borderTopColor: C.line, paddingBottom: 28 }}>
        {TABS.map((t) => (
          <Pressable
            key={t}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === t }}
            onPress={() => {
              setTab(t);
              setVersion((v) => v + 1); // fresh numbers after edits elsewhere
            }}
            style={{ flex: 1, alignItems: 'center', paddingVertical: 10 }}
          >
            <Text style={{ color: tab === t ? C.gold : C.muted, fontWeight: '600' }}>{t}</Text>
          </Pressable>
        ))}
      </View>
      <Modal visible={reflectOpen} animationType="slide" onRequestClose={() => setReflectOpen(false)}>
        <Reflect
          onClose={() => {
            setReflectOpen(false);
            setCelebrations([]); // Reflect celebrates every uncelebrated badge itself
            setVersion((v) => v + 1);
          }}
        />
      </Modal>
      <Modal visible={celebrations.length > 0 && !reflectOpen} animationType="fade">
        {celebrations.length > 0 && (
          <Celebration
            awards={celebrations}
            onDone={() => {
              celebrations.forEach((a) => repo.saveBadge({ ...a, celebratedAt: new Date() }));
              setCelebrations([]);
            }}
          />
        )}
      </Modal>
      <Modal visible={settingsOpen} animationType="slide" onRequestClose={() => setSettingsOpen(false)}>
        <Settings
          onClose={() => setSettingsOpen(false)}
          onRestored={() => {
            setSettingsOpen(false);
            setGeneration((g) => g + 1);
            setReady(!!repo.settings());
            sync();
            Alert.alert('Backup restored');
          }}
        />
      </Modal>
    </>
  );
}
