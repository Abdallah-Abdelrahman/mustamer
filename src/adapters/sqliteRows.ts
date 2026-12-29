import { openDatabaseSync } from 'expo-sqlite';
import type { Rows } from '../core/repository';

// Append only: migration n runs once, when PRAGMA user_version < n + 1.
const MIGRATIONS = [
  'CREATE TABLE rows (tbl TEXT NOT NULL, key TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (tbl, key)) WITHOUT ROWID;',
];

// The database lives in Documents/SQLite, which re-signing with iloader keeps [story 77].
export function openRows(name = 'mustamer.db'): Rows {
  const db = openDatabaseSync(name);
  db.execSync('PRAGMA journal_mode = WAL;');
  const version = db.getFirstSync<{ user_version: number }>('PRAGMA user_version')!.user_version;
  db.withTransactionSync(() => {
    MIGRATIONS.slice(version).forEach((sql) => db.execSync(sql));
    db.execSync(`PRAGMA user_version = ${MIGRATIONS.length}`);
  });
  return {
    list: (tbl, from = '', to = '￿') =>
      db
        .getAllSync<{ data: string }>('SELECT data FROM rows WHERE tbl = ? AND key BETWEEN ? AND ? ORDER BY key', tbl, from, to)
        .map((r) => r.data),
    put: (tbl, key, data) => void db.runSync('INSERT OR REPLACE INTO rows (tbl, key, data) VALUES (?, ?, ?)', tbl, key, data),
    remove: (tbl, key) => void db.runSync('DELETE FROM rows WHERE tbl = ? AND key = ?', tbl, key),
    dump: () => db.getAllSync<{ tbl: string; key: string; data: string }>('SELECT tbl, key, data FROM rows').map((r) => [r.tbl, r.key, r.data]),
    replaceAll: (rows) =>
      db.withTransactionSync(() => {
        db.execSync('DELETE FROM rows');
        for (const [tbl, key, data] of rows) db.runSync('INSERT INTO rows (tbl, key, data) VALUES (?, ?, ?)', tbl, key, data);
      }),
  };
}
