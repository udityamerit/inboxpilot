import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ClientFiles, SETUP_PAGE, downloadsFolder, readClientFile } from '../src/google-app-file.mjs';
import { automationApi } from '../src/automation-api.mjs';

const ID = '333444-quick.apps.googleusercontent.com', SECRET = 'sample-secret-quick';
const file = (kind = 'installed', id = ID) => JSON.stringify({ [kind]: { client_id: id, project_id: 'personal-mode-app', auth_uri: 'https://accounts.google.com/o/oauth2/auth', token_uri: 'https://oauth2.googleapis.com/token', client_secret: SECRET, redirect_uris: ['http://localhost'] } });
async function downloads(t) { const folder = await mkdtemp(join(tmpdir(), 'inboxpilot-downloads-')); t.after(() => rm(folder, { recursive: true, force: true })); return folder; }

test('Google’s file gives the client ID and secret, and any other file says what to do', () => {
  assert.deepEqual(readClientFile('\uFEFF' + file()), { clientId: ID, clientSecret: SECRET });
  assert.throws(() => readClientFile(file('web')), { code: 'CLIENT_FILE_KIND', message: /choose Desktop app/ });
  for (const text of ['', '{', '[]', 'null', '{"installed":{}}', file('installed', 'someone@example.com')]) assert.throws(() => readClientFile(text), { code: 'CLIENT_FILE', message: /begins with client_secret/ });
});

test('Google’s page opens with a desktop app for AI tools already chosen', () => {
  const url = new URL(SETUP_PAGE);
  assert.equal(url.origin + url.pathname, 'https://console.cloud.google.com/auth/overview/personal');
  assert.deepEqual([url.searchParams.get('clientType'), url.searchParams.get('isAgent')], ['desktop', 'true']);
});

test('only a file that arrives while InboxPilot waits is read, and the page never gets its secret', async t => {
  const folder = await downloads(t), files = new ClientFiles({ folder: async () => folder });
  await writeFile(join(folder, 'client_secret_old.json'), file('installed', '111-old.apps.googleusercontent.com'));
  await writeFile(join(folder, 'other.json'), file());
  assert.deepEqual(await files.look(), { watching: false }, 'nothing is looked at before you ask');
  assert.deepEqual(await files.start(), { page: SETUP_PAGE, watching: true });
  assert.deepEqual(await files.look(), { watching: true });
  // Not Google's, too large, a folder and a file still being written are passed over.
  await writeFile(join(folder, 'client_secret_a.json'), '{"installed":{}}');
  assert.match((await files.look()).problem, /begins with client_secret/); assert.deepEqual(await files.look(), { watching: true });
  await writeFile(join(folder, 'client_secret_b.json'), 'x'.repeat(30_000)); await mkdir(join(folder, 'client_secret_c.json')); await writeFile(join(folder, 'client_secret (1).json'), '');
  assert.deepEqual(await files.look(), { watching: true });
  await writeFile(join(folder, 'client_secret (1).json'), file());
  const found = await files.look();
  assert.deepEqual(found, { clientId: ID });
  assert.deepEqual(files.whole({ clientId: ID }), { clientId: ID, clientSecret: SECRET });
  assert.deepEqual(files.whole({ clientId: '111-old.apps.googleusercontent.com' }), { clientId: '111-old.apps.googleusercontent.com', clientSecret: '' });
  assert.deepEqual(files.whole({ clientId: ID, clientSecret: 'typed-secret' }), { clientId: ID, clientSecret: 'typed-secret' });
  assert.deepEqual(await files.look(), { watching: false }, 'it stops looking once it has the file');
});

test('waiting ends when you close the window, after half an hour, and when Downloads cannot be read', async t => {
  const folder = await downloads(t); let now = 0;
  const files = new ClientFiles({ folder: async () => folder, now: () => now });
  await files.start(); files.stop(); assert.deepEqual(await files.look(), { watching: false });
  await files.start(); now = 31 * 60_000; await writeFile(join(folder, 'client_secret.json'), file()); assert.deepEqual(await files.look(), { watching: false });
  files.read(file()); now += 31 * 60_000; assert.equal(files.whole({ clientId: ID }).clientSecret, '', 'the secret is not kept for longer');
  assert.deepEqual(await new ClientFiles({ folder: async () => join(folder, 'none') }).start(), { page: SETUP_PAGE, watching: false });
});

test('a moved Downloads folder is found, and the usual one is used when Windows does not say', async () => {
  const answer = text => (_, __, ___, done) => done(null, text), base = { platform: 'win32', home: 'C:\\Users\\alex', env: { USERPROFILE: 'C:\\Users\\alex' } };
  const line = value => `\r\nHKEY_CURRENT_USER\\Software\\...\r\n    {374DE290-123F-4565-9164-39C4925E467B}    REG_EXPAND_SZ    ${value}\r\n\r\n`;
  if (process.platform === 'win32') {
    assert.equal(await downloadsFolder({ ...base, run: answer(line('D:\\My downloads')) }), 'D:\\My downloads');
    assert.equal(await downloadsFolder({ ...base, run: answer(line('%UserProfile%\\Downloads')) }), 'C:\\Users\\alex\\Downloads');
    assert.equal(await downloadsFolder({ ...base, run: (_, __, ___, done) => done(new Error('missing')) }), 'C:\\Users\\alex\\Downloads');
  }
  assert.equal(await downloadsFolder({ platform: 'linux', home: '/home/alex', env: {} }), join('/home/alex', 'Downloads'));
});

test('connecting and saving take the secret from the file that was read', async () => {
  const asked = [], state = { oauth: {}, accounts: [], audit: [] };
  const engine = { store: { read: () => state, update: async change => change(state) }, google: { beginAuth: async options => { asked.push(options); return { url: 'https://accounts.google.com/x' }; } } };
  assert.deepEqual(await automationApi('/api/oauth/file', { text: file() }, engine), { clientId: ID });
  await automationApi('/api/oauth/connect', { personal: { clientId: ID }, send: true }, engine);
  assert.deepEqual(asked[0].personal, { clientId: ID, clientSecret: SECRET }); assert.equal(asked[0].send, true);
  await automationApi('/api/oauth/connect', { personal: { clientId: '1-typed.apps.googleusercontent.com', clientSecret: 'typed-secret' } }, engine);
  assert.deepEqual(asked[1].personal, { clientId: '1-typed.apps.googleusercontent.com', clientSecret: 'typed-secret' });
  await automationApi('/api/oauth/config', { clientId: ID, clientSecret: '' }, engine);
  assert.deepEqual(state.oauth, { clientId: ID, clientSecret: SECRET });
  await assert.rejects(automationApi('/api/oauth/config', { clientId: '2-none.apps.googleusercontent.com', clientSecret: '' }, engine), { code: 'OAUTH_CONFIG' });
});
