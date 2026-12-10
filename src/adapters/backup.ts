import { getDocumentAsync } from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import * as Notifications from 'expo-notifications';
import { shareAsync } from 'expo-sharing';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { BACKUP_VERSION, checkBackup, soundFiles, type Backup } from '../core/backup';
import type { Rows } from '../core/repository';
import { SOUNDS_DIR } from './sounds';

export type PickedBackup = { backup: Backup; sounds: Record<string, Uint8Array> };

// Imported sound files are named by the app (imported-<id>.caf); anything else in a zip is rejected.
const SAFE_NAME = /^[\w-]+\.caf$/;

// Writes one .mustamer file and opens the share sheet, so it can be saved to Files or iCloud Drive [S70, S72].
export async function exportBackup(rows: Rows) {
  const backup: Backup = { version: BACKUP_VERSION, exportedAt: new Date().toISOString(), rows: rows.dump() };
  const files: Record<string, Uint8Array> = { 'backup.json': strToU8(JSON.stringify(backup)) };
  for (const name of soundFiles(backup.rows)) {
    const f = new File(SOUNDS_DIR, name);
    if (f.exists) files[`sounds/${name}`] = await f.bytes(); // a lost file just plays the default sound later
  }
  const out = new File(Paths.cache, `mustamer-${backup.exportedAt.slice(0, 10)}.mustamer`);
  await out.write(zipSync(files));
  await shareAsync(out.uri, { UTI: 'public.zip-archive', mimeType: 'application/zip', dialogTitle: 'Save Mustamer backup' });
}

// Lets me pick a .mustamer file and checks it. Undefined when cancelled; a message when it can't be used.
export async function pickBackup(): Promise<PickedBackup | string | undefined> {
  const picked = await getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
  if (picked.canceled) return undefined;
  let zip: Record<string, Uint8Array>;
  try {
    zip = unzipSync(await new File(picked.assets[0].uri).bytes());
  } catch {
    return 'This is not a Mustamer backup.';
  }
  let json: unknown;
  try {
    json = JSON.parse(strFromU8(zip['backup.json'] ?? new Uint8Array()));
  } catch {
    return 'This is not a Mustamer backup.';
  }
  const backup = checkBackup(json);
  if (typeof backup === 'string') return backup;
  const sounds: Record<string, Uint8Array> = {};
  for (const [path, bytes] of Object.entries(zip)) {
    const name = path.slice('sounds/'.length);
    if (path.startsWith('sounds/') && SAFE_NAME.test(name)) sounds[name] = bytes;
  }
  return { backup, sounds };
}

// Replaces everything with the backup, only after the confirmation [D16, D61 #5].
export async function restoreBackup(rows: Rows, { backup, sounds }: PickedBackup) {
  const dir = new Directory(SOUNDS_DIR);
  dir.create({ idempotent: true, intermediates: true });
  // Sounds first: if this fails, the current data is still untouched.
  for (const [name, bytes] of Object.entries(sounds)) await new File(dir, name).write(bytes);
  rows.replaceAll(backup.rows);
  const keep = new Set(soundFiles(backup.rows));
  for (const item of dir.list()) if (item instanceof File && !keep.has(item.name)) item.delete();
  // The old alerts belong to the replaced data; the notification refresh (T12) schedules the restored ones.
  await Notifications.cancelAllScheduledNotificationsAsync();
}
