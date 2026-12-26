import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { questionRange, readQuestion, answerQuestion, modelSentence } from '../src/ask.mjs';
import { MemoryStore, initialState } from '../src/store.mjs';
import { Automation } from '../src/automation.mjs';
import { createApp } from '../src/server.mjs';
import { Session } from '../src/security/session.mjs';

// Sunday 6 December 2026, 07:30 in India.
const now = Date.parse('2026-12-06T02:00:00Z'), timeZone = 'Asia/Kolkata', context = { now, timeZone };
const at = iso => new Date(iso).toISOString();
const alert = (id, extra) => ({ id, accountId: 'u1', messageId: id, subject: `Subject ${id}`, from: 'Placement Office <placement@uni.example.ac.in>', receivedAt: at('2026-12-05T06:00:00Z'), category: 'general', importance: 'normal', summary: '', company: '', matches: [], attachmentNotes: [], links: [], ...extra });
function stateWith(alerts) {
  const state = initialState();
  state.accounts = [{ id: 'u1', email: 'alex.23bcs10042@uni.example.ac.in', enabled: true, scopes: [], lastCheck: at('2026-12-06T01:58:00Z') }, { id: 'p1', email: 'alex@gmail.com', enabled: true, scopes: [] }];
  state.settings = { ...state.settings, timezone: timeZone };
  state.alerts = alerts;
  return state;
}
const event = (start, extra = {}) => ({ start: at(start), end: at(new Date(Date.parse(start) + 3600000)), title: 'Test: Acme', kind: 'test', status: 'scheduled', ...extra });

test('time words become exact spans in your time zone', () => {
  const span = text => { const range = questionRange(text, context); return range && [new Date(range.from).toISOString(), new Date(range.to).toISOString(), range.label]; };
  assert.deepEqual(span('tests today'), ['2026-12-05T18:30:00.000Z', '2026-12-06T18:30:00.000Z', 'today']);
  assert.deepEqual(span('anything tomorrow?'), ['2026-12-06T18:30:00.000Z', '2026-12-07T18:30:00.000Z', 'tomorrow']);
  assert.deepEqual(span('tests this week'), ['2026-12-05T18:30:00.000Z', '2026-12-06T18:30:00.000Z', 'this week'], 'on a Sunday the week ends tonight');
  assert.deepEqual(span('interviews next week'), ['2026-12-06T18:30:00.000Z', '2026-12-13T18:30:00.000Z', 'next week']);
  assert.deepEqual(span('deadlines in the next 2 days').slice(1), ['2026-12-08T02:00:00.000Z', 'in the next 2 days']);
  assert.deepEqual(span('due in the next 48 hours').slice(1), ['2026-12-08T02:00:00.000Z', 'in the next 48 hours']);
  assert.equal(span('what is on Wednesday')[2], 'on Wednesday');
  assert.equal(span('what tests do I have'), null);
});

test('the topic and the company come from the question', () => {
  const alerts = [alert('a', { company: 'Acme Labs' }), alert('b', { company: 'Zeta' })];
  assert.equal(readQuestion('What tests do I have this week?', context, alerts).topic, 'events');
  assert.deepEqual(readQuestion('any interviews tomorrow', context, alerts).kinds, ['interview']);
  assert.equal(readQuestion('When is the Acme test deadline?', context, alerts).topic, 'deadlines');
  assert.equal(readQuestion('When is the acme labs test?', context, alerts).company, 'Acme Labs');
  assert.equal(readQuestion('Which companies shortlisted me?', context, alerts).topic, 'shortlists');
  assert.equal(readQuestion('What did the placement office send today?', context, alerts).topic, 'placement');
  assert.equal(readQuestion('New placement drives', context, alerts).topic, 'drives');
  assert.equal(readQuestion('What about the hackathon prize?', context, alerts).topic, 'search');
});

test('events: in time order, a moved one once at its new time with the old struck out, nothing invented', () => {
  const state = stateWith([
    alert('t1', { company: 'Acme', event: event('2026-12-09T04:30:00Z', { status: 'moved', movedTo: at('2026-12-11T08:30:00Z') }), supersededBy: 't2', calendarStatus: 'moved' }),
    alert('t2', { company: 'Acme', event: event('2026-12-11T08:30:00Z', { status: 'rescheduled', previousStart: at('2026-12-09T04:30:00Z') }), calendarStatus: 'added' }),
    alert('i1', { company: 'Zeta', event: event('2026-12-08T05:30:00Z', { kind: 'interview', title: 'Interview: Zeta' }) }),
    alert('n1', { company: 'Nova', notListed: true, event: event('2026-12-07T05:30:00Z', { kind: 'interview', title: 'Interview: Nova' }) }),
    alert('c1', { company: 'Orbit', event: event('2026-12-10T05:30:00Z', { status: 'cancelled', title: 'Test: Orbit' }) }),
    alert('x1', { company: 'Fake', genuine: { verdict: 'doubtful' }, event: event('2026-12-08T06:30:00Z') }),
    alert('old', { company: 'Past', event: event('2026-11-20T04:30:00Z') }),
  ]);
  const answer = answerQuestion(state, 'What is on in the next 7 days?', context);
  assert.deepEqual(answer.table.rows.map(row => row.alertId), ['n1', 'i1', 'c1', 't2']);
  assert.equal(answer.table.rows[3].was, 'Wed 9 Dec, 10:00');
  assert.equal(answer.table.rows[2].struck, true);
  assert.match(answer.text, /^4 events in the next 7 days\. The next is Interview: Zeta on Tue 8 Dec, 11:00\.$/);
  const tests = answerQuestion(state, 'Acme tests', context);
  assert.deepEqual(tests.table.rows.map(row => row.alertId), ['t2']);
  const none = answerQuestion(state, 'talks tomorrow', context);
  assert.equal(none.table.rows.length, 0);
  assert.match(none.text, /^No talks found tomorrow\. Last check: Sun 6 Dec, 07:28\.$/);
});

test('deadlines, shortlists, drives and placement mail are tables or cards from stored results', () => {
  const state = stateWith([
    alert('d1', { company: 'Acme', subject: 'Register for Acme', deadline: { at: at('2026-12-07T12:30:00Z'), quote: '7 December, 6 PM', timeGiven: true } }),
    alert('o1', { category: 'job', receivedAt: at('2026-12-05T10:00:00Z'), openings: [{ company: 'Zeta', role: 'Data Intern', fit: 'strong', deadline: { at: at('2026-12-07T18:29:00Z'), timeGiven: false } }, { company: 'Orbit', role: 'Web Intern', fit: 'weak' }] }),
    alert('s1', { company: 'Acme', subject: 'Acme selection list', category: 'shortlist', importance: 'high', matches: [{ confidence: 'exact-id', source: 'list.xlsx', excerpt: '23BCS10042 Alex' }] }),
    alert('s2', { company: 'Beta', subject: 'Beta selection list', notListed: true }),
    alert('p0', { subject: 'Today from the office', receivedAt: at('2026-12-06T01:00:00Z'), summary: 'Hall tickets are out.' }),
  ]);
  const due = answerQuestion(state, 'deadlines in the next 2 days', context);
  assert.deepEqual(due.table.rows.map(row => row.cells[1]), ['Register for Acme', 'Data Intern at Zeta']);
  assert.equal(due.table.rows[0].cells[3], '35 hours');
  const lists = answerQuestion(state, 'Which lists name me?', context);
  assert.equal(lists.cards.length, 1);assert.equal(lists.cards[0].alertId, 's1');
  assert.match(lists.cards[0].lines[1], /your ID in list\.xlsx/);
  assert.equal(lists.text, '1 list in the last 30 days names you. 1 other list did not.');
  assert.equal(answerQuestion(state, 'openings this week', context).table.rows.length, 0, 'this week means received from today on');
  const recent = answerQuestion(state, 'openings in the last 7 days', context);
  assert.deepEqual(recent.table.rows.map(row => row.cells.slice(0, 3)), [['Zeta', 'Data Intern', 'Strong'], ['Orbit', 'Web Intern', 'Weak']]);
  const office = answerQuestion(state, 'What did the placement office send today?', context);
  assert.deepEqual(office.cards.map(card => card.alertId), ['p0']);
});

test('a question code cannot place is a search; the model only writes a sentence about what was found', async () => {
  const state = stateWith([alert('h1', { subject: 'Hackathon prize results', summary: 'The prize list for the campus hackathon is out.' }), alert('h2', { subject: 'Library hours' })]);
  const answer = answerQuestion(state, 'What about the hackathon prize?', context);
  assert.deepEqual(answer.cards.map(card => card.alertId), ['h1']);
  let seen;
  const provider = { generate: async request => { seen = JSON.parse(request.messages[1].content); return { text: JSON.stringify({ answer: 'The **hackathon** prize list is out (email 1).' }) }; } };
  assert.equal(await modelSentence(provider, 'm', 'What about the hackathon prize?', answer.found, timeZone), 'The hackathon prize list is out (email 1).');
  assert.deepEqual(seen.emails.map(email => email.subject), ['Hackathon prize results']);
  assert.equal(await modelSentence(provider, 'm', 'q', [], timeZone), '', 'no model call without emails');
});

test('conversations are kept 30 days, can be deleted, and a failed model leaves the code sentence', async () => {
  const state = stateWith([alert('h1', { subject: 'Hackathon prize results', summary: 'Prize list.' })]);
  state.settings.model = 'custom:local';
  let clock = now;
  const provider = { generate: async () => { throw Object.assign(new Error('offline'), { code: 'OLLAMA_OFFLINE' }); } };
  const engine = new Automation({ store: new MemoryStore(state), google: {}, mail: {}, provider, now: () => clock });
  const first = await engine.ask('', 'hackathon prize?');
  assert.equal(first.answer.text, '1 email on your brief matches.');
  const second = await engine.ask(first.conversationId, 'tests this week');
  assert.equal(second.conversations.length, 1);assert.equal(second.conversations[0].messages.length, 4);
  await assert.rejects(engine.ask('', ''), { code: 'ASK_QUESTION' });
  await assert.rejects(engine.ask('../x', 'q'), { code: 'ASK_CONVERSATION' });
  clock = now + 31 * 86400000;
  assert.equal(engine.conversations().length, 0, 'older than 30 days');
  clock = now;
  assert.equal((await engine.deleteConversation(first.conversationId)).conversations.length, 0);
});

test('the server routes Ask and Filtered requests to the assistant', async t => {
  const session = new Session(), calls = [];
  const automation = { running: false, stop: async () => {}, google: { close() {} }, conversations: () => (calls.push('list'), []), store: { read: () => ({ filtered: [] }) }, publicState: () => ({}) };
  const provider = { inspect: async () => ({ state: 'ready', models: [] }), start: async () => ({}) };
  const server = createApp({ provider, session, automation }); server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  const base = `http://127.0.0.1:${server.address().port}`, headers = { 'Content-Type': 'application/json', 'X-App-Token': session.token };
  const list = await fetch(base + '/api/ask/list', { method: 'POST', headers, body: '{}' });
  assert.equal(list.status, 200);assert.deepEqual(await list.json(), { conversations: [] });
  const filtered = await (await fetch(base + '/api/filtered/read', { method: 'POST', headers, body: JSON.stringify({ id: 'gone' }) })).json();
  assert.equal(filtered.error.code, 'FILTERED_MISSING', 'reaches the assistant instead of "page does not exist"');
  assert.equal((await fetch(base + '/ask-ui.js')).status, 200);
});
