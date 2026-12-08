import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { createApp } from '../src/server.mjs';
import { SERVICE_FILE, dataIdFor, findRunning, removeServiceFile, requestLink, runningSession, writeServiceFile } from '../src/instance.mjs';
import { Session } from '../src/security/session.mjs';
import { startupCommand } from '../src/windows.mjs';

async function folder(t) {
  const directory = await mkdtemp(join(tmpdir(), 'inboxpilot-instance-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}
async function service(t, dataId, session = new Session()) {
  const provider = { inspect: async () => ({ state: 'ready', models: [] }) };
  const server = createApp({ provider, dataId, session }); server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  return server.address().port;
}

test('a second start finds the service running for the same data folder through service.json', async t => {
  const directory = await folder(t), port = await service(t, dataIdFor(directory));
  await writeServiceFile(directory, { pid: process.pid, port });
  const found = await findRunning(directory, { port: 1 });
  assert.equal(found.url, `http://127.0.0.1:${port}`);
  assert.match(found.version, /^\d+\.\d+\.\d+/);
  const saved = JSON.parse(await readFile(join(directory, SERVICE_FILE), 'utf8'));
  assert.equal(saved.app, 'InboxPilot');
});

test('a service for another data folder, or a stale service.json, is not reused', async t => {
  const directory = await folder(t), other = await folder(t), port = await service(t, dataIdFor(other));
  await writeServiceFile(directory, { pid: process.pid, port });
  assert.equal(await findRunning(directory, { port }), null, 'another data folder');
  const stale = await folder(t);
  await writeFile(join(stale, SERVICE_FILE), JSON.stringify({ pid: 1, port: 9 }));
  assert.equal(await findRunning(stale, { timeoutMs: 300 }), null, 'nothing listens there');
});

test('a service from before 0.3.0 on the usual port is found without service.json', async t => {
  const directory = await folder(t);
  const fetchImpl = async url => {
    assert.equal(url, 'http://127.0.0.1:3210/api/session');
    return new Response(JSON.stringify({ token: 'a'.repeat(64), version: '0.2.4' }), { headers: { 'Content-Type': 'application/json' } });
  };
  const legacy = await findRunning(directory, { port: 3210, acceptLegacy: true, fetchImpl });
  assert.deepEqual(legacy, { url: 'http://127.0.0.1:3210', port: 3210, version: '0.2.4', legacyToken: 'a'.repeat(64) });
  assert.equal(await runningSession(directory, legacy), 'a'.repeat(64), 'an old service still served its secret');
  assert.equal(await findRunning(directory, { port: 3210, fetchImpl }), null, 'a custom data folder is never an old service\'s');
  const notInboxPilot = async () => new Response('<html>', { headers: { 'Content-Type': 'text/html' } });
  assert.equal(await findRunning(directory, { port: 3210, acceptLegacy: true, fetchImpl: notInboxPilot }), null);
});

test('service.json is removed only by the process that wrote it', async t => {
  const directory = await folder(t);
  await writeServiceFile(directory, { pid: 4242, port: 3210 });
  await removeServiceFile(directory, process.pid);
  assert.ok(existsSync(join(directory, SERVICE_FILE)), 'another process wrote it');
  await removeServiceFile(directory, 4242);
  assert.ok(!existsSync(join(directory, SERVICE_FILE)));
});

test('Start with Windows opens the desktop app in the background when the copy has one', () => {
  const root = join('C:', 'Apps', 'InboxPilot');
  assert.deepEqual(startupCommand(root, true), { path: join(root, 'InboxPilot.exe'), args: '--background', cwd: root });
  const source = startupCommand(root, false);
  assert.equal(source.path, process.execPath);
  assert.equal(source.args, `"${join(root, 'src', 'server.mjs')}"`);
});

test('a second start reads the running service\'s secret from service.json and gets a one-time browser link', async t => {
  const directory = await folder(t), session = new Session(), port = await service(t, dataIdFor(directory), session);
  // Stands in for Windows data protection (DPAPI), which only this Windows account can undo.
  const unprotect = async value => Buffer.from(value, 'base64').reverse().toString('utf8');
  await writeServiceFile(directory, { pid: process.pid, port, session: Buffer.from(session.token).reverse().toString('base64') });
  const running = await findRunning(directory, { port: 1 });
  assert.equal(running.legacyToken, undefined, 'the service itself no longer hands it out');
  const secret = await runningSession(directory, running, { unprotect });
  assert.equal(secret, session.token);
  const link = await requestLink(running.url, secret);
  assert.match(link, /\/#claim=[\w-]{32}$/);
  assert.equal(session.redeem(link.split('#claim=')[1]), session.token);
  assert.equal(await requestLink(running.url, 'b'.repeat(64)), null, 'a wrong secret gets no link');
  await writeServiceFile(directory, { pid: process.pid, port: port + 1, session: 'x' });
  assert.equal(await runningSession(directory, running, { unprotect }), '', 'service.json for another port is ignored');
});
