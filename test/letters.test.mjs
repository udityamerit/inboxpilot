// Letters that failed and letters from before: an application never goes to Gmail, or to anyone, with the standard text; its
// letter is tried again; and one that waits with a letter below today's checks gets a better one, with the old one kept.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Automation, correctCompany, groundOpenings } from '../src/automation.mjs';
import { automationApi } from '../src/automation-api.mjs';
import { LETTER_VERSION, checkLetter, writeApplication } from '../src/application-writer.mjs';
import { wrongCompany } from '../src/agent/letters.mjs';
import { jobAddress } from '../src/agent/routing.mjs';
import { AppError } from '../src/errors.mjs';
import { SCOPES } from '../src/google.mjs';
import { addLinks, borrowedClaims, copiedRun, entriesOf, kindsIn, knownAlready, misplaced, polish, properSubject, readAI, repeatedRun, requirements, roleForOne, shows, smallMistakes, standsWithout, strangeNames, studying, titleIn, vocabulary, workFor, wrongGreeting } from '../src/letter-facts.mjs';
import { hash } from '../src/mail.mjs';
import { MemoryStore, initialState } from '../src/store.mjs';
import { linksOnce, linksTwice } from '../src/signature.mjs';
import { SyntheticDrafts, withDrafts } from '../eval/drafts.mjs';
import { employerOf, groundPositions, matchPosition, ownPosition, positionNotes, severalLikely } from '../src/pipeline/positions.mjs';

const START = Date.parse('2026-12-07T06:00:00Z'), MINUTE = 60000, NAME = 'Alex Example', SIGN = `Best regards,\n${NAME}`;
const GOOD = `Dear Contoso Hiring Team,

I am applying for the Backend Intern role at Contoso. The role asks for Python services and careful data handling, and my project Tracker prepares me for both.

Tracker is a Flask app that records daily tasks. I designed its small interface, stored every record with checks on what comes in, and wrote tests before I changed a query. When the first people used it, I looked at their real requests and made the slowest screen answer at once.

Working on it taught me to begin with the simplest version, to measure before I improve anything and to ask early when a requirement is unclear. I documented each endpoint, so that a classmate could build a second screen on top of it without asking me how it works.

I would bring the same habits to your team: clear services, honest error messages and code that others can read. I follow the conventions of a code base, accept a review as help and leave a file a little easier to read than I found it. I look forward to learning from the people who run these systems every day.

My resume is attached. Thank you for your time and consideration.`;
const STANDARD = `Hello,\n\nI am interested in the Backend Intern opportunity at Contoso. Please find my resume attached for your review.\n\nThank you,\n${NAME}`;
const OLD_NOTE = 'A tailored letter could not be written (Your AI model took too long) so this draft uses your approved template.';
const slow = () => { throw new AppError('TIMEOUT', 'Your AI model took too long to answer.'); };

// `positions` answers the question which positions a post offers; `reads` holds those questions.
function desk({ write = () => GOOD, positions = () => [], settings = {}, drafts = [], text = 'Contoso is hiring a Backend Intern. Python and Flask required. Send your resume to hr@contoso.example.' } = {}) {
  const clock = { now: START }, asked = [], reads = [], problems = [], state = initialState(), bytes = Buffer.from('Alex Example\nB.Tech, expected May 2027\nPython, Flask\nTracker – Flask app for daily tasks'), at = new Date(START).toISOString();
  state.profile = { name: NAME, email: 'alex@example.com', identity: '', persona: 'student', skills: 'Python, Flask', projects: 'Tracker: a Flask app for daily tasks.', interests: 'Backend Intern', confirmed: true, hub: {} };
  state.settings = { ...state.settings, model: 'local', applications: 'manual', signature: SIGN, notifications: false, resumeId: 'r1', resumePick: 'always', ...settings };
  state.accounts = [{ id: 'p', email: 'alex@gmail.com', enabled: true, scopes: [SCOPES.read, SCOPES.compose], tokens: { refresh_token: 'x' } }];
  state.attachments = [{ id: 'r1', name: 'resume.pdf', mimeType: 'application/pdf', data: bytes.toString('base64'), size: bytes.length, text: bytes.toString(), sha256: hash(bytes), approved: true, tags: '' }];
  state.alerts = [{ id: 'a1', accountId: 'p', messageId: 'm1', category: 'job', importance: 'high', company: 'Contoso', role: 'Backend Intern', recruiterEmail: 'hr@contoso.example', skills: ['Python', 'Flask'], subject: 'Backend Intern', from: 'hr@contoso.example', summary: 'A job.', receivedAt: at, createdAt: at, resumeSuggestions: [], openings: [], matches: [], attachmentNotes: [], links: [] }];
  state.drafts = drafts.map(draft => ({ jobKey: draft.id, accountId: 'p', inboxId: 'p', alertId: 'a1', to: 'hr@contoso.example', checkedTo: 'hr@contoso.example', company: 'Contoso', role: 'Backend Intern', source: 'recruiter', mode: 'manual', subject: `Application for Backend Intern - ${NAME}`, threadId: '', messageId: '', attachmentIds: ['r1'], resumeBy: 'app', status: 'review', sendAt: '', createdAt: at, reviewNotes: [], letterNotes: [], checks: [], held: [], gmail: null, approval: null, ...draft }));
  const message = { threadId: 't', subject: 'Backend Intern', from: 'hr@contoso.example', replyTo: 'hr@contoso.example', messageId: '<m1@mail.example>', text, receivedAt: at, attachments: [], calendars: [] };
  const mail = withDrafts({ listMessages: async () => ({ messages: [] }), message: async (_account, id) => { mail.reads++; if (mail.offline) throw mail.offline; return { id, ...message }; } }, new SyntheticDrafts({ now: () => clock.now })); mail.reads = 0;
  const provider = { running: true, started: 0, inspect: async () => ({ running: provider.running, models: [] }), start: async () => { provider.started++; provider.running = true; }, embeddingModel: async () => null, generate: async request => { if (request.schema?.properties?.positions) { reads.push(request); return { model: 'local', text: JSON.stringify({ positions: await positions(reads.length) }) }; } asked.push(request); return { model: 'local', text: JSON.stringify({ subject: 'Application', body: await write(asked.length, request) }) }; } };
  const store = new MemoryStore(state), engine = new Automation({ store, google: { forget() {} }, mail, provider, now: () => clock.now, notify: async () => {} });
  engine.health = { problem: (...about) => problems.push(about), time() {} };
  const draft = (id = '') => store.read().drafts.find(item => !id || item.id === id);
  // Every few seconds in the running app; the letters it starts are awaited here.
  const beat = async (minutes = 0) => { clock.now += minutes * MINUTE; await engine.pulse(); await engine.letters.working; };
  return { store, engine, mail, box: mail.box, clock, asked, reads, problems, provider, draft, beat, api: (path, input = {}) => automationApi(path, input, engine), inGmail: async id => mail.draft('p', draft(id).gmail.id) };
}

// ---------- A letter that fails ----------
test('when the model fails, the application waits without the standard text in Gmail, cannot be sent, and is tried again by itself', async () => {
  const run = desk({ write: count => count === 1 ? slow() : GOOD });
  const first = await run.engine.draftForAlert('a1');
  assert.deepEqual([first.tailored, first.unwritten.tries, first.gmail, run.box.calls.create], [false, 1, null, 0]); assert.match(first.unwritten.why, /took too long/);
  assert.equal(+new Date(first.unwritten.next), START + 2 * MINUTE); assert.deepEqual(run.problems.map(([area]) => area), ['letters'], 'the problem report knows about it');
  // Not in Gmail through any other way either, and never sent, also not by a click.
  await run.engine.outbox.sync({ force: true }); assert.equal(run.box.calls.create, 0);
  const { hash: seen } = await run.api('/api/drafts/preview', { id: first.id });
  await assert.rejects(run.engine.sendDraft(first.id, seen), /not written yet/); assert.equal(run.box.sent.length, 0);
  await run.beat(1); assert.equal(run.asked.length, 1, 'not before its time');
  await run.beat(1);
  const ready = run.draft();
  assert.deepEqual([ready.tailored, ready.unwritten, ready.letterNotes, run.box.calls.create], [true, undefined, [], 1]); assert.match(ready.body, /^Dear Contoso Hiring Team,[\s\S]+Best regards,\nAlex Example$/);
  assert.equal(ready.subject, 'Re: Backend Intern', 'an answer in the recruiter’s conversation keeps its subject'); assert.equal((await run.inGmail()).body.replace(/\s+/g, ' ').trim(), ready.body.replace(/\s+/g, ' ').trim()); assert.equal(run.box.sent.length, 0);
  assert.equal(run.asked[1].timeoutMs, 600_000, 'a slow computer gets more time at the second try'); assert.ok(run.asked[0].timeoutMs < 600_000);
});

test('it is tried less and less often, stops after six times, and gets one more try when InboxPilot starts or you ask', async () => {
  let works = false; const run = desk({ write: () => works ? GOOD : slow() });
  await run.engine.draftForAlert('a1');
  const waits = []; for (let turn = 0; turn < 5; turn++) { waits.push((+new Date(run.draft().unwritten.next) - run.clock.now) / MINUTE); await run.beat(waits.at(-1)); }
  assert.deepEqual(waits, [2, 10, 30, 120, 360]); assert.equal(run.asked.length, 6); assert.deepEqual([run.draft().unwritten.tries, run.draft().unwritten.next], [6, '']);
  await run.beat(5000); assert.equal(run.asked.length, 6, 'it stops by itself');
  await run.engine.initialize(); await run.beat(); assert.equal(run.asked.length, 7); assert.equal(run.draft().unwritten.next, '');
  works = true; await run.api('/api/drafts/write', { id: run.draft().id }); await run.engine.letters.working;
  assert.equal(run.draft().tailored, true); await assert.rejects(run.api('/api/drafts/write', { id: run.draft().id }), { code: 'DRAFT_STATE' });
});

test('an answer that is no letter is asked for once more at once; a model that does not run is started', async () => {
  const run = desk({ write: count => count === 1 ? 'Hello, I am interested.' : GOOD });
  const draft = await run.engine.draftForAlert('a1');
  assert.equal(draft.tailored, true); assert.equal(run.asked.length, 2); assert.match(run.asked[1].messages.at(-1).content, /not a complete letter/);
  const off = desk({ write: () => { if (!off.provider.running) throw new AppError('OLLAMA_OFFLINE', 'Ollama is not running.'); return GOOD; } }); off.provider.running = false;
  assert.equal((await off.engine.draftForAlert('a1')).unwritten.tries, 1);
  await off.beat(2); assert.equal(off.provider.started, 1); assert.equal(off.draft().tailored, true);
});

test('Gmail out of reach costs no try, a deleted email ends them, and another account’s letters wait', async () => {
  const run = desk({ write: count => count === 1 ? slow() : GOOD }); await run.engine.draftForAlert('a1');
  run.mail.offline = new AppError('GOOGLE_OFFLINE', 'Google cannot be reached.'); await run.beat(2);
  assert.deepEqual([run.draft().unwritten.tries, run.asked.length], [1, 1]); assert.equal(+new Date(run.draft().unwritten.next), run.clock.now + 10 * MINUTE);
  run.mail.offline = Object.assign(new AppError('GOOGLE_API', 'Not found'), { httpStatus: 404 }); await run.beat(10);
  assert.equal(run.draft().unwritten.next, ''); assert.match(run.draft().unwritten.why, /deleted from Gmail/);
  const other = desk({ write: count => count === 1 ? slow() : GOOD }); await other.engine.draftForAlert('a1');
  await other.store.update(state => { state.accounts.push({ ...state.accounts[0], id: 'q', email: 'other@gmail.com' }); state.settings.account = 'q'; });
  await other.beat(2); assert.equal(other.asked.length, 1); await other.store.update(state => { state.settings.account = 'all'; }); await other.beat(); assert.equal(other.draft().tailored, true);
});

test('writing the letter yourself ends the waiting; asking for the job again writes it now; closing stops the one under way', async () => {
  const run = desk({ write: slow }), { id } = await run.engine.draftForAlert('a1'), save = body => run.api('/api/drafts/update', { id, to: 'hr@contoso.example', subject: 'Backend Intern', body, attachmentIds: ['r1'] });
  await save(run.draft().body); assert.ok(run.draft().unwritten, 'another address or subject is no letter');
  const { hash: seen } = await save(`${GOOD}\n\n${SIGN}`); assert.equal(run.draft().unwritten, undefined); assert.equal(run.box.calls.create, 1);
  await run.engine.sendDraft(id, seen); assert.equal(run.box.sent.length, 1);
  const again = desk({ write: count => count === 1 ? slow() : GOOD }); await again.engine.draftForAlert('a1'); await again.engine.draftForAlert('a1');
  assert.equal(again.store.read().drafts.length, 1); assert.equal(again.draft().tailored, true);
  const closing = desk({ write: (count, request) => count === 1 ? slow() : new Promise((_, reject) => request.signal.addEventListener('abort', () => reject(new AppError('CANCELLED', 'Request cancelled.')))) });
  await closing.engine.draftForAlert('a1'); closing.clock.now += 2 * MINUTE; await closing.engine.pulse(); await new Promise(resolve => setTimeout(resolve, 20));
  assert.deepEqual(closing.engine.publicState().writing, [closing.draft().id]); await closing.engine.stop(); assert.equal(closing.draft().unwritten.tries, 1, 'being closed is not a failed try');
});

test('in Automatic mode an application is judged only once its letter is written; one from before an update waits for you', async () => {
  const run = desk({ write: count => count === 1 ? slow() : GOOD, settings: { applications: 'automatic', undoMinutes: 10 } }), alert = run.store.read().alerts[0], { view, job, source } = await run.engine.jobOf(alert, '');
  const draft = await run.engine.prepareDraft(view, job, { source }); assert.equal(draft.mode, 'automatic'); assert.equal(run.draft().status, 'review');
  await run.beat(2); const ready = run.draft(); assert.equal(ready.unwritten, undefined); assert.ok(ready.gates?.length === 11, 'the eleven checks ran'); assert.equal(ready.gates.find(gate => gate.id === 'letter').ok, true);
  const old = desk({ settings: { applications: 'automatic' }, drafts: [{ id: 'd1', mode: 'automatic', body: STANDARD, tailored: false, reviewNotes: [OLD_NOTE], held: ['No letter could be written for this job; it holds your standard text.'] }] });
  await old.engine.initialize(); await old.beat(); await old.beat(60); assert.deepEqual([old.draft().tailored, old.draft().status, old.draft().held, old.box.sent.length], [true, 'review', [], 0]);
});

// ---------- Applications from before ----------
test('a waiting application with the standard text gets a real letter in the same Gmail draft; one you changed is left alone', async () => {
  const run = desk({ drafts: [{ id: 'd1', body: STANDARD, tailored: false, reviewNotes: [OLD_NOTE, 'Check the address.'] }, { id: 'd2', alertId: 'a1', body: `${STANDARD} `, tailored: false, yours: true, reviewNotes: [OLD_NOTE] }] });
  await run.engine.outbox.place('d1'); await run.engine.outbox.place('d2'); const { id: gmail } = run.draft('d1').gmail;
  await run.engine.initialize(); await run.beat();
  const draft = run.draft('d1'); assert.deepEqual([draft.tailored, draft.unwritten, draft.reviewNotes, draft.gmail.id], [true, undefined, ['Check the address.'], gmail]);
  assert.match((await run.inGmail('d1')).body, /^Dear Contoso Hiring Team,/); assert.match(run.draft('d2').body, /^Hello,\n\nI am interested/); assert.equal(run.draft('d2').unwritten, undefined); assert.equal(run.box.sent.length, 0);
});

test('a letter below today’s checks is written again and the old one kept; one that passes, or that you changed, stays', async () => {
  const weak = `${GOOD.replace('My resume is attached.', 'I recently graduated. My resume is attached.')}\n\n${SIGN}`, fine = `${GOOD}\n\n${SIGN}`;
  const run = desk({ drafts: [{ id: 'weak', tailored: true, body: weak }, { id: 'fine', tailored: true, body: fine }, { id: 'mine', tailored: true, body: weak, yours: true }] });
  for (const id of ['weak', 'fine', 'mine']) await run.engine.outbox.place(id);
  const before = run.box.calls.update; await run.beat();
  assert.equal(run.asked.length, 1, 'only the weak one is written again'); assert.doesNotMatch(run.draft('weak').body, /graduated/); assert.equal(run.draft('weak').earlier.body, weak); assert.equal(run.box.calls.update, before + 1);
  assert.deepEqual([run.draft('fine').body, run.draft('fine').letterVersion, run.draft('fine').earlier], [fine, LETTER_VERSION, undefined]); assert.equal(run.draft('mine').body, weak);
  await run.beat(10); assert.equal(run.asked.length, 1, 'and only once');
  // Back to the letter before, and forward again.
  await run.api('/api/drafts/earlier', { id: 'weak' }); assert.equal(run.draft('weak').body, weak); assert.match((await run.inGmail('weak')).body, /recently graduated/); assert.equal(run.draft('weak').earlier.newer, true);
  await run.api('/api/drafts/earlier', { id: 'weak' }); assert.doesNotMatch(run.draft('weak').body, /graduated/); await run.beat(10); assert.equal(run.asked.length, 1);
});

test('a new letter that is no better is thrown away, and what you change in Gmail meanwhile wins', async () => {
  const weak = `${GOOD.replace('My resume is attached.', 'I recently graduated. My resume is attached.')}\n\n${SIGN}`;
  const worse = desk({ write: () => `${GOOD} I recently graduated and led 900 people.`, drafts: [{ id: 'd', tailored: true, body: weak }] }); await worse.engine.outbox.place('d'); await worse.beat();
  assert.equal(worse.draft().body, weak); assert.equal(worse.draft().earlier, undefined); assert.match(worse.draft().reviewNotes.join(' '), /you have graduated/); const count = worse.asked.length; await worse.beat(10); assert.equal(worse.asked.length, count);
  // You change the draft in Gmail while the new letter is being written: yours stays, here and there.
  const mine = weak.replace('My resume is attached.', 'I would be glad to show it. My resume is attached.');
  for (const drafts of [[{ id: 'd', tailored: true, body: weak }], [{ id: 'd', tailored: false, body: STANDARD, reviewNotes: [OLD_NOTE] }]]) {
    const run = desk({ write: () => { run.box.edit(run.draft().gmail.id, { body: mine }); return GOOD; }, drafts });
    await run.engine.outbox.place('d'); await run.engine.initialize(); await run.beat();
    assert.ok(run.asked.length >= 1); assert.match(run.draft().body, /glad to show it/); assert.match(JSON.stringify(await run.inGmail()), /glad to show it/); assert.deepEqual([run.draft().unwritten, run.draft().earlier], [undefined, undefined]);
    const count = run.asked.length; await run.beat(60); assert.equal(run.asked.length, count, 'and it is not written again');
  }
});

test('a draft Google asks about, or one on a list you are asked to confirm, stays as you see it there', async () => {
  const weak = `${GOOD.replace('My resume is attached.', 'I recently graduated. My resume is attached.')}\n\n${SIGN}`, run = desk({ drafts: [{ id: 'd', tailored: true, body: weak }] });
  await run.engine.outbox.place('d'); await run.store.update(state => { state.drafts[0].google = { message: 'OK?', options: [] }; }); await run.beat(); assert.equal(run.asked.length, 0);
  await run.store.update(state => { state.drafts[0].google = null; }); assert.deepEqual(run.engine.letters.due(), { id: 'd', kind: 'check' });
  const command = status => run.store.update(state => { state.commands = [{ id: 'c', status, list: [{ id: 'd' }], jobs: [] }]; });
  await command('confirm'); assert.equal(run.engine.letters.due(), null); assert.equal(run.draft().body, weak);
  await command('done'); assert.deepEqual(run.engine.letters.due(), { id: 'd', kind: 'check' });
});

// ---------- One email, several jobs ----------
const TWO = 'Contoso is hiring a Backend Intern. Python and Flask required. Send your resume to hr@contoso.example.\n\nFabrikam is hiring a Data Intern. Python and Flask required. Send your resume to jobs@fabrikam.example.';
const OTHER = GOOD.replaceAll('Contoso', 'Fabrikam').replaceAll('Backend Intern', 'Data Intern'), fabrikam = { to: 'jobs@fabrikam.example', company: undefined, role: undefined, tailored: true, subject: `Application for Data Intern - ${NAME}` };
// An email with two jobs. The model answers the first job it is shown, as the real one does.
async function twoJobs(drafts) {
  const run = desk({ text: TWO, drafts, write: (_count, request) => /Contoso/.test(JSON.stringify(request.messages)) ? GOOD : OTHER });
  await run.store.update(state => { Object.assign(state.alerts[0], { company: '', role: '', recruiterEmail: '', skills: [], openings: [{ company: 'Contoso', role: 'Backend Intern', recruiterEmail: 'hr@contoso.example', skills: ['Python', 'Flask'] }, { company: 'Fabrikam', role: 'Data Intern', recruiterEmail: 'jobs@fabrikam.example', skills: ['Python', 'Flask'] }] }); });
  for (const draft of drafts) if (!draft.unwritten) await run.engine.outbox.place(draft.id);
  return run;
}

test('a letter from an early version is written again for its own job, not for the first one in the email', async () => {
  const weak = `${OTHER.replace('My resume is attached.', 'I recently graduated. My resume is attached.')}\n\n${SIGN}`;
  const run = await twoJobs([{ id: 'old', ...fabrikam, checkedTo: undefined, body: weak }, { id: 'new', ...fabrikam, checkedTo: 'jobs@fabrikam.example', body: weak }]); await run.beat();
  for (const id of ['old', 'new']) { assert.match(run.draft(id).body, /^Dear Fabrikam Hiring Team,/, id); assert.doesNotMatch(`${run.draft(id).subject} ${run.draft(id).body}`, /Contoso|Backend|graduated/, id); assert.equal(run.draft(id).earlier.body, weak); assert.match((await run.inGmail(id)).body, /Fabrikam/); }
  assert.ok(run.asked.length); for (const request of run.asked) assert.doesNotMatch(JSON.stringify(request.messages), /Contoso/, 'the model sees only the job the letter answers');
  assert.deepEqual(await run.engine.recheckLetter({ ...run.draft('old'), body: `${OTHER}\n\n${SIGN}` }), [], 'a change of yours is checked for that job too'); assert.equal(run.box.sent.length, 0);
});

test('letters 0.11.4 wrote for another job in the same email go back to the one before, also on a list; yours stay', async () => {
  const right = `${OTHER}\n\n${SIGN}`, wrong = `${GOOD}\n\n${SIGN}`, earlier = { subject: fabrikam.subject, body: right, notes: [], writer: 'local', signedWith: '', at: new Date(START).toISOString() };
  const harmed = { ...fabrikam, checkedTo: undefined, subject: `Application for Backend Intern - ${NAME}`, body: wrong, letterVersion: 2, earlier };
  const run = await twoJobs([{ id: 'a', ...harmed }, { id: 'listed', ...harmed }, { id: 'edited', ...harmed }, { id: 'chosen', ...harmed, yours: true }, { id: 'fine', ...harmed, checkedTo: 'jobs@fabrikam.example', body: right, subject: fabrikam.subject }]);
  await run.store.update(state => { state.commands = [{ id: 'c', status: 'confirm', list: [{ id: 'listed' }], jobs: [] }]; });
  const mine = wrong.replace('My resume is attached.', 'I would be glad to show it. My resume is attached.'); run.box.edit(run.draft('edited').gmail.id, { body: mine });
  await run.beat();
  for (const id of ['a', 'listed']) { assert.deepEqual([run.draft(id).body, run.draft(id).subject, run.draft(id).earlier], [right, fabrikam.subject, undefined], id); assert.match((await run.inGmail(id)).body, /^Dear Fabrikam/, id); assert.doesNotMatch((await run.inGmail(id)).body, /Contoso/, id); }
  assert.equal(run.draft('a').letterVersion, LETTER_VERSION); assert.match(run.draft('edited').body, /glad to show it/); assert.equal(run.draft('chosen').body, wrong); assert.equal(run.draft('fine').earlier.body, right);
  assert.match(JSON.stringify(run.store.read()), /2 waiting applications got the earlier letter back/); assert.deepEqual([run.asked.length, run.box.sent.length], [0, 0]);
});

test('where the job of a letter cannot be told, the letter stays; a missing one says why', async () => {
  const weak = `${OTHER.replace('My resume is attached.', 'I recently graduated. My resume is attached.')}\n\n${SIGN}`, lost = { ...fabrikam, to: 'someone@else.example', checkedTo: undefined };
  const run = await twoJobs([{ id: 'kept', ...lost, body: weak }, { id: 'missing', ...lost, body: STANDARD, tailored: false, unwritten: { tries: 0, why: '', next: new Date(START).toISOString() } }]); await run.beat();
  assert.deepEqual([run.draft('kept').body, run.draft('kept').earlier, run.asked.length], [weak, undefined, 0]); assert.match(run.draft('missing').unwritten.why, /lists several jobs/); assert.equal(run.draft('missing').gmail, null);
  const alert = run.store.read().alerts[0], told = draft => jobAddress(draft, alert);
  assert.deepEqual([told({ to: 'jobs@fabrikam.example' }), told({ to: 'x@y.example' }), told({ to: 'x@y.example', checkedTo: 'hr@contoso.example' }), told({ to: '', checkedTo: '' }), jobAddress({ to: 'x@y.example' }, { openings: [] })], ['jobs@fabrikam.example', null, 'hr@contoso.example', '', '']);
  assert.match(wrongCompany({ subject: '', body: GOOD }, alert, 'jobs@fabrikam.example').join(), /written to Contoso, but this job is at Fabrikam/); assert.deepEqual(wrongCompany({ subject: '', body: OTHER }, alert, 'jobs@fabrikam.example'), []); assert.deepEqual(wrongCompany({ subject: '', body: 'Dear Hiring Team,' }, alert, 'jobs@fabrikam.example'), []);
});

test('a letter moved to another position of the same post comes back and stays with it; the one you chose stays', async () => {
  const text = 'Contoso hires two trainees: Trainee AI / ML and Trainee - Full Stack. Python and Flask required. Send your resume to hr@contoso.example.', letter = role => `${GOOD.replace('Backend Intern', role)}\n\n${SIGN}`;
  const first = `Application for Trainee AI / ML - ${NAME}`, earlier = { subject: first, body: letter('Trainee AI / ML').replace('My resume is attached.', 'I recently graduated. My resume is attached.'), notes: [], writer: 'local', signedWith: '', at: new Date(START).toISOString() };
  const moved = { tailored: true, role: '', subject: `Application for Trainee - Full Stack - ${NAME}`, body: letter('Trainee - Full Stack'), letterVersion: 3, earlier };
  const run = desk({ text, drafts: [{ id: 'moved', ...moved }, { id: 'chosen', ...moved, yours: true }, { id: 'same', ...moved, subject: `Application for Trainee AI/ML - ${NAME}` }], write: (_count, request) => GOOD.replace('Backend Intern', JSON.parse(request.messages[1].content).extractedFromJobEmail.role || 'Trainee - Full Stack') });
  await run.store.update(state => { state.alerts[0].role = ''; }); for (const id of ['moved', 'chosen', 'same']) await run.engine.outbox.place(id);
  await run.beat();
  const draft = run.draft('moved'); assert.equal(draft.subject, first); assert.match(draft.body, /for the Trainee AI \/ ML role/); assert.doesNotMatch(draft.body, /graduated/); assert.equal(draft.earlier.body, earlier.body); assert.match((await run.inGmail('moved')).body, /Trainee AI \/ ML/); assert.equal(run.asked.length, 1);
  assert.match(run.draft('chosen').subject, /Full Stack/); assert.match(run.draft('same').body, /Full Stack/); assert.match(JSON.stringify(run.store.read()), /1 waiting application got the earlier letter back/); assert.equal(run.box.sent.length, 0);
  await run.beat(60); assert.equal(run.asked.length, 1, 'and only once');
});

// ---------- Posts with several positions ----------
const TRAINEES = `Contoso is hiring!

Trainee AI / ML
Skills: Python, Machine Learning, LLMs
You train models and test them.

Trainee - Full Stack
Skills: HTML5, React.js, Node.js, Express.js, Python
You build pages and services.

Send your resume to hr@contoso.example.`;
const POSITIONS = [{ title: 'Trainee AI / ML', skills: ['Python', 'Machine Learning', 'LLMs'] }, { title: 'Trainee - Full Stack', skills: ['HTML5', 'React.js', 'Node.js', 'Express.js', 'Python'] }];
const OPENING = 'The role asks for Python services and careful data handling, and my project Tracker prepares me for both.';
const AI = GOOD.replace('Backend Intern', 'Trainee AI / ML').replace(OPENING, 'The role asks for Python and machine learning, and my project Tracker prepares me for this work.').replace('I look forward to learning from the people who run these systems every day.', 'In this role I would be learning LLMs from the people who run them every day.');
const LEANS = AI.replace('In this role I would be learning LLMs', 'In this role I would be learning Node.js and Express.js');
const promptOf = request => JSON.parse(request.messages[1].content), noRole = run => run.store.update(state => { Object.assign(state.alerts[0], { role: '', skills: ['HTML5', 'React.js', 'Node.js', 'Express.js', 'Python'] }); });

test('a post with several positions is read once, and a new letter is written from the text and skills of the best one', async () => {
  const run = desk({ text: TRAINEES, positions: () => POSITIONS, write: () => AI }); await noRole(run);
  const draft = await run.engine.draftForAlert('a1'), [request] = run.asked, prompt = promptOf(request);
  assert.equal(run.reads.length, 1); assert.equal(run.asked.length, 1); assert.equal(run.reads[0].numCtx, request.numCtx, 'the model is not loaded again in between');
  assert.deepEqual(prompt.extractedFromJobEmail.requiredSkills, ['Python', 'Machine Learning', 'LLMs']); assert.equal(prompt.extractedFromJobEmail.role, 'Trainee AI / ML');
  assert.match(prompt.jobEmail, /train models/); assert.match(prompt.jobEmail, /hr@contoso\.example/); assert.doesNotMatch(prompt.jobEmail, /Full Stack|Node\.js|build pages/); assert.match(prompt.onlyThisPosition, /Trainee - Full Stack.*Node\.js/); assert.equal(prompt.ifSeveralPositions, undefined);
  assert.deepEqual(draft.letterNotes, []); assert.match(draft.body, /for the Trainee AI \/ ML role/);
  // The card, the application's key and what is stored about the job stay as they were.
  const [alert] = run.store.read().alerts; assert.deepEqual([alert.role, draft.role, alert.skills.length], ['', '', 5]); assert.deepEqual(alert.positions, POSITIONS);
  assert.equal((await run.engine.draftForAlert('a1')).id, draft.id); assert.equal(run.reads.length, 1); assert.equal(run.box.sent.length, 0);
});

test('a waiting letter that leans on another position is written again for its own; others, and yours, stay word for word', async () => {
  const subject = `Application for Trainee AI / ML - ${NAME}`, old = { tailored: true, role: '', letterVersion: 4, subject }, leans = `${LEANS}\n\n${SIGN}`, fine = `${AI}\n\n${SIGN}`;
  const run = desk({ text: TRAINEES, positions: () => POSITIONS, write: () => AI, drafts: [{ id: 'leans', ...old, body: leans }, { id: 'fine', ...old, body: fine }, { id: 'mine', ...old, body: leans, yours: true }] }); await noRole(run);
  for (const id of ['leans', 'fine', 'mine']) await run.engine.outbox.place(id);
  await run.beat();
  const draft = run.draft('leans'); assert.equal(run.reads.length, 1); assert.equal(run.asked.length, 1); assert.equal(draft.subject, subject); assert.match(draft.body, /learning LLMs/); assert.doesNotMatch(draft.body, /Node\.js|Express/); assert.deepEqual(draft.letterNotes, []); assert.equal(draft.earlier.body, leans);
  assert.match((await run.inGmail('leans')).body, /learning LLMs/); assert.deepEqual([run.draft('fine').body, run.draft('fine').earlier, run.draft('fine').letterVersion], [fine, undefined, LETTER_VERSION]); assert.equal(run.draft('mine').body, leans);
  await run.beat(60); assert.deepEqual([run.reads.length, run.asked.length, run.box.sent.length], [1, 1, 0]);
  // Also where the post cannot be parted, and its text names the skills of both.
  const list = desk({ text: 'Contoso hires:\n- Trainee AI / ML\n- Trainee - Full Stack\nPython, Machine Learning, LLMs for the first; HTML5, React.js, Node.js, Express.js, Python for the second.\nMail your resume to hr@contoso.example', positions: () => POSITIONS, write: () => AI, drafts: [{ id: 'leans', ...old, body: leans }, { id: 'other', ...old, body: `${AI.replace('Trainee AI / ML', 'Trainee - Full Stack')}\n\n${SIGN}` }] }); await noRole(list);
  for (const id of ['leans', 'other']) await list.engine.outbox.place(id); await list.beat();
  assert.match(promptOf(list.asked[0]).jobEmail, /Node\.js/); assert.match(list.draft('leans').body, /learning LLMs/); assert.match(list.draft('other').body, /for the Trainee AI \/ ML role/); assert.equal(list.asked.length, 2);
});

test('a letter stays with the position it names, also when another one suits you better', async () => {
  const run = desk({ text: TRAINEES, positions: () => POSITIONS, drafts: [{ id: 'd', tailored: true, role: '', letterVersion: 4, subject: `Application for Trainee - Full Stack - ${NAME}`, body: `${AI.replaceAll('Trainee AI / ML', 'Trainee - Full Stack')}\n\n${SIGN}` }], write: () => AI.replaceAll('Trainee AI / ML', 'Trainee - Full Stack').replace('Python and machine learning', 'Python and HTML5').replace('learning LLMs', 'learning Node.js') }); await noRole(run);
  await run.engine.outbox.place('d'); await run.beat();
  const prompt = promptOf(run.asked[0]); assert.equal(prompt.extractedFromJobEmail.role, 'Trainee - Full Stack'); assert.match(prompt.jobEmail, /build pages/); assert.doesNotMatch(prompt.jobEmail, /train models/);
  assert.match(run.draft().subject, /Full Stack/); assert.match(run.draft().body, /learning Node\.js/); assert.doesNotMatch(run.draft().body, /LLMs/);
});

test('a letter 0.11.6 checked stays word for word where its post offers one position, also with something left to say about it', async () => {
  const weak = `${GOOD.replace('My resume is attached.', 'I recently graduated. My resume is attached.')}\n\n${SIGN}`, notes = ['Something to look at.'];
  const run = desk({ drafts: [{ id: 'd', tailored: true, letterVersion: 4, body: weak, letterNotes: notes, reviewNotes: notes }] }); await run.engine.outbox.place('d'); const before = run.box.calls.update; await run.beat();
  assert.deepEqual([run.draft().body, run.draft().letterNotes, run.draft().letterVersion, run.asked.length, run.reads.length, run.box.calls.update], [weak, notes, LETTER_VERSION, 0, 0, before]);
});

test('without a reading of the positions a new letter is written from the whole post, and a waiting one is looked at again later', async () => {
  const run = desk({ text: TRAINEES, positions: slow, write: () => GOOD }); await noRole(run); const draft = await run.engine.draftForAlert('a1');
  assert.equal(draft.tailored, true); assert.match(promptOf(run.asked[0]).jobEmail, /build pages/); assert.match(promptOf(run.asked[0]).ifSeveralPositions, /more than one position/); assert.equal(run.store.read().alerts[0].positions, undefined, 'it is asked again next time');
  const leans = `${LEANS}\n\n${SIGN}`, later = desk({ text: TRAINEES, positions: count => count === 1 ? slow() : POSITIONS, write: () => AI, drafts: [{ id: 'd', tailored: true, role: '', letterVersion: 4, subject: `Application for Trainee AI / ML - ${NAME}`, body: leans }] }); await noRole(later); await later.engine.outbox.place('d');
  await later.beat(); assert.deepEqual([later.draft().body, later.draft().again.tries, later.draft().letterVersion], [leans, 1, 4]); await later.beat(2); assert.match(later.draft().body, /learning LLMs/);
});

test('in a list of openings the positions are read inside one post, and kept with it', async () => {
  const text = `1. Fabrikam\nData Intern\nSkills: SQL, Excel\nSend your resume to jobs@fabrikam.example.\n\n2. ${TRAINEES}`, run = desk({ text, positions: () => POSITIONS, write: () => AI });
  await run.store.update(state => { state.alerts[0].openings = [{ recruiterEmail: 'jobs@fabrikam.example', company: 'Fabrikam', role: 'Data Intern', skills: ['SQL', 'Excel'], applyByEmail: true, fit: 'some' }, { recruiterEmail: 'hr@contoso.example', company: 'Contoso', role: '', skills: ['HTML5', 'React.js', 'Node.js'], applyByEmail: true, fit: 'some' }]; });
  await run.engine.draftForAlert('a1', 'hr@contoso.example');
  assert.doesNotMatch(run.reads[0].messages[1].content, /Fabrikam|SQL/); const [alert] = run.store.read().alerts; assert.deepEqual([alert.positions, alert.openings[0].positions, alert.openings[1].positions], [undefined, undefined, POSITIONS]);
  assert.match(promptOf(run.asked[0]).jobEmail, /^Trainee AI \/ ML at Contoso\n/); await run.engine.draftForAlert('a1', 'jobs@fabrikam.example'); assert.equal(run.reads.length, 1, 'a post that names one role is not asked about');
});

// The text before one address can hold the post of another company, whose own way to apply is a form.
const MIXED = `Fabrikam Robotics Lab is looking for interns.

Robotics Intern
Skills: motion planning, robot kinematics, reinforcement learning
Apply through the form on our page.

Contoso is hiring for two positions.

Agentic AI Intern
Skills: Python, LLMs, Automation

AI Engineer
Skills: Python or Java, Machine Learning, Debugging

Send your resume to hr@contoso.example.`;
const THREE = [{ title: 'Robotics Intern', skills: ['motion planning', 'robot kinematics', 'reinforcement learning'] }, { title: 'Agentic AI Intern', skills: ['Python', 'LLMs', 'Automation'] }, { title: 'AI Engineer', skills: ['Python or Java', 'Machine Learning', 'Debugging'] }];
const AGENTIC = AI.replace('Trainee AI / ML', 'Agentic AI Intern').replace('Python and machine learning', 'Python and careful data handling'), misread = run => run.store.update(state => { Object.assign(state.alerts[0], { company: 'Fabrikam Robotics Lab', role: 'Agentic AI Intern', skills: ['Python', 'LLMs'] }); });
const toFabrikam = body => body.replaceAll('Contoso', 'Fabrikam Robotics Lab');

test('where one text holds posts of two companies, the name of the right one is never cut out, and a new letter goes to it', async () => {
  const run = desk({ text: MIXED, positions: () => THREE, write: (_count, request) => AGENTIC.replaceAll('Contoso', promptOf(request).extractedFromJobEmail.company) }); await misread(run);
  const draft = await run.engine.draftForAlert('a1'), prompt = promptOf(run.asked[0]);
  assert.match(prompt.jobEmail, /Contoso is hiring/); assert.equal(prompt.extractedFromJobEmail.company, 'Contoso'); assert.deepEqual([prompt.requirementsNotMet.includes('Java'), prompt.requirementsNotMet.includes('LLMs')], [false, true]);
  assert.match(draft.body, /^Dear Contoso Hiring Team,/); assert.deepEqual(draft.letterNotes, []);
});

test('a letter 0.11.7 moved to another company comes back, here and in Gmail; one that greets the right company is never moved', async () => {
  const right = `${AGENTIC}\n\n${SIGN}`, wrong = toFabrikam(right), subject = `Application for Agentic AI Intern - ${NAME}`, moved = { tailored: true, letterVersion: 5, company: 'Fabrikam Robotics Lab', role: 'Agentic AI Intern', subject, body: wrong, earlier: { subject, body: right, notes: [], writer: 'local', signedWith: '', at: '2026-12-29T19:01:13.291Z' } };
  const run = desk({ text: MIXED, positions: () => THREE, write: () => toFabrikam(AGENTIC), drafts: [{ id: 'moved', ...moved }, { id: 'mine', ...moved, yours: true }, { id: 'before', ...moved, earlier: { ...moved.earlier, at: '2026-12-29T17:00:00Z' } }] }); await misread(run);
  for (const id of ['moved', 'mine', 'before']) await run.engine.outbox.place(id); await run.beat();
  assert.equal(run.draft('moved').body, right); assert.match((await run.inGmail('moved')).body, /^Dear Contoso Hiring Team,/); assert.equal(run.draft('moved').letterVersion, LETTER_VERSION); assert.equal(run.asked.length, 0); assert.equal(run.draft('mine').body, wrong); assert.equal(run.draft('before').body, wrong, 'what an earlier version put right stays');
  // Also when the letter has another point, and InboxPilot cannot tell that the post is Contoso's.
  const weak = right.replace('My resume is attached.', 'I recently graduated. My resume is attached.'), other = desk({ text: MIXED.replace('Contoso is hiring for two positions.\n\n', '').replace('LLMs, Automation', 'LLMs, Automation\nYou join Contoso.'), positions: () => THREE, write: () => toFabrikam(AGENTIC), drafts: [{ id: 'd', ...moved, letterVersion: 4, body: weak, earlier: undefined }] }); await misread(other);
  await other.engine.outbox.place('d'); await other.beat(); assert.equal(other.asked.length, 1); assert.match(other.draft().body, /^Dear Contoso Hiring Team,/); assert.equal(other.box.sent.length, 0);
});

// ---------- Each link once ----------
const PAGES = `Best regards,\n${NAME}\nEmail: alex.me@mail.example\nGitHub: github.com/alex\nLinkedIn: linkedin.com/in/alex-example\nPortfolio: alex-example.netlify.app`, POINTS = 'You may also visit my GitHub at https://github.com/alex and my portfolio at https://alex-example.netlify.app for further details.';
test('a link of the signature is not written again in the letter, and what a sentence says besides stays', () => {
  const once = text => { const less = linksOnce(text, PAGES); assert.deepEqual(linksTwice(less, PAGES), [], less); return less; };
  assert.equal(once(`My resume is attached. ${POINTS} Thank you for your time.`), 'My resume is attached. Thank you for your time.');
  assert.equal(once('My resume is attached.\n\nYou can find more at the following links: GitHub: https://github.com/Alex/, LinkedIn: https://www.linkedin.com/in/alex-example/, and Portfolio: http://alex-example.netlify.app/.\n\nThank you.'), 'My resume is attached.\n\nThank you.');
  assert.equal(once('My resume is attached, and my work can be seen at https://github.com/alex. Thank you.'), 'My resume is attached. Thank you.');
  assert.equal(once('I built TextTidy, available on my GitHub at https://github.com/alex, which cleans tables.'), 'I built TextTidy, which cleans tables.'); assert.equal(once('I built TextTidy (see https://github.com/alex), which cleans tables.'), 'I built TextTidy, which cleans tables.');
  // A link to one piece of work is another link. It stays, once.
  assert.equal(once('My work can be seen at https://github.com/alex/tracker (Tracker) and https://alex-example.netlify.app/ (Portfolio).'), 'My work can be seen at https://github.com/alex/tracker (Tracker).');
  assert.equal(once('You may visit my GitHub at https://github.com/alex and my project Tracker at https://github.com/alex/tracker for details.'), 'You may visit my project Tracker at https://github.com/alex/tracker for details.');
  assert.equal(once('Tracker (https://github.com/alex/tracker) records tasks. The code of Tracker is at https://github.com/alex/tracker.'), 'Tracker (https://github.com/alex/tracker) records tasks.');
  assert.equal(once('GitHub: https://github.com/alex\nTracker: https://github.com/alex/tracker'), 'Tracker: https://github.com/alex/tracker');
  for (const same of ['Node.js and socket.io ran the chat; socket.io carried the alerts.', 'Write to me at alex.me@mail.example.', 'See https://github.com/alex/tracker for the code.', 'Dear Team,\n\n\n\nI apply.']) assert.equal(linksOnce(same, PAGES), same);
  // One that cannot be shortened safely stays whole, and the letter's check names it.
  const hard = 'Ledger is documented at https://github.com/alex and used by flatmates.'; assert.equal(linksOnce(hard, PAGES), hard);
  assert.match(checkLetter({ subject: '', body: `Dear Team,\n\n${hard}\n\n${PAGES}` }, { sources: PAGES, examples: [], jobText: '', strict: true, signature: PAGES }).join(' '), /link that your signature or the letter has already: https:\/\/github\.com\/alex\. /);
});

test('a new letter carries each link once: in the signature, also where the post asks for links', async () => {
  const model = body => { const asked = []; return { asked, generate: async request => { asked.push(request); return { model: 'm', text: JSON.stringify({ subject: '', body }) }; } }; };
  const input = { model: 'm', profile: { name: NAME, email: '', skills: 'Python, Flask', projects: 'Tracker: a Flask app', interests: '' }, resumeText: 'Python Flask Tracker\n\nDocument links\nGitHub: https://github.com/alex\nTracker: https://github.com/alex/tracker', job: { subject: 'Backend Intern', from: 'hr@contoso.example', receivedAt: '2026-12-07', text: 'Contoso hires a Backend Intern: Python, Flask. Share your GitHub and portfolio links.' }, alert: { company: 'Contoso', role: 'Backend Intern', skills: ['Python', 'Flask'] }, style: { examples: [{ body: `Dear Fabrikam Hiring Team,\n\nI apply. ${POINTS}` }] } };
  const provider = model(GOOD.replace('Thank you for', `${POINTS} Thank you for`)), letter = await writeApplication({ ...input, signature: PAGES, provider });
  assert.equal(letter.body, `${GOOD}\n\n${PAGES}`); assert.deepEqual(letter.notes, []); assert.equal(provider.asked.length, 1);
  const prompt = promptOf(provider.asked[0]); assert.deepEqual(prompt.resumeLinks, ['Tracker: https://github.com/alex/tracker']); assert.doesNotMatch(prompt.pastApplicationsForStyleOnly[0], /https?:/); assert.match(provider.asked[0].messages[0].content, /never write a link that stands in it/);
  // Without links in the signature the letter still gets the ones the post asks for.
  assert.match((await writeApplication({ ...input, signature: SIGN, provider: model(GOOD) })).body, /My work can be seen at https:\/\/github\.com\/alex \(GitHub\)/);
});

test('a waiting letter that repeats the links of the signature loses only them, here and in Gmail; every other one stays word for word', async () => {
  const closing = `${POINTS} Thank you for`, twice = `${GOOD.replace('Thank you for', closing)}\n\n${PAGES}`, weak = `${GOOD.replace('My resume is attached. Thank you for', `I recently graduated. My resume is attached. ${closing}`)}\n\n${PAGES}`, fine = `${GOOD}\n\n${PAGES}`, first = { subject: 'Application', body: 'Dear Contoso Hiring Team,\n\nThe very first letter.', notes: [], writer: '', signedWith: '', at: '2026-12-01T00:00:00Z' };
  const letter = (id, body, more = {}) => ({ id, tailored: true, letterVersion: 6, body, letterNotes: [], ...more });
  const run = desk({ settings: { signature: PAGES }, drafts: [letter('six', twice), letter('five', twice, { letterVersion: 5, earlier: first }), letter('weak', weak), letter('fine', fine), letter('mine', twice, { yours: true }), letter('gone', twice, { status: 'sent' })] });
  for (const id of ['six', 'five', 'weak', 'fine', 'mine']) await run.engine.outbox.place(id); const reads = run.mail.reads; await run.beat();
  for (const id of ['six', 'five']) { assert.equal(run.draft(id).body, fine, id); assert.equal((await run.inGmail(id)).body, fine); assert.equal(run.draft(id).letterVersion, LETTER_VERSION); }
  assert.equal(run.draft('six').earlier.body, twice); assert.equal(run.draft('five').earlier.body, first.body, 'the letter from before stays the one to go back to');
  assert.equal(run.draft('weak').body, weak.replace(`${POINTS} `, ''), 'nothing else is changed in a letter that has another point'); assert.equal(run.draft('weak').letterNotes.length, 1);
  assert.deepEqual([run.draft('fine').body, run.draft('fine').earlier, run.draft('mine').body, run.draft('gone').body], [fine, undefined, twice, twice]); assert.equal(run.asked.length, 0, 'the model is not asked'); assert.equal(run.mail.reads - reads, 3, 'a letter with nothing to do is not looked up'); assert.equal(run.box.sent.length, 0);
});

// ---------- The company on the card ----------
test('the company of a job is put right only where the text itself shows that the first post is over', () => {
  const lab = 'Fabrikam Robotics Lab is looking for interns.\nPosition: Intern\nMotion planning.\n', form = 'Apply here: https://forms.example/x\n', mail = 'Send your resume to hr@contoso.example', at = (text, more = {}) => employerOf(text, { company: 'Fabrikam Robotics Lab', address: 'hr@contoso.example', title: 'Agentic AI Intern', others: ['Intern'], ...more });
  assert.equal(at(`${lab}${form}\nContoso is hiring!\nAgentic AI Intern\nPython\n${mail}`), 'Contoso'); assert.equal(at(`${lab}\nContoso\nAgentic AI Intern\nPython\n${mail}`), 'Contoso', 'the name stands between the two');
  assert.equal(at(`${lab}${form}\nAgentic AI Intern\nPython\nYou join Contoso.\n${mail}`), 'Contoso', 'the first post has its own form'); assert.equal(at(`${lab}\nAgentic AI Intern\nPython\nYou join Contoso.\n${mail}`), 'Fabrikam Robotics Lab');
  assert.equal(at(`${lab}\nAgentic AI Intern\nPython\nYou join Contoso.\n${mail}`, { greeted: 'Contoso' }), 'Contoso', 'the letter reads it the same way');
  // An agency or a partner, a company named again, one position, or a name nobody writes: nothing changes.
  for (const text of [`${lab}${form}\nAgentic AI Intern\nPython\nOur recruitment partner Contoso collects applications.\n${mail}`, `Contoso is hiring for its client Fabrikam Robotics Lab!\nIntern\n${form}Agentic AI Intern\n${mail}`, `${lab}${form}\nContoso\nAgentic AI Intern\nYou work at Fabrikam Robotics Lab.\n${mail}`, `Fabrikam Robotics Lab hires.\nAgentic AI Intern\nContoso\n${mail}`, `${lab}${form}\nAgentic AI Intern\nPython\n${mail}`]) assert.equal(at(text, { greeted: 'Contoso' }), 'Fabrikam Robotics Lab', text);
  assert.equal(employerOf(MIXED, { company: 'Contoso', address: 'hr@contoso.example', title: 'AI Engineer', others: ['Robotics Intern'] }), 'Contoso');
  // Already when the email is read for the first time.
  const { openings } = groundOpenings([{ recruiterEmail: 'hr@contoso.example', company: 'Fabrikam Robotics Lab', role: 'Agentic AI Intern', skills: [] }], [{ email: 'hr@contoso.example', text: MIXED.replace(' is looking for interns.', '').replace(' is hiring for two positions.', '') }], new Date(START).toISOString()); assert.deepEqual([openings[0].company, openings[0].role], ['Contoso', 'Agentic AI Intern']);
});

test('a card with the wrong company gets the right one; its letter stays word for word, and a job you turned down stays so', async () => {
  const right = `${AGENTIC}\n\n${SIGN}`, subject = `Application for Agentic AI Intern - ${NAME}`, checks = [{ id: 'scam', ok: false, why: 'hr@contoso.example does not look like an address of Fabrikam Robotics Lab.' }], job = { recruiterEmail: 'hr@contoso.example', company: 'Fabrikam Robotics Lab', role: 'Agentic AI Intern', skills: ['Python', 'LLMs'], applyByEmail: true, fit: 'strong', positions: THREE };
  const run = desk({ text: MIXED, drafts: [{ id: 'd', tailored: true, letterVersion: 6, company: 'Fabrikam Robotics Lab', role: 'Agentic AI Intern', subject, body: right, checks, held: [checks[0].why] }] });
  await run.store.update(state => { const [alert] = state.alerts; alert.openings = [job, { recruiterEmail: 'jobs@northwind.example', company: 'Northwind', role: 'Data Intern', skills: [], applyByEmail: true, fit: 'some' }]; alert.summary = 'This email lists 2 openings with an address to apply to: Agentic AI Intern at Fabrikam Robotics Lab and Data Intern at Northwind. One fits your profile, and 1 partly.'; });
  await run.engine.outbox.place('d'); const updates = run.box.calls.update; await run.beat();
  const [alert] = run.store.read().alerts; assert.deepEqual([alert.openings[0].company, alert.openings[1].company, run.draft().company], ['Contoso', 'Northwind', 'Contoso']); assert.match(alert.summary, /Agentic AI Intern at Contoso and Data Intern at Northwind/);
  assert.deepEqual([run.draft().body, run.draft().letterVersion, run.asked.length, run.box.calls.update], [right, LETTER_VERSION, 0, updates]); assert.ok(!run.draft().held.some(why => /Fabrikam/.test(why)), 'the warning about the address went with the wrong name');
  assert.match(run.store.read().audit.at(-1).message, /is at Contoso, not at Fabrikam Robotics Lab/);
  // Turned down, before or after its name was put right: it is not drafted again by itself.
  const fresh = company => { const state = initialState(); state.accounts = [{ id: 'p' }]; state.alerts = [{ id: 'a1', accountId: 'p', messageId: 'm1', subject: 'Jobs', openings: [{ ...job, company }] }]; return state; };
  const other = desk({ text: MIXED, positions: () => THREE, write: () => AGENTIC }); await other.store.update(state => { state.alerts[0].openings = [{ ...job, positions: undefined }]; });
  const draft = await other.engine.draftForAlert('a1', 'hr@contoso.example'); assert.equal(draft.company, 'Contoso'); assert.match(draft.body, /^Dear Contoso Hiring Team,/);
  const state = fresh('Fabrikam Robotics Lab'); state.drafts = [{ id: 'x', accountId: 'p', alertId: 'a1', to: 'hr@contoso.example', checkedTo: 'hr@contoso.example', status: 'sent', company: 'Fabrikam Robotics Lab' }]; assert.equal(correctCompany(state, { alertId: 'a1', recipient: 'hr@contoso.example', company: 'Contoso' }, ''), true); assert.equal(state.drafts[0].company, 'Fabrikam Robotics Lab', 'what was sent stays as it was'); assert.equal(correctCompany(state, { alertId: 'a1', recipient: 'hr@contoso.example', company: 'Contoso' }, ''), false);
  await other.engine.outbox.discard(draft.id); const [stored] = other.store.read().alerts, { view, job: post } = await other.engine.jobOf(stored, 'hr@contoso.example'); assert.equal(await other.engine.prepareDraft(view, post), null);
  const late = desk({ text: MIXED, positions: () => [], write: () => toFabrikam(AGENTIC) }), to = { recruiterEmail: 'hr@contoso.example', role: 'Agentic AI Intern' }, now = () => late.store.read().alerts[0]; await late.store.update(state => { state.alerts[0].openings = [{ ...job, positions: undefined }]; });
  const wrong = await late.engine.draftForAlert('a1', 'hr@contoso.example'); assert.equal(wrong.company, 'Fabrikam Robotics Lab', 'nothing was read that shows it'); await late.engine.outbox.discard(wrong.id);
  await late.store.update(state => { correctCompany(state, { alertId: 'a1', recipient: 'hr@contoso.example', company: 'Contoso' }, ''); }); const next = await late.engine.jobOf(now(), 'hr@contoso.example');
  assert.equal(late.engine.turnedDown(now(), { ...to, company: 'Contoso' }, late.store.read()), true); assert.equal(await late.engine.prepareDraft(next.view, next.job), null);
  assert.ok(await late.engine.draftForAlert('a1', 'hr@contoso.example'), 'you can still ask for it'); assert.equal(late.engine.turnedDown(now(), { ...to, company: 'Contoso' }, late.store.read()), false);
});

test('positions: only what the post says is kept, titles are told apart, and a post that cannot be parted stays whole', () => {
  assert.deepEqual(groundPositions([{ title: 'Trainee AI / ML', skills: ['Python', 'Kubernetes'] }, { title: 'Chef', skills: ['Python'] }, { title: 'trainee ai/ml', skills: [] }], TRAINEES), [{ title: 'Trainee AI / ML', skills: ['Python'] }]); assert.equal(groundPositions('none', TRAINEES), null);
  assert.equal(matchPosition(POSITIONS, 'AI/ML Trainee').title, 'Trainee AI / ML'); assert.equal(matchPosition([{ title: 'Python Developer' }, { title: 'AI Engineer' }], 'Python Developer | AI Engineer'), null); assert.equal(matchPosition(POSITIONS, 'Accountant'), null);
  assert.equal(severalLikely(TRAINEES, 'Trainee AI / ML'), true); assert.equal(severalLikely('Contoso is hiring a Backend Intern. Python required.\nSend your resume.', 'Backend Intern'), false); assert.equal(severalLikely('Openings: AI Intern, Web Intern', 'AI Intern'), true);
  const list = 'Contoso hires:\n- Trainee AI / ML\n- Trainee - Full Stack\nPython, LLMs, React.js and Node.js needed.\nMail hr@contoso.example', own = ownPosition(list, { positions: POSITIONS, title: 'Trainee AI / ML' });
  assert.equal(own.text, list); assert.deepEqual([own.skills, own.elsewhere], [['Python', 'Machine Learning', 'LLMs'], ['HTML5', 'React.js', 'Node.js', 'Express.js']]);
  assert.equal(ownPosition(TRAINEES, { positions: POSITIONS.slice(0, 1), choose: true }), null); assert.equal(ownPosition(TRAINEES, { positions: POSITIONS }), null, 'never guessed unless asked to choose');
  const short = 'Roles: AI Intern, Web Intern\n\nAI Intern: Python, pandas, statistics.\nWeb Intern: HTML5, React.js.\n\nMail hr@contoso.example', two = [{ title: 'AI Intern', skills: ['Python', 'pandas'] }, { title: 'Web Intern', skills: ['HTML5', 'React.js'] }];
  assert.equal(ownPosition(short, { positions: two, title: 'AI Interns' }).text, 'Roles: AI Intern, Web Intern\n\nAI Intern: Python, pandas, statistics.\n\nMail hr@contoso.example');
  const mixed = { positions: [{ title: 'Intern', skills: ['welding'] }, ...THREE], title: 'Agentic AI Intern', company: 'Fabrikam Robotics Lab', address: 'hr@contoso.example' }, agentic = ownPosition(MIXED, mixed);
  assert.deepEqual([agentic.company, agentic.others], ['Contoso', ['Robotics Intern', 'AI Engineer']], '"Intern" alone names no position'); assert.deepEqual(agentic.elsewhere.slice(3), ['Java', 'Machine Learning', 'Debugging']); assert.equal(ownPosition(MIXED, { ...mixed, title: 'Robotics Intern' }).company, 'Fabrikam Robotics Lab');
  assert.deepEqual(ownPosition(TRAINEES, { positions: [{ title: 'Trainee AI / ML', skills: ['Strong knowledge of Python', 'Good hands-on experience with LLMs & RAG'] }, POSITIONS[1]], title: 'Trainee AI / ML' }).skills, ['Python', 'LLMs']);
  const position = ownPosition(TRAINEES, { positions: POSITIONS, title: 'Trainee AI / ML' }), say = body => positionNotes({ subject: '', body }, position).join(' ');
  assert.equal(say(AI), ''); assert.match(say(LEANS), /what another position in this post asks for: Node\.js, Express\.js/); assert.match(say(AI.replace('Trainee AI / ML', 'Trainee - Full Stack')), /is for the position Trainee - Full Stack/);
  assert.equal(say(AI.replace('Tracker is a Flask app', 'Tracker is a React.js app')), '', 'your own work may name any skill');
});

// ---------- Small mistakes ----------
const SMALL = GOOD.replace('Backend Intern role at Contoso', 'BACKEND AI ENGINEER INTERN role at Contoso in Pune').replace('My resume is attached. Thank you for your time and consideration.', 'My resume, GitHub and LinkedIn are attached for your review. I look forward to your reply.');
test('small mistakes of a waiting letter are put right without the model, here and in Gmail; the letter as it was is kept', async () => {
  const body = `${SMALL}\n\n${SIGN}`, subject = `Application for BACKEND AI ENGINEER INTERN - ${NAME}`, kept = { subject: 'The first one', body: 'The first letter.', notes: [], writer: '', signedWith: '', at: new Date(START).toISOString() };
  const run = desk({ text: 'Contoso hires a BACKEND AI ENGINEER INTERN. Python and Flask required. Send your resume to hr@contoso.example.', drafts: [{ id: 'd', tailored: true, subject, body }, { id: 'twice', tailored: true, subject, body, letterVersion: 3, earlier: kept }, { id: 'answer', tailored: true, subject: 'Re: BACKEND AI ENGINEER INTERN', threadId: 't', body }, { id: 'mine', tailored: true, subject, body, yours: true }] });
  await run.store.update(state => { state.alerts[0].role = 'BACKEND AI ENGINEER INTERN'; }); for (const id of ['d', 'twice', 'answer', 'mine']) await run.engine.outbox.place(id);
  await run.beat(); assert.equal(run.asked.length, 0, 'the model is not asked');
  const draft = run.draft('d'), gmail = await run.inGmail('d'); assert.equal(draft.subject, `Application for Backend AI Engineer Intern - ${NAME}`); assert.match(draft.body, /for the Backend AI Engineer Intern role at Contoso\. The role asks/);
  assert.match(draft.body, /My resume is attached for your review\. I look forward to your reply\. Thank you for your time and consideration\.\n\nBest regards,\nAlex Example$/); assert.doesNotMatch(draft.body, /Pune|GitHub|ENGINEER/); assert.deepEqual([gmail.subject, gmail.body.trim()], [draft.subject, draft.body.trim()]);
  assert.deepEqual([draft.earlier.body, draft.letterNotes, draft.letterVersion], [body, [], LETTER_VERSION]); assert.equal(run.draft('twice').earlier.body, 'The first letter.', 'the first letter is still the one to go back to');
  assert.equal(run.draft('answer').subject, 'Re: BACKEND AI ENGINEER INTERN'); assert.doesNotMatch(run.draft('answer').body, /ENGINEER/); assert.deepEqual([run.draft('mine').body, run.draft('mine').subject], [body, subject]);
  assert.match(JSON.stringify(run.store.read()), /Small mistakes were put right in the letter of 3 waiting applications/); assert.equal(run.box.sent.length, 0);
  await run.api('/api/drafts/earlier', { id: 'd' }); assert.equal(run.draft('d').body, body); await run.beat(60); assert.equal(run.draft('d').body, body, 'a letter you went back to stays');
});

test('a letter to a name taken from the address is written again to the company; without the model only its small mistakes go', async () => {
  const stranger = `${GOOD.replaceAll('Contoso', 'SmartOps')}\n\n${SIGN}`, text = 'Contoso is hiring a Backend Intern for smart ops. Python and Flask required. Send your resume to sam@smart-ops.example.';
  const run = desk({ text, drafts: [{ id: 'd', tailored: true, body: stranger }] }); await run.engine.outbox.place('d'); await run.beat();
  assert.equal(run.asked.length, 1); assert.match(run.draft().body, /^Dear Contoso Hiring Team,/); assert.doesNotMatch((await run.inGmail('d')).body, /SmartOps/);
  const named = desk({ text: `${text} Smart Ops is a brand of Contoso.`, drafts: [{ id: 'd', tailored: true, body: stranger }] }); await named.engine.outbox.place('d'); await named.beat(); assert.deepEqual([named.asked.length, named.draft().body], [0, stranger]);
  const down = desk({ write: slow, drafts: [{ id: 'd', tailored: true, body: `${SMALL.replace('I look forward to your reply.', 'I recently graduated.')}\n\n${SIGN}` }] }); await down.engine.outbox.place('d');
  for (const wait of [0, 3, 11, 31, 121]) await down.beat(wait); assert.doesNotMatch(down.draft().body, /ENGINEER|Pune|GitHub/); assert.match(down.draft().letterNotes.join(' '), /you have graduated/); const count = down.asked.length; await down.beat(400); assert.equal(down.asked.length, count);
});

test('titles, places, attached pages and thanks: what a letter still has wrong is what code puts right', () => {
  for (const [role, title] of [['COMPUTER VISION AI ENGINEER (FRESHER)', 'Computer Vision AI Engineer (Fresher)'], ['FULL STACK AI ENGINEER INTERN', 'Full Stack AI Engineer Intern'], ['research interns', 'Research Intern'], ['Python Developer | AI Engineer', 'Python Developer / AI Engineer'], ['.NET DEVELOPER', '.NET Developer'], ['DEVOPS ENGINEER', 'DevOps Engineer'], ['Head of MLOps', 'Head of MLOps'], ['', '']]) assert.equal(roleForOne(role), title);
  assert.equal(titleIn(`Application for Trainee - Full Stack - ${NAME}`, NAME), 'Trainee - Full Stack'); assert.equal(titleIn(`Application for the Opportunity - ${NAME}`, NAME), '');
  assert.equal(properSubject({ subject: `Application for the Opportunity - ${NAME}`, body: 'Dear Contoso Hiring Team,' }, { name: NAME }), `Application to Contoso - ${NAME}`); assert.equal(properSubject({ subject: 'Re: AI INTERN' }, { role: 'AI Intern', name: NAME }), 'Re: AI INTERN');
  const wrong = SMALL.replace('Python services', 'Al-assisted services'), found = smallMistakes(wrong, { jobText: '' }); assert.equal(found.length, 5, found.join(' ')); assert.deepEqual(smallMistakes(polish(wrong)), []); assert.deepEqual(smallMistakes(GOOD), []);
  // What only looks like one: short names, a university in a town, a link that is written out.
  const fine = GOOD.replace('Tracker is', 'I study at Delhi Example University and know REST API, SQL and AWS. Tracker is').replace('My resume is attached.', 'My resume is attached, and my GitHub is https://github.com/alex.'); assert.deepEqual(smallMistakes(fine), []); assert.match(polish(fine), /Delhi Example University and know REST API, SQL and AWS/);
  const to = (name, company, post = '') => wrongGreeting(`Dear ${name} Hiring Team,\n\nText.`, company, post);
  assert.equal(to('SmartOps', 'Contoso', 'We run smart ops. sam@smart-ops.example, www.smart-ops.com'), 'SmartOps'); for (const [name, company, post] of [['SmartOps', 'Contoso', 'Smart Ops, a brand of Contoso'], ['Fabrikam', 'Fabrikam Innovations'], ['CDS', 'Contoso Data Systems (CDS)'], ['TCS', 'Tailspin Consulting Services'], ['Contoso', '']]) assert.equal(to(name, company, post), '', name);
});

// ---------- What a letter says ----------
test('what the job asks for is told apart from what the person shows', () => {
  const own = 'Python, FastAPI, Large Language Models, RAG, OpenCV, PostgreSQL. Built REST APIs with Node.js.';
  assert.deepEqual(requirements(['Python', 'LLMs', 'Retrieval-Augmented Generation', 'RESTful API', 'Postgres', 'Blockchain', 'NodeJS', 'python', 'Medical image analysis'], own), { met: ['Python', 'LLMs', 'Retrieval-Augmented Generation', 'RESTful API', 'Postgres', 'NodeJS'], notMet: ['Blockchain', 'Medical image analysis'] });
  assert.equal(shows(vocabulary('images in one project. A long way away we did some text processing'), 'image processing'), false);
  const claims = text => borrowedClaims(text, vocabulary(own), vocabulary('We need customer research, blockchain and Python.'));
  assert.deepEqual(claims('I have a strong foundation in Python, customer research and blockchain.'), ['customer research', 'blockchain']); assert.deepEqual(claims('I have experience in Python and gardening.'), []);
});

test('a named tool shows the kind of tool, other forms of a word count, and claims in other words are found and taken out', async () => {
  assert.deepEqual(requirements(['Vector databases', 'Deep Learning', 'Prompt engineering', 'Databases', 'Data analysis', 'Statistics', 'DSA', 'Next.js'], 'PyTorch, FAISS, LangChain, PostgreSQL, Pandas'), { met: ['Vector databases', 'Deep Learning', 'Prompt engineering', 'Databases', 'Data analysis'], notMet: ['Statistics', 'Next.js'] });
  assert.deepEqual(requirements(['Data visualization', 'Dashboard creation'], 'Python, Matplotlib'), { met: ['Data visualization'], notMet: ['Dashboard creation'] }, 'charts are no dashboards'); assert.deepEqual(requirements(['Dashboards'], 'Power BI').met, ['Dashboards']);
  assert.equal(shows(vocabulary('a statistical analysis of records'), 'Statistics'), true); assert.equal(shows(vocabulary('Pandas'), 'Data analysis'), false, 'only the person’s own material is read that way');
  const false1 = 'Tracker required statistical analysis of the records.', lacking = 'I have not yet worked with Tableau.', answers = [GOOD.replace('Tracker is a Flask app', `${false1} ${lacking} Tracker is a Flask app`)], asked = [];
  const input = { model: 'm', profile: { name: NAME, email: '', skills: 'Python, Flask', projects: 'Tracker: a Flask app', interests: '' }, resumeText: 'Python Flask Tracker', job: { subject: 'Backend Intern', from: 'hr@contoso.example', receivedAt: '2026-12-07', text: 'Contoso hires a Backend Intern: Python, Flask, statistics, Tableau.' }, alert: { company: 'Contoso', role: 'Backend Intern', skills: ['Python', 'Flask', 'Statistics', 'Tableau'] } };
  const letter = await writeApplication({ ...input, provider: { generate: async request => { asked.push(request); return { model: 'm', text: JSON.stringify({ subject: '', body: answers[0] }) }; } } });
  assert.ok(!letter.body.includes(false1) && !letter.body.includes(lacking)); assert.deepEqual(letter.notes, []); assert.match(letter.body, /Tracker is a Flask app/);
  // Where taking it out is not enough, the model is shown the very sentences.
  answers[0] = GOOD.replace('Tracker is a Flask app', `${false1} Tracker is a Flask app with 900 users`); asked.length = 0; await writeApplication({ ...input, provider: { generate: async request => { asked.push(request); return { model: 'm', text: JSON.stringify({ subject: '', body: answers[0] }) }; } } });
  assert.match(asked[1].messages.at(-1).content, /say what the resume does not show[\s\S]+- Tracker required statistical analysis of the records\./);
  // A post that asks for links to your work gets one.
  const links = body => checkLetter({ subject: '', body }, { sources: 'https://github.com/alex/tracker', examples: [], jobText: 'Send your resume and project links.', candidate: '', strict: true }).join(' ');
  assert.match(links(GOOD), /asks for links/); assert.doesNotMatch(links(`${GOOD} See https://github.com/alex/tracker.`), /asks for links/);
});

const RESUME = `Alex Example
Skills
Python, SQL, Tableau
Experience
Backend Intern – Contoso Labs Private Limited Jul 2026 – Dec 2026
Python | Flask | PostgreSQL
• Wrote the service that stores orders for a shop, with checks on what comes in and an answer for
each error, and moved its reports to one nightly job.
Projects
Ledger – Shared Expenses Individual project
Flask | Tableau | Repository
• Built an expense tracker for flatmates with charts of who paid what, made in Tableau from the
Same numbers, and a page that settles every balance at the end of the month.
TextTidy (texttidy) – Library
• Published a small library for data cleaning that trims, joins and checks columns of a table before
anyone counts them, with tests for each rule and a page of examples.
Certifications
Databases for Everyone – Online course
• Twenty hours on tables, joins and keys, with a final exercise on a shop and its many orders over
one year.`;
test('a skill is named only with the job or project whose own entry shows it', async () => {
  const entries = entriesOf(RESUME), skills = ['SQL', 'Tableau', 'Data cleaning', 'Python'];
  assert.deepEqual(entries.map(entry => entry.name), ['Contoso Labs Private Limited', 'Ledger', 'TextTidy'], 'no wrapped line, heading or course counts as work');
  assert.deepEqual(workFor(['Data cleaning', 'SQL'], entries), { experience: [{ name: 'Contoso Labs Private Limited', shows: ['SQL'] }], projects: [{ name: 'TextTidy', shows: ['Data cleaning'] }, { name: 'Ledger', shows: [] }] }, 'the project that shows what the job asks for comes first');
  const wrong = text => misplaced(text, entries, skills).map(item => [item.name, item.skills.join()]);
  assert.deepEqual(wrong('As a Backend Intern at Contoso Labs, I wrote its order service. I also did the data cleaning and built Tableau charts.'), [['Contoso Labs Private Limited', 'Tableau,Data cleaning']]);
  assert.deepEqual(wrong('As a Backend Intern at Contoso Labs, I used SQL.\n\nLedger shows expenses in Tableau, and TextTidy covers data cleaning. These projects use Python and Tableau.\n\nIn this role I would be learning Tableau.'), []);
  assert.deepEqual(wrong('Your team needs data cleaning.'), []); assert.deepEqual(entriesOf('Python, Flask\nOne line only'), []);
  // The writer is told where each skill is shown, and a claim in the wrong place is taken out.
  const asked = [], claim = 'At Contoso Labs I also handled data cleaning.';
  const letter = await writeApplication({ model: 'm', profile: { name: NAME, email: '', skills: '', projects: '', interests: '' }, resumeText: RESUME, job: { subject: 'Data Analyst', from: 'hr@fabrikam.example', receivedAt: '2026-12-07', text: 'Fabrikam hires a Data Analyst: Python, data cleaning, Tableau.' }, alert: { company: 'Fabrikam', role: 'Data Analyst', skills: ['Python', 'Data cleaning', 'Tableau'] },
    provider: { generate: async request => { asked.push(request); return { model: 'm', text: JSON.stringify({ subject: '', body: GOOD.replaceAll('Contoso', 'Fabrikam').replace('Backend Intern', 'Data Analyst').replace('Working on it taught', `${claim} Working on it taught`).replace('careful data handling', 'data cleaning') }) }; } } });
  assert.deepEqual(JSON.parse(asked[0].messages[1].content).workToUse.projects.map(item => item.name), ['Ledger', 'TextTidy']); assert.ok(!letter.body.includes(claim)); assert.match(letter.firstNotes.join(' '), /does not say this of Contoso Labs Private Limited: Data cleaning/); assert.deepEqual(letter.notes, []);
});

test('claims about what was built, offers to learn what is known, and a letter without the links a post asks for', async () => {
  const own = 'Python, FastAPI, React. Built a RAG service and a data pipeline.', known = vocabulary(own, { tools: true }), job = vocabulary('You build RAG pipelines, memory systems and full-stack features.');
  const claims = text => borrowedClaims(text, known, job, { done: true });
  assert.deepEqual(claims('Both projects involved designing RAG pipelines and implementing memory systems.'), ['memory systems']); assert.deepEqual(claims('I developed full-stack features and a chess game.'), []); assert.deepEqual(borrowedClaims('I built memory systems.', known, job), []);
  assert.deepEqual(knownAlready('In this role I would be learning to connect APIs and write Python scripts.', `${own} REST APIs`), ['APIs', 'Python']);
  for (const fine of ['In this role I would be learning Excel and Python.', 'I would be learning n8n or Make.', 'In this role at Contoso I would be learning fine-tuning.']) assert.deepEqual(knownAlready(fine, own, 'Contoso'), [], fine);
  const learn = text => checkLetter({ subject: '', body: `Dear Team,\n\n${text}` }, { sources: '', examples: [], jobText: 'Automate reports with n8n.' }).join(' ');
  assert.doesNotMatch(learn('I would be learning n8n as part of this role.'), /does not match a requirement/); assert.match(learn('I would be learning Kubernetes orchestration.'), /does not match a requirement/);
  assert.deepEqual(kindsIn('Build AI agents and dashboards.'), ['AI agents', 'agentic AI', 'dashboards']);
  const body = 'Dear Team,\n\nI apply.\n\nMy resume is attached. Thank you for your time.', sources = 'GitHub: https://github.com/alex\nRepository: https://github.com/alex/tracker\nPortfolio: https://alex.example/';
  assert.equal(addLinks(body, sources).split('\n\n').at(-1), 'My resume is attached. My work can be seen at https://github.com/alex (GitHub) and https://alex.example/ (Portfolio). Thank you for your time.'); assert.equal(addLinks(body, 'no links'), body);
  const whole = 'Dear Team,\n\nI apply for the role.\n\nLedger counts flows. TextTidy cleans tables. These projects show care.\n\nI would be learning Excel.\n\nThank you.';
  assert.equal(standsWithout(whole, whole.replace(' These projects show care.', '')), true); assert.equal(standsWithout(whole, whole.replace('I would be learning Excel.\n\n', '')), true);
  assert.equal(standsWithout(whole, whole.replace('Ledger counts flows. TextTidy cleans tables. ', '')), false, 'nothing is left that “these projects” could mean'); assert.equal(standsWithout(whole, whole.replace('I apply for the role.\n\n', '')), false);
  assert.match(polish(`Dear Team,\n\nI apply.\n\nI would be learning Excel and statistics in this role, as these are areas where I have not yet applied my skills.\n\nThank you.`), /statistics in this role\.\n/);
  assert.match(polish('Dear Team,\n\nI apply.\n\nI would be learning n8n, which I have not yet used.\n\nThank you.'), /\n\nIn this role I would be learning n8n\.\n/);
  // Taking claims out never empties a paragraph: the model is asked again, twice at most.
  let count = 0; const weak = GOOD.replace(/Working on it taught[^\n]+/, 'I implemented blockchain.');
  const letter = await writeApplication({ model: 'm', profile: { name: NAME, email: '', skills: 'Python', projects: '', interests: '' }, resumeText: 'Python', job: { subject: 'Backend Intern', from: 'hr@contoso.example', receivedAt: '2026-12-07', text: 'Contoso hires a Backend Intern: Python, blockchain.' }, alert: { company: 'Contoso', role: 'Backend Intern', skills: ['Python'] }, provider: { generate: async () => ({ model: 'm', text: JSON.stringify({ subject: '', body: ++count < 3 ? weak : GOOD }) }) } });
  assert.equal(count, 3); assert.deepEqual(letter.notes, []); assert.match(letter.body, /Working on it taught/); assert.match(letter.firstNotes.join(' '), /blockchain/);
});

test('a garbled name and a copied bullet point are found, and the letter is written again', async () => {
  const own = 'Built search with BM25 and FastAPI in LangChain.\nPython 3.12, 1st prize';
  assert.deepEqual(strangeNames('I used BM25, FastAPI and LangChain. See https://github.com/Alex/BigTool and my GitHub. I won 1st prize.', own), []);
  assert.deepEqual(strangeNames('I used dense plus BM2 T embeddings and FastApp.', own), ['BM2', 'FastApp', 'BM2 T']);
  const bullet = 'Wrote the service that stores orders for a shop, with checks on what comes in and an answer for each error';
  assert.match(copiedRun(`At Contoso I ${bullet.toLowerCase()}.`, RESUME), /^wrote the service that stores orders/); assert.equal(copiedRun('At Contoso I wrote a service for the orders of a shop, which checks each request and explains every error.', RESUME), '');
  const links = 'GitHub https://github.com/alex/one/two/three/four LinkedIn https://www.linkedin.com/in/alex-example-1234567 Portfolio https://alex.example.com/'; assert.equal(copiedRun(links, links), '', 'links are the same everywhere');
  let count = 0; const bad = GOOD.replace('Tracker is a Flask app', `At Contoso Labs I ${bullet.toLowerCase()}, and I tuned BM2 T search. Tracker is a Flask app`), asked = [];
  const letter = await writeApplication({ model: 'm', profile: { name: NAME, email: '', skills: 'Python, Flask, BM25', projects: 'Tracker: a Flask app', interests: '' }, resumeText: RESUME, job: { subject: 'Backend Intern', from: 'hr@contoso.example', receivedAt: '2026-12-07', text: 'Contoso hires a Backend Intern: Python, Flask.' }, alert: { company: 'Contoso', role: 'Backend Intern', skills: ['Python', 'Flask'] }, provider: { generate: async request => { asked.push(request); return { model: 'm', text: JSON.stringify({ subject: '', body: ++count === 1 ? bad : GOOD }) }; } } });
  assert.equal(count, 2); assert.match(asked[1].messages.at(-1).content, /spelling of these names[^\n]*BM2[\s\S]*word for word/); assert.deepEqual(letter.notes, []); assert.doesNotMatch(letter.body, /BM2/);
});

test('links on lines of their own become one sentence of the closing, and a last slash makes no other link', () => {
  const start = 'Dear Team,\n\nI apply for the role.\n\nI built Tracker, which is about the same work.\n\n';
  assert.equal(polish(`${start}I have attached my resume for your review.\n\nGitHub: https://github.com/alex\nLinkedIn: https://www.linkedin.com/in/alex/\nPortfolio: https://alex.example/`).split('\n\n').at(-1), 'I have attached my resume for your review. My work can be seen at https://github.com/alex (GitHub) and https://alex.example/ (Portfolio). Thank you for your time and consideration.');
  assert.equal(polish(`${start}My resume is attached. Thank you for reading.`).split('\n\n').at(-1), 'My resume is attached. Thank you for reading.');
  assert.doesNotMatch(checkLetter({ subject: '', body: 'See https://alex.example for more.' }, { sources: 'https://alex.example/', examples: [], jobText: '' }).join(' '), /Check these links/);
});

test('small mistakes are put right: a slogan as the company, "Al" for "AI", the town, and pages that are not attached', () => {
  assert.equal(readAI('Al-First Engineer, Al Agents and Al Jazeera'), 'AI-First Engineer, AI Agents and Al Jazeera'); assert.equal(roleForOne('Al Interns'), 'AI Intern'); assert.equal(roleForOne('Data Analysts'), 'Data Analyst');
  const text = polish('Dear Hiring Team,\n\nI am applying for the Al Intern role at We’re Hiring in Pune, Maharashtra. My work fits it.\n\nI built Tracker.\n\nMy GitHub and LinkedIn profiles are attached for your review. My code is at github.com/alex.', { jobText: 'Location: Pune' });
  assert.match(text, /the AI Intern role\. My work/); assert.doesNotMatch(text, /profiles are attached/); assert.match(text, /github\.com\/alex/); assert.match(text, /My resume is attached for your review\./); assert.match(text, /Thank you for your time and consideration\.$/);
  assert.equal(studying('B.Tech, expected May 2027', '2026-12-29'), true); assert.equal(studying('B.Tech, 2022 - 2026', '2027-01-02'), false);
  assert.ok(repeatedRun('I measure each change with care and write down what I learned so others can use it. Later: measure each change with care and write down what I learned so others can use it.')); assert.equal(repeatedRun(GOOD), '');
});

test('a letter of the model must be long enough and about this job; the subject names one role', async () => {
  const facts = { sources: 'Python Flask 2027', examples: [], jobText: 'Backend role. Python, Flask, Docker and PostgreSQL.', candidate: 'Python Flask\nB.Tech expected 2027', jobSkills: ['Python', 'Flask', 'Docker', 'PostgreSQL'], today: '2026-12-29' };
  const vague = GOOD.replace(/Python|Flask/g, 'small'), notes = letter => checkLetter({ subject: '', body: letter }, { ...facts, strict: true, least: 170 }).join(' ');
  assert.match(notes(vague), /too little about this job\. Name what the role asks for, such as/); assert.doesNotMatch(notes(GOOD), /too little/); assert.match(notes(STANDARD.replace('Hello', 'Dear Team')), /very short/);
  assert.match(notes(`${GOOD} I recently graduated.`), /you have graduated/); assert.match(notes(GOOD.replace('at Contoso', 'at We’re Hiring')), /slogan/);
  const written = await writeApplication({ provider: { generate: async () => ({ model: 'm', text: JSON.stringify({ subject: 'Hi!', body: GOOD }) }) }, model: 'm', profile: { name: NAME, email: '', skills: 'Python, Flask', projects: '', interests: '' }, resumeText: 'Python Flask Tracker', job: { subject: 'Al Interns', from: 'hr@contoso.example', receivedAt: '2026-12-07', text: 'Contoso hires Al Interns.' }, alert: { company: 'Contoso', role: 'Al Interns', skills: [] } });
  assert.equal(written.subject, `Application for AI Intern - ${NAME}`);
});
