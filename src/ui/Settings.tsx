import { ChevronLeft, Moon, X } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import app from '../../app.json';
import { exportBackup, pickBackup, restoreBackup } from '../adapters/backup';
import { refresh } from '../adapters/refresh';
import { systemClock } from '../adapters/systemClock';
import { describeBackup } from '../core/backup';
import { addDays, localDate } from '../core/calendar';
import { nearestCity } from '../core/cities';
import type { Settings as SettingsT } from '../core/repository';
import { BUILTIN_SOUNDS } from '../core/sounds';
import { repo, rows } from './db';
import { DAY_OPTIONS, groupOnScreen, LocationField, MethodSheet, methodName, PickRow, PickSheet, SoundRow } from './fields';
import { confirm, EmptyState, ErrorText, Group, Kicker, Row, Sheet, TimeRow } from './kit';
import { C, s } from './theme';

const fmt = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');

// F45-F47 ST-1 to ST-3: only the D43 items, grouped rows [S69]. Every change is saved right away.
// F45: pushed from the menu; Back returns to the open menu [D36]. onRestored: the whole database was
// replaced, so the app reloads everything (F48 toast).
export default function Settings({ onBack, onRestored }: { onBack: () => void; onRestored: () => void }) {
  const [st, setSt] = useState(() => repo.settings()!);
  const [rest, setRest] = useState(() => repo.restDays());
  const [open, setOpen] = useState<'location' | 'method' | 'rest'>();
  const [error, setError] = useState('');
  const set = (patch: Partial<SettingsT>) => {
    const next = { ...st, ...patch };
    repo.saveSettings(next);
    setSt(next);
    refresh(repo); // times, sounds and prayer times change the alerts
  };
  const sounds = [...BUILTIN_SOUNDS, ...repo.sounds()];
  const today = localDate(new Date(), systemClock.timeZone);
  const upcoming = rest.filter((d) => d >= today);
  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e));
  const where = st.locationMode === 'manual' && st.manualCity ? st.manualCity.split(', ')[0] : `${nearestCity(st.coordinates)} · GPS`;

  const importBackup = async () => {
    setError('');
    const picked = await pickBackup();
    if (!picked) return;
    if (typeof picked === 'string') return setError(picked);
    confirm('Replace all data?', `${describeBackup(picked.backup)}\nEverything in Mustamer now is replaced. This can't be undone.`, 'Replace', () =>
      restoreBackup(rows, picked).then(onRestored).catch(fail),
    );
  };

  return (
    <ScrollView style={{ backgroundColor: C.bg }} contentContainerStyle={s.screen} keyboardShouldPersistTaps="handled">
      <View>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={[s.row, { gap: 2 }]}>
          <ChevronLeft size={14} color={C.muted} />
          <Kicker>Back</Kicker>
        </Pressable>
        <Text style={s.title}>Settings</Text>
      </View>

      <Kicker>Reflect</Kicker>
      <Group style={groupOnScreen}>
        <TimeRow label="Evening Reflect" value={st.reflectTime} onChange={(v) => set({ reflectTime: v })} />
      </Group>

      <Kicker>Weekly review</Kicker>
      <Group style={groupOnScreen}>
        <PickRow label="Day" options={DAY_OPTIONS} value={st.weeklyReviewDay} onChange={(d) => set({ weeklyReviewDay: d })} />
        <TimeRow label="Time" sheetTitle="Weekly review" value={st.weeklyReviewTime} onChange={(v) => set({ weeklyReviewTime: v })} />
      </Group>

      <Kicker>Prayer times</Kicker>
      <Group style={groupOnScreen}>
        <Row label="Location" value={where} onPress={() => setOpen('location')} />
        <Row label="Method" value={methodName(st.prayerMethod)} onPress={() => setOpen('method')} />
      </Group>

      <Kicker>Default sounds</Kicker>
      <Group style={groupOnScreen}>
        {(['task', 'highlight', 'reflect'] as const).map((k) => (
          <SoundRow key={k} label={{ task: 'Tasks', highlight: 'Highlight', reflect: 'Reflect' }[k]} value={st.defaultSounds[k]} sounds={sounds} onChange={(id) => set({ defaultSounds: { ...st.defaultSounds, [k]: id } })} />
        ))}
      </Group>

      <Kicker>Rest days</Kicker>
      <Group style={groupOnScreen}>
        {!upcoming.length && (
          // F64 ST-5
          <EmptyState kind="inline" icon={Moon} body="No rest days planned. Mark travel or sick days so they don't break a streak." />
        )}
        {upcoming.map((d) => (
          <Row
            key={d}
            label={fmt(d)}
            right={
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove ${fmt(d)}`}
                onPress={() => {
                  repo.setRestDay(d, false);
                  setRest(repo.restDays());
                }}
              >
                <X size={18} color={C.muted} />
              </Pressable>
            }
          />
        ))}
        <Row label="+ Add rest day" onPress={() => setOpen('rest')} />
      </Group>
      <Text style={s.caption}>Streaks pause on rest days. Alerts still fire.</Text>

      <Kicker>Backup</Kicker>
      <Group style={groupOnScreen}>
        <Row label="Export backup" onPress={() => exportBackup(rows).catch(fail)} />
        <Row label="Import backup" labelColor={C.red} onPress={() => importBackup().catch(fail)} />
      </Group>
      <ErrorText>{error}</ErrorText>
      <Text style={s.caption}>One file with all data and imported sounds. Save it to Files or iCloud Drive.</Text>
      <Text style={[s.caption, { textAlign: 'center', marginTop: 16 }]}>Mustamer {app.expo.version}</Text>

      {open === 'location' && (
        <Sheet title="Location" onCancel={() => setOpen(undefined)} action={{ label: 'Done', onPress: () => setOpen(undefined) }}>
          <LocationField value={st} onChange={(p) => set({ ...p, coordinates: p.coordinates ?? st.coordinates })} />
        </Sheet>
      )}
      {open === 'method' && (
        // F4: the same sheet as first run's Change [D18]
        <MethodSheet
          value={st.prayerMethod}
          location={st.coordinates}
          onCancel={() => setOpen(undefined)}
          onDone={(m) => {
            set({ prayerMethod: m });
            setOpen(undefined);
          }}
        />
      )}
      {open === 'rest' && (
        <PickSheet
          title="Add rest day"
          options={Array.from({ length: 14 }, (_, i) => addDays(today, i))
            .filter((d) => !rest.includes(d))
            .map((d) => [d, fmt(d)] as [string, string])}
          value=""
          onCancel={() => setOpen(undefined)}
          onPick={(d) => {
            if (d) repo.setRestDay(d, true);
            setRest(repo.restDays());
            setOpen(undefined);
          }}
        />
      )}
    </ScrollView>
  );
}
