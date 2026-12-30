import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStore, initialState } from '../src/store.mjs';
import { Automation } from '../src/automation.mjs';
import { SCOPES } from '../src/google.mjs';
import { GmailRest } from '../src/mail/gmail-rest.mjs';
import { ModelQueue, PRIORITY } from '../src/pipeline/model-queue.mjs';
import { contentKey } from '../src/pipeline/copies.mjs';
import { unreachable } from '../src/errors.mjs';
import { HealthLog } from '../src/health.mjs';

const start = Date.parse('2026-12-06T02:00:00Z');
const analysis = { category: 'general', importance: 'normal', summary: 'An email.', company: '', role: '', recruiterEmail: '', skills: [], resumeSuggestions: [] };
const mail = (id, subject, from, text = `Text of ${id}.`) => ({ id, threadId: id, subject, from, replyTo: '', messageId: `<${id}@example.com>`, text, receivedAt: new Date(start).toISOString(), attachments: [], calendars: [] });

function setup({ messages, history = {} }) {
  const state = initialState();
  state.profile = { name: 'Alex Example', email: 'alex@gmail.com', identity: '', persona: 'student', skills: 'Python', projects: '', interests: '', confirmed: true };
  state.settings = { ...state.settings, enabled: true, scanMode: 'all', model: 'custom:local', autoDraft: false, notifications: false };
  state.accounts = [
    { id: 'p1', email: 'alex@gmail.com', enabled: true, scopes: [SCOPES.read], tokens: { refresh_token: 'r' } },
    { id: 'u1', email: 'alex.23bcs10042@uni.example.ac.in', enabled: true, scopes: [SCOPES.read], tokens: { refresh_token: 'r' } },
  ];
  const store = new MemoryStore(state), calls = { list: 0, changes: 0, starts: 0, read: [] };
  let now = start;
  const gmail = {
    listMessages: async accountId => { calls.list++; return { messages: (messages[accountId] || []).map(item => ({ id: item.id })) }; },
    message: async (accountId, id) => structuredClone((messages[accountId] || []).find(item => item.id === id)),
    startCursor: async accountId => `h-${accountId}-1`,
    changes: async (accountId, cursor) => { calls.changes++; const next = history[accountId]?.[cursor]; return next === undefined ? { ids: [], cursor } : next; },
  };
  const provider = {
    inspect: async () => { calls.starts++; return { running: true, models: [] }; }, start: async () => ({}),
    generate: async request => { const email = JSON.parse(request.messages.at(-1).content).email || ''; calls.read.push(email.split('\n')[0]); return { text: JSON.stringify(analysis), model: 'custom:local', durationMs: 1 }; },
  };
  const engine = new Automation({ store, google: gmail, mail: gmail, provider, now: () => now });
  return { store, engine, calls, gmail, advance: ms => { now += ms; } };
}

test('Live sync reads only what reached the inbox since the last check, and does nothing when nothing did', async () => {
  const messages = { p1: [mail('m1', 'First', 'a@acme.example')], u1: [] };
  const f = setup({ messages, history: { p1: { 'h-p1-1': { ids: ['m2'], cursor: 'h-p1-2' } } } });
  await f.engine.tick();
  assert.equal(f.calls.list, 2, 'the first check searches each account, since no history mark exists yet');
  assert.equal(f.store.read().accounts[0].historyId, 'h-p1-1');
  // 30 seconds later nothing is due; 90 seconds later Gmail's history is asked, and only the new email is read.
  f.advance(30000); await f.engine.tick(); assert.equal(f.calls.changes, 0);
  messages.p1.push(mail('m2', 'Second', 'b@acme.example'));
  f.advance(60000); const startsBefore = f.calls.starts; await f.engine.tick();
  assert.equal(f.calls.list, 2, 'no search in Live mode once history is known');
  assert.equal(f.calls.changes, 2);
  assert.deepEqual(f.store.read().alerts.map(alert => alert.messageId), ['m1', 'm2']);
  assert.equal(f.store.read().accounts[0].historyId, 'h-p1-2');
  // Nothing new: the mark moves on, and no model is started.
  f.advance(90000); const before = f.calls.starts; await f.engine.tick();
  assert.equal(f.calls.starts, before);assert.ok(startsBefore >= 0);
});

test('a history mark Gmail no longer has falls back to a search', async () => {
  const messages = { p1: [mail('m1', 'First', 'a@acme.example')], u1: [] };
  const f = setup({ messages, history: { p1: { 'h-p1-1': null } } });
  await f.engine.tick(); f.advance(90000); await f.engine.tick();
  assert.equal(f.calls.list, 3, 'the second check of p1 searched again');
});

test('both accounts are read in one queue: replies, then calls, then placement rounds, then the rest', async () => {
  const messages = {
    p1: [mail('n1', 'Weekly newsletter', 'news@shop.example'), mail('r1', 'Update on your application', 'careers@acme.example')],
    u1: [mail('c1', 'Campus sports day', 'sports@uni.example.ac.in'), mail('t1', 'Zeta Labs next round of selection process is scheduled on 9th December 2026 by 9 am', 'Placement Office <placement@uni.example.ac.in>'), mail('i1', 'Online assessment for Data Intern', 'tests@assess.example')],
  };
  const f = setup({ messages });
  f.store.data.settings.scanMode = 'important';
  f.engine.provider.generate = async request => {
    const content = JSON.parse(request.messages.at(-1).content);
    if (content.emails) return { text: '1\n2\n3\n4\n5', model: 'custom:local', durationMs: 1 };
    f.calls.read.push(String(content.email).split('\n')[0]);
    return { text: JSON.stringify(analysis), model: 'custom:local', durationMs: 1 };
  };
  f.gmail.messageSummary = async (accountId, id) => { const item = messages[accountId].find(entry => entry.id === id); return { id, from: item.from, subject: item.subject, snippet: '', labels: ['INBOX'] }; };
  messages.p1.push(mail('i2', 'Interview invitation: Data Intern at Acme', 'hr@acme.example'));
  await f.engine.scan('all');
  const order = f.calls.read.filter(Boolean);
  assert.equal(order[0], 'Update on your application');
  assert.equal(order[1], 'Interview invitation: Data Intern at Acme');
  assert.ok(order.indexOf('Zeta Labs next round of selection process is scheduled on 9th December 2026 by 9 am') < order.indexOf('Weekly newsletter'));
});

test('the same email in both inboxes, or forwarded unchanged, is read once; a forward with a note is read', async () => {
  const digest = 'Openings this week. Send your resume to jobs@acme.example.';
  const forwarded = `---------- Forwarded message ---------\nFrom: Recruiter <jobs@acme.example>\nDate: Sun, 6 Dec 2026\nSubject: Openings\nTo: placement@uni.example.ac.in\n\n${digest}`;
  const messages = {
    p1: [mail('d1', 'Openings', 'Placement Office <placement@uni.example.ac.in>', digest)],
    u1: [mail('d2', 'Openings', 'Placement Office <placement@uni.example.ac.in>', digest), mail('d3', 'Fwd: Openings', 'placement@uni.example.ac.in', forwarded), mail('d4', 'Fwd: Openings', 'placement@uni.example.ac.in', `Note: the deadline is now 9 December.\n${forwarded}`)],
  };
  const f = setup({ messages });
  await f.engine.scan('all');
  const alerts = f.store.read().alerts;
  assert.equal(alerts.length, 2);
  assert.deepEqual(alerts[0].copies.map(copy => copy.messageId).sort(), ['d2', 'd3']);
  assert.equal(f.calls.read.length, 2, 'the model read the digest once and the forward with a note once');
  assert.equal(contentKey(messages.p1[0]), contentKey(messages.u1[1]));
});

test('the model queue runs one job at a time, the most urgent first', async () => {
  const queue = new ModelQueue(), order = [];
  let release; const gate = new Promise(resolve => { release = resolve; });
  const first = queue.run(PRIORITY.mail, async () => { await gate; order.push('mail-1'); });
  const later = [queue.run(PRIORITY.letter, async () => order.push('letter')), queue.run(PRIORITY.mail, async () => order.push('mail-2')), queue.run(PRIORITY.ask, async () => order.push('ask'))];
  assert.equal(queue.length, 4);
  release(); await Promise.all([first, ...later]);
  assert.deepEqual(order, ['mail-1', 'ask', 'mail-2', 'letter']);
  await assert.rejects(queue.run(1, async () => { throw new Error('boom'); }), /boom/);
  assert.equal(await queue.run(1, async () => 'still runs'), 'still runs');
});

test('Gmail history: new inbox messages and the next mark; an expired mark gives null', async () => {
  const urls = [];
  const pages = [{ history: [{ messagesAdded: [{ message: { id: 'a', labelIds: ['INBOX', 'UNREAD'] } }, { message: { id: 's', labelIds: ['SENT'] } }] }], historyId: '120', nextPageToken: 'p2' }, { history: [{ messagesAdded: [{ message: { id: 'b' } }] }], historyId: '125' }];
  const google = { request: async (accountId, url, options = {}) => { urls.push(url); if (url.includes('/profile')) return { historyId: '100' }; if (url.includes('startHistoryId=1&')) return options.allowedStatuses?.includes(404) ? { httpStatus: 404 } : {}; return pages.shift(); } };
  const gmail = new GmailRest(google);
  assert.equal(await gmail.startCursor('x'), '100');
  assert.deepEqual(await gmail.changes('x', '100'), { ids: ['a', 'b'], cursor: '125' });
  assert.match(urls[1], /history\?startHistoryId=100&historyTypes=messageAdded&labelId=INBOX/);
  assert.match(urls[2], /pageToken=p2/);
  assert.equal(await gmail.changes('x', '1'), null);
});

// The PC loses its connection: `down` is what a request ends with meanwhile.
function lineTo(f) {
  const line = { down: null }, changes = f.gmail.changes, list = f.gmail.listMessages, log = new HealthLog({ version: '1.0.0' });
  f.gmail.changes = async (...args) => { if (line.down) throw line.down(); return changes(...args); };
  f.gmail.listMessages = async (...args) => { if (line.down) throw line.down(); return list(...args); };
  f.engine.health = log;
  // The clock of the app: a look every 30 seconds.
  const pass = async minutes => { for (let step = 0; step < minutes * 2; step++) { f.advance(30000); await f.engine.tick(); } };
  const record = () => { const { problems, outside } = log.publicState(); return { problems: problems.map(item => [item.code, item.count]), outside: outside.map(item => [item.code, item.count]) }; };
  return { line, pass, record, errors: () => f.store.read().audit.filter(entry => entry.type === 'scan-error').length };
}
const noWay = () => unreachable('GOOGLE_OFFLINE', 'Google did not answer.', new TypeError('fetch failed', { cause: Object.assign(new Error('getaddrinfo'), { code: 'ENOTFOUND' }) }));
const noAnswer = () => unreachable('GOOGLE_OFFLINE', 'Google did not answer.', new DOMException('timed out', 'TimeoutError'));

test('a PC that is offline for 40 minutes is one event outside InboxPilot, and mail is read within two minutes after', async () => {
  const messages = { p1: [mail('m1', 'First', 'a@acme.example')], u1: [] }, f = setup({ messages, history: { p1: { 'h-p1-1': { ids: ['m2'], cursor: 'h-p1-2' } } } }), { line, pass, record, errors } = lineTo(f);
  await f.engine.tick(); assert.equal(f.store.read().accounts[0].historyId, 'h-p1-1');
  line.down = noWay; await pass(40);
  assert.deepEqual(record(), { problems: [], outside: [['NO_CONNECTION', 1]] }, 'one break is one event, however often InboxPilot tried');
  assert.equal(errors(), 2, 'one line in the activity for each account');
  assert.match(f.store.read().accounts[0].lastError, /Google did not answer/);
  messages.p1.push(mail('m2', 'Second', 'b@acme.example')); line.down = null; await pass(2);
  assert.ok(f.store.read().alerts.some(alert => alert.messageId === 'm2')); assert.equal(f.store.read().accounts[0].lastError, '');
  // The next break is a second event.
  await pass(15); line.down = noWay; await pass(10); assert.deepEqual(record().outside, [['NO_CONNECTION', 2]]);
});

test('a connection that breaks off for a moment is tried again and is no problem', async () => {
  const f = setup({ messages: { p1: [], u1: [] } }), { line, pass, record } = lineTo(f);
  await f.engine.tick(); await pass(1); line.down = noAnswer; await pass(0.5); line.down = null; await pass(5);
  assert.deepEqual(record(), { problems: [], outside: [] }); assert.equal(f.store.read().accounts[0].lastError, '');
});

test('Google giving no answer for long, while the PC is online, stays a problem to look at', async () => {
  const f = setup({ messages: { p1: [], u1: [] } }), { line, pass, record } = lineTo(f);
  await f.engine.tick(); line.down = noAnswer; await pass(30);
  assert.deepEqual(record(), { problems: [['GOOGLE_OFFLINE', 1]], outside: [] });
});
