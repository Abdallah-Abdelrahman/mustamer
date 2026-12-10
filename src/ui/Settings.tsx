import { useState } from 'react';
import { Alert, ScrollView, Text, View } from 'react-native';
import { exportBackup, pickBackup, restoreBackup } from '../adapters/backup';
import { refresh } from '../adapters/refresh';
import { systemClock } from '../adapters/systemClock';
import { describeBackup } from '../core/backup';
import { addDays, localDate } from '../core/calendar';
import type { Settings as SettingsT } from '../core/repository';
import { BUILTIN_SOUNDS } from '../core/sounds';
import { repo, rows } from './db';
import { Btn, Chip, DayChoice, LocationField, MethodChoice, SoundChoice, TimeField } from './fields';
import { s } from './theme';

const fmt = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });

// Only the D43 items [S69]. Every change is saved right away.
// onRestored: the whole database was replaced, so the app reloads everything.
export default function Settings({ onClose, onRestored }: { onClose: () => void; onRestored: () => void }) {
  const [st, setSt] = useState(() => repo.settings()!);
  const [rest, setRest] = useState(() => repo.restDays());
  const set = (patch: Partial<SettingsT>) => {
    const next = { ...st, ...patch };
    repo.saveSettings(next);
    setSt(next);
    refresh(repo); // times, sounds and prayer times change the alerts
  };
  const sounds = [...BUILTIN_SOUNDS, ...repo.sounds()];
  const today = localDate(new Date(), systemClock.timeZone);
  const days = [...new Set([...Array.from({ length: 14 }, (_, i) => addDays(today, i)), ...rest.filter((d) => d >= today)])].sort();
  const fail = (title: string) => (e: unknown) => Alert.alert(title, e instanceof Error ? e.message : String(e));

  const importBackup = async () => {
    const picked = await pickBackup();
    if (!picked) return;
    if (typeof picked === 'string') return Alert.alert("Can't use this file", picked);
    Alert.alert('Replace all data?', `${describeBackup(picked.backup)}\n\nEverything in Mustamer now is replaced. This can't be undone.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Replace', style: 'destructive', onPress: () => restoreBackup(rows, picked).then(onRestored).catch(fail('Restore failed')) },
    ]);
  };

  return (
    <ScrollView contentContainerStyle={s.screen} keyboardShouldPersistTaps="handled">
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Text style={s.h1}>Settings</Text>
        <Btn title="Done" onPress={onClose} />
      </View>

      <Text style={s.h2}>Reflect</Text>
      <TimeField label="Evening Reflect at" value={st.reflectTime} onChange={(v) => set({ reflectTime: v })} />

      <Text style={s.h2}>Weekly review</Text>
      <DayChoice value={st.weeklyReviewDay} onChange={(d) => set({ weeklyReviewDay: d })} />
      <TimeField label="Weekly review at" value={st.weeklyReviewTime} onChange={(v) => set({ weeklyReviewTime: v })} />

      <Text style={s.h2}>Prayer times</Text>
      <LocationField value={st} onChange={(p) => set({ ...p, coordinates: p.coordinates ?? st.coordinates })} />
      <MethodChoice value={st.prayerMethod} location={st.coordinates} onChange={(m) => set({ prayerMethod: m })} />

      <Text style={s.h2}>Default sounds</Text>
      {(['task', 'highlight', 'reflect'] as const).map((k) => (
        <View key={k} style={{ gap: 6 }}>
          <Text style={s.text}>{{ task: 'Tasks', highlight: 'Highlight', reflect: 'Reflect' }[k]}</Text>
          <SoundChoice value={st.defaultSounds[k]} sounds={sounds} onChange={(id) => set({ defaultSounds: { ...st.defaultSounds, [k]: id } })} />
        </View>
      ))}

      <Text style={s.h2}>Rest days</Text>
      <Text style={s.note}>A rest day counts neither for nor against a streak. Its alerts still fire unless you remove its tasks.</Text>
      <View style={s.row}>
        {days.map((d) => (
          <Chip
            key={d}
            label={fmt(d)}
            on={rest.includes(d)}
            onPress={() => {
              repo.setRestDay(d, !rest.includes(d));
              setRest(repo.restDays());
            }}
          />
        ))}
      </View>

      <Text style={s.h2}>Backup</Text>
      <Text style={s.note}>One file with all your data and imported sounds. Save it to Files or iCloud Drive.</Text>
      <Btn title="Export backup" onPress={() => exportBackup(rows).catch(fail('Export failed'))} />
      <Btn title="Import backup" kind="danger" onPress={() => importBackup().catch(fail('Import failed'))} />
    </ScrollView>
  );
}
