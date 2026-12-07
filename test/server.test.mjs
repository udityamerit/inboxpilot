import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import { createApp } from '../src/server.mjs';

async function fixture(t, overrides = {}) {
  const provider = { inspect: async () => ({ state: 'ready', selected: 'llama3.2:3b', models: [] }), start: async () => ({ state: 'ready' }), generate: async () => ({ text: JSON.stringify({ summary: 'A job opening.', keyPoints: ['Python'], nextSteps: ['Review the opening'] }), model: 'llama3.2:3b', durationMs: 1 }), ...overrides };
  const server = createApp({ provider }); server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const token = (await (await fetch(base + '/api/session')).json()).token;
  const headers = { 'Content-Type': 'application/json', 'X-App-Token': token };
  return { server, base, headers };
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
  const server = createApp({ provider: { inspect: async () => ({}) }, updates }); server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const headers = { 'Content-Type': 'application/json', 'X-App-Token': (await (await fetch(base + '/api/session')).json()).token };
  assert.equal((await fetch(base + '/api/update/install', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 401);
  assert.equal((await (await fetch(base + '/api/update?visible=1', { headers })).json()).available, true);
  assert.deepEqual(await (await fetch(base + '/api/update/auto', { method: 'POST', headers, body: JSON.stringify({ auto: true }) })).json(), { auto: true });
  assert.deepEqual(await (await fetch(base + '/api/update/auto', { method: 'POST', headers, body: JSON.stringify({ auto: 'yes' }) })).json(), { auto: false });
  assert.equal((await (await fetch(base + '/api/update/postpone', { method: 'POST', headers, body: '{}' })).json()).postponed, true);
  assert.equal((await (await fetch(base + '/api/update/install', { method: 'POST', headers, body: '{}' })).json()).phase, 'downloading');
  assert.deepEqual(calls, [['seen', true], ['auto', true], ['auto', false], ['postpone'], ['install']]);
});
