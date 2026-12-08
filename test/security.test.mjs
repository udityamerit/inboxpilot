import test from 'node:test';
import assert from 'node:assert/strict';
import { Session, CLAIM_TTL_MS } from '../src/security/session.mjs';
import { EgressGate, destinationFor } from '../src/security/egress.mjs';
import { redact, installLogRedaction } from '../src/security/redact.mjs';
import { GoogleClient } from '../src/google.mjs';
import { MemoryStore } from '../src/store.mjs';
import { automationApi } from '../src/automation-api.mjs';

test('session: a fresh 256-bit secret each start, checked in constant time', () => {
  const one = new Session(), two = new Session();
  assert.match(one.token, /^[a-f0-9]{64}$/);
  assert.notEqual(one.token, two.token);
  assert.equal(one.check(one.token), true);
  for (const wrong of [two.token, '', undefined, one.token.slice(1), one.token + '0', ['x']]) assert.equal(one.check(wrong), false);
});

test('session: one-time links work once and expire after two minutes', () => {
  let now = 1_000_000;
  const session = new Session({ now: () => now });
  const code = session.claim(), late = session.claim();
  assert.equal(session.redeem(code), session.token);
  assert.equal(session.redeem(code), null, 'used up');
  now += CLAIM_TTL_MS;
  assert.equal(session.redeem(late), null, 'expired');
  assert.equal(session.redeem(undefined), null);
  for (let index = 0; index < 50; index++) session.claim();
  assert.ok(session.claims.size <= 20, 'open links are capped');
});

const respond = (status = 200, headers = {}) => new Response(status === 204 || (status >= 300 && status < 400) ? null : '{}', { status, headers });

test('egress: only the services InboxPilot needs are allowed', () => {
  const allowed = ['https://oauth2.googleapis.com/token', 'https://gmail.googleapis.com/gmail/v1/users/me/messages', 'https://www.googleapis.com/calendar/v3/calendars/primary/events',
    'https://api.github.com/repos/udityamerit/inboxpilot-releases/releases/latest', 'https://github.com/udityamerit/inboxpilot-releases/releases/download/v1/x.exe',
    'https://release-assets.githubusercontent.com/github-production-release-asset/1', 'https://openrouter.ai/api/v1/models', 'https://api.groq.com/openai/v1/chat/completions',
    'https://generativelanguage.googleapis.com/v1beta/openai/models', 'http://127.0.0.1:11434/api/tags'];
  const blocked = ['https://evil.example/collect', 'http://gmail.googleapis.com/gmail/v1/users/me', 'https://www.googleapis.com/drive/v3/files', 'https://api.github.com/repos/someone/else/releases/latest',
    'https://github.com/someone/else/releases/download/v1/x.exe', 'https://gmail.googleapis.com.evil.example/', 'http://127.0.0.1:8080/', 'http://localhost:11434/api/tags', 'https://raw.githubusercontent.com/x/y/z'];
  for (const url of allowed) assert.ok(destinationFor(new URL(url)), url);
  for (const url of blocked) assert.equal(destinationFor(new URL(url)), null, url);
});

test('egress: a blocked address is refused before any request and shows in the activity list', async () => {
  const calls = [];
  const gate = new EgressGate({ fetchImpl: async url => { calls.push(url); return respond(); } });
  await assert.rejects(gate.fetch('https://evil.example/upload?mail=secret'), { code: 'EGRESS_BLOCKED' });
  assert.deepEqual(calls, []);
  const [entry] = gate.publicState().entries;
  assert.equal(entry.blocked, true);
  assert.equal(entry.host, 'evil.example');
  assert.equal(entry.path, '/upload', 'no query string is recorded');
});

test('egress: records allowed requests without queries, newest first', async () => {
  const gate = new EgressGate({ fetchImpl: async () => respond(200) });
  await gate.fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages?q=from%3Arecruiter&pageToken=abc');
  await gate.fetch('http://127.0.0.1:11434/api/chat', { method: 'POST', body: '{"messages":["mail text"]}' });
  const { entries, destinations } = gate.publicState();
  assert.deepEqual(entries.map(entry => [entry.service, entry.method, entry.path, entry.status]), [['Ollama', 'POST', '/api/chat', 200], ['Gmail', 'GET', '/gmail/v1/users/me/messages', 200]]);
  assert.ok(!JSON.stringify(entries).includes('recruiter') && !JSON.stringify(entries).includes('mail text'));
  assert.ok(destinations.some(item => item.service === 'Updates'));
});

test('egress: redirects are checked hop by hop, and credentials are not carried to another site', async () => {
  const seen = [];
  const routes = {
    'https://github.com/udityamerit/inboxpilot-releases/releases/download/v1/a.exe': respond(302, { location: 'https://release-assets.githubusercontent.com/a.exe?sig=1' }),
    'https://release-assets.githubusercontent.com/a.exe?sig=1': respond(200),
    'https://github.com/udityamerit/inboxpilot-releases/releases/download/v1/b.exe': respond(302, { location: 'https://evil.example/b.exe' }),
  };
  const gate = new EgressGate({ fetchImpl: async (url, options) => { seen.push([url, new Headers(options.headers).get('authorization'), options.redirect]); return routes[url]; } });
  const response = await gate.fetch('https://github.com/udityamerit/inboxpilot-releases/releases/download/v1/a.exe', { headers: { Authorization: 'Bearer x' } });
  assert.equal(response.status, 200);
  assert.deepEqual(seen, [['https://github.com/udityamerit/inboxpilot-releases/releases/download/v1/a.exe', 'Bearer x', 'manual'], ['https://release-assets.githubusercontent.com/a.exe?sig=1', null, 'manual']]);
  await assert.rejects(gate.fetch('https://github.com/udityamerit/inboxpilot-releases/releases/download/v1/b.exe'), { code: 'EGRESS_BLOCKED' });
  // A caller that handles redirects itself gets the redirect back.
  const manual = await gate.fetch('https://github.com/udityamerit/inboxpilot-releases/releases/download/v1/a.exe', { redirect: 'manual' });
  assert.equal(manual.status, 302);
});

test('redaction: tokens, keys, secrets and email addresses never reach the log', () => {
  const secret = 'f'.repeat(64);
  const line = [
    'Authorization: Bearer ya29.a0AfH6SMBx-very-secret', 'refresh 1//0gLongRefreshTokenValue_abcdefghij', 'client GOCSPX-AbCdEf123456', 'key AIzaSyA1234567890abcdefghijklmnopqrstu',
    'or sk-or-v1-0123456789abcdef0123456789', 'groq gsk_ABCDEFGHIJKLMNOPQRSTUVWX', `session:${secret}`, 'GET /callback?code=4/0Abc-123&state=xyz', '{"refresh_token":"1//abc","apiKey":"k-123"}',
    'from priya.sharma@college.edu.in', 'http://127.0.0.1:3210/#claim=abcDEF123_-',
  ].join('\n');
  const clean = redact(line);
  for (const leaked of ['ya29.', '1//0g', 'GOCSPX-', 'AIzaSy', 'sk-or-v1', 'gsk_', secret, '4/0Abc', '"1//abc"', 'k-123', 'priya.sharma', 'abcDEF123']) assert.ok(!clean.includes(leaked), leaked);
  assert.match(clean, /p\*\*\*@college\.edu\.in/, 'the domain stays, so accounts can be told apart');
  assert.match(clean, /Gmail returned HTTP 403|state=xyz/, 'ordinary text stays readable');
});

test('redaction: console output, including errors, is cleaned', () => {
  const lines = [];
  const target = { log: (...args) => lines.push(args), info: () => {}, warn: () => {}, error: (...args) => lines.push(args) };
  installLogRedaction(target);
  target.log('token', 'Bearer abc.def', 3);
  target.error('Failed:', new Error('refresh with 1//0gSecretRefreshToken_1234567890 failed'));
  assert.deepEqual(lines[0], ['token', 'Bearer [hidden]', 3]);
  assert.ok(!lines[1][1].includes('1//0g'));
  assert.match(lines[1][1], /^Error: refresh with \[hidden\] failed/);
});

test('disconnecting an account cancels its access at Google, and works offline too', async () => {
  const store = new MemoryStore();
  await store.update(state => { state.accounts = [{ id: 'a1', email: 'alex@example.com', tokens: { refresh_token: '1//refresh-a1' } }, { id: 'a2', email: 'sam@example.com', tokens: { refresh_token: '1//refresh-a2' } }]; state.alerts = [{ id: 'x', accountId: 'a1' }]; });
  const revoked = [];
  let online = true;
  const google = new GoogleClient(store, { fetchImpl: async (url, options) => {
    if (!online) throw new TypeError('fetch failed');
    assert.equal(url, 'https://oauth2.googleapis.com/revoke');
    revoked.push(new URLSearchParams(options.body).get('token'));
    return respond(200);
  } });
  const engine = { store, google, running: false };
  assert.deepEqual(await automationApi('/api/accounts/remove', { id: 'a1' }, engine), { removed: true, revoked: true, queued: false });
  assert.deepEqual(revoked, ['1//refresh-a1']);
  assert.deepEqual(store.read().accounts.map(account => account.id), ['a2']);
  assert.deepEqual(store.read().alerts, []);
  online = false;
  assert.deepEqual(await automationApi('/api/accounts/remove', { id: 'a2' }, engine), { removed: true, revoked: false, queued: false }, 'a store without a job queue cannot retry');
  assert.deepEqual(store.read().accounts, [], 'removed here even when Google cannot be reached');
  await assert.rejects(automationApi('/api/accounts/remove', { id: 'a2' }, engine), { code: 'ACCOUNT_MISSING' });
});

test('Google answering invalid_token to a revoke counts as cancelled; other failures do not', async () => {
  const answer = (status, body) => new GoogleClient(new MemoryStore(), { fetchImpl: async () => new Response(JSON.stringify(body), { status }) });
  assert.equal(await answer(400, { error: 'invalid_token' }).revoke('1//x'), true);
  assert.equal(await answer(400, { error: 'invalid_request' }).revoke('1//x'), false);
  assert.equal(await answer(503, {}).revoke('1//x'), false);
  assert.equal(await answer(200, {}).revoke(''), false, 'nothing to revoke');
});
