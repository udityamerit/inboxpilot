import { DatabaseSync } from 'node:sqlite';
import { AppError } from '../errors.mjs';

// InboxPilot's database: one SQLite file in the data folder, through Node's built-in node:sqlite (no native module to
// build or ship). Values are encrypted field by field before they reach it (crypto.mjs), so the file holds only
// ciphertext plus the IDs, positions, states and times needed to find rows.
export const DB_FILE = 'inboxpilot.db';

// Each entry upgrades the schema by one version. Released entries are never edited: a change is a new entry.
export const MIGRATIONS = [
  `CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
   CREATE TABLE sections (name TEXT PRIMARY KEY, value BLOB NOT NULL, updated_at TEXT NOT NULL) WITHOUT ROWID;
   CREATE TABLE records (collection TEXT NOT NULL, id TEXT NOT NULL, position INTEGER NOT NULL, value BLOB NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (collection, id)) WITHOUT ROWID;
   CREATE TABLE entries (collection TEXT NOT NULL, key TEXT NOT NULL, value BLOB NOT NULL, PRIMARY KEY (collection, key)) WITHOUT ROWID;
   CREATE TABLE secrets (name TEXT PRIMARY KEY, value BLOB NOT NULL, updated_at TEXT NOT NULL) WITHOUT ROWID;
   CREATE TABLE audit_log (seq INTEGER PRIMARY KEY, at TEXT NOT NULL, type TEXT NOT NULL, body BLOB NOT NULL, mac TEXT NOT NULL);
   CREATE TABLE jobs (id TEXT PRIMARY KEY, kind TEXT NOT NULL, dedupe TEXT UNIQUE, payload BLOB NOT NULL, state TEXT NOT NULL,
     run_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, max_attempts INTEGER NOT NULL, lease_until INTEGER,
     last_error TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL) WITHOUT ROWID;
   CREATE INDEX jobs_due ON jobs (state, run_at);`,
];

export function transaction(db, work) {
  db.exec('BEGIN IMMEDIATE');
  try { const result = work(); db.exec('COMMIT'); return result; }
  catch (error) { try { db.exec('ROLLBACK'); } catch {} throw error; }
}

export function openDatabase(file, { wal = true } = {}) {
  let db;
  try { db = new DatabaseSync(file); }
  catch { throw new AppError('DATA_OPEN', 'InboxPilot could not open your data. Restart your PC, then open InboxPilot again. Your data has not been changed.', 503); }
  try {
    // FULL makes every commit durable across a power cut; secure_delete overwrites removed rows.
    db.exec(`PRAGMA journal_mode = ${wal ? 'WAL' : 'DELETE'}; PRAGMA synchronous = FULL; PRAGMA secure_delete = ON; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;`);
    db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)');
    const current = db.prepare('SELECT MAX(version) AS version FROM schema_migrations').get().version || 0;
    if (current > MIGRATIONS.length) throw new AppError('DATA_NEWER', 'Your data was saved by a newer version of InboxPilot. Install the latest version to open it.', 503);
    for (let version = current + 1; version <= MIGRATIONS.length; version++) {
      transaction(db, () => {
        db.exec(MIGRATIONS[version - 1]);
        db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(version, new Date().toISOString());
      });
    }
    return db;
  } catch (error) {
    db.close();
    if (error instanceof AppError) throw error;
    throw new AppError('DATA_OPEN', 'InboxPilot could not open your data. Restart your PC, then open InboxPilot again. Your data has not been changed.', 503);
  }
}
