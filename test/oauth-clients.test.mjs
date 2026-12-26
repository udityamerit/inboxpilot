import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { GoogleClient, SCOPES } from '../src/google.mjs';
import { MemoryStore } from '../src/store.mjs';
import { DB_FILE, openDatabase } from '../src/db/database.mjs';
import { SqliteStore } from '../src/db/sqlite-store.mjs';
import { backgroundJobs } from '../src/background.mjs';
import { automationApi } from '../src/automation-api.mjs';
import { Automation } from '../src/automation.mjs';
import { MailGateway, MAIL_METHODS } from '../src/mail/gateway.mjs';
import { GmailRest } from '../src/mail/gmail-rest.mjs';

const SHARED = { clientId: 'shared.apps.googleusercontent.com', clientSecret: 'GOCSPX-shared-secret' };
const PERSONAL = { clientId: 'personal.apps.googleusercontent.com', clientSecret: 'GOCSPX-personal-secret' };
const json = value => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });

// A Google that answers sign-ins as `email`, issuing a new refresh token for each code, and records what it was asked.
function fakeGoogle(store, { email = 'alex@example.com', online = true } = {}) {
  const seen = { tokens: [], revoked: [] };
  const google = new GoogleClient(store, { fetchImpl: async (url, options) => {
    if (url.includes('/revoke')) { if (!seen.online) throw new TypeError('fetch failed'); seen.revoked.push(new URLSearchParams(options.body).get('token')); return json({}); }
    if (url.includes('/token')) {
      const body = new URLSearchParams(options.body);
      seen.tokens.push({ client: body.get('client_id'), secret: body.get('client_secret'), grant: body.get('grant_type') });
      return json({ access_token: 'access', expires_in: 3600, scope: SCOPES.read, ...(body.get('grant_type') === 'authorization_code' ? { refresh_token: `1//refresh-${body.get('client_id').split('.')[0]}` } : {}) });
    }
    return json({ emailAddress: seen.email });
  } });
  seen.email = email; seen.online = online;
  return { google, seen };
}
async function signIn(google, options = {}) {
  const auth = new URL((await google.beginAuth(options)).url);
  const response = await fetch(auth.searchParams.get('redirect_uri') + '?' + new URLSearchParams({ state: auth.searchParams.get('state'), code: 'code' }));
  return { auth, status: response.status, page: await response.text() };
}

test('an account can sign in with its own Personal-mode client, which it keeps for refreshes and reconnects', async t => {
  const store = new MemoryStore();
  await store.update(state => { state.oauth = { ...SHARED }; });
  const { google, seen } = fakeGoogle(store);
  t.after(() => google.close());
  await assert.rejects(google.beginAuth({ personal: { clientId: 'not-a-client', clientSecret: 'x' } }), { code: 'OAUTH_CONFIG' });
  const first = await signIn(google, { personal: PERSONAL });
  assert.equal(first.status, 200);
  assert.equal(first.auth.searchParams.get('client_id'), PERSONAL.clientId);
  assert.deepEqual(seen.tokens.at(-1), { client: PERSONAL.clientId, secret: PERSONAL.clientSecret, grant: 'authorization_code' });
  const [account] = store.read().accounts;
  assert.deepEqual(account.oauth, { ...PERSONAL, personal: true });
  assert.match(store.read().audit.at(-1).message, /^alex@example\.com was connected with its own Personal-mode Google app\./);
  // An hour later the access token is renewed with the account's own client.
  google.access.clear();
  await google.accessToken(account.id);
  assert.deepEqual(seen.tokens.at(-1), { client: PERSONAL.clientId, secret: PERSONAL.clientSecret, grant: 'refresh_token' });
  // Reconnecting the account (to grant Calendar, say) uses its client again and suggests its address to Google.
  const again = await signIn(google, { accountId: account.id, calendar: true });
  assert.equal(again.auth.searchParams.get('client_id'), PERSONAL.clientId);
  assert.equal(again.auth.searchParams.get('login_hint'), 'alex@example.com');
  assert.equal(store.read().accounts[0].oauth.clientId, PERSONAL.clientId);
  assert.deepEqual(seen.revoked, [], 'nothing to cancel: the account still uses the same client');
  // The page never sees a client secret.
  const engine = new Automation({ store, google, mail: new GmailRest(google), provider: {} });
  const shown = engine.publicState().accounts[0];
  assert.equal(shown.personalClient, PERSONAL.clientId);
  assert.equal(JSON.stringify(engine.publicState()).includes(PERSONAL.clientSecret), false);
});

test('moving an account to another client cancels the access it gave the old one, and never reuses its token', async t => {
  const store = new MemoryStore();
  await store.update(state => { state.oauth = { ...SHARED }; });
  const { google, seen } = fakeGoogle(store);
  t.after(() => google.close());
  await signIn(google);
  assert.equal(store.read().accounts[0].tokens.refresh_token, '1//refresh-shared');
  await signIn(google, { personal: PERSONAL });
  await google.retiring;
  assert.deepEqual(seen.revoked, ['1//refresh-shared']);
  assert.equal(store.read().accounts[0].tokens.refresh_token, '1//refresh-personal');
  assert.equal(store.read().audit.at(-1).message, 'Google cancelled the access alex@example.com had given the Google app it used before.');
  // Back to the shared app: the Personal-mode client is forgotten and its access cancelled.
  await signIn(google);
  await google.retiring;
  assert.deepEqual(seen.revoked, ['1//refresh-shared', '1//refresh-personal']);
  assert.equal(store.read().accounts[0].oauth, undefined);
});

test('a refresh token issued to another client is never kept when Google sends no new one', async t => {
  const store = new MemoryStore();
  await store.update(state => { state.oauth = { ...SHARED }; state.accounts = [{ id: 'x', email: 'alex@example.com', tokens: { refresh_token: '1//old-shared' } }]; });
  const google = new GoogleClient(store, { fetchImpl: async url => url.includes('/token') ? json({ access_token: 'a', expires_in: 3600, scope: SCOPES.read }) : json({ emailAddress: 'sam@example.com' }) });
  t.after(() => google.close());
  const original = console.error; console.error = () => {}; t.after(() => { console.error = original; });
  // sam's account id is a hash of the address, so make the stored account sam's.
  const { hash } = await import('../src/mail.mjs');
  await store.update(state => { state.accounts[0].id = hash('sam@example.com').slice(0, 24); state.accounts[0].email = 'sam@example.com'; });
  const result = await signIn(google, { personal: PERSONAL });
  assert.equal(result.status, 400);
  assert.match(google.lastAuthError, /did not give InboxPilot lasting access/);
  assert.equal(store.read().accounts[0].tokens.refresh_token, '1//old-shared');
  assert.equal(store.read().accounts[0].oauth, undefined);
});

test('Google refusing a Personal-mode sign-in for another account says what to do', async t => {
  const store = new MemoryStore();
  const { google } = fakeGoogle(store);
  t.after(() => google.close());
  const original = console.error; console.error = () => {}; t.after(() => { console.error = original; });
  const auth = new URL((await google.beginAuth({ personal: PERSONAL })).url);
  const response = await fetch(auth.searchParams.get('redirect_uri') + '?' + new URLSearchParams({ state: auth.searchParams.get('state'), error: 'client_user_mismatch' }));
  assert.equal(response.status, 400);
  assert.match(google.lastAuthError, /Only the Google account that created a Personal-mode app can sign in with it/);
  assert.deepEqual(store.read().accounts, []);
});

test('the shared Google app can change while only Personal-mode accounts are connected', async () => {
  const store = new MemoryStore();
  await store.update(state => { state.oauth = { ...SHARED }; state.accounts = [{ id: 'p', email: 'alex@example.com', tokens: {}, oauth: { ...PERSONAL, personal: true } }]; });
  const engine = { store, running: false };
  assert.deepEqual(await automationApi('/api/oauth/config', { clientId: 'next.apps.googleusercontent.com', clientSecret: 'GOCSPX-next' }, engine), { saved: true });
  await store.update(state => { state.accounts.push({ id: 's', email: 'sam@example.com', tokens: {} }); });
  await assert.rejects(automationApi('/api/oauth/config', { ...SHARED }, engine), { code: 'OAUTH_CONFIG', message: /Disconnect the accounts that use your Google app/ });
});

test('a Personal-mode client secret is kept in the database as a secret of its own', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'inboxpilot-clients-test-'));
  let store;
  t.after(async () => { store?.close(); await rm(dir, { recursive: true, force: true }); });
  const open = () => new SqliteStore(openDatabase(path.join(dir, DB_FILE)), Buffer.alloc(32, 7));
  store = open();
  await store.update(state => { state.accounts = [{ id: 'p1', email: 'alex@example.com', tokens: { refresh_token: '1//refresh-p1' }, oauth: { ...PERSONAL, personal: true } }]; });
  assert.deepEqual(store.db.prepare('SELECT name FROM secrets ORDER BY name').all().map(row => row.name), ['account/p1/clientSecret', 'account/p1/refresh_token']);
  store.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  store.close();
  assert.equal((await readFile(path.join(dir, DB_FILE))).includes(Buffer.from(PERSONAL.clientSecret)), false);
  store = open();
  assert.deepEqual(store.read().accounts[0].oauth, { ...PERSONAL, personal: true });
});

test('a queued cancel for a client the account no longer uses still runs; one for its current client waits', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'inboxpilot-clients-jobs-'));
  const store = new SqliteStore(openDatabase(path.join(dir, DB_FILE)), Buffer.alloc(32, 5));
  t.after(async () => { store.close(); await rm(dir, { recursive: true, force: true }); });
  await store.update(state => { state.oauth = { ...SHARED }; state.accounts = [{ id: 'a1', email: 'alex@example.com', tokens: { refresh_token: '1//personal' }, oauth: { ...PERSONAL, personal: true } }]; });
  const revoked = [];
  const runner = backgroundJobs({ store, google: { revoke: async token => { revoked.push(token); return true; } } });
  store.jobs.add({ kind: 'google.revoke', payload: { accountId: 'a1', email: 'alex@example.com', refreshToken: '1//old-shared', clientId: SHARED.clientId, replaced: true } });
  store.jobs.add({ kind: 'google.revoke', payload: { accountId: 'a1', email: 'alex@example.com', refreshToken: '1//older-personal', clientId: PERSONAL.clientId, replaced: true } });
  await runner.drain();
  assert.deepEqual(revoked, ['1//old-shared']);
  assert.deepEqual(store.read().audit.slice(-2).map(entry => entry.message).sort(), [
    'Google cancelled the access alex@example.com had given the Google app it used before.',
    'InboxPilot did not cancel the access alex@example.com had given the Google app it used before, because the account signs in with that app again.',
  ]);
});

test('Gmail REST provides every mail gateway method, and a gateway without one says so', async () => {
  for (const method of MAIL_METHODS) assert.equal(typeof GmailRest.prototype[method], 'function', method);
  assert.equal(Object.getPrototypeOf(GmailRest.prototype), MailGateway.prototype);
  await assert.rejects(new MailGateway('Gmail MCP').send('a1', 'raw'), { code: 'MAIL_UNSUPPORTED', message: 'Gmail MCP cannot send mail yet.' });
  const calls = [];
  const rest = new GmailRest({ request: async (accountId, url, options) => { calls.push([accountId, url, options?.method || 'GET']); return { messages: [{ id: 'm1' }] }; } });
  assert.deepEqual(await rest.findSent('a1', 'draft-1'), { id: 'm1' });
  assert.equal(new URL(calls[0][1]).searchParams.get('q'), 'in:sent rfc822msgid:draft-1@ollama-mail.local');
  await rest.send('a1', 'cmF3', 't1');
  assert.deepEqual(calls[1], ['a1', 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send', 'POST']);
});
