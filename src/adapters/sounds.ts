import { createAudioPlayer } from 'expo-audio';
import { getDocumentAsync } from 'expo-document-picker';
import { requireNativeModule } from 'expo';
import { newId } from '../core/library';
import type { Repository, Sound } from '../core/repository';

// Swift module in modules/sound-import.
const native = requireNativeModule<{ soundsDir: string; convert(fromUri: string, name: string): Promise<number> }>('SoundImport');

export const SOUNDS_DIR = native.soundsDir; // Library/Sounds, as a file:// URI ending in '/'

const BUNDLED: Record<string, number> = {
  s1: require('../../assets/sounds/s1-soft-chime.caf'),
  s2: require('../../assets/sounds/s2-marimba.caf'),
  s3: require('../../assets/sounds/s3-singing-bowl.caf'),
  s4: require('../../assets/sounds/s4-wood-knock.caf'),
  s5: require('../../assets/sounds/s5-bright-rise.caf'),
  s6: require('../../assets/sounds/s6-glass-ping.caf'),
  a1: require('../../assets/sounds/a1-adhan.caf'),
  c2: require('../../assets/sounds/c2-sparkle-burst.caf'),
};

// Pick any audio file in Files, convert it to a ≤29.5 s .caf in Library/Sounds and save it [D46, D48].
// Each import gets a new file name, so a scheduled alert never plays a file that changed under it.
// Resolves undefined when the picker is cancelled; rejects with a readable message if the file can't be used.
export async function importSound(repo: Repository): Promise<Sound | undefined> {
  const picked = await getDocumentAsync({ type: 'audio/*', copyToCacheDirectory: true });
  if (picked.canceled) return undefined;
  const { uri, name } = picked.assets[0];
  const id = newId();
  const file = `imported-${id}.caf`;
  const durationSec = await native.convert(uri, file);
  const sound: Sound = { id, kind: 'imported', name: name.replace(/\.[^.]+$/, ''), file, durationSec };
  repo.saveSound(sound);
  return sound;
}

let player: ReturnType<typeof createAudioPlayer> | undefined;

// Hear a sound while choosing it [story 6].
export function previewSound(sound: Sound) {
  player?.remove();
  player = createAudioPlayer(sound.kind === 'builtin' ? BUNDLED[sound.id] : { uri: SOUNDS_DIR + sound.file });
  player.play();
}
