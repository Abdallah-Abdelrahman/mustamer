import type { Sound } from './repository';

// Bundled with the app (expo-notifications `sounds` in app.json) [D49].
export const BUILTIN_SOUNDS: Sound[] = [
  { id: 's1', kind: 'builtin', name: 'Soft chime', file: 's1-soft-chime.caf', durationSec: 2.4 },
  { id: 's2', kind: 'builtin', name: 'Marimba', file: 's2-marimba.caf', durationSec: 1.6 },
  { id: 's3', kind: 'builtin', name: 'Singing bowl', file: 's3-singing-bowl.caf', durationSec: 4.5 },
  { id: 's4', kind: 'builtin', name: 'Wood knock', file: 's4-wood-knock.caf', durationSec: 0.8 },
  { id: 's5', kind: 'builtin', name: 'Bright rise', file: 's5-bright-rise.caf', durationSec: 2.6 },
  { id: 's6', kind: 'builtin', name: 'Glass ping', file: 's6-glass-ping.caf', durationSec: 1.6 },
  { id: 'a1', kind: 'builtin', name: 'Adhan', file: 'a1-adhan.caf', durationSec: 29.5 }, // Prayers block default [D74]
];

// Badge celebration only, not choosable [D47].
export const CELEBRATION_SOUND: Sound = { id: 'c2', kind: 'builtin', name: 'Sparkle burst', file: 'c2-sparkle-burst.caf', durationSec: 2.8 };

export const DEFAULT_SOUNDS = { task: 's1', highlight: 's5', reflect: 's3' }; // [D49]

export const IMPORT_NOTE = "iPhone ringtones and Apple Music songs can't be used. Import an audio file from Files instead."; // [D46]
