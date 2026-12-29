// The agent that applies: the eleven checks, routing, quiet hours, the outbox and what stops it (plan sections 6 and 7.3).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Automation, listAnalysis, recruiterAddresses, upgradeNames, upgradeReading, upgradeSettings, validateSettings, upgradeCards } from '../src/automation.mjs';
import { automationApi } from '../src/automation-api.mjs';
import { AppError } from '../src/errors.mjs';
import { quietUntil } from '../src/agent/hours.mjs';
import { GATES, SEND_GAP, companyOwns, writesCompany, decide, emailChecks, markLinks, modeFor, ruleHash, sourceOf } from '../src/agent/policy.mjs';
import { askedSubject, canDraft, canSend, conversation, sendingAccount, yoursToAnswer } from '../src/agent/routing.mjs';
import { identityMatches } from '../src/documents.mjs';
import { bounceOf } from '../src/pipeline/bounce.mjs';
import { ownResume, sortNotes, tidyMatches } from '../src/pipeline/evidence.mjs';
import { answeredBy, inOrder, priorityOf } from '../src/pipeline/priority.mjs';
import { scoped } from '../src/agent/scope.mjs';
import { SCOPES } from '../src/google.mjs';
import { approvalHash, hash, writtenAddress } from '../src/mail.mjs';
import { companyFromAddress, companyName, roleFromText, roleName } from '../src/pipeline/names.mjs';
import { MemoryStore, initialState } from '../src/store.mjs';
import { SyntheticDrafts, withDrafts } from '../eval/drafts.mjs';

const START = Date.parse('2026-12-07T06:00:00Z');   // 11:30 in Asia/Calcutta
const MINUTE = 60000;
const LETTER = 'Dear Hiring Team,\n\nI am applying for the Backend Intern role at Contoso. I built Tracker, a Flask app that records daily tasks, and I use Python for the services behind it, from the first sketch to the version people use.\n\nWorking on Tracker taught me to keep an interface small, to write tests before I change a query, and to look at real requests before I decide what to make faster. I also documented every endpoint so that a classmate could build a second screen on top of it without asking me how it works.\n\nThe work your posting describes is close to what I enjoy most: clear services, careful data handling and code that others can read. I would bring the same habits to your team and learn from the people who run these systems every day. Before each release I read the changes once more, try the main paths by hand and note what is still open, so that nobody is surprised by a known weakness.\n\nMy resume is attached. Thank you for considering my profile.';
const POST = 'Contoso is hiring a Backend Intern. Python and Flask required. Send your resume to hr@contoso.example.';

// An engine on a synthetic mailbox with a clock you move. Two accounts: personal (p) and university (u, read only).
function agent({ mode = 'automatic', settings = {}, text = POST, from = 'hr@contoso.example', subject = 'Backend Intern at Contoso', account = 'p', company = 'Contoso', role = 'Backend Intern', letter = LETTER, recruiterEmail = 'hr@contoso.example', skills = ['Python', 'Flask'], emails, scopes, hub = {} } = {}) {
  const clock = { now: START };
  const state = initialState();
  state.profile = { name: 'Alex Example', email: 'alex@gmail.com', identity: '', persona: 'student', skills: 'Python, Flask, SQL', projects: 'Tracker: a Flask app for daily tasks.', interests: 'Backend Intern', confirmed: true, hub: { academics: { degree: 'B.Tech', branch: 'Computer Science', graduationYear: '2027', cgpa: '8.1', cgpaScale: '10' }, preferences: { minFit: 50 }, ...hub } };
  state.settings = { ...state.settings, scanMode: 'all', enabled: true, model: 'local', resumeId: 'r1', notifications: true, applications: mode, signature: 'Best regards,\nAlex Example', ...settings };
  state.accounts = [{ id: 'p', email: 'alex@gmail.com', enabled: true, scopes: scopes || [SCOPES.read, SCOPES.compose], tokens: { refresh_token: 'personal' } }, { id: 'u', email: 'alex.23bcs10042@uni.ac.in', enabled: true, scopes: [SCOPES.read], tokens: { refresh_token: 'university' } }];
  const bytes = Buffer.from('Alex Example\nPython, Flask, SQL\nTracker – a Flask app');
  state.attachments = [{ id: 'r1', name: 'resume.txt', mimeType: 'text/plain', data: bytes.toString('base64'), size: bytes.length, text: bytes.toString(), sha256: hash(bytes), approved: true, tags: '' }];
  const inbox = emails || [{ id: 'm1', account, text, from, subject, company, role, recruiterEmail, skills }];
  const byId = id => inbox.find(item => item.id === id);
  const mail = withDrafts({
    listMessages: async accountId => ({ messages: inbox.filter(item => item.account === accountId).map(({ id }) => ({ id })) }),
    messageSummary: async (_account, id) => ({ id, from: byId(id).from, subject: byId(id).subject, snippet: byId(id).text.slice(0, 200), labels: ['INBOX'] }),
    message: async (_account, id) => { const item = byId(id); return { id, threadId: `t-${id}`, subject: item.subject, from: item.from, replyTo: item.replyTo || item.from, messageId: `<${id}@mail.example>`, text: item.text, receivedAt: new Date(START - 3600000).toISOString(), attachments: [], calendars: [] }; },
  }, new SyntheticDrafts({ now: () => clock.now }));
  const provider = { inspect: async () => ({ running: true, models: [] }), embeddingModel: async () => null, generate: async request => {
    if (request.schema.properties.category) { const asked = JSON.stringify(request.messages), item = inbox.find(entry => asked.includes(entry.subject)) || inbox[0]; return { model: 'local', text: JSON.stringify({ category: 'job', importance: 'high', summary: 'A job.', company: item.company ?? company, role: item.role ?? role, recruiterEmail: item.recruiterEmail ?? '', skills: item.skills || skills, resumeSuggestions: [] }) }; }
    return { model: 'local', text: JSON.stringify({ subject: 'Application for Backend Intern - Alex Example', body: typeof letter === 'function' ? letter(request) : letter }) };
  } };
  const notices = [], revoked = [], store = new MemoryStore(state), warnings = [];
  const google = { revoke: async token => { revoked.push(token); return true; }, forget() {}, close() {} };
  const engine = new Automation({ store, google, mail, provider, now: () => clock.now, notify: async (title, body, extra) => { notices.push({ title, body, ...extra }); }, security: accepted => warnings.find(item => !accepted.includes(item.code)) || null });
  const draft = () => store.read().drafts[0];
  return { engine, store, mail, box: mail.box, notices, revoked, warnings, clock, draft, api: (path, input = {}) => automationApi(path, input, engine), pass: minutes => { clock.now += minutes * MINUTE; } };
}
const why = draft => draft.held.join('\n');

// ---------- The outbox ----------
test('Automatic: an application becomes a Gmail draft, waits, says so, and goes out once', async () => {
  const run = agent();
  await run.engine.scan('p');
  const waiting = run.draft();
  assert.equal(waiting.status, 'outbox', why(waiting));
  assert.deepEqual(waiting.gates.map(gate => gate.id), Object.keys(GATES), 'all eleven checks are recorded, in order');
  assert.ok(waiting.gates.every(gate => gate.ok));
  assert.equal(+new Date(waiting.sendAt), START + 10 * MINUTE);
  assert.equal(run.box.drafts.size, 1, 'it is a real draft in Gmail');
  const notice = run.notices.find(item => /^Sending your application to Contoso in 10 minutes$/.test(item.title));
  assert.ok(notice, JSON.stringify(run.notices)); assert.deepEqual([notice.draftId, notice.cancel], [waiting.id, true]);

  run.pass(9); await run.engine.outbox.deliver();
  assert.equal(run.box.sent.length, 0, 'nothing goes out before the time to cancel is over');
  run.pass(1); await run.engine.outbox.deliver(); await run.engine.outbox.deliver();
  assert.equal(run.box.sent.length, 1);
  const [sent] = run.box.sent, done = run.draft();
  assert.deepEqual([sent.accountId, sent.to, sent.cc, sent.files], ['p', 'hr@contoso.example', '', ['resume.txt']]);
  assert.equal(sent.threadId, 't-m1', 'an answer to an email in the personal inbox stays in its conversation');
  assert.deepEqual([done.status, done.approval.mode, done.sentId, done.sentMessageId], ['sent', 'rule', 'sent-1', '<sent-1@mail.synthetic.test>']);
  assert.equal(run.box.drafts.size, 0);
  await run.engine.scan('p'); run.pass(30); await run.engine.outbox.deliver();
  assert.equal(run.box.sent.length, 1, 'the same email is never applied to twice');
});

test('Manual: every application waits for you and goes out only with your approval of what stands in Gmail', async () => {
  const run = agent({ mode: 'manual' });
  await run.engine.scan('p'); run.pass(60); await run.engine.outbox.deliver();
  assert.deepEqual([run.draft().status, run.box.sent.length, run.box.drafts.size], ['review', 0, 1]);
  const seen = await run.api('/api/drafts/preview', { id: run.draft().id });
  await assert.rejects(run.api('/api/drafts/send', { id: run.draft().id, hash: 'something else' }), { code: 'DRAFT_CHANGED' });
  await run.api('/api/drafts/send', { id: run.draft().id, hash: seen.hash });
  assert.deepEqual([run.draft().status, run.draft().approval.mode, run.box.sent.length], ['sent', 'review', 1]);
  await assert.rejects(run.api('/api/drafts/send', { id: run.draft().id, hash: seen.hash }), { code: 'SEND_STATE' });
});

test('a draft edited in Gmail is the version that gets sent, once its new text passed the checks', async () => {
  const run = agent();
  await run.engine.scan('p');
  const id = run.draft().gmail.id;
  run.box.edit(id, { body: LETTER.replace('clear services', 'small services') + '\n\nBest regards,\nAlex Example' });
  run.pass(3); await run.engine.outbox.sync({ force: true });
  assert.match(run.draft().body, /small services/); assert.ok(run.draft().editedInGmail);
  assert.deepEqual([run.draft().status, +new Date(run.draft().sendAt)], ['outbox', START + 10 * MINUTE], 'an edit that passes keeps its time');
  // Changed again just before it goes out: it is read back before it is sent.
  run.box.edit(id, { body: LETTER.replace('clear services', 'tidy services') + '\n\nBest regards,\nAlex Example' });
  run.pass(7); await run.engine.outbox.deliver();
  assert.equal(run.box.sent.length, 1, why(run.draft())); assert.match(run.box.sent[0].body, /tidy services/);

  // A claim your resume does not support holds it.
  const claimed = agent(); await claimed.engine.scan('p');
  claimed.box.edit(claimed.draft().gmail.id, { body: LETTER + '\n\nI led 45 engineers.\n\nBest regards,\nAlex Example' });
  claimed.pass(10); await claimed.engine.outbox.deliver();
  assert.deepEqual([claimed.draft().status, claimed.box.sent.length], ['review', 0]); assert.match(why(claimed.draft()), /45/);

  // A copy to someone else, another recipient, or a file you did not approve is never sent.
  for (const [change, expected] of [[{ cc: 'friend@else.example' }, /also goes to friend@else\.example/], [{ to: 'other@contoso.example' }, /recipient was changed to other@contoso\.example/], [{ addFile: { name: 'other.pdf', bytes: Buffer.from('x') } }, /not one of your approved resumes: other\.pdf/]]) {
    const changed = agent(); await changed.engine.scan('p');
    changed.box.edit(changed.draft().gmail.id, change);
    changed.pass(10); await changed.engine.outbox.deliver();
    assert.equal(changed.box.sent.length, 0); assert.equal(changed.draft().status, 'review'); assert.match(why(changed.draft()), expected);
  }
});

test('an approval is for the text you saw: a change in Gmail since then stops the send', async () => {
  const run = agent({ mode: 'manual' });
  await run.engine.scan('p');
  const seen = await run.api('/api/drafts/preview', { id: run.draft().id });
  run.box.edit(run.draft().gmail.id, { html: `<div>${LETTER.replace(/\n\n/g, '</div><div><br></div><div>')}</div><div><br></div><div>One more line.</div>` });
  await assert.rejects(run.api('/api/drafts/send', { id: run.draft().id, hash: seen.hash }), { code: 'DRAFT_CHANGED' });
  assert.equal(run.box.sent.length, 0);
  const again = await run.api('/api/drafts/preview', { id: run.draft().id });
  assert.match(again.draft.body, /One more line\.$/);
  // Your change in the app is written to the Gmail draft too, and is what goes out.
  const saved = await run.api('/api/drafts/update', { id: again.draft.id, to: again.draft.to, subject: 'Backend Intern - Alex Example', body: again.draft.body, attachmentIds: ['r1'] });
  assert.equal((await run.mail.draft('p', run.draft().gmail.id)).subject, 'Backend Intern - Alex Example');
  await run.api('/api/drafts/send', { id: again.draft.id, hash: saved.hash });
  assert.deepEqual([run.box.sent[0].subject, /One more line/.test(run.box.sent[0].body)], ['Backend Intern - Alex Example', true]);
});

test('Cancel deletes the draft in Gmail, and that job is not written to again by itself', async () => {
  const run = agent();
  await run.engine.scan('p');
  await run.api('/api/drafts/discard', { id: run.draft().id });
  assert.deepEqual([run.store.read().drafts.length, run.box.drafts.size], [0, 0]);
  run.pass(30); await run.engine.outbox.deliver(); assert.equal(run.box.sent.length, 0);
  await run.store.update(state => { state.processed = {}; state.accounts[0].scanCursor = null; });
  await run.engine.scan('p'); assert.equal(run.store.read().drafts.length, 0);
  // You can still ask for it.
  await run.api('/api/drafts/create', { alertId: run.store.read().alerts[0].id }); await run.engine.requests.working; assert.equal(run.draft().status, 'review');
});

test('a draft deleted or sent in Gmail is gone or sent here too; "Review first" takes it out of the outbox', async () => {
  const removed = agent(); await removed.engine.scan('p');
  await removed.mail.deleteDraft('p', removed.draft().gmail.id); removed.pass(3); await removed.engine.outbox.sync();
  assert.equal(removed.store.read().drafts.length, 0);
  const sent = agent(); await sent.engine.scan('p');
  sent.box.sendFromGmail('p', sent.draft().gmail.id); sent.pass(3); await sent.engine.outbox.sync();
  assert.deepEqual([sent.draft().status, sent.draft().sentFrom], ['sent', 'gmail']);
  sent.pass(10); await sent.engine.outbox.deliver(); assert.equal(sent.box.sent.length, 1);
  const kept = agent(); await kept.engine.scan('p');
  await kept.api('/api/drafts/keep', { id: kept.draft().id }); kept.pass(20); await kept.engine.outbox.deliver();
  assert.deepEqual([kept.draft().status, kept.box.sent.length, kept.box.drafts.size], ['review', 0, 1]);
});

test('the daily limit and the three minutes between two sends hold across a scan', async () => {
  const emails = ['Contoso', 'Fabrikam', 'Northwind'].map((name, index) => ({ id: `m${index}`, account: 'p', company: name, role: 'Backend Intern', from: `hr@${name.toLowerCase()}.example`, recruiterEmail: `hr@${name.toLowerCase()}.example`, subject: `Backend Intern at ${name}`, text: POST.replaceAll('Contoso', name).replaceAll('contoso', name.toLowerCase()) }));
  const run = agent({ emails, settings: { dailyCap: 2 }, letter: request => LETTER.replaceAll('Contoso', /Fabrikam/.test(JSON.stringify(request.messages)) ? 'Fabrikam' : /Northwind/.test(JSON.stringify(request.messages)) ? 'Northwind' : 'Contoso') });
  await run.engine.scan('p');
  const drafts = run.store.read().drafts, going = drafts.filter(draft => draft.status === 'outbox').map(draft => +new Date(draft.sendAt)).sort();
  assert.equal(going.length, 2, drafts.map(why).join('\n')); assert.equal(going[1] - going[0], SEND_GAP);
  assert.match(why(drafts.find(draft => draft.status === 'review')), /daily limit/);
  assert.equal(run.notices.filter(item => /Sending 2 applications/.test(item.title)).length, 1, 'one notice for the scan, not one for each');
  for (let minute = 0; minute < 30; minute++) { run.pass(1); await run.engine.outbox.deliver(); }
  assert.equal(run.box.sent.length, 2); assert.ok(run.box.sent[1].at - run.box.sent[0].at >= SEND_GAP);
});

test('quiet hours hold notifications and automatic sends until they end, and nothing else', async () => {
  const settings = { timezone: 'Asia/Calcutta', quietHours: { on: true, from: '23:00', to: '07:00' } };
  assert.equal(quietUntil(Date.parse('2026-12-07T17:30:00Z'), settings), Date.parse('2026-12-08T01:30:00Z'), '23:00 to 07:00 crosses midnight');
  assert.equal(quietUntil(Date.parse('2026-12-07T17:29:59Z'), settings), 0);
  assert.equal(quietUntil(Date.parse('2026-12-08T01:30:00Z'), settings), 0);
  assert.equal(quietUntil(START, { ...settings, quietHours: { on: false, from: '00:00', to: '23:59' } }), 0);
  const run = agent({ settings });
  run.clock.now = Date.parse('2026-12-07T20:00:00Z');   // 01:30
  await run.engine.scan('p');
  assert.equal(run.store.read().alerts.length, 1, 'mail is still read'); assert.equal(run.notices.length, 0);
  assert.equal(run.draft().status, 'outbox', why(run.draft())); assert.equal(run.draft().sendAt, '2026-12-08T01:40:00.000Z', 'it goes out ten minutes after quiet hours end');
  for (let hour = 0; hour < 5; hour++) { run.pass(60); await run.engine.pulse(); }
  assert.deepEqual([run.box.sent.length, run.notices.length], [0, 0]);
  run.clock.now = Date.parse('2026-12-08T01:31:00Z'); await run.engine.pulse(); assert.equal(run.notices.length, 1);
  run.clock.now = Date.parse('2026-12-08T01:40:00Z'); await run.engine.pulse(); assert.equal(run.box.sent.length, 1);
});

test('a notice that waited for the end of quiet hours still opens what it is about', async () => {
  const run = agent({ settings: { timezone: 'Asia/Calcutta', quietHours: { on: true, from: '23:00', to: '07:00' } } }), night = Date.parse('2026-12-07T20:00:00Z'), morning = Date.parse('2026-12-08T01:31:00Z');
  const wait = async (...notices) => { run.clock.now = night; for (const [title, about] of notices) await run.engine.tell(title, 'Text', about); assert.equal(run.notices.length, 0); run.clock.now = morning; await run.engine.releaseNotices(); return run.notices.splice(0); };
  assert.deepEqual(await wait(['Important email', { place: 'email-1' }]), [{ title: 'Important email', body: 'Text', place: 'email-1' }]);
  assert.deepEqual(await wait(['Sending your application', { draftId: 'd1', cancel: true }]), [{ title: 'Sending your application', body: 'Text', draftId: 'd1' }], 'the time to cancel may be over by then');
  assert.deepEqual((await wait(['Important email', { place: 'email-1' }], ['Your command is done', { place: 'ask' }])).map(item => [item.title, item.place]), [['2 notices from your quiet hours', 'automation']]);
  run.clock.now = morning; await run.engine.scan('p');
  const known = run.notices.find(item => item.title === 'Important email'), alert = run.store.read().alerts[0]; assert.equal(known.place, `email-${alert.id}`); assert.match(known.place, /^[a-z]{2,20}-[0-9a-f-]{32,36}$/);
});

test('after the app was closed, an overdue application gets a new time to cancel; after a day it is yours to look at', async () => {
  const run = agent(); await run.engine.scan('p');
  run.pass(120); await run.engine.outbox.deliver();
  assert.equal(run.box.sent.length, 0); assert.equal(+new Date(run.draft().sendAt), run.clock.now + 10 * MINUTE);
  run.pass(10); await run.engine.outbox.deliver(); assert.equal(run.box.sent.length, 1);
  const old = agent(); await old.engine.scan('p'); old.pass(26 * 60); await old.engine.outbox.deliver();
  assert.deepEqual([old.draft().status, old.box.sent.length], ['review', 0]); assert.match(why(old.draft()), /more than a day ago/);
});

// ---------- What stops it ----------
test('Pause stops everything at once, your approvals too; Resume gives what waited a new time to cancel', async () => {
  const run = agent(); await run.engine.scan('p');
  await run.api('/api/sending/pause'); run.pass(15); await run.engine.outbox.deliver();
  assert.equal(run.box.sent.length, 0);
  await run.api('/api/drafts/keep', { id: run.draft().id });
  const seen = await run.api('/api/drafts/preview', { id: run.draft().id });
  await assert.rejects(run.api('/api/drafts/send', { id: run.draft().id, hash: seen.hash }), { code: 'SENDING_PAUSED' });
  await run.api('/api/sending/resume');
  await run.api('/api/drafts/send', { id: run.draft().id, hash: seen.hash }); assert.equal(run.box.sent.length, 1);
  const waited = agent(); await waited.engine.scan('p'); await waited.api('/api/sending/pause'); waited.pass(15); await waited.api('/api/sending/resume');
  assert.equal(+new Date(waited.draft().sendAt), waited.clock.now + 10 * MINUTE);
});

test('a send Gmail did not confirm is never repeated, and Automatic pauses itself', async () => {
  // Gmail took the message but its answer was lost: Sent mail settles it.
  const lost = agent(); await lost.engine.scan('p'); lost.box.fail.sendAnswer = new Error('timeout'); lost.pass(10); await lost.engine.outbox.deliver();
  assert.deepEqual([lost.draft().status, lost.box.sent.length], ['sent', 1]);
  // Nothing can be found out: it stays uncertain and sending stops.
  const run = agent(); await run.engine.scan('p');
  run.box.fail.sendDraft = new Error('timeout'); run.box.fail.draft = undefined;
  run.pass(10); await run.engine.outbox.deliver();
  assert.equal(run.draft().status, 'uncertain'); assert.equal(run.store.read().sending.auto.code, 'UNCERTAIN');
  assert.ok(run.notices.some(item => item.title === 'Automatic sending is paused'));
  run.pass(10); await run.engine.outbox.deliver(); assert.equal(run.box.sent.length, 0);
  // The draft is still in Gmail, so it was not sent: it comes back to you, not to the outbox.
  await run.engine.outbox.sync({ force: true });
  assert.deepEqual([run.draft().status, run.box.sent.length], ['review', 0]);
});

test('Automatic pauses itself after a revoked sign-in, a changed resume, a security warning and unusually many sends', async () => {
  const revoked = agent(); await revoked.engine.scan('p');
  revoked.box.fail.draft = Object.assign(new AppError('AUTH_REVOKED', 'Reconnect.'), { httpStatus: 401 }); revoked.pass(10); await revoked.engine.outbox.deliver();
  assert.equal(revoked.store.read().sending.auto?.code, 'AUTH_REVOKED'); assert.equal(revoked.box.sent.length, 0);

  const changed = agent(); await changed.engine.scan('p');
  await changed.store.update(state => { state.attachments[0].data = Buffer.from('another file').toString('base64'); });
  changed.pass(10); await changed.engine.outbox.deliver();
  assert.equal(changed.box.sent.length, 0); assert.equal(changed.store.read().sending.auto?.code, 'CHECK');

  const warned = agent(); await warned.engine.scan('p'); warned.warnings.push({ code: 'site:1', reason: 'InboxPilot stopped a connection.' });
  warned.pass(10); await warned.engine.outbox.deliver();
  assert.equal(warned.box.sent.length, 0); assert.deepEqual([warned.store.read().sending.auto.code, warned.store.read().sending.auto.reason], ['site:1', 'InboxPilot stopped a connection.']);
  await warned.api('/api/sending/resume'); warned.pass(10); await warned.engine.outbox.deliver();
  assert.equal(warned.box.sent.length, 1, 'resuming accepts that warning, and only that one');

  const busy = agent(); await busy.engine.scan('p');
  await busy.store.update(state => { for (let index = 0; index < 10; index++) state.drafts.push({ id: `s${index}`, status: 'sent', company: `Firm ${index}`, role: 'Analyst', accountId: 'p', to: `hr@firm${index}.example`, attachmentIds: [], sentAt: new Date(START).toISOString(), approval: { mode: 'rule', at: new Date(START).toISOString() } }); });
  busy.pass(10); await busy.engine.outbox.deliver();
  assert.equal(busy.box.sent.length, 0); assert.equal(busy.store.read().sending.auto.code, 'UNUSUAL');
});

test('Emergency stop: nothing goes out, every account is signed out at Google, and applications are Manual again', async () => {
  const run = agent({ settings: { sources: { recruiter: 'automatic', placement: 'same' } } }); await run.engine.scan('p');
  const result = await run.api('/api/sending/stop'), state = run.store.read();
  assert.deepEqual(run.revoked.sort(), ['personal', 'university']); assert.deepEqual(result.signedOut.sort(), ['alex.23bcs10042@uni.ac.in', 'alex@gmail.com']);
  assert.deepEqual([state.sending.paused, state.settings.applications, state.settings.sources.recruiter], [true, 'manual', 'same']);
  assert.ok(state.accounts.every(account => !account.enabled && !account.tokens.refresh_token));
  assert.equal(state.drafts[0].status, 'review'); assert.equal(state.alerts.length, 1, 'what was read stays');
  run.pass(60); await run.engine.outbox.deliver(); assert.equal(run.box.sent.length, 0);
});

test('switching to Manual brings back what waits; Automatic needs a confirmed profile, a resume and a personal Gmail', async () => {
  const run = agent(); await run.engine.scan('p');
  await run.api('/api/settings', { applications: 'manual' });
  assert.equal(run.draft().status, 'review'); run.pass(20); await run.engine.outbox.deliver(); assert.equal(run.box.sent.length, 0);
  const refuse = async (change, expected) => { const other = agent({ mode: 'manual' }); await other.store.update(change); await assert.rejects(other.api('/api/settings', { applications: 'automatic' }), error => expected.test(error.message)); assert.equal(other.store.read().settings.applications, 'manual'); };
  await refuse(state => { state.profile.confirmed = false; }, /Confirm your profile/);
  await refuse(state => { state.attachments[0].approved = false; state.settings.resumeId = ''; }, /Approve a resume/);
  await refuse(state => { state.accounts = state.accounts.filter(account => account.id === 'u'); }, /Connect your personal Gmail/);
  await refuse(state => { state.accounts[0].scopes = [SCOPES.read, SCOPES.send]; }, /allow drafts and sending/);
  await refuse(state => { state.settings.model = 'cloud:groq/llama-3.3-70b-versatile'; }, /online model/);
});

// ---------- The eleven checks ----------
test('the source decides Manual or Automatic when it has a choice of its own', () => {
  const accounts = [{ id: 'u', email: 'alex.23bcs10042@uni.ac.in' }], settings = { applications: 'manual', sources: { recruiter: 'automatic', placement: 'same' } };
  assert.equal(sourceOf('placementoffice@uni.ac.in', accounts), 'placement'); assert.equal(sourceOf('hr@contoso.example', accounts), 'recruiter');
  assert.deepEqual([modeFor(settings, 'recruiter'), modeFor(settings, 'placement')], ['automatic', 'manual']);
  assert.equal(modeFor({ ...settings, applications: 'automatic', sources: { placement: 'manual' } }, 'placement'), 'manual');
});

test('checks 1 to 5: what an email may not say before an application goes out by itself', () => {
  const profile = agent().store.read().profile, accounts = agent().store.read().accounts;
  const judge = (over = {}) => { const text = over.text ?? POST, from = over.from ?? 'hr@contoso.example'; return emailChecks({ job: markLinks(text), around: markLinks(over.around || ''), message: { from }, recipient: 'hr@contoso.example', company: 'Contoso', role: 'Backend Intern', kind: 'internship', fit: { score: 80 }, profile, accounts, ...over }); };
  const failing = over => judge(over).filter(check => !check.ok).map(check => check.id);
  assert.deepEqual(failing(), []);
  assert.deepEqual(failing({ text: `${POST} Our website is https://contoso.example/about.` }), [], 'an ordinary link is fine');
  const cases = {
    'a form': [{ text: `${POST} Fill this form: https://forms.gle/abc123` }, 'asks'],
    'a portal': [{ text: 'Contoso is hiring a Backend Intern. Apply on our careers portal. Resume queries: hr@contoso.example.' }, 'asks'],
    'a campus drive': [{ text: `Campus drive of Contoso on 12 December. ${POST}` }, 'asks'],
    'no contact': [{ text: `${POST} Students must not contact the company directly.` }, 'asks'],
    'no contact, said around a list': [{ around: 'Do not write to the recruiters directly.' }, 'asks'],
    'only a question address': [{ text: 'Contoso is hiring a Backend Intern. For queries write to hr@contoso.example.' }, 'asks'],
    'an address that is not in the email': [{ text: POST.replace('hr@contoso.example', 'our team') }, 'recipient'],
    'an address nobody reads': [{ recipient: 'no-reply@contoso.example', text: POST.replace('hr@', 'no-reply@') }, 'recipient'],
    'the placement office': [{ recipient: 'placementoffice@uni.ac.in', text: POST.replace('hr@contoso.example', 'placementoffice@uni.ac.in') }, 'recipient'],
    'a fee': [{ text: `${POST} A refundable registration fee of Rs 500 applies.` }, 'scam'],
    'a shortened link': [{ text: `${POST} Details: https://bit.ly/3abc` }, 'scam'],
    'free mail': [{ recipient: 'contoso.hr@gmail.com', text: POST.replace('hr@contoso.example', 'contoso.hr@gmail.com') }, 'scam'],
    'another company’s address': [{ recipient: 'hr@fastjobs.example', text: POST.replace('hr@contoso.example', 'hr@fastjobs.example') }, 'scam'],
    'a sender who is someone else': [{ from: 'agent@fastjobs.example' }, 'scam'],
    'no company named': [{ company: '' }, 'scam'],
    'a company known only from its address': [{ company: 'Contoso Hiring', recipient: 'hr@contoso-hiring.example', from: 'Recruiter <hr@contoso-hiring.example>', text: 'Our client, a leading company, is hiring a Backend Intern. Website: www.contoso-hiring.example. Send your resume to hr@contoso-hiring.example.' }, 'scam'],
    'text written to an assistant': [{ removed: 1 }, 'scam'],
    'criteria that cannot be checked': [{ eligibility: { status: 'unknown', summary: 'Your class 10 marks are not in your profile.' } }, 'eligible'],
    'a fit below your minimum': [{ fit: { score: 49 } }, 'fit'],
    'no fit score': [{ fit: null }, 'fit'],
    'a company you skip': [{ profile: { ...profile, hub: { ...profile.hub, preferences: { minFit: 50, skipCompanies: ['Contoso Ltd'] } } } }, 'fit'],
    'a kind of job you do not look for': [{ kind: 'full-time job', profile: { ...profile, hub: { ...profile.hub, preferences: { minFit: 50, jobTypes: ['Internship'] } } } }, 'fit'],
  };
  assert.ok(writesCompany('Gamma Edge Pvt. Ltd.', 'GammaEdge is hiring') && writesCompany('GammaEdge', 'Join Gamma Edge today') && writesCompany('Johnson & Sons', 'Johnson & Sons needs you'));
  assert.ok(!writesCompany('Fabrikam', 'Write to jobs@fabrikam.example or see https://fabrikam.example/jobs', ['jobs@fabrikam.example']) && !writesCompany('Fabrikam', 'Visit fabrikam.example', ['jobs@fabrikam.example']) && !writesCompany('', 'text') && !writesCompany('Edge', 'Edgewater is hiring'));
  for (const [name, [over, id]] of Object.entries(cases)) assert.ok(failing(over).includes(id), `${name}: ${JSON.stringify(judge(over).filter(check => !check.ok))}`);
  const drive = { id: 'd1', subject: 'Contoso campus drive: registration open', summary: '', company: 'Contoso', role: 'Backend Intern', from: 'placementoffice@uni.ac.in' };
  assert.ok(failing({ alerts: [drive] }).includes('asks'), 'a company with a campus drive is never contacted directly');
  for (const check of judge({ text: '', recipient: '', fit: null, company: '' })) if (!check.ok) assert.ok(check.why.length > 10 && !/undefined|null|NaN/.test(check.why), check.why);
});

test('checks 6 to 11: what may not have changed by the time it goes out', () => {
  const state = agent().store.read(), at = START;
  const base = { id: 'd1', accountId: 'p', alertId: 'a1', to: 'hr@contoso.example', checkedTo: 'hr@contoso.example', company: 'Contoso', role: 'Backend Intern', status: 'outbox', sendAt: new Date(at).toISOString(), attachmentIds: ['r1'], tailored: true, letterNotes: [], writer: 'local', fit: { score: 80 }, checks: ['asks', 'recipient', 'scam', 'eligible', 'fit'].map(id => ({ id, ok: true, why: '' })), ruleHash: ruleHash(state.settings, state.profile), createdAt: new Date(at).toISOString() };
  const judge = (draft = {}, change = () => {}, extra = {}) => { const copy = structuredClone(state), item = { ...base, ...draft }; copy.drafts = [item]; change(copy); return decide(item, copy, { now: at, ...extra }); };
  const failing = (...args) => judge(...args).gates.filter(gate => !gate.ok).map(gate => gate.id);
  assert.deepEqual(failing(), []); assert.equal(judge().until, 0);
  const sent = (fields = {}) => ({ id: 's1', status: 'sent', accountId: 'p', company: 'Contoso Pvt Ltd', role: 'Backend Development Intern', to: 'x@contoso.example', attachmentIds: [], sentAt: new Date(at - 5 * 86400000).toISOString(), ...fields });
  assert.deepEqual(failing({}, copy => { copy.drafts.push(sent({ role: 'Backend Intern' })); }), ['duplicate'], 'the same company and role, from any account');
  assert.deepEqual(failing({}, copy => { copy.drafts.push(sent({ role: 'Sales Executive' })); }), []);
  assert.deepEqual(failing({}, copy => { copy.drafts.push(sent({ role: 'Backend Intern', sentAt: new Date(at - 91 * 86400000).toISOString() })); }), []);
  assert.deepEqual(failing({}, () => {}, { written: 1 }), ['duplicate'], 'a message you wrote yourself counts');
  // A company's answer to an application of yours holds another one, also when a hiring system sends it.
  const answer = (fields = {}) => copy => { copy.alerts.push({ id: 'a9', messageId: 'm9', accountId: 'u', from: 'Hiring <no-reply@hiring-system.example>', subject: 'Thank you for applying', summary: '', company: '', role: '', receivedAt: new Date(at - 3 * 86400000).toISOString(), ...fields }); };
  for (const fields of [{ company: 'Contoso' }, { from: 'no-reply@contoso.hiring-system.example' }, { from: 'contoso@hiring-system.example' }, { from: 'Contoso Careers <no-reply@hiring-system.example>' }, { subject: 'Thank you for applying to Contoso' }, { from: 'hr@contosojobs.example' }]) assert.deepEqual(failing({}, answer(fields)), ['duplicate'], JSON.stringify(fields));
  assert.deepEqual(failing({}, answer()), [], 'an answer that names no company'); assert.deepEqual(failing({}, answer({ company: 'Fabrikam', subject: 'Thank you for applying to Fabrikam' })), [], 'another company');
  assert.deepEqual(failing({}, answer({ company: 'Contoso', role: 'Sales Executive' })), [], 'another role');
  assert.deepEqual(failing({ role: '' }), ['duplicate']);
  assert.deepEqual(failing({ letterNotes: ['Check the number 40.'] }), ['letter']); assert.deepEqual(failing({ tailored: false }), ['letter']);
  assert.deepEqual(failing({}, copy => { copy.attachments[0].approved = false; }), ['letter']);
  assert.deepEqual(failing({ to: 'x@contoso.example' }), ['recipient']);
  assert.deepEqual(failing({ accountId: 'u' }), ['account'], 'never from the university account');
  assert.deepEqual(failing({}, copy => { copy.accounts[0].scopes = [SCOPES.read, SCOPES.send]; }), ['account']);
  assert.deepEqual(failing({}, copy => { copy.profile.skills += ', Rust'; }), ['rules']); assert.deepEqual(failing({}, copy => { copy.profile.confirmed = false; }), ['rules']);
  assert.deepEqual(failing({}, copy => { copy.settings.blocked = ['contoso.example']; }), ['recipient', 'rules']);
  assert.deepEqual(failing({ ruleHash: ruleHash({ ...state.settings, onlyTo: ['fabrikam.example'] }, state.profile) }, copy => { copy.settings.onlyTo = ['fabrikam.example']; }), ['recipient']);
  assert.deepEqual(failing({ writer: 'cloud:groq/llama-3.3-70b-versatile' }), ['rules']);
  const today = Array.from({ length: 15 }, (_, index) => sent({ id: `s${index}`, company: `Firm ${index}`, sentAt: new Date(at - 3600000).toISOString() }));
  assert.deepEqual(failing({}, copy => { copy.drafts.push(...today); }), ['limits']); assert.deepEqual(failing({}, copy => { copy.drafts.push(...today.slice(1)); }), []);
  // Two minutes after another one: it waits one more minute, it is not held.
  const soon = judge({}, copy => { copy.drafts.push(sent({ company: 'Fabrikam', sentAt: new Date(at - 2 * MINUTE).toISOString() })); }); assert.deepEqual([soon.passed, soon.until], [true, at + MINUTE]);
});

test('whose address is it: company names against recruiter addresses', () => {
  for (const [company, email, expected] of [['Contoso Technologies Pvt Ltd', 'hr@contoso.example', true], ['Cobalt Ridge Systems', 'talent@careers.cobaltridge.co.in', true], ['Tata Consultancy Services', 'jobs@tcs.example', true], ['Contoso', 'hr@fabrikam.example', false], ['Smart Data Labs', 'hr@smarthire.example', false], ['', 'hr@contoso.example', false],
    ['Contoso', 'hr@contosolabs.example', true], ['Contoso', 'hr@getcontoso.example', true], ['Lumen Health AI', 'talent@lumenhealth.example', true],
    // A copied name with something added, a name in front of someone else's site, and words that name no company.
    ['Contoso', 'hr@contoso-hiring-desk.example', false], ['Contoso', 'hr@contosojobs.example', false], ['Contoso', 'hr@contoso.jobs-apply.example', false], ['Contoso', 'hr@notcontoso.example', false],
    ['India', 'hr@india.example', false], ['Data Science', 'hr@datasciencejobs.example', false], ['Startup', 'cv@startup-hiring.example', false]]) assert.equal(companyOwns(company, email), expected, `${company} ${email}`);
});

// ---------- Routing ----------
test('an email in the university inbox is applied to from the personal account, in the recruiter’s conversation', async () => {
  const run = agent({ account: 'u' });
  await run.engine.scan('u'); run.pass(10); await run.engine.outbox.deliver();
  assert.equal(run.box.sent.length, 1, why(run.draft()));
  const [sent] = run.box.sent;
  assert.deepEqual([sent.accountId, sent.replyTo, sent.subject], ['p', '<m1@mail.example>', 'Re: Backend Intern at Contoso']);
  assert.notEqual(sent.threadId, 't-m1', 'a conversation of the other mailbox is not named');
});

test('routing: accounts, conversations and the subject a post asks for', () => {
  const personal = { id: 'p', email: 'alex@gmail.com', scopes: [SCOPES.compose] }, university = { id: 'u', email: 'alex@uni.ac.in', scopes: [SCOPES.compose, SCOPES.send] };
  assert.equal(sendingAccount([university, personal], 'u').id, 'p'); assert.equal(sendingAccount([university], 'u'), null);
  assert.deepEqual([canDraft(university), canSend(university)], [false, false], 'not even with the permission');
  const message = { id: 'm', threadId: 't', messageId: '<x@y.example>', from: 'office@uni.ac.in', replyTo: 'office@uni.ac.in', subject: 'Openings' };
  assert.deepEqual(conversation({ message, recipient: 'hr@contoso.example', account: personal, accountId: 'p', subject: 'S' }), { threadId: '', messageId: '', subject: 'S' }, 'an address found in a list starts a new message');
  assert.equal(askedSubject('Mail your resume with the subject “Backend Intern - 2027”.'), 'Backend Intern - 2027'); assert.equal(askedSubject('Use the subject line "<Role> - <Your name>".'), '');
});

test('what only you can answer becomes a to-do: InboxPilot never sends from the college address', async () => {
  const accounts = [{ id: 'u', email: 'alex.23bcs10042@uni.ac.in' }];
  assert.match(yoursToAnswer({ from: 'hr@contoso.example', text: 'Apply from your college email ID only. Send your resume to hr@contoso.example.' }, accounts, ['hr@contoso.example']), /college address/);
  assert.match(yoursToAnswer({ from: 'placementoffice@uni.ac.in', text: 'Interested students, reply to this email with your resume.' }, accounts, []), /placement office asks for a reply/);
  assert.equal(yoursToAnswer({ from: 'hr@contoso.example', text: POST }, accounts, ['hr@contoso.example']), '');
  const run = agent({ text: `${POST} Apply from your college email ID only.` }); await run.engine.scan('p');
  assert.equal(run.store.read().drafts.length, 0); assert.match(run.store.read().alerts[0].toDo, /college address/);
});

test('an account with only the older permission still sends what you approve, but keeps no draft and never sends by itself', async () => {
  const run = agent({ scopes: [SCOPES.read, SCOPES.send] }); await run.engine.scan('p');
  assert.equal(run.box.drafts.size, 0); assert.equal(run.draft().status, 'review'); assert.match(why(run.draft()), /allow drafts and sending/);
  await run.api('/api/drafts/send', { id: run.draft().id, hash: approvalHash(run.draft(), run.store.read().attachments) });
  assert.deepEqual([run.box.sent.length, run.box.calls.send], [1, 1]);
});

// ---------- "Connect your Gmail again", once you have ----------
const allow = (run, ...scopes) => run.store.update(state => { state.accounts[0].scopes = [SCOPES.read, ...scopes]; });
test('once the account is connected again with the permission, an application no longer asks for it, and still waits', async () => {
  const run = agent({ scopes: [SCOPES.read] }); await run.engine.scan('p');
  const before = run.draft();
  assert.equal(before.status, 'review'); assert.match(before.reviewNotes.join('\n'), /^Connect alex@gmail\.com again and allow drafts and sending to send this application\.$/m);
  assert.deepEqual([before.held, before.gates.find(gate => gate.id === 'account').ok], [['Connect alex@gmail.com again and allow drafts and sending.'], false]);
  await run.engine.pulse(); assert.deepEqual([run.draft().reviewNotes, run.draft().held], [before.reviewNotes, before.held], 'the line stays as long as it is true');

  // Permission to send is enough for a letter you approve, but not for InboxPilot to keep drafts or send by itself.
  await allow(run, SCOPES.send); await run.engine.pulse();
  assert.deepEqual([run.draft().reviewNotes, run.draft().held], [[], before.held]);
  await allow(run, SCOPES.compose); await run.engine.pulse();
  const after = run.draft();
  assert.deepEqual([after.reviewNotes, after.held, after.gates.every(gate => gate.ok)], [[], [], true]);
  assert.deepEqual(after.gates.map(gate => gate.id), Object.keys(GATES), 'the other checks are kept, in order');
  assert.deepEqual([after.status, after.sendAt, after.body], ['review', '', before.body], 'it still waits for you');
  run.pass(60); await run.engine.pulse(); await run.engine.outbox.deliver();
  assert.deepEqual([run.draft().status, run.box.sent.length], ['review', 0], 'a permission alone never sends anything');
});

test('the lines of earlier versions come off when InboxPilot starts; other warnings stay', async () => {
  const run = agent({ mode: 'manual' }), keep = 'Check these numbers; they are not in your resume, profile or the job email: 40.';
  const old = ['Reconnect alex@gmail.com with Send permission to send this application.', 'Connect your personal Gmail with Send permission to send this application. InboxPilot never sends from a university or work account.', 'Connect your personal Gmail and allow drafts and sending to send this application. InboxPilot never sends from a university or work account.'];
  await run.engine.scan('p');
  await run.store.update(state => { const [draft] = state.drafts; state.drafts = [{ ...draft, reviewNotes: [keep, ...old], held: ['The address is not in the email.'] }, { ...structuredClone(draft), id: 'uni', accountId: 'u', reviewNotes: [old[1]] }, { ...structuredClone(draft), id: 'gone', accountId: 'nobody', reviewNotes: [old[0]] }]; });
  await run.engine.initialize();
  const notes = Object.fromEntries(run.store.read().drafts.map(draft => [draft.id, draft.reviewNotes]));
  assert.deepEqual(Object.values(notes)[0], [keep]); assert.deepEqual(run.draft().held, ['The address is not in the email.']);
  assert.deepEqual([notes.uni, notes.gone], [[old[1]], [old[0]]], 'an account that may not send keeps the line');
});

test('nothing is written while no line is out of date', async () => {
  const run = agent({ mode: 'manual' }); await run.engine.scan('p');
  let writes = 0; const update = run.store.update.bind(run.store); run.store.update = (...input) => { writes++; return update(...input); };
  await run.engine.accountNotes(); assert.equal(writes, 0);
});

// ---------- The line of letters you asked for ----------
const ASKS = ['Contoso', 'Fabrikam', 'Northwind'].map((name, index) => ({ id: `m${index + 1}`, account: 'p', text: `${name} is hiring a Backend Intern. Python and Flask required. Send your resume to hr@${name.toLowerCase()}.example.`, from: `hr@${name.toLowerCase()}.example`, subject: `Backend Intern at ${name}`, company: name, role: 'Backend Intern', recruiterEmail: `hr@${name.toLowerCase()}.example` }));

test('Draft application is never refused: it joins a line and is written in turn, also while a scan runs', async () => {
  const run = agent({ mode: 'manual', emails: ASKS, settings: { autoDraft: false } });
  await run.engine.scan('p');
  const alerts = run.store.read().alerts; assert.equal(alerts.length, 3); assert.equal(run.store.read().drafts.length, 0);
  let release; const held = new Promise(resolve => { release = resolve; }), write = run.engine.requests.write, order = [];
  run.engine.requests.write = async (id, recruiter) => { order.push(id); if (order.length === 1) await held; return write(id, recruiter); };
  run.engine.running = true;   // a scan is under way
  const places = [];
  for (const alert of alerts) places.push((await run.api('/api/drafts/create', { alertId: alert.id })).place);
  assert.deepEqual(places, [1, 2, 3]);
  assert.equal((await run.api('/api/drafts/create', { alertId: alerts[1].id })).place, 2, 'asking twice does not write it twice');
  assert.deepEqual(run.engine.publicState().requests.map(item => [item.status, item.company]), [['writing', alerts[0].company], ['waiting', alerts[1].company], ['waiting', alerts[2].company]]);
  // One that is being written cannot be taken out; one that waits can.
  const [first, , last] = run.store.read().requests;
  await assert.rejects(run.api('/api/drafts/unqueue', { id: first.id }), { code: 'REQUEST_WRITING' });
  await run.api('/api/drafts/unqueue', { id: last.id });
  release(); await run.engine.requests.working;
  assert.deepEqual(order, [alerts[0].id, alerts[1].id]);
  assert.deepEqual(run.store.read().drafts.map(draft => [draft.company, draft.status]), [[alerts[0].company, 'review'], [alerts[1].company, 'review']]);
  assert.deepEqual(run.store.read().requests, []);
});

test('an application that could not be written says why, can be tried again, and a restart carries on', async () => {
  const run = agent({ mode: 'manual', emails: ASKS, settings: { autoDraft: false } });
  await run.engine.scan('p');
  const [one, two] = run.store.read().alerts, write = run.engine.requests.write;
  run.engine.requests.write = async () => { throw new AppError('GOOGLE_OFFLINE', 'Google could not be reached. Check your internet connection.'); };
  await run.api('/api/drafts/create', { alertId: one.id }); await run.engine.requests.working;
  assert.deepEqual(run.store.read().requests.map(item => [item.status, item.error]), [['failed', 'Google could not be reached. Check your internet connection.']]);
  run.engine.requests.write = write;
  await run.api('/api/drafts/create', { alertId: one.id }); await run.engine.requests.working;
  assert.equal(run.store.read().drafts.length, 1); assert.deepEqual(run.store.read().requests, []);
  // InboxPilot closed while the second was being written.
  await run.store.update(state => { state.requests = [{ id: 'x', alertId: two.id, recruiterEmail: '', status: 'writing', error: '', at: '' }]; });
  await run.engine.requests.begin(); await run.engine.requests.working;
  assert.equal(run.store.read().drafts.length, 2); assert.deepEqual(run.store.read().requests, []);
  // A scan that writes the same application at the same time leaves one draft, not two.
  const drafts = run.store.read().drafts.length;
  await Promise.all([run.engine.draftForAlert(two.id), run.engine.draftForAlert(two.id)]);
  assert.equal(run.store.read().drafts.length, drafts);
});

test('the same application asked for twice at the same moment becomes one draft', async () => {
  const run = agent({ mode: 'manual', settings: { autoDraft: false } });
  await run.engine.scan('p');
  const id = run.store.read().alerts[0].id, [first, second] = await Promise.all([run.engine.draftForAlert(id), run.engine.draftForAlert(id)]);
  assert.equal(first.id, second.id); assert.equal(run.store.read().drafts.length, 1); assert.equal(run.box.drafts.size, 1);
});

// ---------- Clean cards ----------
const NOTICE = { subject: 'Undeliverable: Application for the Backend Intern position | Alex Example', from: 'postmaster@contoso.example', text: `Your message to careers@contoso.example couldn't be delivered.
careers wasn't found at contoso.example.
Original Message Headers
ltdi=1 spf=[1,2,smtp.mailfrom=alex@gmail.com]
spf=pass (relay.mail.example: domain of alex@gmail.com designates 192.0.2.52 as permitted sender) smtp.mailfrom=alex@gmail.com; arc=pass
Return-Path: alex@gmail.com
From: Alex Example <alex@gmail.com>
Subject: Application for the Backend Intern position | Alex Example` };
test('a delivery notice becomes one short card that says what did not arrive and why, without a model', async () => {
  const read = (more, known = {}) => bounceOf({ ...NOTICE, ...more }, { own: ['alex@gmail.com'], ...known });
  assert.deepEqual(read(), { to: 'careers@contoso.example', why: 'this address does not exist', next: 'Look for the right address in the job email or on the company’s website, then send it again.', delayed: false });
  assert.equal(read({ text: 'Delivery has failed to hr@contoso.example. The recipient\'s mailbox is full.' }).why, 'their mailbox is full');
  assert.equal(read({ subject: 'Delivery Status Notification (Delay)', from: 'mailer-daemon@googlemail.com', text: 'Delivery incomplete. There was a temporary problem delivering your message to hr@contoso.example. Gmail will retry for 46 more hours.' }).delayed, true);
  assert.equal(read({ subject: 'Your application', from: 'hr@contoso.example' }), null, 'an ordinary email');
  assert.equal(read({ text: 'You have 5 undelivered messages. Release them here.' }), null, 'a fake notice names no address you wrote to');
  assert.equal(read({ from: 'alerts@fabrikam.example' }), null, 'another sender counts only for an address you applied to');

  const run = agent({ mode: 'manual', emails: [{ id: 'n1', account: 'p', ...NOTICE }] }), told = [];
  run.engine.notify = (...input) => told.push(input);
  await run.store.update(state => { state.drafts.push({ id: 'sent-1', alertId: 'x', accountId: 'p', to: 'careers@contoso.example', role: 'Backend Intern', company: 'Contoso', subject: 'Application', body: '', attachmentIds: [], status: 'sent', sentAt: new Date(START - 3600000).toISOString(), createdAt: new Date(START - 3600000).toISOString(), approval: { mode: 'rule', at: new Date(START - 3600000).toISOString() } }); });
  await run.engine.scan('p');
  const state = run.engine.publicState(), [card] = state.alerts;
  assert.equal(state.alerts.length, 1); assert.deepEqual([card.priority.level, card.priority.why, card.matches, card.notes], ['high', 'not delivered', [], { show: [], aside: [] }]);
  assert.match(card.summary, /^Your application to careers@contoso\.example \(Backend Intern at Contoso\) was not delivered: this address does not exist\./);
  assert.equal(state.drafts.find(draft => draft.id === 'sent-1').bounced.why, 'this address does not exist');
  assert.equal(state.drafts.length, 1, 'no application is drafted from it'); assert.equal(state.sending.auto, null, 'one is no reason to stop');
  // A second automatic application that comes back stops automatic sending.
  await run.store.update(data => { data.drafts.push({ ...data.drafts[0], id: 'sent-2', to: 'jobs@fabrikam.example', bounced: undefined }); });
  await run.engine.outbox.returned({ to: 'jobs@fabrikam.example', why: 'this address does not exist', next: '', delayed: false }, new Date(START).toISOString());
  assert.equal(run.engine.publicState().sending.auto.code, 'BOUNCED');
});

test('a card shows where a list names you, once, and never mail headers, quoted messages or your own resume', () => {
  const profile = { identity: 'STU001', email: 'alex@gmail.com', name: 'Alex Example' }, body = NOTICE.text + '\nOn Mon, Alex Example <alex@gmail.com> wrote:\n> Alex Example\n7 | STU001 | Alex Example | Lab 2, 9:30 AM';
  assert.deepEqual(identityMatches(body, profile, { email: true }).map(match => [match.confidence, match.excerpt]), [['exact-id', '7 | STU001 | Alex Example | Lab 2, 9:30 AM'], ['possible-name', '7 | STU001 | Alex Example | Lab 2, 9:30 AM']]);
  const match = (confidence, excerpt, source) => ({ confidence, excerpt, ...(source ? { source } : {}) });
  assert.deepEqual(tidyMatches({ category: 'shortlist', matches: [match('exact-id', '7 | STU001'), match('possible-name', '7 | STU001'), match('exact-id', '7 |  STU001'), match('possible-name', 'Alex Example', 'list.pdf'), match('exact-email', 'spf=pass smtp.mailfrom=alex@gmail.com')] }), [match('exact-id', '7 | STU001'), match('possible-name', 'Alex Example', 'list.pdf')]);
  assert.deepEqual(tidyMatches({ category: 'job', subject: 'Backend Intern', matches: [match('possible-name', 'Alex Example, we liked your profile')] }), [], 'your name in an email to you says nothing');
  const resume = 'Alex Example\nPune | alex@gmail.com\nSummary\nEducation\nSkills\nProjects\nExperience';
  assert.equal(ownResume('Alex_Example.pdf', resume, profile), true); assert.equal(ownResume('offer.pdf', 'Contoso\nOffer letter\nDear Alex Example, we are glad to offer you a position.', profile), false);
  assert.equal(ownResume('selected.pdf', 'Selected students\n1 STU001 Alex Example\n2 STU002', profile), false);
  const notes = sortNotes({ category: 'shortlist', subject: 'Shortlist', attachmentNotes: ['list.pdf: no readable text was found', 'list.pdf: no readable text was found', 'logo.png: Install a local vision model to read images or scanned PDFs.', 'No application was drafted for Backend Intern: You are not eligible.'] });
  assert.deepEqual(notes.show, ['No application was drafted for Backend Intern: You are not eligible.', 'Not everything could be read in list.pdf. Check it in the original email.']); assert.equal(notes.aside.length, 2);
});

test('emails already on the brief are cleaned up when the app is updated', () => {
  const state = initialState(); state.accounts = [{ id: 'p', email: 'alex@gmail.com' }];
  state.alerts = [
    { id: 'a', accountId: 'p', messageId: 'm', subject: NOTICE.subject, from: NOTICE.from, category: 'job', importance: 'high', receivedAt: '2027-01-01T00:00:00Z', summary: 'Your email from alex@gmail.com did not reach the recipient careers@contoso.example, who could not be found.', matches: [{ confidence: 'exact-email', excerpt: 'Return-Path: alex@gmail.com' }], attachmentNotes: ['Alex.pdf: document was truncated; inspect the original'] },
    { id: 'b', accountId: 'p', messageId: 'n', subject: 'Selection list', from: 'placement@uni.ac.in', category: 'shortlist', matches: [{ confidence: 'exact-id', excerpt: '7 | STU001', source: 'list.xlsx' }] },
  ];
  const kept = state.alerts[1]; assert.equal(upgradeCards(state), true);
  assert.equal(state.alerts[0].bounce.to, 'careers@contoso.example'); assert.deepEqual([state.alerts[0].matches, state.alerts[0].category], [[], 'general']); assert.equal(state.alerts[1], kept);
  assert.equal(upgradeCards(state), false, 'once is enough');
});

// ---------- The account you chose ----------
test('with one account chosen, only its mail is fetched and only what came from it is shown or answered', async () => {
  const mails = [
    { id: 'm1', account: 'p', text: POST, from: 'hr@contoso.example', subject: 'Backend Intern at Contoso', company: 'Contoso', role: 'Backend Intern', recruiterEmail: 'hr@contoso.example' },
    { id: 'm2', account: 'u', text: 'Fabrikam is hiring a Backend Intern. Python and Flask required. Send your resume to jobs@fabrikam.example.', from: 'jobs@fabrikam.example', subject: 'Backend Intern at Fabrikam', company: 'Fabrikam', role: 'Backend Intern', recruiterEmail: 'jobs@fabrikam.example' },
  ];
  const run = agent({ mode: 'manual', emails: mails }), fetched = [], { listMessages, message, messageSummary } = run.mail;
  run.mail.listMessages = async (id, ...rest) => { fetched.push(id); return listMessages(id, ...rest); };
  run.mail.message = async (id, ...rest) => { fetched.push(id); return message(id, ...rest); };
  run.mail.messageSummary = async (id, ...rest) => { fetched.push(id); return messageSummary(id, ...rest); };
  const accounts = () => [...new Set(fetched.splice(0))], seen = () => { const state = run.engine.publicState(); return [state.alerts, state.drafts, state.filtered, state.requests].map(list => list.length); };
  const companies = () => { const state = run.engine.publicState(); return [state.alerts.map(item => item.company), state.drafts.map(item => item.company)]; };

  await run.api('/api/accounts/choose', { account: 'p' });
  await run.engine.scan('all'); assert.deepEqual(accounts(), ['p'], 'Scan now, and "all", read only the chosen account');
  await assert.rejects(run.engine.scan('u'), { code: 'ACCOUNT_NOT_CHOSEN' });
  await run.store.update(state => { for (const account of state.accounts) account.lastCheck = ''; });
  run.pass(10); await run.engine.tick(); assert.deepEqual(accounts(), ['p'], 'so does the schedule');
  assert.deepEqual(companies(), [['Contoso'], ['Contoso']]);

  await run.api('/api/accounts/choose', { account: 'u' });
  assert.deepEqual(seen(), [0, 0, 0, 0], 'nothing of the personal account is shown');
  assert.deepEqual(run.engine.publicState().elsewhere, { waiting: 1, going: 0 });
  await run.engine.scan('u'); assert.deepEqual(accounts(), ['u']);
  assert.deepEqual(companies(), [['Fabrikam'], ['Fabrikam']]);
  assert.equal(run.engine.publicState().drafts[0].accountId, 'p', 'it still goes out from the personal account');
  assert.equal(run.engine.publicState().accounts.length, 2, 'both accounts stay listed, to choose from');

  // Ask answers from the chosen account, and keeps each conversation with it.
  const answer = async question => { const result = await run.engine.ask('', question); return JSON.stringify(result.answer); };
  await run.store.update(state => { state.settings.model = ''; });
  assert.match(await answer('jobs at Fabrikam'), /Fabrikam/); assert.doesNotMatch(await answer('jobs at Contoso'), /Backend Intern at Contoso/);
  const held = run.engine.conversations().length; assert.equal(held, 2);
  await run.api('/api/accounts/choose', { account: 'p' });
  assert.equal(run.engine.conversations().length, 0);
  assert.ok(run.engine.publicState().audit.every(entry => !/uni\.ac\.in|Fabrikam|fabrikam/.test(entry.message)), JSON.stringify(run.engine.publicState().audit));

  await run.api('/api/accounts/choose', { account: 'all' });
  assert.deepEqual(companies().map(list => list.sort()), [['Contoso', 'Fabrikam'], ['Contoso', 'Fabrikam']]);
  assert.equal(run.engine.conversations().length, 2);
  await assert.rejects(run.api('/api/accounts/choose', { account: 'x' }), { code: 'ACCOUNT_MISSING' });
});

test('an email in both accounts belongs to both, and choosing another account stops a scan of the first', async () => {
  const state = initialState(); state.accounts = [{ id: 'p', email: 'alex@gmail.com' }, { id: 'u', email: 'alex@uni.ac.in' }];
  state.alerts = [{ id: 'a', accountId: 'p', messageId: 'in-p', copies: [{ accountId: 'u', messageId: 'in-u' }] }]; state.settings.account = 'u';
  const view = scoped(state); assert.deepEqual([view.alerts[0].accountId, view.alerts[0].messageId, view.alerts[0].copies], ['u', 'in-u', []]);
  assert.equal(state.alerts[0].accountId, 'p', 'what is stored does not change');
  state.accounts.shift(); state.settings.account = 'p'; assert.equal(scoped(state).accounts.length, 1, 'an account that is gone is not chosen any more');

  const run = agent({ mode: 'manual', emails: ASKS, settings: { autoDraft: false } }), read = [], message = run.mail.message;
  run.mail.message = async (id, mail) => { read.push(mail); return message(id, mail); };
  const process = run.engine.processMessage.bind(run.engine);
  run.engine.processMessage = async (...input) => { const shown = await process(...input); await run.engine.chooseAccount('u'); return shown; };
  await assert.rejects(run.engine.scan('p'), { code: 'CANCELLED' });
  assert.equal(run.engine.running, false); assert.equal(run.store.read().alerts.length, 1); assert.equal(run.engine.publicState().alerts.length, 0);
  // What you asked to have written waits until its account is chosen again.
  await run.store.update(data => { data.requests = [{ id: 'x', alertId: data.alerts[0].id, recruiterEmail: '', status: 'waiting', error: '', at: '' }]; });
  await run.engine.requests.pump(); assert.equal(run.store.read().drafts.length, 0); assert.deepEqual(run.engine.publicState().requests, []);
  await run.api('/api/accounts/choose', { account: 'p' }); await run.engine.requests.working; assert.equal(run.store.read().drafts.length, 1);
});

// ---------- The brief's priority groups ----------
test('every email has one priority, decided by code, and the newest comes first', () => {
  const now = START, day = 86400000, at = days => new Date(now + days * day).toISOString();
  const level = (alert, drafts = []) => { const { level, why } = priorityOf({ category: 'general', importance: 'normal', from: 'a@contoso.example', ...alert }, { now, answers: answeredBy(drafts) }); return `${level}: ${why}`; };
  const job = (fit, more = {}) => ({ category: 'job', match: { level: fit }, ...more });
  assert.equal(level({ category: 'shortlist', matches: [{ confidence: 'exact-id' }] }), 'high: your details are in it');
  assert.equal(level({}, [{ status: 'sent', to: 'hr@contoso.example' }]), 'high: from a company you applied to');
  assert.equal(level({ from: 'someone@gmail.com' }, [{ status: 'sent', to: 'hr.contoso@gmail.com' }]), 'general: ', 'a shared mail service is no company');
  assert.equal(level({ category: 'interview', event: { start: at(2), end: at(2.1) } }), 'high: interview');
  assert.equal(level({ category: 'interview', event: { start: at(-2), end: at(-1.9) } }), 'low: its date has passed');
  assert.equal(level({ category: 'test', calendarHint: 'batch' }), 'medium: test for the whole batch');
  assert.equal(level({ category: 'test', change: { status: 'rescheduled', previousStart: at(1) }, event: { start: at(3), end: at(3.1) } }), 'high: moved to a new time');
  assert.equal(level({ category: 'interview', event: { start: at(2), end: at(2.1), status: 'cancelled' } }), 'low: a later email cancelled it');
  assert.deepEqual(['strong', 'partial', 'low'].map(fit => level(job(fit))), ['high: fits you well', 'medium: partly fits you', 'low: does not fit you well']);
  assert.equal(level(job('strong', { eligibilityCheck: { status: 'not-eligible' } })), 'low: you do not meet its criteria');
  assert.equal(level(job('partial', { deadline: { at: at(1.5) } })), 'high: deadline in 1 day');
  assert.equal(level(job('strong', { deadline: { at: at(-1) } })), 'low: its deadline has passed');
  assert.equal(level({ category: 'job', openings: [{ fit: 'some' }, { fit: 'strong' }, { fit: 'strong', eligibilityCheck: { status: 'not-eligible' } }] }), 'high: 1 opening fits you well');
  assert.equal(level({ genuine: { verdict: 'likely-scam' }, category: 'job' }), 'low: looks like a scam');
  assert.equal(level({ category: 'webinar' }), 'general: ');
  assert.deepEqual(inOrder([{ id: 'old', receivedAt: at(-5) }, { id: 'done', receivedAt: at(-1), read: true }, { id: 'new', receivedAt: at(-2) }]).map(item => item.id), ['new', 'old', 'done']);
});

// ---------- Upgrading and names ----------
test('settings of 0.6 become Manual, with the approved addresses kept as "only these"', () => {
  const state = initialState(); state.settings = { ...state.settings, autoSend: true, autoSendTailored: true, allowedRecruiters: ['hr@contoso.example'] };
  upgradeSettings(state);
  assert.deepEqual([state.settings.applications, state.settings.onlyTo, state.settings.undoMinutes, state.settings.dailyCap], ['manual', ['hr@contoso.example'], 10, 15]);
  assert.ok(!('autoSend' in state.settings) && !('allowedRecruiters' in state.settings));
  const before = structuredClone(state); upgradeSettings(state); assert.deepEqual(state, before, 'once is enough');
  assert.deepEqual(validateSettings({ onlyTo: ['@Contoso.example', 'HR@fabrikam.example', 'contoso.example'] }, state.settings).onlyTo, ['contoso.example', 'hr@fabrikam.example']);
});

test('an address is read as it was meant: no header text, no word glued to its end', () => {
  for (const [text, email] of [['hr@contoso.comSubject', 'hr@contoso.com'], ['hr@contoso.comsubject', 'hr@contoso.com'], ['hr@contoso.com.Please', 'hr@contoso.com'], ['hr@contoso.aiWith', 'hr@contoso.ai'], ['HR@Contoso.Com', 'hr@contoso.com'], ['hr@contoso.co.in', 'hr@contoso.co.in'], ['hr@contoso.co.In', 'hr@contoso.co.in'], ['jobs@contoso.community', 'jobs@contoso.community'], ['jobs@contoso.info', 'jobs@contoso.info'], ['hr@contoso.contact', 'hr@contoso.contact'], ['smtp.mailfrom=alex@gmail.com', ''], ['bounce+alex=gmail.com@contoso.com', ''], ['nobody', '']]) assert.equal(writtenAddress(text), email, text);
  assert.deepEqual(recruiterAddresses('Mail your resume to hr@contoso.comSubject: Intern. Or careers/jobs@fabrikam.example.\nspf=pass smtp.mailfrom=someone@northwind.example; header.from=other@northwind.example'), ['hr@contoso.com', 'jobs@fabrikam.example']);
});

test('emails an earlier version misread are read again once, and their unsent applications do not mislead', async () => {
  const run = agent({ mode: 'manual' }); await run.engine.scan('p');
  const [draft] = run.store.read().drafts, [alert] = run.store.read().alerts, other = (id, fields) => ({ ...structuredClone(draft), id, jobKey: id, gmail: null, ...fields });
  await run.store.update(state => {
    delete state.reading;
    state.alerts.push({ ...structuredClone(alert), id: 'list', messageId: 'm-list', role: '', company: '', openings: [{ company: '', role: 'Work From Office', recruiterEmail: 'hr@fabrikam.example' }] }, { ...structuredClone(alert), id: 'notice', messageId: 'm-notice', bounce: { to: 'x@fabrikam.example' } });
    state.drafts = [draft, other('d-title', { alertId: 'list', to: 'hr@fabrikam.example', role: undefined, subject: 'Application for Work From Office - Alex Example' }), other('d-old', { role: undefined, subject: 'Application for the Data & AI Intern Position - Alex Example' }), other('d-glued', { to: 'hr@northwind.comsubject', checkedTo: 'hr@northwind.comsubject' }), other('d-header', { to: 'smtp.mailfrom=alex@gmail.com' }), other('d-notice', { alertId: 'notice' }), other('d-sent', { status: 'sent', to: 'smtp.mailfrom=alex@gmail.com' })];
    assert.equal(upgradeReading(state, new Date(START).toISOString()), true);
    assert.equal(upgradeReading(state, new Date(START).toISOString()), false, 'once is enough');
  });
  const state = run.store.read(), find = id => state.drafts.find(item => item.id === id);
  assert.deepEqual(state.drafts.map(item => item.id), [draft.id, 'd-title', 'd-old', 'd-glued', 'd-sent'], 'what was sent stays');
  assert.deepEqual([find('d-glued').to, find('d-glued').checkedTo], ['hr@northwind.com', 'hr@northwind.com']);
  assert.match(find('d-title').reviewNotes[0], /misread the job title of this email as “Work From Office”/); assert.ok(!find(draft.id).misread && !find('d-old').misread);
  assert.deepEqual(state.accounts.find(item => item.id === 'p').retry, ['m-list'], 'only the misread email is read again');
  // Read again, one email still gives one application, and the new letter takes the place of the marked one.
  const again = { ...state.alerts.find(item => item.id === 'list'), company: 'Fabrikam', role: 'Backend Intern', recruiterEmail: 'hr@fabrikam.example' }, message = { id: 'm-list', threadId: 't', messageId: '<l@mail.example>', from: 'office@uni.ac.in', subject: 'Openings', text: 'Fabrikam is hiring a Backend Intern. Send your resume to hr@fabrikam.example.' };
  const fresh = await run.engine.prepareDraft(again, message);
  assert.notEqual(fresh.id, 'd-title'); assert.ok(!run.store.read().drafts.some(item => item.id === 'd-title'));
  assert.equal((await run.engine.prepareDraft({ ...again, role: 'Backend Developer Intern' }, message)).id, fresh.id, 'other words for the same job make no second application');
});

test('a list never shows an empty name', () => {
  const { summary } = listAnalysis([{ role: '', company: '' }, { role: 'Backend Intern', company: 'Contoso', fit: 'strong' }, { role: '', company: 'Fabrikam' }]);
  assert.equal(summary, 'This email lists 3 openings with an address to apply to: an opening without a clear title, Backend Intern at Contoso and Fabrikam. One fits your profile.');
});

test('a slogan is not a company and praise is not a role', () => {
  for (const slogan of ['🚀 We\'re Hiring', 'We are hiring', 'Join Our Team', 'Urgent Requirement', 'Hiring Alert', 'Exciting Opportunity', 'talented']) assert.equal(companyName(slogan), '', slogan);
  for (const wrong of ['🚀 Hiring: AI Interns', 'Hiring Now', 'Flask or Django', 'Sounds good?']) assert.equal(companyName(wrong), '', wrong);
  for (const wrong of ['Data Science? Start your career', 'motivated candidates passionate about design in', 'Write clean Java and have shipped', 'Work with REST APIs']) assert.equal(roleName(wrong), '', wrong);
  for (const role of ['Build and Release Engineer', 'Analyst (Fresher)', 'Research and Development', 'Design and UX']) assert.equal(roleName(role), role);
  for (const name of ['Great Learning', 'The Souled Store', 'WeWork', 'Contoso Labs']) assert.equal(companyName(name), name);
  assert.equal(companyName('✨ Contoso Labs ✨'), 'Contoso Labs');
  assert.deepEqual(['talented', 'passionate individuals', 'talented Full Stack Developers', 'Creative Director', 'Graduate Engineer Trainee'].map(roleName), ['', '', 'Full Stack Developers', 'Creative Director', 'Graduate Engineer Trainee']);
  assert.equal(companyFromAddress('🚀 We\'re Hiring\nNorthWind builds tools. Mail asha@northwind.example', 'asha@northwind.example'), 'NorthWind'); assert.equal(companyFromAddress('Mail asha@northwind.example', 'asha@northwind.example'), '');
  assert.equal(roleFromText('Contoso is looking for talented\nFull Stack Developer Intern'), 'Full Stack Developer Intern');
  // What stood where a role or a company was expected, and was taken for one.
  for (const wrong of ['6 months', 'On-site💼 Full-time', 'Work From Office', 'Immediate joiner', 'Get ready to learn, explore, and innovate', 'Selection Process', 'Application No', 'ABCFP2464359', 'Regular offer Registration 2027 Batch', 'scheduled for 5th & 6th January 2027 by 08:00 AM', 'If you encounter anyone who claims to offer jobs', 'Design to BOQ Automation', 'LAST YEAR WAS GREAT. THIS YEAR WILL BE', 'AI and SQL Courses', '[image: Winter Fest']) assert.equal(roleName(wrong), '', wrong);
  for (const role of ['QA', 'Data Science', 'Digital Marketing', 'Accountant', 'Staff Nurse', 'Driver', 'Site Supervisor', 'Company Secretary', 'Head of Marketing', 'Member of Technical Staff', 'Software Engineer (AI)', 'Research Associate - HPLC', 'Server Administrator', 'Content Writer']) assert.equal(roleName(role), role);
  assert.deepEqual(['𝗗𝗲𝘃𝗢𝗽𝘀 𝗘𝗻𝗴𝗶𝗻𝗲𝗲𝗿 𝗜𝗻𝘁𝗲𝗿𝗻', 'Embedded Systems Intern to', 'enthusiastic AI/ML Interns with foundational technical'].map(roleName), ['DevOps Engineer Intern', 'Embedded Systems Intern', 'AI/ML Interns']);
  for (const wrong of ['medical device startup) with immediate start', 'research opportunities at a big institute', '🚀 HIRING: Product Intern📍 Pune', '> Follow us: Facebook', 'Base!row 1: S No', '📍 Location: Chennai', '📍 Pune', 'Subject: Application for the Data Position', 'Contoso Campus. Registrations are']) assert.equal(companyName(wrong), '', wrong);
  assert.deepEqual(['Contoso in', 'Fabrikam AI [link]', 'Location Labs', 'Address Health', '3M', 'Contoso Delivery Center (Pune) Private Limited'].map(companyName), ['Contoso', 'Fabrikam AI', 'Location Labs', 'Address Health', '3M', 'Contoso Delivery Center (Pune) Private Limited']);
  const state = { alerts: [{ company: '', role: '', summary: 'This email lists 2 openings with an address to apply to: x.', openings: [{ company: '🚀 We\'re Hiring', role: 'Developer Intern', fit: 'strong' }, { company: 'Contoso', role: 'talented', fit: 'some' }] }] };
  upgradeNames(state);
  assert.equal(state.alerts[0].summary, 'This email lists 2 openings with an address to apply to: Developer Intern and Contoso. One fits your profile, and 1 partly.');
});
