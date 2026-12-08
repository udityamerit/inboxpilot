import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DB_FILE, openDatabase } from '../src/db/database.mjs';
import { SqliteStore } from '../src/db/sqlite-store.mjs';
import { backoff } from '../src/db/jobs.mjs';
import { backgroundJobs, REVOKE_ATTEMPTS } from '../src/background.mjs';
import { automationApi } from '../src/automation-api.mjs';

async function fixture(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'inboxpilot-jobs-test-'));
  const store = new SqliteStore(openDatabase(path.join(dir, DB_FILE)), Buffer.alloc(32, 9));
  const clock = { now: Date.parse('2026-12-08T09:00:00Z') };
  store.jobs.now = () => clock.now;
  t.after(async () => { store.close(); await rm(dir, { recursive: true, force: true }); });
  return { dir, store, clock, row: id => store.db.prepare('SELECT * FROM jobs WHERE id = ?').get(id) };
}

test('a job waits longer after each failure, and its payload is wiped when it ends', async t => {
  const { store, clock, row } = await fixture(t);
  const id = store.jobs.add({ kind: 'demo', payload: { token: 'secret-token-value' }, dedupe: 'one', maxAttempts: 3 });
  assert.equal(store.jobs.add({ kind: 'demo', payload: {}, dedupe: 'one' }), null, 'the same work is queued once');
  let job = store.jobs.claim();
  assert.deepEqual([job.id, job.payload, job.attempt], [id, { token: 'secret-token-value' }, 1]);
  assert.equal(store.jobs.claim(), null, 'a leased job is not handed out twice');
  assert.equal(store.jobs.fail(job, new Error('offline')), true);
  assert.equal(store.jobs.claim(), null);
  clock.now += backoff(1);
  job = store.jobs.claim();
  assert.equal(job.attempt, 2);
  // A run cut off by a crash is taken up again once its lease ends.
  clock.now += 120_001;
  job = store.jobs.claim();
  assert.equal(job.attempt, 3);
  assert.equal(store.jobs.fail(job, new Error('still offline')), false, 'no tries left');
  assert.deepEqual({ state: row(id).state, payload: row(id).payload.length, dedupe: row(id).dedupe, error: row(id).last_error }, { state: 'failed', payload: 0, dedupe: null, error: 'still offline' });
  assert.ok(store.jobs.add({ kind: 'demo', payload: {}, dedupe: 'one' }), 'an ended job no longer blocks new work');
  assert.deepEqual([backoff(1), backoff(2), backoff(20)], [60_000, 120_000, 6 * 3600_000]);
});

test('job payloads are encrypted in the database file', async t => {
  const { dir, store } = await fixture(t);
  store.jobs.add({ kind: 'google.revoke', payload: { refreshToken: '1//refresh-token-in-a-job', email: 'alex@example.com' } });
  store.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  const bytes = await readFile(path.join(dir, DB_FILE));
  for (const text of ['1//refresh-token-in-a-job', 'alex@example.com']) assert.equal(bytes.includes(Buffer.from(text)), false, text);
});

test('a disconnected account keeps its Google access cancelled in the background until Google answers', async t => {
  const { store, clock } = await fixture(t);
  await store.update(state => { state.accounts = [{ id: 'a1', email: 'alex@example.com', tokens: { refresh_token: '1//refresh' } }]; });
  let online = false;
  const calls = [];
  const google = { revoke: async token => { calls.push(token); return online; } };
  const result = await automationApi('/api/accounts/remove', { id: 'a1' }, { store, google, running: false });
  assert.deepEqual(result, { removed: true, revoked: false, queued: true });
  assert.equal(store.jobs.pending('google.revoke'), 1);
  assert.match(store.read().audit.at(-1).message, /keeps trying to cancel its access in the background/);
  const runner = backgroundJobs({ store, google });
  await runner.drain();
  assert.equal(calls.length, 2, 'tried once on disconnect and once in the background');
  assert.equal(store.jobs.pending(), 1, 'still waiting for Google');
  online = true;
  clock.now += backoff(1);
  await runner.drain();
  assert.equal(store.jobs.pending(), 0);
  assert.equal(store.read().audit.at(-1).message, 'Google cancelled InboxPilot\'s access for alex@example.com.');
});

test('a cancel is skipped when the account was connected again, and reported when Google never answers', async t => {
  const { store, clock } = await fixture(t);
  const google = { revoke: async () => false };
  const runner = backgroundJobs({ store, google });
  store.jobs.add({ kind: 'google.revoke', maxAttempts: REVOKE_ATTEMPTS, payload: { accountId: 'a1', email: 'alex@example.com', refreshToken: '1//old' } });
  await store.update(state => { state.accounts = [{ id: 'a1', email: 'alex@example.com', tokens: { refresh_token: '1//new' } }]; });
  await runner.drain();
  assert.equal(store.read().audit.at(-1).message, 'InboxPilot did not cancel its Google access for alex@example.com, because you connected that account again.');
  store.jobs.add({ kind: 'google.revoke', maxAttempts: 2, payload: { accountId: 'b2', email: 'sam@example.com', refreshToken: '1//gone' } });
  await runner.drain();
  clock.now += backoff(1);
  await runner.drain();
  assert.equal(store.read().audit.at(-1).message, 'InboxPilot could not cancel its Google access for sam@example.com after 2 tries. Remove it yourself at myaccount.google.com/permissions.');
  assert.equal(store.read().audit.at(-1).type, 'account-error');
});
