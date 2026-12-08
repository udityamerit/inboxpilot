import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Vault } from '../src/db/vault.mjs';
import { openStore } from '../src/db/open.mjs';
import { DataLock } from '../src/security/lock.mjs';
import { createApp } from '../src/server.mjs';
import { Session } from '../src/security/session.mjs';

// DPAPI is replaced by a reversible stand-in and scrypt is made cheap, so these tests run anywhere and quickly.
const protector = async bytes => Buffer.from(bytes);
const fastKdf = { N: 2 ** 10, r: 8, p: 1 };

async function fixture(t, { busy = () => false } = {}) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'inboxpilot-lock-test-'));
  const clock = { now: Date.parse('2026-12-08T09:00:00Z') }, now = () => clock.now;
  const vault = await Vault.open(dir, { protector, kdf: fastKdf, now });
  const events = [];
  const lock = new DataLock({
    vault, now, isBusy: busy,
    open: async () => {
      const store = await openStore({ directory: dir, vault, protector, now });
      events.push('open');
      return { store, close: async () => { events.push('close'); await store.queue; store.close(); } };
    },
  });
  t.after(async () => { await lock.close(); await rm(dir, { recursive: true, force: true }); });
  await lock.start();
  return { dir, clock, vault, lock, events };
}
const activity = lock => lock.store.read().audit.map(entry => entry.message);

test('without a passphrase the data opens with Windows sign-in alone and cannot be locked', async t => {
  const { lock } = await fixture(t);
  assert.equal(lock.locked, false);
  assert.deepEqual(lock.status(), { locked: false, passphrase: false, autoLockMinutes: 0 });
  assert.deepEqual(lock.status({ audit: true }).audit, { ok: true, count: 0 });
  await assert.rejects(lock.lock(), { code: 'NO_PASSPHRASE' });
  await assert.rejects(lock.setPassphrase({ passphrase: 'short' }), { code: 'PASSPHRASE_WEAK' });
});

test('a passphrase locks the data: the key is forgotten, wrong tries wait longer, the right one opens it', async t => {
  const { dir, clock, lock, events, vault } = await fixture(t);
  await lock.setPassphrase({ passphrase: 'correct horse battery' });
  const locked = await lock.lock();
  assert.deepEqual(locked, { locked: true, passphrase: true });
  assert.equal(lock.store, null);
  assert.equal(vault.master, null, 'the key is no longer held');
  assert.deepEqual(events, ['open', 'close']);
  await assert.rejects(lock.unlock('wrong passphrase'), { code: 'PASSPHRASE_WRONG' });
  await assert.rejects(lock.unlock('correct horse battery'), { code: 'PASSPHRASE_WAIT' }, 'even the right one waits after a wrong try');
  assert.equal(lock.status().waitSeconds, 1);
  clock.now += 1000;
  const opened = await lock.unlock('correct horse battery');
  assert.equal(opened.locked, false);
  assert.deepEqual(activity(lock).slice(-3), [
    'A passphrase was set. InboxPilot now asks for it to open your data.',
    'InboxPilot was locked.',
    'InboxPilot was unlocked after 1 wrong passphrase try.',
  ]);
  assert.deepEqual(lock.status({ audit: true }).audit, { ok: true, count: 3 });
  // A new start reads the passphrase vault from disk and opens locked.
  const again = await Vault.open(dir, { protector, kdf: fastKdf });
  assert.equal(again.locked, true);
  await again.unlock('correct horse battery');
  assert.equal(again.master.equals(vault.master), true);
});

test('it locks itself after the chosen minutes without use, but never in the middle of work', async t => {
  let busy = false;
  const { clock, lock } = await fixture(t, { busy: () => busy });
  await lock.setPassphrase({ passphrase: 'correct horse battery' });
  await lock.setAutoLock(5);
  await assert.rejects(lock.setAutoLock(7), { code: 'SETTINGS' });
  clock.now += 4 * 60_000;
  await lock.autoLock();
  assert.equal(lock.locked, false);
  lock.touch();
  clock.now += 4 * 60_000;
  await lock.autoLock();
  assert.equal(lock.locked, false, 'using the window starts the count again');
  clock.now += 2 * 60_000;
  busy = true;
  await lock.autoLock();
  assert.equal(lock.locked, false, 'a scan under way is not cut off');
  await assert.rejects(lock.lock(), { code: 'BUSY' });
  busy = false;
  await lock.autoLock();
  assert.equal(lock.locked, true);
  await lock.unlock('correct horse battery');
  assert.ok(activity(lock).includes('InboxPilot locked itself after 5 minutes without use.'));
});

test('changing or removing the passphrase needs the current one', async t => {
  const { lock, vault } = await fixture(t);
  await lock.setPassphrase({ passphrase: 'first passphrase' });
  await assert.rejects(lock.setPassphrase({ passphrase: 'second passphrase', current: 'not it at all' }), { code: 'PASSPHRASE_WRONG' });
  vault.nextTry = 0;
  await lock.setPassphrase({ passphrase: 'second passphrase', current: 'first passphrase' });
  await lock.lock();
  await assert.rejects(lock.unlock('first passphrase'), { code: 'PASSPHRASE_WRONG' });
  vault.nextTry = 0;
  await lock.unlock('second passphrase');
  await assert.rejects(lock.removePassphrase('first passphrase'), { code: 'PASSPHRASE_WRONG' });
  vault.nextTry = 0;
  await lock.removePassphrase('second passphrase');
  assert.equal(lock.status().passphrase, false);
  assert.deepEqual(activity(lock).slice(-1), ['The passphrase was removed. InboxPilot opens with your Windows sign-in alone.']);
});

test('while locked the service answers only unlocking, the session and updates', async t => {
  const { lock } = await fixture(t);
  await lock.setPassphrase({ passphrase: 'correct horse battery' });
  await lock.lock();
  const session = new Session(), attached = [];
  const automation = { publicState: () => ({ accounts: [] }), running: false };
  const server = createApp({
    provider: { inspect: async () => ({ state: 'ready' }) }, session, lock,
    updates: { seen() {}, publicState: () => ({ current: '0.4.0', available: false }), stop() {} },
  });
  const realOpen = lock.openData;
  lock.openData = async () => { const data = await realOpen(); server.attach({ automation }); attached.push('automation'); return data; };
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  const base = `http://127.0.0.1:${server.address().port}`, headers = { 'Content-Type': 'application/json', 'X-App-Token': session.token };
  const get = path => fetch(base + path, { headers });
  const post = (path, body) => fetch(base + path, { method: 'POST', headers, body: JSON.stringify(body) });
  assert.equal((await get('/api/automation/state')).status, 423);
  assert.equal((await get('/api/status')).status, 423);
  assert.equal((await post('/api/scan', {})).status, 423);
  assert.equal((await get('/api/update')).status, 200, 'update notices still work');
  assert.deepEqual(await (await get('/api/lock')).json(), { locked: true, passphrase: true });
  assert.equal((await fetch(base + '/api/lock')).status, 401, 'the lock answers only this app\'s page');
  const wrong = await post('/api/lock/unlock', { passphrase: 'nope nope nope' });
  assert.equal(wrong.status, 401);
  assert.equal((await wrong.json()).error.code, 'PASSPHRASE_WRONG');
  lock.vault.nextTry = 0;
  const right = await post('/api/lock/unlock', { passphrase: 'correct horse battery' });
  assert.equal(right.status, 200);
  assert.equal((await right.json()).locked, false);
  assert.deepEqual(attached, ['automation']);
  assert.equal((await get('/api/automation/state')).status, 200);
  assert.equal((await post('/api/lock/now', {})).status, 200);
  assert.equal((await get('/api/automation/state')).status, 423);
});
