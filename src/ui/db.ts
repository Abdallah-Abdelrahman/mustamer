import { openRows } from '../adapters/sqliteRows';
import { createRepository } from '../core/repository';

// One database for the whole app.
export const rows = openRows();
export const repo = createRepository(rows);
