import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile, access } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Sealer, deriveKey } from '../src/db/crypto.mjs';
import { Vault } from '../src/db/vault.mjs';
import { DB_FILE, openDatabase } from '../src/db/database.mjs';
import { SqliteStore, storedForm } from '../src/db/sqlite-store.mjs';
import { dataFolders, openStore, openVault } from '../src/db/open.mjs';
import { EncryptedStore, initialState } from '../src/store.mjs';

// DPAPI is replaced by a reversible stand-in, so these tests run anywhere; the real DPAPI call is covered by the app.
const protector = async bytes => Buffer.from(bytes);
const fastKdf = { N: 2 ** 10, r: 8, p: 1 };
const exists = file => access(file).then(() => true, () => false);

// Databases opened in a test are closed before its folder is removed (Windows cannot remove an open file).
const opened = new Set();
const track = store => { opened.add(store); const close = store.close.bind(store); store.close = () => { opened.delete(store); close(); }; return store; };
async function folder(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'inboxpilot-db-test-'));
  t.after(async () => { for (const store of [...opened]) store.close(); await rm(dir, { recursive: true, force: true }); });
  return dir;
}

function sampleState() {
  const state = initialState();
  state.profile = { ...state.profile, name: 'Asha Verma', email: 'asha@example.com', identity: 'STU-4411', skills: 'Python, SQL', confirmed: true };
  state.settings = { ...state.settings, model: 'qwen3:8b', enabled: true };
  state.oauth = { clientId: 'client-1.apps.googleusercontent.com', clientSecret: 'GOCSPX-client-secret-value' };
  state.cloud = { groq: { apiKey: 'gsk_cloud-key-value-0123456789', consent: true, savedAt: '2026-12-01T00:00:00.000Z' } };
  state.accounts = [{ id: 'acc1', email: 'asha@example.com', enabled: true, scopes: ['gmail.readonly'], tokens: { access_token: 'ya29.access-token-value', refresh_token: '1//refresh-token-value-abcdefghijklmnop', expiresAt: 99, scope: 'x' } }];
  state.alerts = [
    { id: 'al1', accountId: 'acc1', subject: 'Campus drive: Data Analyst at Northwind', summary: 'A drive you are eligible for.', read: false },
    { id: 'al2', accountId: 'acc1', subject: 'Assessment link for Contoso', summary: 'Your test is on Friday.', read: true },
  ];
  state.drafts = [{ id: 'd1', accountId: 'acc1', to: 'hr@northwind.example', subject: 'Application', body: 'Dear team, private letter body.', status: 'review', attachmentIds: [] }];
  state.attachments = [{ id: 'r1', name: 'resume.pdf', data: Buffer.from('resume bytes').toString('base64'), text: 'Asha Verma resume text', size: 12, approved: true }];
  state.processed = { 'acc1:m1': '2026-12-01T00:00:00.000Z', 'acc1:m2': { error: true, at: '2026-12-01T00:00:00.000Z' } };
  state.slots = { 'acc1|2026-12-01|07:00': true };
  state.audit = [{ id: 'au1', type: 'scan', message: 'Scanned 2 new messages.', at: '2026-12-01T00:00:00.000Z' }];
  state.style = { examples: [{ id: 's1', subject: 'Application', body: 'An earlier letter.' }], signature: 'Asha', learnedAt: '2026-12-01T00:00:00.000Z' };
  return state;
}

async function newStore(t, state = null) {
  const dir = await folder(t), master = Buffer.alloc(32, 7);
  const store = track(new SqliteStore(openDatabase(path.join(dir, DB_FILE)), master));
  if (state) await store.update(draft => { Object.assign(draft, structuredClone(state)); });
  return { dir, master, store, reopen: () => track(new SqliteStore(openDatabase(path.join(dir, DB_FILE)), master)) };
}

test('sealed values open only with the right key and in the right place', () => {
  const sealer = new Sealer(deriveKey(Buffer.alloc(32, 1), 'data'));
  const blob = sealer.seal('hello', 'records/alerts/a1');
  assert.equal(sealer.open(blob, 'records/alerts/a1').toString(), 'hello');
  assert.throws(() => sealer.open(blob, 'records/alerts/a2'), { code: 'VAULT_CORRUPT' });
  assert.throws(() => new Sealer(deriveKey(Buffer.alloc(32, 2), 'data')).open(blob, 'records/alerts/a1'), { code: 'VAULT_CORRUPT' });
  const changed = Buffer.from(blob); changed[changed.length - 1] ^= 1;
  assert.throws(() => sealer.open(changed, 'records/alerts/a1'), { code: 'VAULT_CORRUPT' });
  assert.notDeepEqual(deriveKey(Buffer.alloc(32, 1), 'data'), deriveKey(Buffer.alloc(32, 1), 'secret:oauth/clientSecret'));
});

test('the vault keeps one key, and a passphrase locks it until the passphrase is given', async t => {
  const dir = await folder(t);
  let clock = 1_000_000;
  const first = await Vault.open(dir, { protector, kdf: fastKdf, now: () => clock });
  assert.equal(first.locked, false);
  const key = Buffer.from(first.master);
  const again = await Vault.open(dir, { protector, kdf: fastKdf });
  assert.deepEqual(again.master, key);

  await assert.rejects(again.setPassphrase('short'), { code: 'PASSPHRASE_WEAK' });
  await again.setPassphrase('correct horse battery');
  const locked = await Vault.open(dir, { protector, kdf: fastKdf, now: () => clock });
  assert.equal(locked.locked, true);
  assert.equal(locked.master, null);
  await assert.rejects(locked.unlock('wrong passphrase'), { code: 'PASSPHRASE_WRONG' });
  await assert.rejects(locked.unlock('correct horse battery'), { code: 'PASSPHRASE_WAIT' }, 'a wrong passphrase makes the next try wait');
  clock += 600;
  await assert.rejects(locked.unlock('wrong again!'), { code: 'PASSPHRASE_WRONG' });
  clock += 900;
  await assert.rejects(locked.unlock('correct horse battery'), { code: 'PASSPHRASE_WAIT' }, 'the wait doubles');
  clock += 1100;
  assert.deepEqual(await locked.unlock('correct horse battery'), key);
  assert.equal(locked.lock(), true);
  assert.equal(locked.locked, true);
  clock += 1;
  await locked.unlock('correct horse battery');
  await assert.rejects(locked.removePassphrase('not it at all'), { code: 'PASSPHRASE_WRONG' });
  await assert.rejects(locked.removePassphrase('correct horse battery'), { code: 'PASSPHRASE_WAIT' }, 'removing it waits after a wrong try too');
  clock += 600;
  await locked.removePassphrase('correct horse battery');
  const plain = await Vault.open(dir, { protector, kdf: fastKdf });
  assert.equal(plain.locked, false);
  assert.deepEqual(plain.master, key);
  assert.equal(plain.lock(), false, 'without a passphrase there is nothing to lock with');
});

test('a database whose vault file is missing is never given a new key', async t => {
  const dir = await folder(t);
  await writeFile(path.join(dir, DB_FILE), '');
  await assert.rejects(openVault(dir, { protector, kdf: fastKdf }), { code: 'VAULT_MISSING' });
  assert.equal(await exists(path.join(dir, 'vault.json')), false);
});

test('the store saves every part of the state and reads it back the same, without access tokens', async t => {
  const state = sampleState();
  const { store, reopen } = await newStore(t, state);
  store.close();
  const loaded = reopen();
  const read = loaded.read();
  assert.deepEqual(read, storedForm(state));
  assert.deepEqual(read.accounts[0].tokens, { refresh_token: '1//refresh-token-value-abcdefghijklmnop' });
  assert.equal(read.oauth.clientSecret, 'GOCSPX-client-secret-value');
  assert.equal(read.cloud.groq.apiKey, 'gsk_cloud-key-value-0123456789');
  assert.deepEqual(read.alerts.map(alert => alert.id), ['al1', 'al2']);
  assert.deepEqual(read.processed, state.processed);
});

test('the database file holds no secret, token or mail text in readable form', async t => {
  const { dir, store } = await newStore(t, sampleState());
  store.close();
  const bytes = Buffer.concat(await Promise.all((await readdir(dir)).map(name => readFile(path.join(dir, name)))));
  for (const text of ['GOCSPX-client-secret-value', '1//refresh-token-value', 'ya29.access-token-value', 'gsk_cloud-key-value', 'Northwind', 'private letter body', 'Asha Verma', 'asha@example.com', 'STU-4411', 'resume bytes']) {
    assert.equal(bytes.includes(Buffer.from(text)), false, `${text} must not be readable in the database`);
    assert.equal(bytes.includes(Buffer.from(text, 'utf16le')), false, `${text} must not be readable in the database`);
  }
});

test('a change writes only the rows it touched, and removed items are deleted', async t => {
  const { dir, store } = await newStore(t, sampleState());
  const raw = new DatabaseSync(path.join(dir, DB_FILE));
  track({ close: () => raw.close() });
  const snapshot = () => new Map(raw.prepare("SELECT 'r/' || collection || '/' || id AS key, hex(value) AS value FROM records UNION ALL SELECT 's/' || name, hex(value) FROM sections UNION ALL SELECT 'e/' || collection || '/' || key, hex(value) FROM entries UNION ALL SELECT 'k/' || name, hex(value) FROM secrets").all().map(row => [row.key, row.value]));
  const before = snapshot();
  await store.update(state => { state.alerts.find(alert => alert.id === 'al1').read = true; });
  const after = snapshot();
  const changed = [...after].filter(([key, value]) => before.get(key) !== value).map(([key]) => key);
  assert.deepEqual(changed, ['r/alerts/al1']);
  await store.update(state => { state.alerts = state.alerts.filter(alert => alert.id !== 'al1'); delete state.processed['acc1:m1']; state.cloud = {}; });
  const removed = snapshot();
  assert.equal(removed.has('r/alerts/al1'), false);
  assert.equal(removed.has('e/processed/acc1:m1'), false);
  assert.equal(removed.has('k/cloud/groq/apiKey'), false);
  assert.equal(raw.prepare("SELECT position FROM records WHERE collection = 'alerts' AND id = 'al2'").get().position, 0);
});

test('a row moved to another place in the database is refused instead of read', async t => {
  const { dir, store, reopen } = await newStore(t, sampleState());
  store.close();
  const raw = new DatabaseSync(path.join(dir, DB_FILE));
  const first = raw.prepare("SELECT value FROM records WHERE collection = 'alerts' AND id = 'al1'").get().value;
  raw.prepare("UPDATE records SET value = ? WHERE collection = 'alerts' AND id = 'al2'").run(first);
  raw.close();
  assert.throws(() => reopen(), { code: 'VAULT_CORRUPT' });
});

test('activity entries go into the audit log, which keeps them after the list is trimmed and shows any change', async t => {
  const { dir, store, reopen } = await newStore(t, sampleState());
  await store.update(state => { state.audit.push({ id: 'au2', type: 'sent', message: 'An approved application was accepted by Gmail.', at: '2026-12-02T00:00:00.000Z' }); });
  await store.update(state => { state.audit = state.audit.slice(-1); });
  await store.record('settings', 'Settings saved.');
  assert.deepEqual(store.auditLog.recent().map(entry => [entry.seq, entry.type]), [[3, 'settings'], [2, 'sent'], [1, 'scan']]);
  assert.deepEqual(store.auditLog.verify(), { ok: true, count: 3 });
  store.close();

  const raw = new DatabaseSync(path.join(dir, DB_FILE));
  raw.prepare("UPDATE audit_log SET type = 'scan' WHERE seq = 2").run();
  raw.close();
  let check = reopen();
  assert.deepEqual(check.auditLog.verify(), { ok: false, count: 1, brokenAt: 2 });
  check.close();

  const fix = new DatabaseSync(path.join(dir, DB_FILE));
  fix.prepare("UPDATE audit_log SET type = 'sent' WHERE seq = 2").run();
  fix.prepare('DELETE FROM audit_log WHERE seq = 3').run();
  fix.close();
  check = reopen();
  assert.equal(check.auditLog.verify().ok, false, 'removing the newest entry is noticed');
  check.close();
});

test('0.3 data moves into the database once, is checked in full, and the old files are kept as a backup', async t => {
  const root = await folder(t), legacy = path.join(root, 'Roaming', 'OllamaMail'), directory = path.join(root, 'Local', 'InboxPilot Data');
  const old = await EncryptedStore.open(legacy, protector);
  const state = sampleState();
  await old.update(draft => { Object.assign(draft, structuredClone(state)); });
  const oldBytes = await readFile(path.join(legacy, 'state.enc'));

  const vault = await openVault(directory, { protector, kdf: fastKdf });
  const store = await openStore({ directory, legacy, vault, protector, now: () => Date.parse('2026-12-08T10:00:00Z') });
  assert.deepEqual({ ...store.read(), audit: [] }, { ...storedForm({ ...initialState(), ...state }), audit: [] });
  assert.deepEqual(store.read().audit.slice(0, -1), state.audit, 'Activity keeps its entries and shows the move after them');
  assert.match(store.read().audit.at(-1).message, /^Your data moved to InboxPilot's new storage/);
  assert.equal(store.migrated.accounts, 1);
  assert.equal(store.meta('migrated_from'), '0.3');
  assert.match(store.auditLog.recent(1)[0].message, /moved to InboxPilot's new storage: 1 account, 1 resume, 1 draft and 2 emails/);
  assert.equal(store.auditLog.verify().ok, true);
  store.close();

  const backups = await readdir(path.join(directory, 'backup'));
  assert.deepEqual(backups, ['before-0.4-20261208-100000']);
  assert.deepEqual(await readFile(path.join(directory, 'backup', backups[0], 'state.enc')), oldBytes);
  assert.equal(await exists(path.join(directory, 'backup', backups[0], 'key.dpapi')), true);
  assert.equal(await exists(legacy), false, 'the old Roaming folder is removed once its files are backed up');
  assert.equal(await exists(path.join(directory, DB_FILE + '.migrating')), false);

  const reopened = await openStore({ directory, legacy, vault: await openVault(directory, { protector, kdf: fastKdf }), protector });
  assert.equal(reopened.migrated, null);
  assert.deepEqual(reopened.read().drafts, state.drafts);
  reopened.close();
});

test('a custom data folder moves its own 0.3 files into its backup folder', async t => {
  const directory = await folder(t);
  const old = await EncryptedStore.open(directory, protector);
  await old.update(draft => { draft.profile.name = 'Asha Verma'; });
  const store = await openStore({ directory, legacy: directory, vault: await openVault(directory, { protector, kdf: fastKdf }), protector });
  assert.equal(store.read().profile.name, 'Asha Verma');
  store.close();
  assert.equal(await exists(path.join(directory, 'state.enc')), false);
  const [backup] = await readdir(path.join(directory, 'backup'));
  assert.equal(await exists(path.join(directory, 'backup', backup, 'state.enc')), true);
});

test('unreadable 0.3 data stops the move and leaves every old file as it was', async t => {
  const root = await folder(t), legacy = path.join(root, 'old'), directory = path.join(root, 'new');
  const old = await EncryptedStore.open(legacy, protector);
  await old.update(draft => { draft.profile.name = 'Asha Verma'; });
  const damaged = await readFile(path.join(legacy, 'state.enc'));
  damaged[40] ^= 0xff;
  await writeFile(path.join(legacy, 'state.enc'), damaged);
  const vault = await openVault(directory, { protector, kdf: fastKdf });
  await assert.rejects(openStore({ directory, legacy, vault, protector }), { code: 'VAULT_CORRUPT' });
  assert.deepEqual(await readFile(path.join(legacy, 'state.enc')), damaged);
  assert.equal(await exists(path.join(directory, DB_FILE)), false);
  assert.equal(await exists(path.join(directory, 'backup')), false);
});

test('the data folder is in Local app data, with the 0.3 folder in Roaming, unless a folder is set', () => {
  assert.deepEqual(dataFolders({ LOCALAPPDATA: 'C:\\Users\\a\\AppData\\Local', APPDATA: 'C:\\Users\\a\\AppData\\Roaming' }), {
    directory: path.join('C:\\Users\\a\\AppData\\Local', 'InboxPilot Data'), legacy: path.join('C:\\Users\\a\\AppData\\Roaming', 'OllamaMail'), custom: false,
  });
  assert.deepEqual(dataFolders({ INBOXPILOT_DATA_DIR: 'D:\\dev-data', LOCALAPPDATA: 'x' }), { directory: 'D:\\dev-data', legacy: 'D:\\dev-data', custom: true });
  assert.deepEqual(dataFolders({ OLLAMA_MAIL_DATA_DIR: 'D:\\old-dev' }).directory, 'D:\\old-dev');
});
