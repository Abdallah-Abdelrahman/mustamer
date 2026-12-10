import type { Library } from './library';
import type { Row } from './repository';

// The `.mustamer` file: a zip of backup.json (this) plus sounds/<file> for each imported sound [D16].
export type Backup = { version: number; exportedAt: string; rows: Row[] };

export const BACKUP_VERSION = 1;

const isRow = (r: unknown): r is Row => Array.isArray(r) && r.length === 3 && r.every((x) => typeof x === 'string');

// Checks a backup read from a file. Returns an error message for anything that isn't a usable backup.
export function checkBackup(json: unknown): Backup | string {
  const b = json as Partial<Backup> | null;
  if (!b || typeof b.version !== 'number' || !Array.isArray(b.rows) || !b.rows.every(isRow))
    return 'This is not a Mustamer backup.';
  if (b.version > BACKUP_VERSION) return 'This backup is from a newer Mustamer. Update the app first.';
  // Older versions get migrated here; version 1 is the first.
  try {
    b.rows.forEach(([, , data]) => JSON.parse(data));
  } catch {
    return 'This backup is damaged.';
  }
  return b as Backup;
}

// The imported sound files a backup needs, from its sound rows.
export const soundFiles = (rows: Row[]): string[] =>
  rows.filter(([t]) => t === 'sounds').map(([, , d]) => (JSON.parse(d) as { file: string }).file);

// What a restore would bring back, for the confirmation [S71].
export function describeBackup(b: Backup): string {
  const count = (table: string) => b.rows.filter(([t]) => t === table).length;
  const lib = b.rows.find(([t]) => t === 'library');
  const activities = lib ? (JSON.parse(lib[2]) as Library).activities.filter((a) => !a.deletedAt).length : 0;
  return `Backup from ${b.exportedAt.slice(0, 10)}: ${activities} activities, ${count('plans')} planned days, ${count('reflections')} reflections, ${count('sounds')} imported sounds.`;
}
