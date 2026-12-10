import DateTimePicker from '@react-native-community/datetimepicker';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { gpsLocation } from '../adapters/location';
import { previewSound } from '../adapters/sounds';
import { localDate, WEEKDAYS, type Weekday } from '../core/calendar';
import { citiesOf, cityLocation, COUNTRIES, nearestCity } from '../core/cities';
import { prayerTimes, type Location, type PrayerMethod } from '../core/prayer';
import type { Settings, Sound } from '../core/repository';
import { systemClock } from '../adapters/systemClock';
import { C, s } from './theme';

export function Btn({ title, onPress, kind = 'plain' }: { title: string; onPress: () => void; kind?: 'plain' | 'primary' | 'danger' }) {
  const bg = kind === 'primary' ? C.gold : C.card;
  const fg = kind === 'primary' ? C.bg : kind === 'danger' ? C.danger : C.text;
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={{ backgroundColor: bg, borderRadius: 10, padding: 12, alignItems: 'center' }}>
      <Text style={{ color: fg, fontSize: 15, fontWeight: '600' }}>{title}</Text>
    </Pressable>
  );
}

export function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={{ borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6, backgroundColor: on ? C.gold : C.card }}
    >
      <Text style={{ color: on ? C.bg : C.text, fontSize: 14 }}>{label}</Text>
    </Pressable>
  );
}

const pad = (n: number) => String(n).padStart(2, '0');

// 'HH:MM' with the native iOS time picker [#40]. An empty value (no actual time yet) shows "not set" until picked.
export function TimeField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [h, m] = value ? value.split(':').map(Number) : [new Date().getHours(), new Date().getMinutes()];
  const shown = new Date();
  shown.setHours(h, m, 0, 0);
  return (
    <View style={[s.row, { justifyContent: 'space-between', alignItems: 'center' }]}>
      <Text style={s.text}>
        {label}
        {!value && <Text style={{ color: C.muted }}> · not set</Text>}
      </Text>
      <DateTimePicker
        mode="time"
        display="compact"
        themeVariant="dark"
        value={shown}
        onValueChange={(_, d) => onChange(`${pad(d.getHours())}:${pad(d.getMinutes())}`)}
      />
    </View>
  );
}

const DAY_NAMES: Record<Weekday, string> = { sat: 'Sat', sun: 'Sun', mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri' };

export function DayChoice({ value, onChange }: { value: Weekday; onChange: (d: Weekday) => void }) {
  return (
    <View style={s.row}>
      {WEEKDAYS.map((d) => (
        <Chip key={d} label={DAY_NAMES[d]} on={d === value} onPress={() => onChange(d)} />
      ))}
    </View>
  );
}

export type Place = Pick<Settings, 'locationMode' | 'manualCity'> & { coordinates?: Location };

// GPS, or country + city from the bundled list if location is refused [D18]. In GPS mode the fix is read on
// entering, and "Pick my city" shows only when there's no fix (permission off or no signal) [D69].
export function LocationField({ value, onChange }: { value: Place; onChange: (p: Place) => void }) {
  const [country, setCountry] = useState<string>();
  const [picking, setPicking] = useState(false);
  // 'idle': manual mode, GPS not tried yet.
  const [gps, setGps] = useState<'finding' | 'ok' | 'failed' | 'idle'>(value.locationMode === 'gps' ? 'finding' : 'idle');
  const locate = (save: boolean) =>
    gpsLocation()
      .catch(() => undefined)
      .then((loc) => {
        if (loc && save) onChange({ locationMode: 'gps', coordinates: loc });
        setGps(loc ? 'ok' : 'failed');
      });
  // Settings already has a position (kept fresh on open), so only first run saves this one.
  useEffect(() => {
    if (value.locationMode === 'gps') locate(!value.coordinates);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const where =
    value.locationMode === 'manual' && value.manualCity
      ? value.manualCity
      : value.coordinates
        ? `${nearestCity(value.coordinates)} · GPS`
        : 'Not set';
  return (
    <View style={{ gap: 8 }}>
      <Text style={s.text}>Location: {where}</Text>
      {(gps === 'failed' || gps === 'idle') && (
        <>
          <Btn
            title="Use my location"
            onPress={() => {
              setGps('finding');
              locate(true);
            }}
          />
          <Btn title="Pick my city" onPress={() => setPicking(!picking)} />
        </>
      )}
      {gps === 'finding' && <Text style={s.note}>Finding you…</Text>}
      {gps === 'failed' && <Text style={s.note}>Location is off or not available. Pick your city instead.</Text>}
      {picking && (
        <View style={s.row}>
          {(country ? citiesOf(country) : COUNTRIES).map((name) => (
            <Chip
              key={name}
              label={name}
              on={false}
              onPress={() => {
                if (!country) return setCountry(name);
                const picked = cityLocation(country, name)!;
                onChange({ locationMode: 'manual', ...picked });
                setPicking(false);
                setCountry(undefined);
              }}
            />
          ))}
          {country && <Chip label="‹ Countries" on={false} onPress={() => setCountry(undefined)} />}
        </View>
      )}
    </View>
  );
}

const METHODS: [PrayerMethod, string][] = [
  ['MuslimWorldLeague', 'Muslim World League'],
  ['UmmAlQura', 'Umm al-Qura (Makkah)'],
  ['Egyptian', 'Egyptian'],
  ['Karachi', 'Karachi'],
  ['Dubai', 'Dubai'],
  ['Kuwait', 'Kuwait'],
  ['Qatar', 'Qatar'],
  ['Turkey', 'Turkey'],
  ['Tehran', 'Tehran'],
  ['Singapore', 'Singapore'],
  ['NorthAmerica', 'North America (ISNA)'],
  ['MoonsightingCommittee', 'Moonsighting Committee'],
];

export const hhmm = (d: Date) => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });

// Today's times for the chosen method, so I can compare with my mosque [D43].
export function MethodChoice({ value, location, onChange }: { value: PrayerMethod; location?: Location; onChange: (m: PrayerMethod) => void }) {
  const t = location && prayerTimes(localDate(new Date(), systemClock.timeZone), location, value);
  return (
    <View style={{ gap: 8 }}>
      <View style={s.row}>
        {METHODS.map(([m, label]) => (
          <Chip key={m} label={label} on={m === value} onPress={() => onChange(m)} />
        ))}
      </View>
      {t && (
        <Text style={s.note}>
          Today: Fajr {hhmm(t.fajr)} · Dhuhr {hhmm(t.dhuhr)} · Asr {hhmm(t.asr)} · Maghrib {hhmm(t.maghrib)} · Isha {hhmm(t.isha)}
        </Text>
      )}
    </View>
  );
}

// Tap to hear and choose [S6].
export function SoundChoice({ value, sounds, onChange }: { value: string; sounds: Sound[]; onChange: (id: string) => void }) {
  return (
    <View style={s.row}>
      {sounds.map((snd) => (
        <Chip
          key={snd.id}
          label={snd.name}
          on={snd.id === value}
          onPress={() => {
            onChange(snd.id);
            previewSound(snd);
          }}
        />
      ))}
    </View>
  );
}
