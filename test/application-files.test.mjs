// The resume and the signature of an application: the resume your profile was filled from goes with every one, and each letter
// ends with your signature exactly once. Applications that wait already are brought in step.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Automation, validateSettings } from '../src/automation.mjs';
import { automationApi } from '../src/automation-api.mjs';
import { mainResume, renewalOf, upgradeResumes } from '../src/agent/resumes.mjs';
import { SCOPES } from '../src/google.mjs';
import { hash, letterHtml, mimeMessage } from '../src/mail.mjs';
import { reviseLetter, writeApplication } from '../src/application-writer.mjs';
import { renewSignature, shortLinks, signLetter, signatureProblem, splitSignature } from '../src/signature.mjs';
import { MemoryStore, initialState } from '../src/store.mjs';
import { SyntheticDrafts, withDrafts } from '../eval/drafts.mjs';

const START = Date.parse('2026-12-07T06:00:00Z'), NAME = 'Asha Verma';
const SIGNATURE = `${NAME}\nMachine Learning Engineer | NLP\nPhone: +91 90000 11122\nEmail: asha@example.com\nGitHub: https://github.com/asha-synthetic\nLinkedIn: https://www.linkedin.com/in/asha-verma-synthetic/?trk=profile\nPortfolio: https://asha-verma.example.net/`;
const SHORT = `Best regards,\n${NAME}\nMachine Learning Engineer | NLP\nPhone: +91 90000 11122\nEmail: asha@example.com\nGitHub: github.com/asha-synthetic\nLinkedIn: linkedin.com/in/asha-verma-synthetic\nPortfolio: asha-verma.example.net`;
const OWN = { signature: SIGNATURE, name: NAME };
const TEXT = 'Dear Contoso Hiring Team,\n\nI am applying for the Backend Intern role at Contoso. I built Tracker, a Flask app that records daily tasks, and I use Python for the services behind it, from the first sketch to the version people use.\n\nWorking on Tracker taught me to keep an interface small, to write tests before I change a query, and to look at real requests before I decide what to make faster. I also documented every endpoint so that a classmate could build a second screen on top of it without asking me how it works.\n\nThe work your posting describes is close to what I enjoy most: clear services, careful data handling and code that others can read. I would bring the same habits to your team and learn from the people who run these systems every day.\n\nMy resume is attached. Thank you for your time and consideration.';
const count = (text, part) => text.split(part).length - 1;
const file = (id, text, extra = {}) => { const bytes = Buffer.from(text); return { id, name: `${id}.pdf`, mimeType: 'application/pdf', data: bytes.toString('base64'), size: bytes.length, text, sha256: hash(bytes), approved: true, tags: '', ...extra }; };

function desk({ files = [file('general', 'Asha Verma. Python, Flask.')], settings = {}, letter = TEXT, drafts = [], state = initialState() } = {}) {
  const clock = { now: START };
  state.profile = { name: NAME, email: 'asha@example.com', identity: '', persona: 'student', skills: 'Python, Flask', projects: 'Tracker: a Flask app for daily tasks.', interests: 'Backend Intern', confirmed: true, hub: {} };
  state.settings = { ...state.settings, model: 'local', applications: 'manual', signature: SIGNATURE, notifications: false, ...settings };
  state.accounts = [{ id: 'p', email: 'asha@gmail.com', enabled: true, scopes: [SCOPES.read, SCOPES.compose], tokens: { refresh_token: 'x' } }];
  state.attachments = files; state.drafts = drafts;
  state.alerts = [{ id: 'a1', accountId: 'p', messageId: 'm1', category: 'job', importance: 'high', company: 'Contoso', role: 'Backend Intern', recruiterEmail: 'hr@contoso.example', skills: ['Python'], subject: 'Backend Intern', from: 'hr@contoso.example', summary: 'A job.', receivedAt: new Date(START).toISOString(), createdAt: new Date(START).toISOString(), resumeSuggestions: [], openings: [] }];
  const mail = withDrafts({ listMessages: async () => ({ messages: [] }), message: async (_account, id) => ({ id, threadId: 't', subject: 'Backend Intern', from: 'hr@contoso.example', replyTo: 'hr@contoso.example', messageId: '<m1@mail.example>', text: 'Contoso is hiring a Backend Intern. Python required. Send your resume to hr@contoso.example.', receivedAt: new Date(START).toISOString(), attachments: [], calendars: [] }) }, new SyntheticDrafts({ now: () => clock.now }));
  const provider = { inspect: async () => ({ running: true, models: [] }), embeddingModel: async () => null, generate: async () => ({ model: 'local', text: JSON.stringify({ subject: `Application for Backend Intern - ${NAME}`, body: letter }) }) };
  const store = new MemoryStore(state), engine = new Automation({ store, google: { forget() {} }, mail, provider, now: () => clock.now, notify: async () => {} });
  const draft = (id = '') => store.read().drafts.find(item => !id || item.id === id);
  return { store, engine, mail, box: mail.box, clock, draft, api: (path, input = {}) => automationApi(path, input, engine), renew: async () => { engine.renewAfter = 0; await engine.freshen(); }, write: async () => { await engine.draftForAlert('a1'); return draft(); } };
}
// An application that waits, as an earlier version left it, with its draft in Gmail.
async function waiting(run, { id, body = `${TEXT}\n\nBest regards,\n${NAME}`, files = ['removed'], ...extra }) {
  await run.store.update(state => { state.drafts.push({ id, jobKey: id, accountId: 'p', inboxId: 'p', alertId: 'a1', to: 'hr@contoso.example', checkedTo: 'hr@contoso.example', company: 'Contoso', role: 'Backend Intern', source: 'recruiter', mode: 'manual', subject: `Application for Backend Intern - ${NAME}`, threadId: '', messageId: '', body, attachmentIds: files, status: 'review', sendAt: '', createdAt: new Date(START).toISOString(), reviewNotes: [], letterNotes: [], checks: [], held: [], tailored: true, gmail: null, approval: null, ...extra }); });
  if (extra.gmail === undefined) { await run.store.update(state => { state.attachments.push(file('removed', 'An earlier resume.')); }); await run.engine.outbox.place(id); await run.store.update(state => { state.attachments = state.attachments.filter(item => item.id !== 'removed'); }); }
}
const inGmail = (run, id) => run.mail.draft('p', run.draft(id).gmail.id);

// ---------- The signature ----------
test('a letter ends with the signature exactly once, however it ended before', () => {
  const ends = {
    twice: `${TEXT}\n\n${SIGNATURE}\n\n${SIGNATURE}`, 'without a closing line': `${TEXT}\n\n${SIGNATURE}`, 'only the name': `${TEXT}\n\nBest regards,\n${NAME}`, 'on one line': `${TEXT}\n\nKind regards, ${NAME}`, none: TEXT,
    'another title and links': `${TEXT}\n\n${NAME}\nML Engineer\nPhone: +91 90000 11122\nGitHub: https://github.com/asha-synthetic`, 'three times': `${TEXT}\n\nBest regards,\n${NAME}\n\nBest regards,\n${SIGNATURE}\n\n${NAME}`,
  };
  for (const [name, body] of Object.entries(ends)) {
    const signed = signLetter(body, OWN), renewed = renewSignature(body, OWN);
    assert.equal(splitSignature(signed, OWN).main, TEXT, name); assert.equal(count(signed, NAME), 1, name); assert.equal(count(signed, 'Phone:'), 1, name); assert.equal(signatureProblem(signed, OWN), '', name);
    assert.equal(renewed, signed, name); assert.equal(renewSignature(renewed, OWN), renewed, `${name}: a letter that is right is left alone`);
  }
  assert.ok(signLetter(TEXT, OWN).endsWith(`\n\n${SHORT}`)); assert.match(signLetter(ends['on one line'], OWN), /\n\nKind regards,\nAsha Verma\n/, 'the closing you used stays');
  assert.match(signatureProblem(ends.twice, OWN), /more than once/); assert.match(signatureProblem(TEXT, OWN), /missing/);
  // Links to your work above the closing belong to the letter, and "Thank you for…" is a sentence of it.
  const links = `${TEXT}\n\nGitHub: https://github.com/asha-synthetic/tracker\n\nBest regards,\n${NAME}`;
  assert.match(signLetter(links, OWN), /asha-synthetic\/tracker\n\nBest regards,/); assert.match(signLetter(links, OWN), /time and consideration\./);
  // A signature with a closing of its own keeps it, and a name alone is a signature too.
  assert.ok(signLetter(TEXT, { signature: 'Sincerely,\nAsha Verma', name: NAME }).endsWith('\n\nSincerely,\nAsha Verma'));
  assert.ok(signLetter(`${TEXT}\n\n${NAME}`, { name: NAME }).endsWith(`consideration.\n\nBest regards,\n${NAME}`));
  // You took it out of a letter yourself: it stays out. Without a stored signature only a doubled one is put right.
  assert.equal(renewSignature(TEXT, { ...OWN, yours: true }), TEXT); assert.equal(renewSignature(`${TEXT}\n\nBest regards,\n${NAME}`, { name: NAME }), `${TEXT}\n\nBest regards,\n${NAME}`);
  assert.equal(count(renewSignature(`${TEXT}\n\n${NAME}\n\nBest regards,\n${NAME}`, { name: NAME }), NAME), 1);
  // One that has only long links is right as it stands: nothing is written to Gmail for that.
  const long = `${TEXT}\n\nBest regards,\n${SIGNATURE}`; assert.equal(renewSignature(long, OWN), long);
});

test('links are written short, and never changed into another address', () => {
  for (const [long, short] of [['https://www.linkedin.com/in/asha/?trk=x&utm_source=y', 'linkedin.com/in/asha'], ['https://github.com/asha/', 'github.com/asha'], ['https://asha.example.net/', 'asha.example.net'], ['https://www.example.org/work/', 'www.example.org/work'], ['https://example.org/view?id=7&utm_medium=mail', 'example.org/view?id=7'], ['http://asha.example.net/', 'http://asha.example.net/'], ['http://www.github.com/asha/', 'github.com/asha'], ['http://asha-verma.vercel.app/', 'asha-verma.vercel.app'], ['http://notgithub.com/a', 'http://notgithub.com/a'], ['https://example.org:8443/a', 'https://example.org:8443/a']]) assert.equal(shortLinks(long), short);
  // A link copied from an email leads through Google first: the letter shows where it really goes.
  for (const [through, direct] of [['https://www.google.com/url?q=http://www.linkedin.com/in/asha/&source=gmail&ust=1700000000000000&usg=x&sa=E', 'linkedin.com/in/asha'], ['https://www.google.com/url?sa=t&url=https%3A%2F%2Fasha.example.net%2Fwork%3Fid%3D7&usg=x', 'asha.example.net/work?id=7'], ['https://eur01.safelinks.protection.outlook.com/?url=https%3A%2F%2Fgithub.com%2Fasha&data=x', 'github.com/asha'], ['https://www.linkedin.com/safety/go?url=https%3A%2F%2Fasha.example.net&trk=x', 'asha.example.net'], ['https://www.google.com/url?q=javascript:alert(1)', 'www.google.com/url?q=javascript:alert(1)'], ['https://www.google.com/search?q=https://github.com/asha', 'www.google.com/search?q=https://github.com/asha']]) assert.equal(shortLinks(through).replace(/%3A/g, ':').replace(/%2F/g, '/'), direct);
  const wrapped = SIGNATURE.replace(/https:\/\/\S+/g, link => `https://www.google.com/url?q=${link.replace('https:', 'http:')}&source=gmail&ust=1700000000000000&sa=E`), sign = { signature: wrapped, name: NAME };
  assert.equal(signLetter(`${TEXT}\n\n${wrapped}\n\n${wrapped}`, sign), `${TEXT}\n\n${SHORT.replace('Portfolio: asha-verma.example.net', 'Portfolio: http://asha-verma.example.net/')}`);
  assert.equal(validateSettings({ signature: `GitHub: https://github.com/asha/` }, initialState().settings).signature, 'GitHub: github.com/asha', 'and is stored that way');
  assert.equal(shortLinks('See https://github.com/asha/. Next'), 'See github.com/asha. Next');
  const html = letterHtml(`I use Node.js: socket.io and <b>.\nSee https://github.com/asha/tracker.\n${SHORT}`);
  for (const link of ['https://github.com/asha/tracker', 'https://github.com/asha-synthetic', 'https://linkedin.com/in/asha-verma-synthetic', 'https://asha-verma.example.net']) assert.ok(html.includes(`<a href="${link}">`), link);
  assert.equal(count(letterHtml('Skills: Node.js\nFramework: ASP.NET\nsocket.io'), '<a '), 0, 'a tool is not a link'); assert.equal(count(letterHtml('github.com/asha | asha.example.net'), '<a '), 2);
  assert.equal(count(html, '<a '), 4); assert.match(html, /&lt;b&gt;/);
  const mime = Buffer.from(mimeMessage({ id: 'd', to: 'hr@contoso.example', subject: 'S', body: SHORT, attachmentIds: ['general'] }, 'asha@example.com', [file('general', 'x')]), 'base64url').toString();
  assert.match(mime, /multipart\/alternative[\s\S]*text\/plain[\s\S]*text\/html[\s\S]*Content-Disposition: attachment; filename="general\.pdf"/);
});

test('a letter the model signs itself is still signed once, also after a change you ask for', async () => {
  const provider = { generate: async () => ({ model: 'local', text: JSON.stringify({ subject: `Application for Backend Intern - ${NAME}`, body: `${TEXT}\n\n${SIGNATURE}` }) }) };
  const input = { provider, model: 'local', profile: { name: NAME, email: 'asha@example.com', skills: 'Python, Flask', projects: 'Tracker: a Flask app' }, signature: SIGNATURE, job: { subject: 'Backend Intern', from: 'hr@contoso.example', text: 'Contoso is hiring a Backend Intern.', receivedAt: new Date(START).toISOString() }, alert: { company: 'Contoso', role: 'Backend Intern', skills: ['Python'] } };
  const letter = await writeApplication(input); assert.equal(letter.body, `${TEXT}\n\n${SHORT}`); assert.deepEqual(letter.notes.filter(item => /signature/i.test(item)), []);
  const revised = await reviseLetter({ ...input, letter: { subject: letter.subject, body: `${TEXT}\n\n${SIGNATURE}\n\n${SIGNATURE}` }, how: 'mention Flask' }); assert.equal(revised.body, `${TEXT}\n\n${SHORT}`);
});

// ---------- The resume ----------
test('the resume that fills your profile goes with every application, before one that is closer to the job', async () => {
  const run = desk({ files: [file('backend', 'Backend Intern Contoso Python Flask services')] });
  const upload = { name: 'Asha_Resume.txt', data: Buffer.from(`${NAME}\nasha@example.com\nSkills\nPython, SQL\nProjects\nTracker\nA Flask app.`).toString('base64') };
  run.engine.profiles.fillFromResume = async () => ({ kind: 'resume', filled: 0, found: [], missing: [], roles: [], jobTypes: [], notes: [] });
  const filled = await run.api('/api/profile/resume', upload), main = mainResume(run.store.read());
  assert.deepEqual(filled.resume, { used: true, name: 'Asha_Resume.txt' }); assert.equal(filled.kind, undefined);
  assert.deepEqual([main.name, main.approved, run.store.read().settings.resumePick], ['Asha_Resume.txt', true, 'always'], 'also when the profile knew every detail already');
  const draft = await run.write(); assert.deepEqual(draft.attachmentIds, [main.id]); assert.match(draft.resumeReason, /your resume for applications/); assert.ok(draft.body.endsWith(SHORT));
  assert.equal(run.box.drafts.size, 1); assert.deepEqual((await inGmail(run)).attachments.map(item => item.name), ['Asha_Resume.txt']);
  // The same file again, from the library or as an upload, is not stored twice.
  await run.api('/api/profile/resume', { id: main.id }); await run.api('/api/profile/resume', upload); assert.equal(run.store.read().attachments.length, 2);
  // Notes and a LinkedIn export fill the profile, and are never sent to anyone.
  run.engine.profiles.fillFromResume = async () => ({ kind: 'linkedin' }); assert.equal((await run.api('/api/profile/resume', { name: 'Profile.pdf', data: upload.data })).resume.used, false);
  run.engine.profiles.fillFromResume = async () => ({ kind: 'markdown' }); assert.equal((await run.api('/api/profile/resume', { name: 'notes.md', data: upload.data })).resume.used, false);
  assert.equal(run.store.read().attachments.length, 2); assert.equal(mainResume(run.store.read()).id, main.id);
  // You can choose another one, or the closest one for each job.
  await run.api('/api/resumes/default', { id: 'backend' }); assert.equal(mainResume(run.store.read()).id, 'backend');
  const closest = validateSettings({ resumePick: 'closest' }, run.store.read().settings); assert.deepEqual([closest.resumePick, closest.resumeId], ['closest', 'backend']); assert.equal(mainResume({ ...run.store.read(), settings: closest }), null);
  assert.equal(validateSettings({ resumeId: 'general' }, closest).resumePick, 'always', 'naming one chooses it');
  await assert.rejects(run.api('/api/resumes/default', { id: 'nothing' }), { code: 'RESUME_REQUIRED' });
});

test('applications that wait get the resume and the full signature, here and in Gmail, once', async () => {
  const run = desk();
  await waiting(run, { id: 'old' }); await waiting(run, { id: 'twice', body: `${TEXT}\n\n${SIGNATURE}\n\n${SIGNATURE}`, files: [] });
  await run.store.update(state => { state.settings.resumePick = 'always'; state.settings.resumeId = 'general'; });
  await run.renew();
  for (const id of ['old', 'twice']) {
    const draft = run.draft(id), stored = await inGmail(run, id);
    assert.deepEqual([draft.attachmentIds, draft.status, draft.body], [['general'], 'review', `${TEXT}\n\n${SHORT}`], id); assert.equal(stored.messageId, draft.gmail.messageId); assert.ok(!draft.gmail.unfinished);
    assert.deepEqual(stored.attachments.map(item => item.name), ['general.pdf'], id); assert.equal(count(stored.body, NAME), 1, id); assert.match(stored.body, /github\.com\/asha-synthetic/);
  }
  assert.equal(run.box.sent.length, 0, 'nothing is sent by it'); assert.match(run.store.read().audit.at(-1).message, /^general\.pdf is now attached to 2 waiting applications\. 2 waiting applications now end with your full signature\.$/);
  const { update, get } = run.box.calls; await run.renew(); await run.renew(); assert.deepEqual([run.box.calls.update, run.box.calls.get], [update, get], 'and then they are left alone');
  // Reading a draft back never takes InboxPilot's own version for a change of yours.
  run.box.drafts.get(run.draft('old').gmail.id).message.id = 'gm-new'; assert.equal(await run.engine.outbox.pull('old'), 'same');
  // Another resume, another signature: what waits follows.
  await run.store.update(state => { state.attachments.push(file('newer', 'Asha Verma. Newer.')); }); await run.api('/api/resumes/default', { id: 'newer' }); await run.api('/api/settings', { signature: `${NAME}\nPhone: +91 90000 33344` }); await run.renew();
  assert.deepEqual(run.draft('old').attachmentIds, ['newer']); assert.ok(run.draft('old').body.endsWith(`consideration.\n\nBest regards,\n${NAME}\nPhone: +91 90000 33344`));
});

test('what you chose or agreed to yourself is not touched', async () => {
  const run = desk({ files: [file('general', 'a'), file('special', 'b')], settings: { resumeId: 'general', resumePick: 'always' } });
  const first = await run.write(); assert.deepEqual(first.attachmentIds, ['general']);
  await run.api('/api/drafts/update', { id: first.id, to: first.to, subject: first.subject, body: TEXT, attachmentIds: ['special'] }); await run.renew();
  assert.deepEqual([run.draft().attachmentIds, run.draft().body], [['special'], TEXT], 'your choice for one application stays, and so does your text');
  const state = run.store.read(), draft = { ...state.drafts[0], attachmentIds: [], signedWith: '' };
  for (const change of [{ status: 'sent' }, { status: 'sending' }, { status: 'uncertain' }, { status: 'outbox', mode: 'command' }, { google: { message: 'x' } }, { strangeFiles: ['other.pdf'] }]) assert.equal(renewalOf({ ...draft, ...change }, state), null, JSON.stringify(change));
  assert.ok(renewalOf({ ...draft, status: 'outbox', mode: 'automatic' }, state));
});

test('without any resume an application still opens, says so in plain words, and is completed once there is one', async () => {
  const run = desk({ settings: { resumeId: 'general', resumePick: 'always' } });
  const draft = await run.write(); await run.api('/api/resumes/remove', { id: 'general' });
  assert.deepEqual([run.store.read().settings.resumeId, run.draft().lostResume.name], ['', 'general.pdf']); await run.renew();
  const seen = await run.api('/api/drafts/preview', { id: draft.id }); assert.deepEqual(seen.draft.attachmentIds, []); assert.ok(seen.hash);
  await assert.rejects(run.api('/api/drafts/send', { id: draft.id, hash: seen.hash }), { code: 'RESUME_REQUIRED', message: 'Choose an approved resume.' });
  // You change the letter in Gmail meanwhile: the removed resume that still hangs on it there is not a strange file.
  run.box.edit(run.draft().gmail.id, { body: `${TEXT.replace('clear services', 'small services')}\n\n${SHORT}` });
  await run.store.update(state => { state.attachments.push(file('next', 'Asha Verma. Next.', { approved: false })); });
  await run.api('/api/resumes/approve', { id: 'next', sha256: run.store.read().attachments[0].sha256 });
  const again = await run.api('/api/drafts/preview', { id: draft.id });
  assert.deepEqual([again.draft.attachmentIds, again.draft.strangeFiles, again.changedInGmail], [['next'], [], true], 'opening it is enough'); assert.match(again.draft.body, /small services/);
  assert.deepEqual((await inGmail(run)).attachments.map(item => item.name), ['next.pdf']);
  await run.api('/api/drafts/send', { id: draft.id, hash: again.hash }); assert.deepEqual([run.box.sent.length, run.box.sent[0].files], [1, ['next.pdf']]); assert.match(run.box.sent[0].html, /<a href="https:\/\/github\.com\/asha-synthetic">/);
});

test('when Gmail cannot be written, the version before is never what goes out', async () => {
  const run = desk({ settings: { resumeId: 'general', resumePick: 'always' } }); await waiting(run, { id: 'old' });
  const { AppError } = await import('../src/errors.mjs');
  run.box.fail.updateDraft = Object.assign(new AppError('GOOGLE_OFFLINE', 'Gmail could not be reached.'), { keep: true }); await run.renew();
  assert.ok(run.draft('old').gmail.unfinished); const seen = await run.api('/api/drafts/preview', { id: 'old' });
  await assert.rejects(run.api('/api/drafts/send', { id: 'old', hash: seen.hash })); assert.equal(run.box.sent.length, 0);
  delete run.box.fail.updateDraft; const ready = await run.api('/api/drafts/preview', { id: 'old' }); await run.api('/api/drafts/send', { id: 'old', hash: ready.hash });
  assert.deepEqual([run.box.sent[0].files, count(run.box.sent[0].body, 'Phone:')], [['general.pdf'], 1]);
});

test('an update keeps how your resumes are used', () => {
  const at = new Date(START).toISOString(), data = (files, extra = {}) => { const state = initialState(); state.attachments = files; Object.assign(state.profile, { confirmed: true }, extra.profile); Object.assign(state.settings, extra.settings); state.profileSources = extra.sources || []; upgradeResumes(state, at); return state; };
  const several = data([file('a', 'a'), file('b', 'b')], { settings: { resumeId: 'a' } }); assert.deepEqual([several.settings.resumePick, several.settings.resumeId, mainResume(several)], ['closest', 'a', null], 'several resumes go on being matched');
  assert.equal(mainResume(data([file('a', 'a')])).id, 'a');
  const mine = file('mine', 'mine', { approved: false }), sources = [{ kind: 'resume', sha256: 'older', importedAt: '2026-12-01' }, { kind: 'resume', sha256: mine.sha256, importedAt: '2026-12-05' }, { kind: 'linkedin', sha256: 'x', importedAt: '2026-12-06' }];
  const filled = data([{ ...mine }], { sources }); assert.equal(mainResume(filled).id, 'mine', 'the resume that filled your confirmed profile is used'); assert.match(filled.audit.at(-1).message, /filled your profile/);
  for (const extra of [{ sources, profile: { confirmed: false } }, { sources, profile: { reviewPending: true } }, { sources, settings: { applications: 'automatic' } }, { sources: [] }]) assert.equal(mainResume(data([{ ...mine }], extra)), null, 'nothing is approved for you otherwise');
  const settled = data([file('a', 'a')]); settled.settings.resumePick = 'closest'; assert.equal(upgradeResumes(settled, at), false); assert.equal(settled.settings.resumePick, 'closest');
});
