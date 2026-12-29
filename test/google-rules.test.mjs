// Google's rules for AI tools, end to end: InboxPilot with Gmail's REST API turned off, the 30-day limit on what was read
// from mail, disconnecting an account, and Delete my data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { access, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Automation, validateSettings } from '../src/automation.mjs';
import { automationApi } from '../src/automation-api.mjs';
import { revokeAll } from '../src/background.mjs';
import { backupBeforeUpdate, updateCopies } from '../src/db/backup.mjs';
import { openStore, openVault } from '../src/db/open.mjs';
import { SCOPES } from '../src/google.mjs';
import { GmailMcp } from '../src/mail/gmail-mcp.mjs';
import { RequestMeter } from '../src/mail/meter.mjs';
import { MailSwitch, RULES_FROM } from '../src/mail/switch.mjs';
import { hash } from '../src/mail.mjs';
import { expire, forgetAccount, keepDays, pruneLog, tidy, tidyCopies, limitDays } from '../src/retention.mjs';
import { erase, finishErase, oldBackups } from '../src/security/erase.mjs';
import { DataLock } from '../src/security/lock.mjs';
import { MemoryStore, initialState } from '../src/store.mjs';
import { McpMailbox } from '../eval/gmail-mcp.mjs';

const START = Date.parse('2027-02-08T06:00:00Z'), MINUTE = 60000, DAY = 86400000;
const LETTER = 'Dear Hiring Team,\n\nI am applying for the Backend Intern role at Contoso. I built Tracker, a Flask app that records daily tasks, and I use Python for the services behind it, from the first sketch to the version people use.\n\nWorking on Tracker taught me to keep an interface small, to write tests before I change a query, and to look at real requests before I decide what to make faster. I also documented every endpoint so that a classmate could build a second screen on top of it without asking me how it works.\n\nThe work your posting describes is close to what I enjoy most: clear services, careful data handling and code that others can read. I would bring the same habits to your team and learn from the people who run these systems every day. Before each release I read the changes once more, try the main paths by hand and note what is still open, so that nobody is surprised by a known weakness.\n\nMy resume is attached. Thank you for considering my profile.';
const POST = 'Contoso is hiring a Backend Intern. Python and Flask required. Send your resume to hr@contoso.example.';

// InboxPilot after 1 February 2027: every email goes through Google's Gmail MCP server, and REST fails the test.
function world({ mode = 'manual', messages, settings = {}, box: options = {}, accounts, boxes = {} } = {}) {
  const clock = { now: START }, state = initialState();
  state.profile = { name: 'Alex Example', email: 'alex@gmail.com', identity: '', persona: 'student', skills: 'Python, Flask, SQL', projects: 'Tracker: a Flask app for daily tasks.', interests: 'Backend Intern', confirmed: true, hub: { academics: { degree: 'B.Tech', branch: 'Computer Science', graduationYear: '2027', cgpa: '8.1', cgpaScale: '10' }, preferences: { minFit: 50 } } };
  state.settings = { ...state.settings, scanMode: 'all', enabled: true, model: 'local', resumeId: 'r1', applications: mode, signature: 'Best regards,\nAlex Example', ...settings };
  state.accounts = accounts || [{ id: 'p', email: 'alex@gmail.com', enabled: true, scopes: [SCOPES.read, SCOPES.compose], tokens: { refresh_token: 'personal' } }];
  state.oauth = { clientId: '123-abc.apps.googleusercontent.com', clientSecret: 's' };
  const bytes = Buffer.from('Alex Example\nPython, Flask, SQL\nTracker – a Flask app');
  state.attachments = [{ id: 'r1', name: 'resume.txt', mimeType: 'text/plain', data: bytes.toString('base64'), size: bytes.length, text: bytes.toString(), sha256: hash(bytes), approved: true, tags: '' }];
  const box = new McpMailbox({ now: () => clock.now, messages: messages || [{ id: 'm1', threadId: 't1', from: 'hr@contoso.example', subject: 'Backend Intern at Contoso', text: POST, at: START - 60 * MINUTE }], ...options });
  const store = new MemoryStore(state), google = { store, access: new Map(), accessToken: async id => `token-${id}`, revoke: async () => true, close() {}, forget() {} };
  const rest = new Proxy({}, { get: (_, name) => { throw new Error(`Gmail's REST API was asked for ${String(name)}`); } });
  const mail = new MailSwitch({ store, google, rest, mcp: new GmailMcp(google, { fetchImpl: (url, sent) => (boxes[new Headers(sent.headers).get('authorization').replace('Bearer token-', '')] || box).fetchImpl(url, sent), meter: new RequestMeter({ now: () => clock.now }), now: () => clock.now }), now: () => clock.now });
  const provider = { inspect: async () => ({ running: true, models: [] }), embeddingModel: async () => null, generate: async request => ({ model: 'local', text: JSON.stringify(request.schema.properties.category
    ? { category: 'job', importance: 'high', summary: 'A job.', company: 'Contoso', role: 'Backend Intern', recruiterEmail: 'hr@contoso.example', skills: ['Python', 'Flask'], resumeSuggestions: [] } : { subject: 'Application for Backend Intern - Alex Example', body: LETTER }) }) };
  const notices = [], engine = new Automation({ store, google, mail, provider, now: () => clock.now, notify: async (title, body, extra) => { notices.push({ title, body, ...extra }); } });
  return { engine, store, box, mail, clock, notices, draft: () => store.read().drafts[0], api: (path, input = {}) => automationApi(path, input, engine), pass: minutes => { clock.now += minutes * MINUTE; } };
}
const approve = async run => { const { hash: seen } = await run.api('/api/drafts/preview', { id: run.draft().id }); return run.api('/api/drafts/send', { id: run.draft().id, hash: seen }); };

test('with REST turned off: a job is read, its letter is a Gmail draft, Google asks you, and your yes sends it', async () => {
  const run = world();
  await run.engine.scan('p');
  const draft = run.draft(); assert.ok(draft.gmail?.id, draft.gmailError); assert.equal(run.box.drafts.size, 1);
  const kept = run.box.drafts.get(draft.gmail.id); assert.deepEqual([kept.threadId, kept.to, kept.attachments.length], ['t1', ['hr@contoso.example'], 1]); assert.equal(kept.body, draft.body.replace(/\r/g, ''));
  const answer = await approve(run);
  assert.deepEqual([answer.sent, answer.google.options.length, run.box.sent.length], [false, 4, 0]);
  const shown = run.engine.publicState().drafts[0];
  assert.deepEqual([shown.status, shown.held, shown.google.message], ['review', ['Google asks for your OK before this email goes out.'], 'InboxPilot wants to **send an email** to hr@contoso.example']);
  assert.equal(shown.google.state, undefined, 'what only Google reads stays out of the page');
  assert.equal((await run.api('/api/drafts/google', { id: draft.id, choice: 'ALLOW_ONCE' })).sent, true);
  assert.equal(run.box.sent.length, 1); assert.deepEqual([run.draft().status, run.draft().google], ['sent', null]);
  await assert.rejects(run.api('/api/drafts/google', { id: draft.id, choice: 'ALLOW_ONCE' }), { code: 'GOOGLE_QUESTION' });
  assert.equal(run.box.sent.length, 1);
});

test('a no to Google ends it, nothing answers for you, and a changed letter needs a new question', async () => {
  const run = world(); await run.engine.scan('p'); await approve(run);
  await assert.rejects(run.api('/api/drafts/google', { id: run.draft().id, choice: 'ALLOW_EVERYTHING' }), { code: 'GOOGLE_QUESTION' });
  assert.equal((await run.api('/api/drafts/google', { id: run.draft().id, choice: 'DENY_ONCE' })).denied, true);
  assert.deepEqual([run.draft().status, run.draft().google, run.box.sent.length], ['review', null, 0]);
  assert.match(run.draft().held[0], /You told Google not to allow it/);
  await approve(run); run.box.edit(run.draft().gmail.id, { body: 'Changed in Gmail' });
  await assert.rejects(run.api('/api/drafts/google', { id: run.draft().id, choice: 'ALLOW_ONCE' }), { code: 'DRAFT_CHANGED' });
  assert.deepEqual([run.draft().google, run.draft().body, run.box.sent.length], [null, 'Changed in Gmail', 0]);
  assert.equal(run.box.drafts.get(run.draft().gmail.id).attachments.length, 1, 'your approved resume is attached again');
  await approve(run); run.pass(8 * 1440);
  await assert.rejects(run.api('/api/drafts/google', { id: run.draft().id, choice: 'ALLOW_ONCE' }), { code: 'GOOGLE_QUESTION', message: /more than a week old/ });
  assert.equal(run.box.sent.length, 0);
});

test('Automatic: Google\'s question holds the application for you, and after “Always allow” it goes out by itself', async () => {
  const run = world({ mode: 'automatic' }); await run.engine.scan('p');
  assert.equal(run.draft().status, 'outbox', run.draft().held?.join('\n'));
  run.pass(10); await run.engine.outbox.deliver();
  assert.deepEqual([run.draft().status, run.box.sent.length], ['review', 0]); assert.ok(run.draft().google);
  assert.equal(run.notices.filter(notice => notice.title === 'Google asks for your OK').length, 1);
  for (let n = 0; n < 3; n++) { run.pass(5); await run.engine.outbox.deliver(); }
  assert.equal(run.box.named('send_message').length, 1, 'it is not asked again and again');
  await run.api('/api/drafts/google', { id: run.draft().id, choice: 'ALLOW_TOOL_ALWAYS' });
  assert.equal(run.box.sent.length, 1);
  const { googleAllows } = run.store.read().accounts[0]; assert.equal(googleAllows.label, 'Always allow this tool'); assert.equal(+new Date(googleAllows.until) - run.clock.now, 90 * DAY);
  assert.equal(run.store.read().sending.auto, null, 'a question is not a problem that pauses sending');
});

test('an attached list that cannot be opened is shown to you, with what to do', async () => {
  const run = world({ settings: { scanMode: 'important' }, accounts: [{ id: 'u', email: 'alex.23abc10042@uni.example.ac.in', enabled: true, scopes: [SCOPES.read], tokens: { refresh_token: 'u' } }], messages: [{ id: 'm2', threadId: 't2', from: 'placement@uni.example.ac.in', subject: 'Selected students list for Fabrikam', text: 'Please find the list attached.', at: START - 60 * MINUTE, attachments: [{ filename: 'list.xlsx', mimeType: 'application/vnd.ms-excel' }] }] });
  await run.engine.scan('u');
  const [alert] = run.store.read().alerts; assert.ok(alert, 'the email is on the brief');
  assert.ok(alert.attachmentNotes.some(note => /do not let InboxPilot open the attached file \(list\.xlsx\)\. Open it in Gmail\./.test(note)), alert.attachmentNotes.join('\n'));
});

test('live checks and draft checks slow down so that the day\'s requests last, and stop before the part kept for you', async () => {
  const run = world({ messages: [] }); await run.engine.scan('p');
  const searches = () => run.box.named('search_threads').length, before = searches();
  run.pass(2); await run.engine.tick(); assert.equal(searches(), before, 'two minutes are too soon');
  run.pass(6); await run.engine.tick(); assert.equal(searches(), before + 1);
  const app = RequestMeter.app('123-abc'); run.mail.mcp.meter.add(app, 4300);
  run.pass(60); await run.engine.tick(); assert.equal(searches(), before + 1, 'nothing is asked once only your part is left');
  assert.match(run.engine.publicState().limits.p, /today’s are used up\. InboxPilot goes on by itself at \d\d:\d\d\./);
  await run.engine.scan('p'); assert.ok(searches() > before + 1, 'Scan now still works');
});

test('an account whose Google app is not set up says so, and Check again clears it', async () => {
  const run = world({ box: { refuse: say => say({ error: { code: 401, message: 'invalid_token' } }, 401) } });
  await assert.rejects(run.engine.scan('p'), { code: 'MCP_FORBIDDEN' });
  await run.engine.tick();
  const [account] = run.store.read().accounts; assert.match(account.lastError, /Use this client for an AI-powered agent/); assert.equal(account.mcp.code, 'MCP_FORBIDDEN');
  assert.equal((await run.api('/api/accounts/check', { id: 'p' })).ready, false);
  run.box.refuse = null;
  assert.equal((await run.api('/api/accounts/check', { id: 'p' })).ready, true);
  assert.deepEqual([run.store.read().accounts[0].lastError, run.store.read().accounts[0].retryAfter], ['', 0]);
});

test('an account whose emails need your OK waits for it: the rest of its mail and your other accounts are read', async () => {
  const post = (id, from, subject, text) => ({ id, threadId: `t-${id}`, from, subject, text, at: START - 60 * MINUTE });
  const uni = new McpMailbox({ now: () => START + 90 * MINUTE, inside: 'uni.example.ac.in', messages: [post('u-in', 'placement@uni.example.ac.in', 'Notice about the drive', 'The drive of Fabrikam starts on Monday.'), post('u-out', 'jobs@litware.example', 'Data Intern at Litware', 'Litware is hiring a Data Intern. Send your resume to jobs@litware.example.')] });
  const uniAccount = { id: 'u', email: 'alex.23abc10042@uni.example.ac.in', enabled: true, scopes: [SCOPES.read], tokens: { refresh_token: 'u' }, mcp: { ready: true, code: '', at: new Date(START).toISOString() } };
  const run = world({ boxes: { u: uni }, accounts: [uniAccount, { id: 'p', email: 'alex@gmail.com', enabled: true, scopes: [SCOPES.read, SCOPES.compose], tokens: { refresh_token: 'personal' } }] });
  const account = () => run.store.read().accounts.find(item => item.id === 'u'), from = () => run.store.read().alerts.map(alert => alert.messageId).sort();
  const result = await run.engine.scan('all');
  assert.deepEqual(from(), ['m1', 'u-in']); assert.deepEqual(result.failed.map(item => item.accountId), ['u']); assert.match(result.failed[0].message, /Choose Answer Google/);
  assert.equal(run.store.read().processed['u:u-out'], undefined, 'the email that waits is not counted as read');
  assert.ok(account().asks === undefined && account().mcp.asks.get_message); assert.equal(account().retryAfter, START + 60 * MINUTE); assert.equal(account().lastScan, undefined);
  // It is not asked again and again, and you hear of it once.
  const count = uni.calls.length; run.pass(5); await run.engine.tick(); assert.equal(uni.calls.length, count);
  await run.engine.tidy({ now: true }); await run.engine.tidy({ now: true });
  assert.deepEqual(run.notices.filter(notice => /Google has a question/.test(notice.title)).map(notice => [notice.body, notice.place]), [['Google shows InboxPilot some emails in one of your accounts only after your OK. Choose Answer Google under Accounts & schedules.', 'accounts']]);
  const { google } = await run.api('/api/accounts/question', { id: 'u' }); assert.equal(google.state, undefined, 'what only Google reads stays out of the page');
  assert.equal((await run.api('/api/accounts/answer', { id: 'u', choice: 'ALLOW_TOOL_ALWAYS' })).google.title, 'Allow this?'); assert.match(account().lastError, /Answer Google/);
  await run.api('/api/accounts/answer', { id: 'u', choice: 'ALLOW_TOOL_ALWAYS' });
  assert.deepEqual([account().lastError, account().retryAfter, account().mcp.asks], ['', 0, undefined]);
  assert.equal(run.store.read().audit.filter(entry => /You chose “Always allow this tool” in Google’s question about reading/.test(entry.message)).length, 2);
  run.pass(5); await run.engine.tick(); assert.deepEqual(from(), ['m1', 'u-in', 'u-out'], 'the email that waited is read now');
  await assert.rejects(run.api('/api/accounts/question', { id: 'gone' }), { code: 'ACCOUNT_MISSING' });
});

test('in a university inbox, sorting leaves out no email that only waits for your OK', async () => {
  const post = (id, from, subject, text) => ({ id, threadId: `t-${id}`, from, subject, text, at: START - 60 * MINUTE });
  const run = world({ settings: { scanMode: 'important' }, box: { inside: 'uni.example.ac.in' }, accounts: [{ id: 'u', email: 'alex.23abc10042@uni.example.ac.in', enabled: true, scopes: [SCOPES.read], tokens: { refresh_token: 'u' } }], messages: [post('u-out', 'news@litware.example', 'Campus update', 'Openings at Litware.')] });
  run.engine.provider.generate = async () => ({ model: 'local', text: '{"important":[]}' });   // the model finds it not important, and only its whole text could show otherwise
  await assert.rejects(run.engine.scan('u'), { code: 'READ_CONFIRMATION' });
  assert.deepEqual([run.store.read().processed['u:u-out'], run.store.read().filtered.length], [undefined, 0]);
});

// ---------- 30 days ----------
const at = days => new Date(START - days * DAY).toISOString();
function kept() {
  const state = initialState();
  state.accounts = [{ id: 'p', email: 'alex@gmail.com', tokens: { refresh_token: 'personal' } }, { id: 'u', email: 'alex@uni.example.ac.in', tokens: { refresh_token: 'university' } }];
  state.attachments = [{ id: 'r1', name: 'cv.pdf' }]; state.knowledge = [{ id: 'k1', text: 'Tracker' }]; state.profile.name = 'Alex Example';
  state.alerts = [{ id: 'a-old', accountId: 'p', createdAt: at(31) }, { id: 'a-new', accountId: 'p', createdAt: at(2), receivedAt: at(40) }, { id: 'a-uni', accountId: 'u', messageId: 'mu', createdAt: at(3), copies: [{ accountId: 'p', messageId: 'mp' }] }, { id: 'a-both', accountId: 'p', messageId: 'x1', createdAt: at(3), copies: [{ accountId: 'u', messageId: 'x2' }] }];
  state.filtered = [{ id: 'f1', accountId: 'p', at: at(35) }, { id: 'f2', accountId: 'u', at: at(1) }];
  state.drafts = [{ id: 'd-sent', accountId: 'p', status: 'sent', sentAt: at(32), createdAt: at(33) }, { id: 'd-old', accountId: 'p', status: 'review', createdAt: at(31) }, { id: 'd-going', accountId: 'p', status: 'outbox', createdAt: at(31) }, { id: 'd-new', accountId: 'p', inboxId: 'u', status: 'review', createdAt: at(1) }];
  state.processed = { 'p:1': at(31), 'p:2': { skipped: true, at: at(4) }, 'p:3': true, 'u:4': at(5) };
  state.declined = { old: at(31), fresh: at(3) };
  state.conversations = [{ id: 'c1', account: 'all', updatedAt: at(1), messages: [{ text: 'old', at: at(31) }, { text: 'new', at: at(1) }] }, { id: 'c2', account: 'p', updatedAt: at(31), messages: [{ text: 'old', at: at(31) }] }, { id: 'c3', account: 'u', updatedAt: at(1), messages: [{ text: 'u', at: at(1) }] }];
  state.commands = [{ id: 'q1', account: 'p', updatedAt: at(31) }, { id: 'q2', account: 'u', updatedAt: at(1) }]; state.routines = [{ id: 'w1', account: 'p' }, { id: 'w2', account: 'u' }];
  state.requests = [{ id: 'rq', alertId: 'a-old', at: at(2), status: 'waiting' }]; state.suggestions = [{ id: 's1', alertId: 'a-old' }, { id: 's2', alertId: 'a-new' }];
  state.style = { examples: [{ id: 'l1' }], signature: 'Learned', learnedAt: at(31), excluded: ['l9'], accountEmail: 'alex@gmail.com' }; state.settings.signature = 'Learned';
  state.audit = [{ id: '1', type: 'scan', message: 'Read 3', at: at(31), accounts: ['p'] }, { id: '2', type: 'settings', message: 'Saved', at: at(90) }, { id: '3', type: 'sent', message: 'Sent to hr@contoso.example', at: at(1), accounts: ['p'] }, { id: '4', type: 'scan', message: 'Read 1', at: at(1), accounts: ['u'] }, { id: '5', type: 'account', message: 'alex@gmail.com was connected', at: at(60) }];
  return state;
}
const ids = list => list.map(item => item.id);

test('what was read from mail goes after 30 days; what you gave InboxPilot stays', () => {
  const state = kept(), gone = expire(state, START);
  assert.deepEqual(gone, { emails: 2, applications: 2 });
  assert.deepEqual([ids(state.alerts), ids(state.filtered), ids(state.drafts)], [['a-new', 'a-uni', 'a-both'], ['f2'], ['d-going', 'd-new']]);
  assert.deepEqual([Object.keys(state.processed), Object.keys(state.declined), ids(state.commands), ids(state.requests), ids(state.suggestions)], [['p:2', 'u:4'], ['fresh'], ['q2'], [], ['s2']]);
  assert.deepEqual(state.conversations.map(item => [item.id, item.messages.length]), [['c1', 1], ['c3', 1]]);
  assert.deepEqual([state.style, state.settings.signature], [{ examples: [], signature: '', learnedAt: '', excluded: ['l9'] }, '']);
  assert.deepEqual(ids(state.audit), ['2', '3', '4', '5']);
  assert.deepEqual([state.attachments.length, state.knowledge.length, state.routines.length, state.profile.name, state.accounts.length], [1, 1, 2, 'Alex Example', 2]);
});

test('you can choose fewer days than 30, never more; nothing older is read from Gmail either', async () => {
  const settings = initialState().settings; assert.equal(keepDays(settings), 30);
  assert.equal(keepDays({ keepDays: 400 }), 30); assert.equal(validateSettings({ keepDays: 7 }, settings).keepDays, 7);
  for (const days of [6, 31, 10.5, '9']) assert.throws(() => validateSettings({ keepDays: days }, settings), /7 to 30 days/);
  const state = kept(); state.settings.keepDays = 7; state.settings.signature = 'My own'; expire(state, START); assert.deepEqual([ids(state.alerts).length, state.settings.signature], [3, 'My own']);
  const run = world({ settings: { keepDays: 7, lookbackDays: 30 }, messages: [] }); await run.engine.scan('p');
  assert.match(run.box.named('search_threads')[0].arguments.query, /after:2027\/01\/31/);
  await run.store.update(data => { data.accounts[0].lastScan = at(25); data.settings.lookbackDays = 80; }); await run.engine.initialize(); assert.equal(run.store.read().settings.lookbackDays, 30);
  await run.engine.scan('p'); assert.match(run.box.named('search_threads').at(-1).arguments.query, /after:2027\/01\/31/);
});

test('the clean-up runs by itself, says what went in numbers, and learns your writing style again in time', async () => {
  const run = world({ messages: [{ id: 's1', threadId: 'ts', from: 'alex@gmail.com', to: ['hr@fabrikam.example'], labels: ['SENT'], subject: 'Application for Data Intern', text: `${LETTER.replaceAll('Contoso', 'Fabrikam')}\n\nBest regards,\nAlex Example`, at: START - 5 * DAY }] });
  await run.store.update(state => { state.alerts = [{ id: 'a', accountId: 'p', subject: 'Secret subject', createdAt: at(31) }]; state.style = { examples: [{ id: 'old' }], signature: '', learnedAt: at(28), excluded: [], accountEmail: 'alex@gmail.com' }; });
  await run.engine.tidy();
  const state = run.store.read(); assert.deepEqual([state.alerts.length, ids(state.style.examples)], [0, ['s1']]);
  assert.match(state.audit.at(-1).message, /^InboxPilot removed its copy of 1 email older than 30 days\. Your mail is still in Gmail\.$/);
  assert.doesNotMatch(JSON.stringify(state.audit), /Secret/);
  const count = state.audit.length; await run.engine.tidy(); assert.equal(run.store.read().audit.length, count, 'at most once an hour');
});

test('before 1 February 2027 an update removes nothing, and you hear of the limit before it begins', async () => {
  const early = RULES_FROM - 30 * DAY, state = kept(), before = structuredClone(state); state.settings.keepDays = 30; before.settings.keepDays = 30;
  assert.deepEqual([expire(state, early), state], [{ emails: 0, applications: 0 }, before]);
  assert.deepEqual([limitDays(state.settings, RULES_FROM - 1), limitDays(state.settings, RULES_FROM), limitDays({ keepDays: 14 }, early)], [Infinity, 30, 14]);
  const run = world({ messages: [] }), told = []; run.engine.notify = async title => told.push(title);
  await run.store.update(data => { data.alerts = [{ id: 'old', accountId: 'p', createdAt: new Date(early - 60 * DAY).toISOString() }, { id: 'timeless', accountId: 'p' }]; data.style = { examples: [{ id: 'l1' }], signature: '', learnedAt: new Date(early - 80 * DAY).toISOString(), excluded: [], accountEmail: 'alex@gmail.com' }; });
  run.clock.now = early; await run.engine.tidy({ now: true });
  assert.deepEqual([ids(run.store.read().alerts), ids(run.store.read().style.examples), told], [['old', 'timeless'], ['l1'], []]);
  run.clock.now = RULES_FROM - 13 * DAY; await run.engine.tidy({ now: true }); await run.engine.tidy({ now: true });
  assert.deepEqual([ids(run.store.read().alerts), told], [['old', 'timeless'], ['Older entries go on 1 February']], 'said once');
  run.clock.now = RULES_FROM + 1; await run.engine.tidy({ now: true }); assert.deepEqual(run.store.read().alerts, []);
});

// ---------- Disconnecting ----------
test('disconnecting an account removes everything made from its mail, and nothing of the other account', () => {
  const state = kept(); forgetAccount(state, state.accounts[0]);
  assert.deepEqual(state.alerts.map(alert => [alert.id, alert.accountId, alert.messageId, alert.copies.length]), [['a-uni', 'u', 'mu', 0], ['a-both', 'u', 'x2', 0]]);
  assert.deepEqual([ids(state.accounts), ids(state.filtered), ids(state.drafts), Object.keys(state.processed), ids(state.conversations), ids(state.commands), ids(state.routines)], [['u'], ['f2'], [], ['u:4'], ['c3'], ['q2'], ['w2']]);
  assert.deepEqual([state.style.examples, state.style.excluded, state.settings.signature, state.declined], [[], [], '', {}]);
  assert.deepEqual(ids(state.audit), ['2', '4']);
  assert.doesNotMatch(JSON.stringify(state), /alex@gmail\.com|contoso/);
});

// Windows keeps an open database, so what is open is closed before the folder goes.
const open = new Map();
async function folder(t) { const directory = await mkdtemp(join(tmpdir(), 'inboxpilot-rules-')); open.set(t.name, []); t.after(async () => { for (const close of open.get(t.name)) await close(); await rm(directory, { recursive: true, force: true }); }); return directory; }
const closing = (t, close) => open.get(t.name).push(close);
const plain = { protector: async value => Buffer.from(value) };

test('the audit log follows the limit and still shows a change made by something else', async t => {
  const directory = await folder(t), vault = await openVault(directory, plain), store = await openStore({ directory, vault, protector: plain.protector });
  closing(t, () => store.close());
  await store.update(state => { state.accounts = kept().accounts; state.audit = kept().audit; });
  assert.equal(store.auditLog.verify().count, 5);
  assert.equal(pruneLog(store, START), 1); assert.deepEqual(store.auditLog.verify(), { ok: true, count: 4 });
  const [account] = store.read().accounts;
  await automationApi('/api/accounts/remove', { id: account.id }, { store, google: { revoke: async () => true }, running: false });
  assert.deepEqual(store.auditLog.recent().map(entry => entry.type), ['account', 'scan', 'settings']); assert.equal(store.auditLog.verify().ok, true);
  assert.doesNotMatch(JSON.stringify([store.auditLog.recent(), store.read()]), /alex@gmail\.com/);
  store.db.exec("UPDATE audit_log SET at = '2020-01-01T00:00:00.000Z' WHERE seq = 2");
  assert.equal(store.auditLog.verify().brokenAt, 2);
  await tidy(store, START); await store.record('settings', 'Later'); assert.deepEqual([store.auditLog.verify().ok, store.auditLog.verify().brokenAt], [false, 2], 'a clean-up never hides it');
});

test('the copies made before an update follow the same limits, and stay copies you can go back to', async t => {
  const directory = await folder(t), vault = await openVault(directory, plain), store = await openStore({ directory, vault, protector: plain.protector }), now = START;
  await store.update(state => { Object.assign(state, kept()); state.alerts = [{ id: 'old', accountId: 'p', createdAt: new Date(now - 29.5 * DAY).toISOString() }, { id: 'mine', accountId: 'p', createdAt: new Date(now - DAY).toISOString() }, { id: 'uni', accountId: 'u', createdAt: new Date(now - DAY).toISOString() }]; });
  const { settings, accounts: [personal] } = store.read(); store.close();
  assert.equal((await backupBeforeUpdate({ directory, version: '0.10.0', now: () => now })).error, undefined);
  const [name] = await updateCopies(directory), look = async () => { const copy = await openStore({ directory: join(directory, 'backup', name), vault, protector: plain.protector }), state = copy.read(); copy.close(); return state; };
  await tidyCopies({ directory, vault, settings, now, protector: plain.protector });
  let state = await look(); assert.deepEqual([ids(state.alerts), ids(state.accounts), state.profile.name, state.attachments.length], [['mine', 'uni'], ['p', 'u'], 'Alex Example', 1], 'with a day to spare');
  await tidyCopies({ directory, vault, settings, account: personal, now, protector: plain.protector });
  state = await look(); assert.deepEqual([ids(state.alerts), ids(state.accounts), state.profile.name], [['uni'], ['u'], 'Alex Example']);
  await writeFile(join(directory, 'backup', name, 'inboxpilot.db'), 'broken'); await tidyCopies({ directory, vault, settings, now, protector: plain.protector }); assert.equal((await updateCopies(directory)).length, 1);
  await tidyCopies({ directory, vault, settings, account: personal, now, protector: plain.protector }); assert.deepEqual(await updateCopies(directory), [], 'a copy that cannot be cleaned does not outlive the account');
});

test('Delete my data cancels every access, destroys the key and leaves an empty InboxPilot', async t => {
  const directory = await folder(t), legacy = join(directory, 'older'), folders = { directory, legacy }, there = name => access(join(directory, name)).then(() => true, () => false);
  await mkdir(join(directory, 'backup', 'before-0.4-20260920-101500'), { recursive: true }); await mkdir(join(directory, 'backup', 'my own copy'), { recursive: true }); await mkdir(join(directory, 'backup', 'update-0.9.1-to-0.10.0-20270101-101500')); await mkdir(legacy);
  for (const name of ['state.enc', 'key.dpapi']) await writeFile(join(legacy, name), 'old'); await writeFile(join(directory, 'health.json'), '{}'); await writeFile(join(directory, 'service.json'), '{}');
  const revoked = [], google = { revoke: async token => { revoked.push(token); return token !== 'university'; } };
  const lock = new DataLock({ vault: await openVault(directory, plain), open: async () => { const store = await openStore({ directory, vault: lock.vault, protector: plain.protector }); return { store, close: async () => store.close() }; } });
  await lock.start(); closing(t, () => lock.close());
  await lock.store.update(state => { Object.assign(state, kept()); });
  lock.store.jobs.add({ kind: 'google.revoke', maxAttempts: 3, payload: { email: 'old@gmail.com', refreshToken: 'waiting' } });
  const master = Buffer.from(lock.vault.master), work = { before: async ({ store }) => ({ byHand: await revokeAll(store, google) }), destroy: async () => { await erase(folders); return openVault(directory, plain); } };
  const result = await lock.erase(work);
  assert.deepEqual([result.erased, result.locked, result.byHand, revoked.sort()], [true, false, ['alex@uni.example.ac.in'], ['personal', 'university', 'waiting']]);
  const state = lock.store.read(); assert.deepEqual([state.accounts, state.alerts, state.attachments, state.profile.name, state.audit], [[], [], [], '', []]);
  assert.notDeepEqual(lock.vault.master, master);
  assert.deepEqual([await there('health.json'), await there('service.json'), await readdir(join(directory, 'backup')), await readdir(legacy), await there('deleting.txt')], [false, true, ['my own copy'], [], false], 'files InboxPilot did not make stay');
  await assert.rejects(new DataLock({ vault: lock.vault, open: async () => null }).erase(work), { code: 'VAULT_LOCKED' });
  // Cut off in the middle: the next start finishes it.
  await writeFile(join(directory, 'deleting.txt'), ''); await writeFile(join(legacy, 'state.enc'), 'old'); await finishErase({ directory: legacy, legacy }); assert.equal((await readdir(legacy)).length, 1);
});

test('with a passphrase, Delete my data asks for it first', async t => {
  const directory = await folder(t), quick = { ...plain, kdf: { N: 1024, r: 8, p: 1 } }, lock = new DataLock({ vault: await openVault(directory, quick), open: async () => { const store = await openStore({ directory, vault: lock.vault }); return { store, close: async () => store.close() }; } });
  await lock.start(); closing(t, () => lock.close()); await lock.setPassphrase({ passphrase: 'four quiet words' });
  let began = false; const work = { before: async () => { began = true; return {}; }, destroy: async () => { await erase({ directory }); return openVault(directory, quick); } };
  await assert.rejects(lock.erase({ ...work, passphrase: 'wrong words here' }), { code: 'PASSPHRASE_WRONG' }); assert.equal(began, false);
  await new Promise(resolve => setTimeout(resolve, 600));
  assert.equal((await lock.erase({ ...work, passphrase: 'four quiet words' })).passphrase, false);
});

test('copies from before 0.4 go after the limit', async t => {
  const directory = await folder(t); for (const name of ['before-0.4-20261230-100000', 'before-0.4-20270201-100000', 'holiday']) await mkdir(join(directory, 'backup', name), { recursive: true });
  assert.equal(await oldBackups(directory, { now: START }), 1); assert.deepEqual((await readdir(join(directory, 'backup'))).sort(), ['before-0.4-20270201-100000', 'holiday']);
});
