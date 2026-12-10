import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Alert, AppState, Modal } from 'react-native';
import { refresh } from '../adapters/refresh';
import type { BadgeAward } from '../core/repository';
import { repo } from './db';
import FirstRun from './FirstRun';
import Reflect, { Celebration, pastCelebrations } from './Reflect';
import Settings from './Settings';
import Today from './Today';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

// First run until settings exist [S1-S8]; Settings opens from the gear [D36].
export default function App() {
  const [ready, setReady] = useState(() => !!repo.settings());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [generation, setGeneration] = useState(0);
  const [version, setVersion] = useState(0);
  const [reflectOpen, setReflectOpen] = useState(false);
  const [celebrations, setCelebrations] = useState<BadgeAward[]>([]);
  // The notification refresh on every open [spec module 4]; it also applies the queued taps.
  // Badges earned on days the app wasn't opened are celebrated now [module 8].
  const sync = () =>
    refresh(repo).then(() => {
      setVersion((v) => v + 1);
      if (repo.settings()) setCelebrations(pastCelebrations());
    });
  useEffect(() => {
    sync();
    const sub = AppState.addEventListener('change', (state) => state === 'active' && sync());
    return () => sub.remove();
  }, []);

  // Tapping the Reflect reminder opens the flow, also when the tap launched the app [spec: Reflect category].
  useEffect(() => {
    const open = (r: Notifications.NotificationResponse | null) => {
      if (r && /:reflect:\d+$/.test(r.notification.request.identifier) && r.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER)
        setReflectOpen(true);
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
      <Today key={generation} onSettings={() => setSettingsOpen(true)} onReflect={() => setReflectOpen(true)} version={version} />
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
