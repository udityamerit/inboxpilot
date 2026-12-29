// Gmail through Google's Gmail MCP server (mail/gmail-mcp.mjs), the counting of its requests (mail/meter.mjs) and the
// choice between it and the REST API (mail/switch.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { GmailMcp, McpClient, GMAIL_MCP, MCP_VERSION, headersOf, searchOf } from '../src/mail/gmail-mcp.mjs';
import { MAIL_METHODS, MailGateway } from '../src/mail/gateway.mjs';
import { KEPT, RequestMeter, costOf } from '../src/mail/meter.mjs';
import { MailSwitch, RULES_FROM } from '../src/mail/switch.mjs';
import { bare } from '../src/mail.mjs';
import { MemoryStore, initialState } from '../src/store.mjs';
import { McpMailbox } from '../eval/gmail-mcp.mjs';

const NOW = Date.parse('2026-12-10T12:00:00Z'), HOUR = 3600000, DAY = 24 * HOUR;
const json = (value, status = 200, type = 'application/json; charset=UTF-8') => new Response(typeof value === 'string' ? value : JSON.stringify(value), { status, headers: { 'Content-Type': type } });
const answers = (response, options = {}) => { const text = response.text(); return new McpClient({ token: async () => 'access-1', fetchImpl: async () => new Response(await text, response), ...options }); };
const tool = (result, status = 200) => json({ jsonrpc: '2.0', id: 1, result }, status);
const google = (tokens = ['access-1']) => { const own = { issued: 0, access: new Map([['a1', {}]]), accessToken: async () => tokens[Math.min(own.issued++, tokens.length - 1)] }; return own; };
const mail = (id, more = {}) => ({ id, threadId: `t-${id}`, from: 'hr@contoso.example', subject: `About ${id}`, text: `Text of ${id}`, at: NOW - HOUR, ...more });
const gateway = (box, options = {}) => new GmailMcp(google(), { fetchImpl: box.fetchImpl, now: () => NOW, ...options });

test('every request carries what Google\'s Gmail MCP server insists on, and says that InboxPilot can show its form', async () => {
  let seen;
  const mcp = new McpClient({ token: async () => 'access-1', fetchImpl: async (url, options) => { seen = { url, options, headers: new Headers(options.headers), body: JSON.parse(options.body) }; return tool({ resultType: 'complete', structuredContent: { threads: [] } }); } });
  assert.deepEqual(await mcp.callTool('search_threads', { query: 'x' }), { threads: [] });
  assert.equal(seen.url, GMAIL_MCP); assert.equal(seen.options.redirect, 'error');
  assert.deepEqual(['authorization', 'mcp-protocol-version', 'mcp-method', 'mcp-name'].map(name => seen.headers.get(name)), ['Bearer access-1', MCP_VERSION, 'tools/call', 'search_threads']);
  assert.match(seen.headers.get('accept'), /application\/json.*text\/event-stream/);
  assert.deepEqual(seen.body.params._meta['io.modelcontextprotocol/clientCapabilities'], { elicitation: { form: {} } });
  assert.equal(seen.body.params.requestState, undefined);
});

test('an answer streamed as server-sent events is read', async () => {
  const stream = 'event: message\ndata: {"jsonrpc":"2.0","id":1,"result":{"resultType":"complete","structuredContent":{"threads":[]}}}\n\n';
  assert.deepEqual(await answers(json(stream, 200, 'text/event-stream')).callTool('search_threads', {}), { threads: [] });
});

test('a search keeps to the inbox, the sent folder and the exact time, though Google searches by day and by thread', async () => {
  const box = new McpMailbox({ messages: [
    mail('old', { threadId: 't1', at: NOW - 3 * DAY }), mail('mine', { threadId: 't1', at: NOW - 2 * HOUR, labels: ['SENT'], to: ['hr@contoso.example'] }), mail('new', { threadId: 't1' }),
    mail('early', { at: NOW - 26 * HOUR }),
    ...['1', '2', '3', '4', '5', '6', '7'].map((n, index) => mail(`long${n}`, { threadId: 't2', at: NOW - (20 - index) * HOUR })),
  ] });
  const own = gateway(box), query = `in:inbox after:${(NOW - DAY) / 1000} before:${NOW / 1000 + 1}`;
  const page = await own.listMessages('a1', query);
  assert.deepEqual(page.messages.map(message => message.id), ['new', 'long7', 'long6', 'long5', 'long4', 'long3', 'long2', 'long1']);
  assert.equal(page.nextPageToken, undefined);
  assert.deepEqual(box.calls.map(call => [call.name, call.arguments.view || call.arguments.messageFormat]), [['search_threads', 'THREAD_VIEW_MINIMAL'], ['get_thread', 'MINIMAL']]);
  assert.equal(box.calls[0].arguments.query, 'in:inbox after:2026/12/08 before:2026/12/12');
  // The search brought the summaries with it, and a long thread is read again only when it has grown.
  assert.equal((await own.messageSummary('a1', 'long2')).subject, 'About long2');
  await own.listMessages('a1', query);
  assert.deepEqual(box.calls.slice(2).map(call => call.name), ['search_threads']);
  assert.deepEqual((await own.listMessages('a1', 'in:sent')).messages.map(message => message.id), ['mine']);
  assert.equal(searchOf('in:inbox OR in:sent').fits({ labelIds: ['INBOX'] }), true, 'a search of your own for either place is not narrowed to one');
});

test('a long search goes on page by page', async () => {
  const box = new McpMailbox({ messages: Array.from({ length: 60 }, (_, index) => mail(`m${index}`, { at: NOW - index * 1000 })) }), own = gateway(box);
  const first = await own.listMessages('a1', 'in:inbox'), second = await own.listMessages('a1', 'in:inbox', first.nextPageToken);
  assert.deepEqual([first.messages.length, second.messages.length, second.nextPageToken], [50, 10, undefined]);
});

test('a message arrives in the shape the rest of InboxPilot reads; attached files are named and locked', async () => {
  const box = new McpMailbox({ messages: [mail('m1', { from: 'h.r@contoso.example', name: 'Contoso HR', replyTo: 'jobs@contoso.example', text: 'Body text' }), mail('m2', { attachments: [{ filename: 'jd.pdf', mimeType: 'application/pdf' }] })] }), own = gateway(box);
  assert.deepEqual(await own.messageSummary('a1', 'm1'), { id: 'm1', threadId: 't-m1', from: 'Contoso HR <h.r@contoso.example>', subject: 'About m1', snippet: 'Body text', labels: ['INBOX'] });
  assert.deepEqual(await own.message('a1', 'm1'), { id: 'm1', threadId: 't-m1', subject: 'About m1', from: 'h.r@contoso.example', replyTo: 'jobs@contoso.example', fromName: 'Contoso HR', messageId: '<m1@mail.example>', receivedAt: '2026-12-10T11:00:00.000Z', text: 'Body text', calendars: [], attachments: [] });
  const withFile = await own.message('a1', 'm2');
  assert.deepEqual(withFile.attachments, [{ name: 'jd.pdf', mimeType: 'application/pdf', id: '', size: 0, locked: true }]);
  assert.equal(withFile.replyTo, 'hr@contoso.example');
  const before = box.calls.length; await own.message('a1', 'm1', { quick: true });
  assert.equal(box.calls.length, before + 1, 'a quick look asks for the text only');
  await assert.rejects(own.attachment('a1', 'm2', 'x'), { code: 'MAIL_UNSUPPORTED', message: /Open this one in Gmail/ });
  await assert.rejects(own.message('a1', 'gone'), { code: 'GOOGLE_API', httpStatus: 404 });
  assert.deepEqual(headersOf('Subject: a\r\n folded line\r\nReply-To: x@example.com\r\n\r\nReply-To: no@example.com'), { subject: 'a folded line', 'reply-to': 'x@example.com' });
});

test('new mail is found by a search from the last check; after a week a full search takes its place', async () => {
  const box = new McpMailbox({ messages: [mail('m1'), mail('m0', { at: NOW - 5 * DAY })] }), own = gateway(box);
  assert.equal(await own.startCursor('a1'), `t:${NOW}`);
  assert.deepEqual(await own.changes('a1', `t:${NOW - 2 * HOUR}`), { ids: ['m1'], cursor: `t:${NOW}` });
  assert.equal(await own.changes('a1', `t:${NOW - 8 * DAY}`), null);
  assert.equal(await own.changes('a1', '12345'), null);
});

test('sent mail is found by who it went to, although Google leaves out the dots in an address', async () => {
  const box = new McpMailbox({ messages: [mail('s1', { labels: ['SENT'], to: ['first.last@contoso.example'], subject: 'Application  for Backend Intern' })] }), own = gateway(box);
  assert.deepEqual(await own.findSent('a1', 'draft-1', { to: 'first.last@contoso.example', subject: 'Application for backend intern', since: NOW - DAY }), { id: 's1', threadId: 't-s1' });
  assert.equal(await own.findSent('a1', 'draft-1', { to: 'first.last@contoso.example', subject: 'Something else', since: 0 }), null);
  assert.deepEqual(await own.sentTo('a1', 'first.last@contoso.example', 90), ['s1']);
  assert.equal(bare('First.Last@Contoso.example'), 'firstlast@contoso.example');
});

test('an answer is a draft in its conversation that holds only the letter and its resume', async () => {
  const box = new McpMailbox({ messages: [mail('m1')] }), own = gateway(box), letter = { to: 'hr@contoso.example', subject: 'Re: About m1', body: 'Dear team', replyTo: 'm1', files: [{ name: 'cv.pdf', mimeType: 'application/pdf', data: 'QQ==' }] };
  const stored = await own.createDraft('a1', 'raw', 't-m1', letter), kept = box.drafts.get(stored.id);
  assert.deepEqual([stored.threadId, kept.body, kept.attachments.length, stored.messageId, stored.others], ['t-m1', 'Dear team', 1, kept.messageId, []]);
  assert.deepEqual(await own.draft('a1', stored.id), { id: stored.id, messageId: kept.messageId, threadId: 't-m1', to: ['hr@contoso.example'], cc: [], bcc: [], subject: 'Re: About m1', body: 'Dear team', attachments: null });
  await own.updateDraft('a1', stored.id, 'raw', 't-m1', { ...letter, body: 'Dear all' });
  assert.deepEqual([kept.body, kept.attachments.length], ['Dear all', 1], 'the resume is given again, because Google takes out files that are not');
  assert.deepEqual(await own.listDrafts('a1', [stored.id, 'gone']), { drafts: [{ id: stored.id, messageId: kept.messageId }], complete: true });
  assert.deepEqual([await own.draft('a1', 'gone'), await own.updateDraft('a1', 'gone', 'raw', '', letter)], [null, null]);
  await assert.rejects(own.deleteDraft('a1', stored.id), { code: 'MAIL_UNSUPPORTED', message: /Delete it in Gmail/ });
});

test('Google\'s question reaches you as Google wrote it, and only your answer sends the email', async () => {
  const box = new McpMailbox(), own = gateway(box), { id } = await own.createDraft('a1', 'raw', '', { to: 'hr@contoso.example', subject: 'Application', body: 'Dear team', files: [] });
  const asked = await own.sendDraft('a1', id).catch(error => error);
  assert.equal(asked.code, 'MAIL_CONFIRMATION'); assert.equal(asked.refused, true); assert.equal(box.sent.length, 0);
  assert.deepEqual(asked.confirmation, { message: 'InboxPilot wants to **send an email** to hr@contoso.example', title: 'Allow this?', state: asked.confirmation.state, options: [{ value: 'ALLOW_ONCE', label: 'Allow once' }, { value: 'ALLOW_AUDIENCE_ALWAYS', label: 'Always allow for this recipient' }, { value: 'ALLOW_TOOL_ALWAYS', label: 'Always allow this tool' }, { value: 'DENY_ONCE', label: 'Don’t allow' }] });
  await assert.rejects(own.sendDraft('a1', id, { state: asked.confirmation.state, choice: 'DENY_ONCE' }), { code: 'MAIL_DENIED', refused: true });
  assert.equal(box.sent.length, 0);
  const again = await own.sendDraft('a1', id).catch(error => error);
  await own.sendDraft('a1', id, { state: again.confirmation.state, choice: 'ALLOW_TOOL_ALWAYS' });
  assert.equal(box.sent.length, 1);
  await own.send('a1', 'raw', '', { to: 'hr@fabrikam.example', subject: 'Second', body: 'Dear team', files: [] });
  assert.equal(box.sent.length, 2, 'after “Always allow” Google does not ask again');
});

test('an expired access token is renewed once; Google\'s refusals say what to do', async () => {
  const seen = [], own = google(['access-1', 'access-2']);
  const mcp = new GmailMcp(own, { fetchImpl: async (url, options) => { seen.push(new Headers(options.headers).get('authorization')); return seen.length === 1 ? json({ jsonrpc: '2.0', id: 1, error: { code: -32001, message: 'Unauthenticated' } }, 401) : tool({ resultType: 'complete', structuredContent: { threads: [] } }); } });
  assert.equal(await mcp.probe('a1'), true);
  assert.deepEqual(seen, ['Bearer access-1', 'Bearer access-2']);
  assert.equal(own.access.has('a1'), false, 'the refused token is forgotten');

  const error = (text, extra = {}) => ({ resultType: 'complete', isError: true, content: [{ type: 'text', text }], ...extra });
  const disabled = 'Gmail MCP API has not been used in project 123 before or it is disabled. Enable it by visiting https://console.developers.google.com/apis/api/gmailmcp.googleapis.com/overview?project=123 then retry.';
  await assert.rejects(answers(tool(error(disabled), 403)).callTool('search_threads', {}), { code: 'MCP_API_DISABLED', message: /not turned on for your Google app yet/ });
  await assert.rejects(answers(tool(error('The caller does not have permission'), 403)).callTool('search_threads', {}), { code: 'MCP_FORBIDDEN', message: /AI-powered agent/ });
  await assert.rejects(answers(json({ error: { code: 401, message: 'invalid_token' } }, 401), { token: async () => 'x' }).callTool('search_threads', {}), { code: 'MCP_FORBIDDEN' });
  await assert.rejects(answers(tool(error('Action could not be completed. Your administrator has blocked third-party agents from performing this action.'))).callTool('send_message', {}), { code: 'MAIL_POLICY', refused: true });
  await assert.rejects(answers(json({ jsonrpc: '2.0', id: 1, error: { code: -32021, message: 'Use a client that supports form elicitation to perform this action.' } }, 400)).callTool('send_message', {}), { code: 'MAIL_CONFIRMATION' });
  let emptied = 0;
  await assert.rejects(answers(json({ jsonrpc: '2.0', id: 1, error: { code: 429, message: 'Quota exceeded for quota metric requests per day' } }, 429), { empty: () => emptied++ }).callTool('search_threads', {}), { code: 'RATE_LIMIT' });
  assert.equal(emptied, 1);
  await assert.rejects(new McpClient({ token: async () => 'x', fetchImpl: async () => { throw new TypeError('fetch failed'); } }).discover(), { code: 'GOOGLE_OFFLINE' });
  // An unclear failure of a send is not taken as "nothing went out".
  assert.equal((await answers(tool(error('Internal error'))).callTool('send_message', {}).catch(failure => failure)).refused, undefined);
});

test('both ways to Gmail answer every method of the gateway', () => {
  const own = new GmailMcp(google()); assert.ok(own instanceof MailGateway);
  for (const method of MAIL_METHODS) { assert.equal(typeof own[method], 'function', method); assert.ok(Object.hasOwn(MailSwitch.prototype, method), `the switch hands on ${method}`); }
});

test('requests are counted as Google counts them, kept through a restart, and spread over the day', () => {
  let saved = null; const clock = { now: Date.parse('2027-02-10T08:00:00Z') };   // midnight in California
  const open = () => new RequestMeter({ load: () => saved, save: text => { saved = text; }, now: () => clock.now }), meter = open(), app = RequestMeter.app('123-abc.apps.googleusercontent.com');
  assert.deepEqual([costOf('search_threads'), costOf('list_drafts'), costOf('get_message')], [10, 10, 1]);
  assert.equal(app, RequestMeter.app('123-other.apps.googleusercontent.com'), 'two sign-ins of one Google app share its allowance');
  assert.equal(meter.every(app, 1), Math.round(1440 * 15 / 4200 * 60000));
  assert.ok(meter.every(app, 2) > meter.every(app, 1));
  meter.add(app, 4000); assert.equal(open().left(app), 1000);
  assert.equal(meter.every(app, 1), 60 * 60000, 'never more than an hour while something is left');
  meter.add(app, 1000 - KEPT); assert.equal(meter.every(app, 1), Infinity, 'the rest is kept for what you do yourself');
  assert.doesNotMatch(saved, /123/);
  clock.now += DAY; assert.equal(meter.left(app), 5000);
  meter.empty(app); assert.equal(meter.left(app), 0);
});

// ---------- Which way an account's mail goes ----------
const ways = ({ now = NOW, only = false, probe = async () => true, mcp = {}, account = {} } = {}) => {
  const state = initialState(), log = [], clock = { now };
  state.accounts = [{ id: 'a1', email: 'alex@gmail.com', enabled: true, tokens: { refresh_token: 'x' }, ...account }];
  const store = new MemoryStore(state), say = (name, over = {}) => new Proxy(over, { get: (own, method) => own[method] || (async (...args) => { log.push(`${name}.${method}`); return method === 'listMessages' ? { messages: [], nextPageToken: 'p2' } : method === 'message' ? { attachments: [] } : `${name}:${args.length}`; }) });
  return { store, log, clock, mail: new MailSwitch({ store, google: { access: new Map() }, rest: say('rest'), mcp: say('mcp', { probe, pace: () => ({ live: 5, drafts: 6 }), spent: () => 'used up', ...mcp }), now: () => clock.now, only }) };
};
const setup = code => Object.assign(new Error(code), { code });

test('before 1 February 2027 an account changes over once Google lets it in, and REST fills what the new way cannot do', async () => {
  const run = ways(); assert.equal(RULES_FROM, Date.parse('2027-02-01T00:00:00-08:00'));
  await run.mail.messageSummary('a1', 'm'); assert.deepEqual(run.log, ['rest.messageSummary']);
  assert.equal((await run.mail.check('a1')).ready, true);
  run.log.length = 0;
  await run.mail.messageSummary('a1', 'm'); await run.mail.sendDraft('a1', 'd'); await run.mail.attachment('a1', 'm', 'f'); await run.mail.draft('a1', 'd'); await run.mail.deleteDraft('a1', 'd'); await run.mail.changes('a1', '99');
  assert.deepEqual(run.log, ['mcp.messageSummary', 'mcp.sendDraft', 'rest.attachment', 'rest.draft', 'rest.deleteDraft', 'rest.changes']);
  assert.deepEqual([run.mail.pace('a1'), run.mail.spent('a1')], [{ live: 0, drafts: 0 }, '']);
  // A search goes on the way it was begun.
  const page = await run.mail.listMessages('a1', 'q'); assert.equal(page.nextPageToken, 'mcp:p2');
  run.log.length = 0; await run.mail.listMessages('a1', 'q', 'mcp:p2'); await run.mail.listMessages('a1', 'q', 'rest:p2'); await run.mail.listMessages('a1', 'q', 'p-from-0.9');
  assert.deepEqual(run.log, ['mcp.listMessages', 'rest.listMessages', 'rest.listMessages']);
});

test('while the Google app is not set up, REST goes on until the date; an email with files is read through REST', async () => {
  const run = ways({ probe: async () => { throw setup('MCP_API_DISABLED'); }, account: { mcp: { ready: true, code: '', at: '' } }, mcp: { messageSummary: async () => { throw setup('MCP_FORBIDDEN'); }, message: async () => ({ attachments: [{ locked: true }] }), sendDraft: async () => { throw Object.assign(setup('MAIL_CONFIRMATION'), { refused: true }); } } });
  await run.mail.message('a1', 'm'); assert.deepEqual(run.log, ['rest.message']);
  await assert.rejects(run.mail.sendDraft('a1', 'd'), { code: 'MAIL_CONFIRMATION' });
  assert.deepEqual(run.log, ['rest.message'], 'a question of Google\'s is never gone around');
  await run.mail.messageSummary('a1', 'm'); assert.deepEqual(run.log, ['rest.message', 'rest.messageSummary']);
  assert.deepEqual([run.store.read().accounts[0].mcp.ready, run.store.read().accounts[0].mcp.code], [false, 'MCP_FORBIDDEN']);
  assert.equal((await run.mail.check('a1', { again: true })).code, 'MCP_API_DISABLED');
});

test('until the date, REST reads what the new way fails to read, and never sends in its place', async () => {
  const heard = [], broken = async () => { throw new TypeError('an answer nobody expected'); }, fails = Object.fromEntries(['listMessages', 'messageSummary', 'message', 'findSent', 'sentTo', 'updateDraft', 'createDraft', 'send', 'sendDraft'].map(name => [name, broken]));
  const run = ways({ account: { mcp: { ready: true, code: '', at: '' } }, mcp: fails }); run.mail.trouble = method => heard.push(method);
  for (const method of ['messageSummary', 'message', 'findSent', 'sentTo', 'updateDraft']) await run.mail[method]('a1', 'x');
  assert.equal((await run.mail.listMessages('a1', 'q')).nextPageToken, 'rest:p2'); assert.equal((await run.mail.listMessages('a1', 'q', 'mcp:p2')).nextPageToken, 'rest:p2', 'a search begun the new way starts again');
  assert.equal(heard.length, 7); assert.ok(run.log.every(name => name.startsWith('rest.')));
  run.log.length = 0;
  for (const method of ['send', 'sendDraft', 'createDraft']) await assert.rejects(run.mail[method]('a1', 'x'), TypeError);
  assert.deepEqual(run.log, [], 'nothing that may have happened is done twice');
  fails.createDraft = async () => { throw Object.assign(setup('GOOGLE_API'), { refused: true }); }; fails.messageSummary = async () => { throw setup('AUTH_REVOKED'); };
  const next = ways({ account: { mcp: { ready: true, code: '', at: '' } }, mcp: fails });
  await next.mail.createDraft('a1', 'x'); assert.deepEqual(next.log, ['rest.createDraft'], 'a draft Google clearly refused is made through REST');
  await assert.rejects(next.mail.messageSummary('a1', 'm'), { code: 'AUTH_REVOKED' });
  const after = ways({ now: RULES_FROM, account: { mcp: { ready: true, code: '', at: '' } }, mcp: fails });
  await assert.rejects(after.mail.message('a1', 'm'), TypeError); await assert.rejects(after.mail.createDraft('a1', 'x')); assert.deepEqual(after.log, []);
});

test('from 1 February 2027 REST is not used for Gmail at all', async () => {
  const run = ways({ now: RULES_FROM });
  for (const method of MAIL_METHODS) if (method !== 'changes') await run.mail[method]('a1', 'x', 'y');
  assert.equal(await run.mail.changes('a1', '99'), null, 'the old mark gives way to a search');
  await run.mail.changes('a1', `t:${NOW}`); await run.mail.listMessages('a1', 'q', 'rest:p2');
  assert.deepEqual(run.log.filter(name => name.startsWith('rest')), []);
  assert.deepEqual([run.mail.pace('a1').live, run.mail.spent('a1')], [5, 'used up']);
  const closed = ways({ only: true, mcp: { messageSummary: async () => { throw setup('MCP_FORBIDDEN'); } } });
  await assert.rejects(closed.mail.messageSummary('a1', 'm'), { code: 'MCP_FORBIDDEN' });
  assert.deepEqual(closed.log, []);
});

// ---------- Google's question about reading ----------
// An account of a school: emails from outside need your OK in the new way, those from inside do not.
const school = ({ now = NOW, ...options } = {}) => {
  const box = new McpMailbox({ now: () => clock.now, inside: 'uni.example.ac.in', messages: [mail('in', { from: 'placement@uni.example.ac.in' }), mail('out'), mail('out2', { from: 'jobs@fabrikam.example' })], ...options }), clock = { now }, log = [], heard = [];
  const state = initialState(); state.accounts = [{ id: 'a1', email: 'alex@uni.example.ac.in', enabled: true, tokens: { refresh_token: 'r' }, mcp: { ready: true, code: '', at: '' } }];
  const store = new MemoryStore(state), rest = new Proxy({}, { get: (_, method) => async (...args) => { log.push(method); return method === 'listMessages' ? { messages: [], nextPageToken: '' } : { attachments: [], id: args[1] }; } });
  const own = { ...google(), access: new Map() }, switched = new MailSwitch({ store, google: own, rest, mcp: new GmailMcp(own, { fetchImpl: box.fetchImpl, now: () => clock.now }), now: () => clock.now, trouble: method => heard.push(method) });
  return { box, clock, log, heard, store, mail: switched, account: () => store.read().accounts[0].mcp };
};

test('until 1 February 2027, a question about reading is asked once and kept for you, and the older way reads on', async () => {
  const run = school();
  assert.equal((await run.mail.message('a1', 'in')).text, 'Text of in'); assert.deepEqual(run.log, [], 'an email from inside is read the new way');
  await run.mail.message('a1', 'out'); await run.mail.message('a1', 'out2'); await run.mail.messageSummary('a1', 'out');
  assert.deepEqual(run.log, ['message', 'message', 'messageSummary']);
  assert.equal(run.box.named('get_message').filter(call => call.arguments.messageId !== 'in').length, 1, 'Google is not asked again for every email');
  assert.deepEqual(run.heard, [], 'nothing went wrong, so App health stays quiet');
  assert.deepEqual(run.account().asks, { get_message: { messageId: 'out', messageFormat: 'FULL_CONTENT' } });
  // The rest goes on in the new way, and a look at the setup keeps the question.
  run.log.length = 0; await run.mail.listMessages('a1', 'in:inbox'); assert.deepEqual(run.log, []);
  await run.mail.check('a1', { again: true }); assert.ok(run.account().asks.get_message);
  // The preview of an email that a search brought along needs no question.
  await run.mail.messageSummary('a1', 'out2'); assert.deepEqual(run.log, []);
});

test('you answer Google\'s question about reading yourself; after “Always allow” it is not asked again', async () => {
  const run = school({ messages: [mail('out'), mail('long', { threadId: 't-out' })] });
  assert.equal(await run.mail.question('a1'), null, 'without a question there is nothing to answer');
  await run.mail.message('a1', 'out');
  const asked = await run.mail.question('a1');
  assert.deepEqual(asked, { message: 'InboxPilot wants to **read an email** from hr@contoso.example', title: 'Allow this?', options: [{ value: 'ALLOW_ONCE', label: 'Allow once' }, { value: 'ALLOW_OWNER_ALWAYS', label: 'Always allow for this owner' }, { value: 'ALLOW_TOOL_ALWAYS', label: 'Always allow this tool' }, { value: 'DENY_ONCE', label: 'Don’t allow' }] });
  await assert.rejects(run.mail.answer('a1', 'ALLOW_EVERYTHING'), { code: 'GOOGLE_QUESTION' });
  assert.deepEqual(await run.mail.answer('a1', 'ALLOW_ONCE'), { once: true }); assert.ok(run.account().asks.get_message, 'one email is not the account');
  await assert.rejects(run.mail.answer('a1', 'ALLOW_TOOL_ALWAYS'), { code: 'GOOGLE_QUESTION', message: /Choose Answer Google again/ });
  await run.mail.question('a1'); assert.deepEqual(await run.mail.answer('a1', 'DENY_ONCE'), { denied: true }); assert.ok(run.account().asks.get_message); assert.equal(run.box.allowed.size, 0);
  // A question that Google no longer knows comes back as a new one.
  await run.mail.question('a1'); run.box.forms.clear();
  assert.equal((await run.mail.answer('a1', 'ALLOW_TOOL_ALWAYS')).google.title, 'Allow this?'); assert.equal(run.box.allowed.size, 0);
  // Long conversations are read in a way of their own, so its question follows at once.
  const next = await run.mail.answer('a1', 'ALLOW_TOOL_ALWAYS'); assert.deepEqual([next.label, next.google.options.length], ['Always allow this tool', 4]); assert.deepEqual(Object.keys(run.account().asks), ['get_thread']);
  assert.equal((await run.mail.answer('a1', 'ALLOW_TOOL_ALWAYS')).google, null);
  assert.deepEqual([run.account().asks, run.account().reads], [undefined, { label: 'Always allow this tool', until: new Date(NOW + 90 * DAY).toISOString() }]);
  run.log.length = 0; assert.equal((await run.mail.message('a1', 'out')).text, 'Text of out'); assert.deepEqual(run.log, [], 'the new way reads it now');
  // Google forgets it after 90 days, and then the question is there again.
  run.box.allowed.clear(); await run.mail.message('a1', 'out'); assert.deepEqual([!!run.account().asks.get_message, run.account().reads], [true, undefined]);
  // The email it was about can be gone by then.
  run.box.messages.length = 0; assert.equal(await run.mail.question('a1'), null); assert.equal(run.account().asks, undefined);
});

test('a question about reading never reaches past the date, and a send is never answered with it', async () => {
  const run = school({ now: RULES_FROM });
  await assert.rejects(run.mail.message('a1', 'out'), { code: 'READ_CONFIRMATION', refused: true, message: /Choose Answer Google under Accounts & schedules/ });
  await assert.rejects(run.mail.message('a1', 'out2'), { code: 'READ_CONFIRMATION' });
  assert.deepEqual(run.log, [], 'the older way is not used any more'); assert.ok(run.account().asks.get_message);
  assert.equal((await run.mail.message('a1', 'in')).text, 'Text of in');
  const draft = await run.mail.createDraft('a1', 'raw', '', { to: 'hr@contoso.example', subject: 'Application', body: 'Dear team', files: [] });
  const sending = await run.mail.sendDraft('a1', draft.id).catch(error => error); assert.deepEqual([sending.code, sending.question], ['MAIL_CONFIRMATION', undefined]);
  assert.deepEqual(Object.keys(run.account().asks), ['get_message']); assert.equal(run.box.sent.length, 0);
});
