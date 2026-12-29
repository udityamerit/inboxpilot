import { copyFile, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DB_FILE } from './database.mjs';

// A new version never touches your data before a checked copy of it stands beside it. The copy is made once, on the first
// start of a new version, while nothing else has the data open. It is as encrypted as the data itself.
const VERSION_FILE = 'data-version.json', VAULT = 'vault.json', KEEP = 2, KEEP_DAYS = 30;
const COPY = /^update-[\w.]+-to-[\w.]+-\d{8}-\d{6}$/;
const NOTE = [
  'This is a copy of your InboxPilot data from just before an update. It is encrypted: only your Windows account on this PC can open it.',
  'InboxPilot keeps the last two copies for 30 days and then removes them by itself.',
  '',
  'To go back to this copy: quit InboxPilot from its icon near the clock. In the folder "InboxPilot Data", move inboxpilot.db, inboxpilot.db-wal and inboxpilot.db-shm somewhere else, then copy inboxpilot.db and vault.json from here into that folder, and open InboxPilot again.',
  '',
].join('\r\n');
const stamp = date => date.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const exists = file => stat(file).then(() => true, () => false);
export const backupFolder = directory => join(directory, 'backup');
const madeAt = name => { const at = name.slice(-15); return Date.parse(`${at.slice(0, 4)}-${at.slice(4, 6)}-${at.slice(6, 8)}T${at.slice(9, 11)}:${at.slice(11, 13)}:${at.slice(13, 15)}Z`); };
export const updateCopies = async directory => (await readdir(backupFolder(directory)).catch(() => [])).filter(name => COPY.test(name)).sort((a, b) => a.slice(-15).localeCompare(b.slice(-15)));

const rowsIn = db => db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map(({ name }) => `${name}:${db.prepare(`SELECT COUNT(*) AS n FROM "${name}"`).get().n}`).join(' ');
function copyDatabase(from, to) {
  const db = new DatabaseSync(from); let before;
  try { db.exec('PRAGMA busy_timeout = 5000'); before = rowsIn(db); db.prepare('VACUUM INTO ?').run(to); } finally { db.close(); }
  const copy = new DatabaseSync(to, { readOnly: true });
  try { if (copy.prepare('PRAGMA quick_check').get().quick_check !== 'ok' || rowsIn(copy) !== before) throw new Error('The copy differs from the data.'); } finally { copy.close(); }
}

// The last two copies stay for 30 days. What they hold from your mail follows its own limit (tidyCopies in retention.mjs).
export async function pruneCopies(directory, { now = Date.now() } = {}) {
  const names = await updateCopies(directory);
  for (const [index, name] of names.entries()) if (index < names.length - KEEP || now - madeAt(name) > KEEP_DAYS * 86_400_000) await rm(join(backupFolder(directory), name), { recursive: true, force: true }).catch(() => {});
}

// Returns null when there is nothing to do, or { from, to, folder }. It never stops InboxPilot from starting: a copy that
// could not be made comes back as { from, to, error }, and is tried again on the next start.
export async function backupBeforeUpdate({ directory, version, now = Date.now }) {
  const file = join(directory, VERSION_FILE), saved = await readFile(file, 'utf8').then(JSON.parse).catch(() => null), from = /^[\w.]{1,20}$/.test(saved?.version || '') ? saved.version : 'earlier';
  const remember = () => writeFile(file, JSON.stringify({ version, at: new Date(now()).toISOString() }));
  const prune = () => pruneCopies(directory, { now: now() });
  if (!(await exists(join(directory, DB_FILE)))) { await remember().catch(() => {}); return null; }
  if (saved?.version === version) { await prune(); return null; }
  const folder = join(backupFolder(directory), `update-${from}-to-${version}-${stamp(new Date(now()))}`), part = `${folder}.part`;
  try {
    await rm(part, { recursive: true, force: true }); await mkdir(part, { recursive: true });
    copyDatabase(join(directory, DB_FILE), join(part, DB_FILE));
    if (await exists(join(directory, VAULT))) await copyFile(join(directory, VAULT), join(part, VAULT));
    await writeFile(join(part, 'README.txt'), NOTE); await rename(part, folder); await remember(); await prune();
    return { from, to: version, folder };
  } catch (error) { await rm(part, { recursive: true, force: true }).catch(() => {}); return { from, to: version, error }; }
}

// A new passphrase also protects the copies: each one that was opened by the old file gets the new one.
export async function refreshCopies(directory, before, after) {
  for (const name of await updateCopies(directory)) {
    const file = join(backupFolder(directory), name, VAULT);
    if (await readFile(file, 'utf8').catch(() => null) !== before) continue;
    await writeFile(`${file}.tmp`, after); await rename(`${file}.tmp`, file);
  }
}
