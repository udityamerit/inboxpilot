import { access, readdir, rm, rmdir, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { AppError } from '../errors.mjs';
import { DB_FILE } from '../db/database.mjs';
import { VAULT_FILE } from '../db/vault.mjs';

// Delete my data: removes everything InboxPilot keeps about you on this PC. The key goes first. Without it nobody can read
// the rest, not even from a copy, so the data is gone from that moment; its files are then deleted too.
//
// What is not InboxPilot's data stays: your mail in Gmail, the program itself, and the models on this PC.
const MARK = 'deleting.txt';
const DATABASE = ['', '-wal', '-shm', '-journal'].flatMap(end => [DB_FILE + end, DB_FILE + '.migrating' + end]);
const OLDER = ['state.enc', 'state.tmp', 'key.dpapi'];
const BACKUP = /^before-0\.4-(\d{4})(\d\d)(\d\d)-/, BEFORE_UPDATE = /^update-[\w.]+-to-[\w.]+-\d{8}-\d{6}(?:\.part)?$/;
const there = file => access(file).then(() => true, () => false);
const remove = file => rm(file, { force: true, recursive: true, maxRetries: 5, retryDelay: 200 });

async function sweep({ directory, legacy }) {
  await remove(join(directory, VAULT_FILE));
  await remove(join(directory, VAULT_FILE + '.tmp'));
  for (const folder of new Set([directory, legacy].filter(Boolean))) for (const name of OLDER) await remove(join(folder, name));
  for (const name of [...DATABASE, 'health.json', 'health.json.new']) await remove(join(directory, name));
  for (const name of await readdir(join(directory, 'backup')).catch(() => [])) if (BEFORE_UPDATE.test(name)) await remove(join(directory, 'backup', name));
  await oldBackups(directory, { all: true });
  await rmdir(join(directory, 'backup')).catch(() => {});
}

// The data must be closed. If Windows holds on to a file, the mark stays and the next start finishes the work.
export async function erase(folders) {
  const mark = join(folders.directory, MARK);
  await writeFile(mark, 'InboxPilot is deleting its data in this folder. It finishes when InboxPilot opens again.\r\n');
  try { await sweep(folders); await remove(mark); }
  catch { throw new AppError('ERASE_PARTLY', 'Your data can no longer be opened, but Windows still holds some of its files. Close InboxPilot completely and open it again, and it removes them.', 503); }
}
export async function finishErase(folders) { if (await there(join(folders.directory, MARK))) await erase(folders); }

// The copies made when data moved from before 0.4 hold what was read from mail then, so they follow the same limit.
// Returns how many went.
export async function oldBackups(directory, { all = false, now = Date.now(), days = 30 } = {}) {
  const folder = join(directory, 'backup');
  let gone = 0;
  for (const name of await readdir(folder).catch(() => [])) {
    const made = BACKUP.exec(name);
    if (!made) continue;
    const path = join(folder, name), at = Date.UTC(+made[1], +made[2] - 1, +made[3]);
    if (!all && now - at < days * 86400000) continue;
    if (!(await stat(path).catch(() => null))?.isDirectory()) continue;
    await remove(path);
    gone++;
  }
  if (gone) await rmdir(folder).catch(() => {});
  return gone;
}
