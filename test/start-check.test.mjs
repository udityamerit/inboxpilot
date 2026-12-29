import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ANSWER, QUESTION, StartCheck, checkData, checkPage } from '../src/start-check.mjs';
import { Automation } from '../src/automation.mjs';
import { DB_FILE } from '../src/db/database.mjs';
import { backupBeforeUpdate } from '../src/db/backup.mjs';
import { openStore, openVault } from '../src/db/open.mjs';
import { HealthLog } from '../src/health.mjs';
import { UpdateChecker } from '../src/updates.mjs';

const folderOf = async t => { const folder = await mkdtemp(join(tmpdir(), 'inboxpilot-check-')); t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })); return folder; };
const page = new URL('../public/', import.meta.url), pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const protector = async bytes => Buffer.from(bytes).map(byte => byte ^ 90), kdf = { N: 2 ** 10, r: 8, p: 1 };
async function asked(t, options = {}, question = { version: '9.0.0', window: true }) {
  const folder = await folderOf(t), failures = [];
  await writeFile(join(folder, QUESTION), JSON.stringify(question));
  const check = new StartCheck({ folder, version: '9.0.0', pageWait: 80, noPage: 40, onFailure: error => failures.push(error.message), ...options });
  await check.begin();
  return { check, folder, failures, answer: async () => { await check.writing; return readFile(join(folder, ANSWER), 'utf8').then(JSON.parse, () => null); } };
}

test('a start that setup did not ask about writes nothing', async t => {
  for (const question of [{ version: '8.0.0' }, null]) {
    const { check, folder } = await asked(t, {}, question);
    assert.equal(check.on, false);
    await check.parts({ data: null, pageFolder: page }); check.ready(); check.problem('app.js', 'TypeError'); await check.closing();
    assert.deepEqual(await readdir(folder), [QUESTION]);
  }
});

test('the new version stays once its parts work and its page is open', async t => {
  const { check, answer } = await asked(t);
  check.handedOut(); check.ready();
  assert.equal(await answer(), null, 'the page alone is not enough');
  await check.parts({ data: null, pageFolder: page });
  assert.deepEqual(await answer(), { version: '9.0.0', ok: true });
  check.problem('app.js', 'TypeError');
  assert.equal((await answer()).ok, true, 'an answer is final');
});

test('a window that never opens, a mistake on the page and a missing file are each answered with no', async t => {
  const silent = await asked(t); await silent.check.parts({ data: null, pageFolder: page }); await pause(140);
  assert.deepEqual(await silent.answer(), { version: '9.0.0', ok: false, reason: 'the window did not open' });
  const mistake = await asked(t); mistake.check.handedOut(); mistake.check.problem('ask-ui.js', 'ReferenceError');
  assert.deepEqual(await mistake.answer(), { version: '9.0.0', ok: false, reason: 'the page (ask-ui.js)' });
  assert.deepEqual(mistake.failures, ['the page (ask-ui.js)']);
  const folder = await folderOf(t), broken = pathToFileURL(join(folder, 'public') + '/');
  await cp(page, new URL(broken), { recursive: true });
  await checkPage(broken);
  await writeFile(new URL('voice-ui.js', broken), 'const = ;'); await assert.rejects(checkPage(broken), /a broken file \(voice-ui\.js\)/);
  await rm(new URL('voice-ui.js', broken));
  const missing = await asked(t); await missing.check.parts({ data: null, pageFolder: broken });
  assert.deepEqual(await missing.answer(), { version: '9.0.0', ok: false, reason: 'a missing file (voice-ui.js)' });
});

test('opened in the notification area there is no window to wait for, and quitting early is no failure', async t => {
  const quiet = await asked(t, {}, { version: '9.0.0', window: false }); await quiet.check.parts({ data: null, pageFolder: page }); await pause(90);
  assert.equal((await quiet.answer()).ok, true);
  const closed = await asked(t); await closed.check.parts({ data: null, pageFolder: page }); await closed.check.closing();
  assert.equal((await closed.answer()).ok, true);
});

test('the check works through the data, notices what is missing, and names the copy only when the data is stored in another way', async t => {
  const directory = await folderOf(t), store = await openStore({ directory, vault: await openVault(directory, { protector, kdf }) });
  await store.update(state => { state.accounts = [{ id: 'a', email: 'alex@example.com', scopes: [], tokens: { refresh_token: '1//x' } }, { id: 'b', email: 'sam@example.com', scopes: [], tokens: { refresh_token: '1//y' } }]; state.attachments = [{ id: 'r', name: 'Resume.pdf', data: 'eA==', approved: true }]; });
  await writeFile(join(directory, 'data-version.json'), '{"version":"8.0.0"}');
  const updated = await backupBeforeUpdate({ directory, version: '9.0.0' }), copy = join(updated.folder, DB_FILE);
  const engine = new Automation({ store, google: {}, mail: {}, provider: {} });
  await checkData(engine, copy);
  const { check, answer } = await asked(t); await check.opening(updated);
  assert.equal(await answer(), null, 'the same storage needs no copy back');
  check.ready(); await check.parts({ data: { automation: engine }, pageFolder: page });
  assert.deepEqual(await answer(), { version: '9.0.0', ok: true });
  await store.update(state => { state.accounts.pop(); });
  await assert.rejects(checkData(engine, copy), /missing Gmail accounts/);
  const { DatabaseSync } = await import('node:sqlite'), db = new DatabaseSync(copy); db.exec('DELETE FROM schema_migrations'); db.close();
  const other = await asked(t); await other.check.opening(updated);
  assert.deepEqual(await other.answer(), { version: '9.0.0', restore: updated.folder.split(/[\\/]/).at(-1) });
  other.check.problem('app.js', 'TypeError');
  assert.deepEqual(await other.answer(), { version: '9.0.0', restore: updated.folder.split(/[\\/]/).at(-1), ok: false, reason: 'the page (app.js)' });
  store.close();
});

test('what already went wrong in the version before, or outside InboxPilot, is no reason to go back', async t => {
  const folder = await folderOf(t), file = join(folder, 'health.json'), old = new HealthLog({ file, version: '8.0.0' });
  old.page({ file: 'app.js', line: 12, kind: 'TypeError', view: 'profile' }); old.problem('ats', '/api/ats/jobs', new Error('x')); old.write();
  const health = new HealthLog({ file, version: '9.0.0' }), seen = (version, problem) => health.had(version, problem);
  health.page({ file: 'ask-ui.js', line: 3, kind: 'TypeError', view: 'ask' });
  const known = await asked(t, { seen }); await known.check.opening({ from: '8.0.0' });
  known.check.problem('app.js', 'TypeError'); known.check.problem('app.js', 'Error', false); known.check.problem('', 'AbortError', false);
  assert.equal(await known.answer(), null);
  known.check.ready(); await known.check.parts({ data: null, pageFolder: page });
  assert.equal((await known.answer()).ok, true);
  for (const [from, name, kind] of [['8.0.0', 'app.js', 'ReferenceError'], ['8.0.0', 'ask-ui.js', 'TypeError'], ['7.0.0', 'app.js', 'TypeError'], ['', 'app.js', 'TypeError'], ['8.0.0', 'app.js', 'Error']]) {
    const fresh = await asked(t, { seen }); await fresh.check.opening(from ? { from } : null); fresh.check.problem(name, kind);
    assert.equal((await fresh.answer())?.ok, false, `${from} ${name} ${kind}`);
  }
  const broken = { store: { read() { throw new Error('unreadable'); } } };
  await assert.rejects(checkData(broken, '', path => path === '/api/ats/jobs'), /a request \(/);
  await checkData(broken, '', () => true);
  assert.deepEqual([health.had('8.0.0', { action: '/api/ats/jobs' }), health.had('8.0.0', { action: '/api/ask/list' }), health.had('9.0.0', { action: '/api/ats/jobs' })], [true, false, false]);
});

test('back on the version before, InboxPilot says so once and does not install the same update by itself again', async t => {
  const folder = await folderOf(t), told = [], make = current => new UpdateChecker({ current, folder, settingsFile: join(folder, 'settings.json'), canInstall: true, notify: async (...words) => { told.push(words); }, fetchImpl: async () => new Response('{}') });
  await mkdir(folder, { recursive: true });
  for (const name of ['pending.json', 'returned.json']) await writeFile(join(folder, name), JSON.stringify({ version: '9.0.0', at: '2027-01-05T10:00:00Z' }));
  await writeFile(join(folder, 'settings.json'), '{"auto":true}');
  for (const start of [1, 2]) {
    const updates = make('8.0.0'); await updates.prepare();
    assert.match(updates.state.installError, /^InboxPilot 9\.0\.0 did not work properly on this PC, so InboxPilot went back to version 8\.0\.0 by itself\. Your data is kept\./, `start ${start}`);
    Object.assign(updates.state, { latest: '9.0.0', available: true, kind: 'installer' });
    await updates.autoUpdate(); assert.equal(updates.state.phase, '');
  }
  assert.deepEqual(told, [['InboxPilot is back on version 8.0.0', 'Version 9.0.0 did not work properly on this PC. Your data is kept.']]);
  const newer = make('9.0.1'); await newer.prepare();
  assert.equal(newer.state.installError, ''); assert.equal((await readdir(folder)).includes('returned.json'), false);
});
