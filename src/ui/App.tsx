import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Alert, AppState, Modal } from 'react-native';
import { refresh } from '../adapters/refresh';
import { repo } from './db';
import FirstRun from './FirstRun';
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
  // The notification refresh on every open [spec module 4]; it also applies the queued taps.
  const sync = () =>
    refresh(repo).then(() => setVersion((v) => v + 1));
  useEffect(() => {
    sync();
    const sub = AppState.addEventListener('change', (state) => state === 'active' && sync());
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
      <Today key={generation} onSettings={() => setSettingsOpen(true)} version={version} />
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
