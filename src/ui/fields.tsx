import { MapPin, Search } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Linking, Text, TextInput, View } from 'react-native';
import { gpsLocation } from '../adapters/location';
import { previewSound } from '../adapters/sounds';
import { systemClock } from '../adapters/systemClock';
import { localDate, WEEKDAYS, type Weekday } from '../core/calendar';
import { citiesOf, cityLocation, COUNTRIES, nearestCity } from '../core/cities';
import { prayerTimes, type Location, type Prayer, type PrayerMethod } from '../core/prayer';
import type { Settings, Sound } from '../core/repository';
import { Btn, EmptyState, Group, Kicker, Row, Sheet } from './kit';
import { C, R, s } from './theme';

export const PRAYERS: [Prayer, string][] = [
  ['fajr', 'Fajr'],
  ['dhuhr', 'Dhuhr'],
  ['asr', 'Asr'],
  ['maghrib', 'Maghrib'],
  ['isha', 'Isha'],
];

export const DAY_NAMES: Record<Weekday, string> = { sat: 'Saturday', sun: 'Sunday', mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday' };

// A sheet of options with a gold check on the picked one; picking closes it.
export function PickSheet<T extends string>({ title, options, value, onPick, onCancel, onTap }: { title: string; options: [T, string][]; value: T; onPick: (v: T) => void; onCancel: () => void; onTap?: (v: T) => void }) {
  const [v, setV] = useState(value);
  return (
    <Sheet title={title} onCancel={onCancel} action={{ label: 'Done', onPress: () => onPick(v) }}>
      <Group>
        {options.map(([k, label]) => (
          <Row
            key={k}
            label={label}
            check={k === v}
            onPress={() => {
              setV(k);
              onTap?.(k);
            }}
          />
        ))}
      </Group>
    </Sheet>
  );
}

// A row that opens a PickSheet.
export function PickRow<T extends string>({ label, options, value, onChange, onTap }: { label: string; options: [T, string][]; value: T; onChange: (v: T) => void; onTap?: (v: T) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Row label={label} value={options.find(([k]) => k === value)?.[1] ?? ''} onPress={() => setOpen(true)} />
      {open && (
        <PickSheet
          title={label}
          options={options}
          value={value}
          onTap={onTap}
          onCancel={() => setOpen(false)}
          onPick={(v) => {
            setOpen(false);
            onChange(v);
          }}
        />
      )}
    </>
  );
}

export const DAY_OPTIONS = WEEKDAYS.map((d) => [d, DAY_NAMES[d]] as [Weekday, string]);

export type Place = Pick<Settings, 'locationMode' | 'manualCity'> & { coordinates?: Location };

export const countryOf = (city: string) => COUNTRIES.find((c) => citiesOf(c).includes(city)) ?? '';
const ALL_CITIES = COUNTRIES.flatMap((c) => citiesOf(c).map((n) => [c, n] as const));

// F2, F3, F56: GPS, or country + city from the bundled list if location is refused [D18]. In GPS mode the fix is read
// on entering, and the city picker shows only when there's no fix (permission off or no signal) [D69].
export function LocationField({ value, onChange }: { value: Place; onChange: (p: Place) => void }) {
  const [country, setCountry] = useState<string>();
  const [query, setQuery] = useState('');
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
  const pick = (c: string, n: string) => {
    onChange({ locationMode: 'manual', ...cityLocation(c, n)! });
    setCountry(undefined);
    setQuery('');
  };
  const [city, where] =
    value.locationMode === 'manual' && value.manualCity
      ? [value.manualCity.split(', ')[0], `${value.manualCity.split(', ')[1]} · picked`]
      : value.coordinates
        ? [nearestCity(value.coordinates), `${countryOf(nearestCity(value.coordinates))} · from GPS`]
        : [gps === 'finding' ? 'Finding you' : 'Not set', ''];
  const found = query ? ALL_CITIES.filter(([, n]) => n.toLowerCase().includes(query.toLowerCase())) : [];
  return (
    <View style={{ gap: 12 }}>
      {gps === 'failed' ? (
        <View style={[s.card, { borderWidth: 1, borderColor: C.orange }]}>
          <Text style={[s.section, { color: C.orange, fontSize: 15 }]}>Location is off</Text>
          <Text style={[s.body, { color: C.muted }]}>Turn it on in Settings, or pick your city.</Text>
          <Btn small title="Open iPhone Settings" onPress={() => Linking.openSettings()} />
        </View>
      ) : (
        <View style={[s.card, { flexDirection: 'row', alignItems: 'center' }]}>
          <View style={{ flex: 1, gap: 2 }}>
            <Kicker>Location</Kicker>
            <Text style={[s.section, { fontSize: 20 }]}>{city}</Text>
            {!!where && <Text style={[s.body, { color: C.muted }]}>{where}</Text>}
          </View>
          <MapPin size={24} color={C.text} />
        </View>
      )}
      {gps === 'idle' && (
        <Btn
          small
          title="Use my location"
          onPress={() => {
            setGps('finding');
            locate(true);
          }}
        />
      )}
      {(gps === 'failed' || gps === 'idle') && (
        <>
          <View style={[s.input, { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.s1, paddingVertical: 0 }]}>
            <Search size={16} color={C.muted} />
            <TextInput style={{ flex: 1, color: C.text, fontSize: 14, paddingVertical: 12 }} value={query} onChangeText={setQuery} placeholder="Search city" placeholderTextColor={C.muted} accessibilityLabel="Search city" />
          </View>
          {query && !found.length ? (
            // F56 FR-2c
            <EmptyState icon={Search} title={`No city called ${query}`} body="Check the spelling, or pick the nearest bigger city. Prayer times barely change within 50 km." />
          ) : query ? (
            <Group style={{ backgroundColor: C.s1 }}>
              {found.slice(0, 20).map(([c, n]) => (
                <Row key={`${c}${n}`} label={n} value={c} onPress={() => pick(c, n)} />
              ))}
            </Group>
          ) : (
            <>
              <Kicker>{country ? country : 'Pick your city'}</Kicker>
              <Group style={{ backgroundColor: C.s1 }}>
                {country && <Row label="All countries" valueColor={C.gold} onPress={() => setCountry(undefined)} />}
                {country
                  ? citiesOf(country).map((n) => <Row key={n} label={n} onPress={() => pick(country, n)} />)
                  : COUNTRIES.map((c) => <Row key={c} label={c} value={`${citiesOf(c).length} cities`} onPress={() => setCountry(c)} />)}
              </Group>
            </>
          )}
        </>
      )}
    </View>
  );
}

export const METHODS: [PrayerMethod, string][] = [
  ['UmmAlQura', 'Umm al-Qura'],
  ['MuslimWorldLeague', 'Muslim World League'],
  ['Egyptian', 'Egyptian'],
  ['Qatar', 'Qatar'],
  ['NorthAmerica', 'ISNA'],
  ['Karachi', 'Karachi'],
  ['Dubai', 'Dubai'],
  ['Kuwait', 'Kuwait'],
  ['Turkey', 'Turkey'],
  ['Tehran', 'Tehran'],
  ['Singapore', 'Singapore'],
  ['MoonsightingCommittee', 'Moonsighting Committee'],
];

export const hhmm = (d: Date) => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });

export const methodName = (m: PrayerMethod) => METHODS.find(([x]) => x === m)?.[1] ?? m;

// The methods F4 lists, with where they are used [D18].
const REGIONS: [PrayerMethod, string][] = [
  ['UmmAlQura', 'Saudi Arabia'],
  ['Qatar', 'Qatar, Gulf'],
  ['Egyptian', 'Egypt, Sudan'],
  ['MuslimWorldLeague', 'Europe, Asia'],
  ['NorthAmerica', 'North America'],
];

// F4 FR-3: what a method is, the methods with their regions, then today's Fajr and Isha for the picked one.
// Opened from Change on F2 and from Settings. A method set before T25 that isn't listed stays listed.
export function MethodSheet({ value, location, onDone, onCancel }: { value: PrayerMethod; location?: Location; onDone: (m: PrayerMethod) => void; onCancel: () => void }) {
  const [v, setV] = useState(value);
  const t = location && prayerTimes(localDate(new Date(), systemClock.timeZone), location, v);
  const rows = REGIONS.some(([m]) => m === value) ? REGIONS : [...REGIONS, [value, ''] as [PrayerMethod, string]];
  return (
    <Sheet title="Calculation method" onCancel={onCancel} action={{ label: 'Done', onPress: () => onDone(v) }}>
      <Text style={[s.body, { color: C.muted, lineHeight: 20 }]}>
        Prayer times are worked out from the sun. Methods differ in how dark the sky must be for Fajr and Isha, so times can differ by 5 to 20 minutes. Pick the one your masjid follows.
      </Text>
      <Group>
        {rows.map(([m, region]) => (
          <Row key={m} label={methodName(m)} value={region} valueColor={m === v ? C.gold : C.muted} check={m === v} onPress={() => setV(m)} />
        ))}
      </Group>
      {t && (
        <Text style={[s.body, { color: C.muted, textAlign: 'center' }]}>
          With {methodName(v)} today: Fajr {hhmm(t.fajr)} · Isha {hhmm(t.isha)}
        </Text>
      )}
    </Sheet>
  );
}

// A sound row: tap to hear and choose [S6].
export function SoundRow({ label, value, sounds, onChange }: { label: string; value: string; sounds: Sound[]; onChange: (id: string) => void }) {
  return (
    <PickRow
      label={label}
      options={sounds.map((x) => [x.id, x.name] as [string, string])}
      value={value}
      onChange={onChange}
      onTap={(id) => previewSound(sounds.find((x) => x.id === id)!)}
    />
  );
}

export const groupOnScreen = { backgroundColor: C.s1, borderRadius: R.card };
