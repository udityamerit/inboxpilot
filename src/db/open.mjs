import { access, copyFile, mkdir, rm, rmdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import os from 'node:os';
import { isDeepStrictEqual } from 'node:util';
import { AppError } from '../errors.mjs';
import { EncryptedStore, protect } from '../store.mjs';
import { DB_FILE, openDatabase } from './database.mjs';
import { SqliteStore, storedForm } from './sqlite-store.mjs';
import { Vault } from './vault.mjs';

const exists = file => access(file).then(() => true, () => false);
const LEGACY_FILES = ['state.enc', 'key.dpapi'];

// Where InboxPilot keeps its data. From 0.4 it is %LOCALAPPDATA%\InboxPilot Data: Local, unlike Roaming, is never copied
// to a server by roaming profiles, and it is separate from the program and window folders that setup replaces or removes.
// Before 0.4 the data was in %APPDATA%\OllamaMail; it moves on the first start (see openStore).
export function dataFolders(env = process.env) {
  const custom = env.INBOXPILOT_DATA_DIR || env.OLLAMA_MAIL_DATA_DIR;
  if (custom) return { directory: custom, legacy: custom, custom: true };
  const home = os.homedir();
  return {
    directory: join(env.LOCALAPPDATA || join(home, 'AppData', 'Local'), 'InboxPilot Data'),
    legacy: join(env.APPDATA || join(home, 'AppData', 'Roaming'), 'OllamaMail'),
    custom: false,
  };
}

// Opens the vault. A database that exists without its vault file is never given a new key.
export async function openVault(directory, options = {}) {
  return Vault.open(directory, { ...options, create: !(await exists(join(directory, DB_FILE))) });
}

const stamp = date => date.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const BACKUP_NOTE = [
  'These are your InboxPilot data files from before version 0.4, kept as a backup when InboxPilot moved your data to its new storage.',
  'Only your Windows account on this PC can open them. InboxPilot 0.4 and later do not use them.',
  'You can delete this folder once you have checked that your profile, resumes, drafts and accounts are all in InboxPilot.',
  '',
].join('\r\n');

// Moves data saved by InboxPilot 0.3 (state.enc) into the database, once. The new database is written to a temporary
// file, read back and compared with the old data in full; only then does it take its place. The old files are kept in
// backup\, and removed from their old folder only after the copy is in place. If anything fails, the old data is left
// exactly as it was.
async function migrate({ directory, from, vault, protector, now }) {
  const legacy = await EncryptedStore.open(from, protector);
  const original = legacy.read();
  const target = join(directory, DB_FILE), temporary = target + '.migrating';
  for (const suffix of ['', '-wal', '-shm', '-journal']) await rm(temporary + suffix, { force: true });
  let imported;
  try {
    const db = openDatabase(temporary, { wal: false });
    imported = new SqliteStore(db, vault.master);
    await imported.persist(original);
    imported.close();
    const check = new SqliteStore(openDatabase(temporary, { wal: false }), vault.master);
    const same = isDeepStrictEqual(check.read(), storedForm(original)) && check.auditLog.verify().ok;
    check.close();
    if (!same) throw new Error('mismatch');
    await rename(temporary, target);
  } catch (error) {
    for (const suffix of ['', '-wal', '-shm', '-journal']) await rm(temporary + suffix, { force: true }).catch(() => {});
    if (error instanceof AppError && error.code !== 'VAULT_CORRUPT') throw error;
    throw new AppError('MIGRATION_FAILED', 'InboxPilot could not move your data to its new storage, so it left your data exactly as it was. Install the previous version to keep using it, and report this problem.', 503);
  }
  const backup = join(directory, 'backup', `before-0.4-${stamp(new Date(now()))}`);
  await mkdir(backup, { recursive: true });
  for (const name of LEGACY_FILES) await copyFile(join(from, name), join(backup, name));
  await writeFile(join(backup, 'README.txt'), BACKUP_NOTE);
  // The copies are in place, so the old files can go: in Roaming they would otherwise keep being copied around.
  for (const name of LEGACY_FILES) await rm(join(from, name), { force: true }).catch(() => {});
  if (from !== directory) {
    for (const name of ['state.tmp', 'service.json', 'service.json.tmp']) await rm(join(from, name), { force: true }).catch(() => {});
    await rmdir(from).catch(() => {});
  }
  return { from, backup, accounts: original.accounts.length, resumes: original.attachments.length, drafts: original.drafts.length, alerts: original.alerts.length };
}

// Opens the database with an unlocked vault, moving 0.3 data into it on the first start.
export async function openStore({ directory, legacy = null, vault, protector = protect, now = Date.now } = {}) {
  if (vault.locked) throw new AppError('VAULT_LOCKED', 'Unlock InboxPilot first.', 423);
  const target = join(directory, DB_FILE);
  let migrated = null;
  if (!(await exists(target))) {
    for (const from of [directory, legacy].filter(Boolean)) {
      if ((await Promise.all(LEGACY_FILES.map(name => exists(join(from, name))))).every(Boolean)) {
        migrated = await migrate({ directory, from, vault, protector, now });
        break;
      }
    }
  }
  const store = new SqliteStore(openDatabase(target), vault.master);
  if (migrated) {
    store.meta('migrated_from', '0.3');
    store.meta('migrated_at', new Date(now()).toISOString());
    const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
    await store.record('data', `Your data moved to InboxPilot's new storage: ${count(migrated.accounts, 'account', 'accounts')}, ${count(migrated.resumes, 'resume', 'resumes')}, ${count(migrated.drafts, 'draft', 'drafts')} and ${count(migrated.alerts, 'email', 'emails')}. A backup of the old files is in ${migrated.backup}.`);
  } else if (!store.meta('created_at')) {
    store.meta('created_at', new Date(now()).toISOString());
  }
  store.migrated = migrated;
  return store;
}
