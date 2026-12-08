import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import { createApp } from '../src/server.mjs';
import { Session } from '../src/security/session.mjs';

async function fixture(t, overrides = {}) {
  const provider = { inspect: async () => ({ state: 'ready', selected: 'llama3.2:3b', models: [] }), start: async () => ({ state: 'ready' }), generate: async () => ({ text: JSON.stringify({ summary: 'A job opening.', keyPoints: ['Python'], nextSteps: ['Review the opening'] }), model: 'llama3.2:3b', durationMs: 1 }), ...overrides };
  const session = new Session();
  const server = createApp({ provider, session, ...(overrides.app || {}) }); server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const headers = { 'Content-Type': 'application/json', 'X-App-Token': session.token };
  return { server, base, headers, session };
}
const payload = { task: 'summarize', email: 'Python opening', model: 'llama3.2:3b' };
test('serves the local UI with CSP and no-store headers', async t => {
  const { base } = await fixture(t); const response = await fetch(base);
  assert.equal(response.status, 200); assert.match(response.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(response.headers.get('cache-control'), 'no-store'); assert.match(await response.text(), /InboxPilot/);
});
test('blocks unauthenticated APIs, foreign origins and DNS rebinding hosts', async t => {
  const { base, headers } = await fixture(t);
  assert.equal((await fetch(base + '/api/status')).status, 401);
  assert.equal((await fetch(base + '/api/status', { headers: { ...headers, Origin: 'https://evil.invalid' } })).status, 403);
  const reboundStatus = await new Promise((resolve, reject) => {
    const request = http.get(base + '/api/session', { headers: { Host: 'evil.invalid' } }, response => { response.resume(); resolve(response.statusCode); });
    request.on('error', reject);
  });
  assert.equal(reboundStatus, 403);
  assert.equal((await fetch(base + '/api/session', { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
  // fetch() rewrites Sec-Fetch-Mode, so send raw browser-style headers.
  const rawStatus = (path, headers) => new Promise((resolve, reject) => { http.get(base + path, { headers }, response => { response.resume(); resolve(response.statusCode); }).on('error', reject); });
  const navigation = { 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Dest': 'document' };
  assert.equal(await rawStatus('/', navigation), 200, 'opening the app from a link elsewhere works');
  assert.equal(await rawStatus('/api/session', navigation), 403, 'the API is never exempt');
  assert.equal(await rawStatus('/app.js', { 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'no-cors', 'Sec-Fetch-Dest': 'script' }), 403);
  assert.equal((await fetch(base + '/api/status', { headers })).status, 200);
});
test('full HTTP workflow returns structured result and invalid bodies are rejected', async t => {
  const { base, headers } = await fixture(t);
  const response = await fetch(base + '/api/run', { method: 'POST', headers, body: JSON.stringify(payload) });
  assert.equal(response.status, 200); assert.equal((await response.json()).result.summary, 'A job opening.');
  assert.equal((await fetch(base + '/api/run', { method: 'POST', headers, body: '{' })).status, 400);
  assert.equal((await fetch(base + '/api/run', { method: 'POST', headers: { ...headers, 'Content-Type': 'text/plain' }, body: '{}' })).status, 415);
  assert.equal((await fetch(base + '/api/run', { method: 'POST', headers, body: JSON.stringify({ ...payload, task: 'send' }) })).status, 400);
});
test('only one inference runs and cancellation reaches the provider', async t => {
  let announce, cancelled;
  const started = new Promise(resolve => { announce = resolve; });
  const stopped = new Promise(resolve => { cancelled = resolve; });
  const { base, headers } = await fixture(t, { generate: async ({ signal }) => { announce(); return new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => { cancelled(); reject(new Error('cancelled')); }, { once: true });
  }); } });
  const controller = new AbortController();
  const first = fetch(base + '/api/run', { method: 'POST', headers, body: JSON.stringify(payload), signal: controller.signal }).catch(error => error);
  await started;
  assert.equal((await fetch(base + '/api/run', { method: 'POST', headers, body: JSON.stringify(payload) })).status, 409);
  controller.abort(); await first; await stopped;
});
test('download failures are delivered as stream events and busy state recovers', async t => {
  const { base, headers } = await fixture(t, { download: async (_model, progress) => { progress({ status: 'pulling', total: 100, completed: 5 }); throw new Error('disk full'); } });
  const response = await fetch(base + '/api/download', { method: 'POST', headers, body: JSON.stringify({ model: 'llama3.2:3b' }) });
  const events = (await response.text()).trim().split('\n').map(JSON.parse);
  assert.equal(events[0].type, 'progress'); assert.equal(events[1].type, 'error');
  assert.equal((await (await fetch(base + '/api/status', { headers })).json()).busy, false);
});
test('update routes need the app token and pass the visible window, switch, Not now and Update now to the updater', async t => {
  const calls = [];
  const updates = {
    stop: () => {}, publicState: () => ({ current: '0.3.2', available: true }), check: async () => ({ current: '0.3.2', available: true }),
    seen: visible => calls.push(['seen', visible]), setAuto: async on => { calls.push(['auto', on]); return { auto: on }; },
    postpone: () => { calls.push(['postpone']); return { postponed: true }; }, requestInstall: async () => { calls.push(['install']); return { phase: 'downloading' }; },
  };
  const session = new Session();
  const server = createApp({ provider: { inspect: async () => ({}) }, updates, session }); server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const headers = { 'Content-Type': 'application/json', 'X-App-Token': session.token };
  assert.equal((await fetch(base + '/api/update/install', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 401);
  assert.equal((await (await fetch(base + '/api/update?visible=1', { headers })).json()).available, true);
  assert.deepEqual(await (await fetch(base + '/api/update/auto', { method: 'POST', headers, body: JSON.stringify({ auto: true }) })).json(), { auto: true });
  assert.deepEqual(await (await fetch(base + '/api/update/auto', { method: 'POST', headers, body: JSON.stringify({ auto: 'yes' }) })).json(), { auto: false });
  assert.equal((await (await fetch(base + '/api/update/postpone', { method: 'POST', headers, body: '{}' })).json()).postponed, true);
  assert.equal((await (await fetch(base + '/api/update/install', { method: 'POST', headers, body: '{}' })).json()).phase, 'downloading');
  assert.deepEqual(calls, [['seen', true], ['auto', true], ['auto', false], ['postpone'], ['install']]);
});

test('the session secret is never served: /api/session only says which app and version runs here', async t => {
  const { base, session } = await fixture(t);
  const response = await fetch(base + '/api/session');
  const body = await response.text();
  assert.equal(response.status, 200);
  assert.deepEqual(Object.keys(JSON.parse(body)).sort(), ['app', 'version']);
  assert.ok(!body.includes(session.token), 'no secret in the answer');
  for (const path of ['/', '/app.js', '/automation-ui.js']) assert.ok(!(await (await fetch(base + path)).text()).includes(session.token), path);
  assert.equal((await fetch(base + '/api/status', { headers: { 'X-App-Token': 'a'.repeat(64) } })).status, 401, 'a guessed secret is refused');
});
test('a one-time link gives a browser page the secret once, and only a connected page can make one', async t => {
  const { base, headers } = await fixture(t);
  const claim = code => fetch(base + '/api/session/claim', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) });
  assert.equal((await fetch(base + '/api/session/link', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 401, 'no link without the secret');
  const { url } = await (await fetch(base + '/api/session/link', { method: 'POST', headers, body: '{}' })).json();
  assert.match(url, new RegExp(`^${base.replace(/[.]/g, '\\.')}/#claim=[\\w-]{32}$`));
  const code = url.split('#claim=')[1];
  const first = await claim(code);
  assert.equal(first.status, 200);
  assert.equal((await first.json()).token, headers['X-App-Token']);
  const again = await claim(code);
  assert.equal(again.status, 401, 'a link works once');
  assert.equal((await again.json()).error.code, 'LINK_EXPIRED');
  assert.equal((await claim('not-a-code')).status, 401);
});
test('Network activity lists the egress gate\'s record for a connected page only', async t => {
  const egress = { publicState: () => ({ since: '2026-12-08T00:00:00.000Z', entries: [{ service: 'Gmail', method: 'GET', host: 'gmail.googleapis.com', path: '/gmail/v1/users/me/messages', status: 200 }], destinations: [] }) };
  const { base, headers } = await fixture(t, { app: { egress } });
  assert.equal((await fetch(base + '/api/network')).status, 401);
  const network = await (await fetch(base + '/api/network', { headers })).json();
  assert.equal(network.entries[0].service, 'Gmail');
});
