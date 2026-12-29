import test from 'node:test';
import assert from 'node:assert/strict';
import { learnStyle, unwrap, writeApplication, checkLetter, jobKind, withoutLogistics } from '../src/application-writer.mjs';
import { MemoryStore, initialState } from '../src/store.mjs';
import { Automation } from '../src/automation.mjs';
import { SCOPES } from '../src/google.mjs';
import { hash } from '../src/mail.mjs';
import { withDrafts } from '../eval/drafts.mjs';

const tailored = `Dear Ms Rao,

I am interested in the six-month Data Intern role at Orbit Labs shared by the
Placement Office on 3 March. My SQL and Python work fits the reporting
duties described.

I independently built Tracker <https://github.com/alex/tracker>, a Flask app.

My resume is attached.

Best regards,
Alex Example
+91 9000000000 <+91%209000000000>
alex@example.com`;
const generic = role => `Dear Hiring Team,\n\nI am writing to apply for the ${role} opportunity shared by my university placement office. I am a final-year student with Python, SQL, Flask and reporting experience across several independent projects and libraries that I maintain with tests and documentation.\n\nMy work includes data pipelines, dashboards, automated reports, model evaluation, API development and careful testing, which I believe matches the responsibilities described in the opening.

I have attached my resume for your consideration and would welcome the chance to discuss the role, location and joining arrangements with your team at a convenient time.\n\nBest regards,\nAlex Example`;
const sent = (subject, text, receivedAt) => ({ subject, text, receivedAt, attachments: [{ name: 'resume.pdf' }] });
// A professional letter body needs some substance; distinct sentences without numbers or logistics.
const prose = ['My backend work covers request handling, validation and clear error messages for the people who call each endpoint.',
  'My testing work pairs small unit checks with a few complete runs, so regressions are noticed before a release.',
  'My reporting work turned scattered spreadsheets into one weekly summary that two teams still read.',
  'My database work included indexes, migrations and a careful review of slow queries.',
  'My interface work kept forms short and explained every mistake next to the field that caused it.',
  'My deployment work replaced manual copying with a repeatable script and a written checklist.',
  'My documentation work gave new contributors a guide they could follow without asking for help.',
  'My debugging work relies on reproducing a fault first and then changing one thing at a time.',
  'My review work focuses on naming, edge cases and whether the next reader will understand the code.',
  'My analysis work compared several approaches and recorded why the simplest one was chosen.'].join(' ');
// Different wording, so two fixture letters are not mistaken for copies of one template.
const prose2 = ['During one pipeline assignment I documented decisions and measured how long every stage took.',
  'A dashboard I maintained answered the three questions that managers asked most often.',
  'For a migration I wrote a rehearsal plan, tried it twice and kept the old copy until everyone agreed.',
  'Monitoring taught me to alert on symptoms that visitors notice rather than on every internal event.',
  'I also prepared an accessibility review, tested with a screen reader and corrected the page order.',
  'Performance tuning began with a profile of real traffic, which showed one costly loop.',
  'Onboarding sessions I held for juniors became a short handbook with worked examples.',
  'Research summaries I shared with stakeholders stated the open doubts as plainly as the findings.'].join(' ');

test('style learning keeps distinct letters, skips follow-ups and finds the signature', () => {
  const style = learnStyle([
    sent('Application for Data Intern - Alex Example', tailored + '\n'.repeat(2) + 'x '.repeat(200), '2026-12-05'),
    sent('Application for Analyst - Alex Example', generic('Analyst'), '2026-12-02'),
    sent('Application for Tester - Alex Example', generic('Tester'), '2026-12-01'),
    sent('Follow-up on Interview - Alex Example', generic('Interview'), '2026-12-04'),
  ]);
  assert.equal(style.examples.length, 2, 'copies of one template count once; follow-ups are not applications');
  assert.match(style.examples[0].body, /role at Orbit Labs shared by the Placement Office on 3 March\. My SQL/, 'hard-wrapped lines are rejoined');
  assert.match(style.examples[0].body, /Tracker \(https:\/\/github\.com\/alex\/tracker\)/);
  assert.equal(style.signature, 'Best regards,\nAlex Example\n+91 9000000000\nalex@example.com');
  assert.equal(unwrap('Line one\nline two\n\nBest regards,\nAlex Example'), 'Line one line two\n\nBest regards,\nAlex Example');
});

test('the letter keeps facts honest and always ends with the person’s signature', async () => {
  let request;
  const provider = { generate: async options => { request = options; return { model: 'qwen3:8b', text: JSON.stringify({
    subject: 'Application for Backend Intern - Alex Example',
    body: 'Dear Ms Rao,\n\nI am interested in the Backend Intern role at Nimbus shared on 9 January. I have built 12 production APIs with Flask.\n\nMy resume is attached; see https://alex.invalid/portfolio for more.\n\nThank you for considering my profile.\n\nRegards,\nAlex',
  }) }; } };
  const letter = await writeApplication({
    provider, model: 'qwen3:8b', profile: { name: 'Alex Example', email: 'alex@example.com', skills: 'Python, Flask', projects: 'Tracker: a Flask app', interests: 'Backend roles' },
    resumeText: 'Alex Example\nB.Tech, graduating 2027\nTracker – Flask app', job: { subject: 'Backend Intern at Nimbus', from: 'jobs@nimbus.example', receivedAt: '2026-01-09', text: 'Nimbus hires a Backend Intern. Shared on 9 January. Contact Mr Sen.' },
    alert: { company: 'Nimbus', role: 'Backend Intern', recruiterEmail: 'jobs@nimbus.example', skills: ['Flask'] },
    style: { examples: [{ subject: 'Application for Data Intern', body: tailored }] }, signature: 'Best regards,\nAlex Example\n+91 9000000000',
  });
  assert.equal(request.numCtx, 12288); assert.match(request.messages[1].content, /Orbit Labs/, 'past letters are sent as style references');
  assert.ok(letter.body.endsWith('Thank you for considering my profile.\n\nBest regards,\nAlex Example\n+91 9000000000'), 'the model’s own closing is replaced by the saved signature');
  assert.equal(letter.body.match(/regards/gi).length, 1);
  const notes = letter.notes.join(' ');
  assert.match(notes, /numbers.*12/); assert.match(notes, /links.*alex\.invalid/); assert.match(notes, /reuses "Ms Rao"/);
  assert.deepEqual(checkLetter({ body: `Dear Mr Sen,\n\nI graduate in 2027. ${prose}` }, { sources: 'graduating 2027', examples: [], jobText: 'Contact Mr Sen.' }), []);
});

function fixture({ letters }) {
  const state = initialState();
  state.profile = { name: 'Alex Example', email: 'alex@example.com', identity: '', persona: 'student', skills: 'Python, Flask', projects: 'Tracker: a Flask app', interests: '', confirmed: true };
  state.settings = { ...state.settings, model: 'm', resumeId: 'r1', notifications: false, signature: 'Best regards,\nAlex Example' };
  state.accounts = [{ id: 'a1', email: 'alex@gmail.com', scopes: Object.values(SCOPES), tokens: {} }];
  const bytes = Buffer.from('Alex Example\nPython, Flask\nTracker – Flask app');
  state.attachments = [{ id: 'r1', name: 'resume.txt', mimeType: 'text/plain', data: bytes.toString('base64'), size: bytes.length, text: bytes.toString(), sha256: hash(bytes), approved: true }];
  const store = new MemoryStore(state), requests = [];
  const provider = { generate: async request => { requests.push(request); const body = letters[Math.min(requests.length, letters.length) - 1]; if (!body) throw new Error('offline'); return { model: 'm', text: JSON.stringify({ subject: 'Application for Backend Intern - Alex Example', body }) }; } };
  const mail = withDrafts({}), engine = new Automation({ store, google: {}, mail, provider, now: () => Date.parse('2026-12-07T06:00:00Z') });
  const alert = { id: 'al1', accountId: 'a1', company: 'Nimbus', role: 'Backend Intern', recruiterEmail: 'jobs@nimbus.example', skills: ['Flask'], resumeSuggestions: [] };
  const message = { id: 'm1', subject: 'Backend Intern at Nimbus', from: 'jobs@nimbus.example', replyTo: 'jobs@nimbus.example', text: 'Nimbus hires a Backend Intern. Email jobs@nimbus.example.', receivedAt: '2026-12-06' };
  return { engine, store, requests, alert, message };
}
const clean = 'Dear Nimbus Hiring Team,\n\nI am applying for the Backend Intern role at Nimbus. I built Tracker, a Flask app, and use Python daily for backend work that matches your description.\n\n' + prose + '\n\nMy resume is attached. Thank you for considering my profile.';

test('a letter that passes every check is kept as it is; one that fails is written again, told what was wrong', async () => {
  const first = fixture({ letters: [clean] });
  const draft = await first.engine.prepareDraft(first.alert, first.message);
  assert.deepEqual([draft.tailored, draft.firstTry, draft.letterNotes, first.requests.length], [true, true, [], 1]);
  assert.equal(draft.subject, 'Application for Backend Intern - Alex Example');

  const second = fixture({ letters: [clean + ' I shipped 40 services.', clean] });
  const fixed = await second.engine.prepareDraft(second.alert, second.message);
  assert.equal(second.requests.length, 2);
  assert.match(second.requests[1].messages.at(-1).content, /40/, 'the second try is told which number is not in the resume');
  assert.deepEqual([fixed.firstTry, fixed.letterNotes], [false, []]);
  assert.doesNotMatch(fixed.body, /40 services/);

  // Talk of pay, dates or commitments is taken out by code, without a second try, and the rest of the letter stays.
  const talk = fixture({ letters: [clean + ' I am available from 1 June and my commitment is full. I also enjoy careful testing.'] });
  const cut = await talk.engine.prepareDraft(talk.alert, talk.message);
  assert.deepEqual([talk.requests.length, cut.firstTry, cut.letterNotes], [1, false, []]);
  assert.doesNotMatch(cut.body, /commitment|available/); assert.match(cut.body, /careful testing/); assert.match(cut.body, /Alex Example/);

  // Two more tries at most. One that is worse is thrown away, and what is still wrong stays listed for you.
  const stubborn = fixture({ letters: [clean + ' I shipped 40 services.', clean + ' I shipped 40 services for 90 clients at https://nowhere.example.'] });
  const kept = await stubborn.engine.prepareDraft(stubborn.alert, stubborn.message);
  assert.equal(stubborn.requests.length, 3);
  assert.match(kept.body, /40 services\./); assert.doesNotMatch(kept.body, /90 clients/);
  assert.match(kept.reviewNotes.join(' '), /40/);

  // Without a letter the application waits: the standard text is never taken for one (more in letters.test.mjs).
  const offline = fixture({ letters: [] }), standard = await offline.engine.prepareDraft(offline.alert, offline.message);
  assert.equal(standard.tailored, false); assert.equal(standard.unwritten.tries, 1); assert.equal(standard.gmail, null);
});

test('style references prefer letters without pay, duration, location or availability talk, and drop such sentences', () => {
  const letter = (greeting, opening, extra) => `${greeting}\n\n${opening} My Python and SQL work fits the reporting duties described in the posting.\n\n${prose}\n\n${extra}My resume is attached. Thank you for your time and consideration.\n\nBest regards,\nAlex Example\nalex@example.com`;
  const heavy = { id: 'heavy1', ...sent('Application for SDE Intern - Alex Example', letter('Dear Mr Rao,', 'I am interested in the two-month remote SDE Internship at Orbit Labs shared by the Placement Office on 4 December.', 'I understand that this requires a full-time commitment. Could you share the expected hours, stipend and selection timeline? For any full-time conversion, I am targeting annual compensation above ₹7 LPA. I am based in Pune and open to relocation. '), '2026-12-05') };
  const light = { id: 'light1', ...sent('Application for Data Intern - Alex Example', letter('Dear Ms Iyer,', 'I am writing regarding the six-month Data Intern opportunity in Nikol, Ahmedabad, shared by the Placement Office on 1 December.', 'I am open to discussing the role, location and joining arrangements. ').replace(/Python and SQL/, 'SQL and dashboard').replace(prose, prose2), '2026-12-02') };
  const removed = { id: 'gone1', ...sent('Full-Stack Intern', letter('Dear Hiring Team,', 'I am applying for your Full-Stack internship.', 'Could we discuss the internship duration, expected availability, and project requirements? ').replace(/Python and SQL/, 'React and Node'), '2026-12-06') };
  const style = learnStyle([removed, heavy, light], { excluded: ['gone1'] });
  assert.deepEqual(style.examples.map(example => example.id), ['light1', 'heavy1'], 'the excluded letter is skipped and the cleaner letter comes first');
  assert.match(style.examples[0].body, /^Dear Ms Iyer,\n\nI am writing regarding the Data Intern opportunity shared by the Placement Office on 1 December\./);
  assert.match(style.examples[1].body, /the SDE Internship at Orbit Labs shared/);
  for (const example of style.examples) assert.doesNotMatch(example.body, /stipend|compensation|LPA|relocation|based in|location|commitment|hours|two-month|six-month|remote/i);
  assert.equal(style.signature, 'Best regards,\nAlex Example\nalex@example.com');
  assert.equal(withoutLogistics('Dear Team,\n\nI applied for the role.\n\nRegards,\nAlex'), 'Dear Team,\n\nI applied for the role.\n\nRegards,\nAlex');
});

test('full letters outrank short notes, even newer notes without logistics', () => {
  const full = { id: 'full1', ...sent('Application for Data Intern - Alex Example', `Dear Ms Iyer,

I am writing regarding the Data Intern opportunity. I am open to discussing the role, location and joining arrangements.

${prose}

${prose2}

My resume is attached. Thank you for your time and consideration.

Best regards,
Alex Example`, '2026-12-02') };
  const note = { id: 'note1', ...sent('Application for AI Intern - Alex Example', `Dear Hiring Team,

I am applying for the AI Intern role. ${prose.split('. ').slice(0, 6).join('. ')}.

Best regards,
Alex Example`, '2026-12-06') };
  const style = learnStyle([note, full]);
  assert.deepEqual(style.examples.map(example => example.id), ['full1', 'note1']);
  assert.doesNotMatch(style.examples[0].body, /location|joining/);
});

test('letters that copy another job, talk logistics or ask questions are flagged', () => {
  const fullTime = 'AI/ML Engineer @ d3v Cloud\nFrom: donotreply@match.indeed.com\nReceived: 4 December 2026\nAI/ML Engineer, Remote. Salary: ₹3,70,000 - ₹8,00,000 a year. Job type: Full-time, Permanent. Requirements: LangChain, vector databases.';
  assert.equal(jobKind(fullTime), 'full-time job'); assert.equal(jobKind('Data Intern at Orbit Labs, stipend per month'), 'internship');
  const examples = [{ body: unwrap(tailored) }];
  const body = `Dear d3v Cloud Hiring Team,\n\nI am interested in the AI/ML Engineer internship role at d3v Cloud shared by the Placement Office on 4 December. I use LangChain with vector databases.\n\nI would be learning your deepfake-detection domain. ${prose}\n\nCould you confirm the start dates, stipend and schedule?\n\nBest regards,\nAlex Example`;
  const notes = checkLetter({ subject: 'Application for AI/ML Engineer - Alex Example', body }, { sources: `Alex Example LangChain vector databases ${fullTime}`, examples, jobText: fullTime }).join(' ');
  assert.match(notes, /earlier application.*Placement Office/); assert.match(notes, /full-time job as an internship/);
  assert.match(notes, /Remove talk of pay.*stipend/); assert.match(notes, /asks a question/); assert.match(notes, /deepfake-detection/);
  const clean = `Dear d3v Cloud Hiring Team,\n\nI am interested in the AI/ML Engineer role at d3v Cloud. I use LangChain with vector databases.\n\n${prose}\n\nThank you for your time and consideration.\n\nBest regards,\nAlex Example`;
  assert.deepEqual(checkLetter({ subject: 'Application for AI/ML Engineer - Alex Example', body: clean }, { sources: `Alex Example ${fullTime}`, examples, jobText: fullTime }), []);
});

test('drafts must read as professional letters', () => {
  const jobText = 'Nimbus is hiring a Backend Intern.\nContact jobs@nimbus.example';
  const check = body => checkLetter({ subject: 'Application for Backend Intern - Alex Example', body: `${body}\n\nBest regards,\nAlex Example` }, { sources: 'B.Tech', examples: [], jobText }).join(' ');
  assert.match(check(`Hey team,\n\nThis is my dream job and I am super excited! 🚀 ${prose}`), /formal greeting.*more formal \(avoid: hey, dream job, super excited\); no exclamation marks or emojis/);
  assert.match(check(`Dear Nimbus Hiring Team,\n\nAs an AI language model, here is the letter. ${prose}`), /does not belong in an email/);
  const many = Array.from({ length: 6 }, (_, index) => `https://github.com/alex/project-${index}`).join(' | ');
  assert.match(check(`Dear Nimbus Hiring Team,\n\n${prose}\n\nMy work: ${many}.`), /lists 6 links; keep the two or three/);
  assert.doesNotMatch(check(`Dear Nimbus Hiring Team,\n\n${prose}\n\nMy work: https://github.com/alex | https://github.com/alex/project-1.`), /links; keep/);
  assert.match(check(`Dear Nimbus Hiring Team,\n\n${prose} ${prose}`), /repeats a sentence/);
  assert.match(check(`Dear Nimbus Hiring Team,\n\n${[prose, prose.replace(/My /g, 'Our '), prose.replace(/My /g, 'Their '), prose.replace(/My /g, 'Each ')].join(' ')}`), /letter is long/);
  assert.match(check('Dear Nimbus Hiring Team,\n\nI would like to apply.'), /very short/);
  assert.match(check(`Dear Nimbus Hiring Team,\n\nEducation:\n• B.Tech\n\n${prose}`), /headings or bullet points/);
  assert.match(checkLetter({ subject: 'Application for Gen AI Engineer - Alex Example', body: `Dear Nimbus Hiring Team,\n\n${prose}` }, { sources: '', examples: [], jobText }).join(' '), /does not name the role "Gen AI Engineer"/);
  assert.equal(check(`Dear Nimbus Hiring Team,\n\n${prose}\n\nThank you for your time and consideration.`), '');
});

test('resume hyperlinks reach the writer; subjects and spacing are made consistent', async () => {
  let request;
  const provider = { generate: async options => { request = options; return { model: 'm', text: JSON.stringify({ subject: 'Excited to join Nimbus!!', body: `Dear Nimbus Hiring Team,\n\n\n\nI am applying for the Backend Intern role at Nimbus.  I built Tracker (https://github.com/alex/tracker) and Notes (https://alex.example/notes), both Flask apps that match your backend work.   \n\n${prose}\n\nMy resume is attached. Thank you for considering my profile.` }) }; } };
  const letter = await writeApplication({ provider, model: 'm', profile: { name: 'Alex Example', email: 'alex@example.com', skills: 'Flask', projects: '', interests: '' },
    resumeText: 'Alex Example\nTracker – Flask app\n\nDocument links\nProject site: https://alex.example/notes\n', job: { subject: 'Backend Intern at Nimbus', from: 'jobs@nimbus.example', receivedAt: '2026-12-06T05:00:00Z', text: 'Nimbus hires a Backend Intern.' },
    alert: { company: 'Nimbus', role: 'Backend Intern', recruiterEmail: 'jobs@nimbus.example', skills: [] }, style: { examples: [{ body: `${unwrap(tailored)}\n\nCould you share the stipend?` }] } });
  const sent = JSON.parse(request.messages[1].content);
  assert.deepEqual(sent.resumeLinks, ['Project site: https://alex.example/notes']); assert.doesNotMatch(sent.resume, /Document links/);
  assert.match(sent.jobEmail, /Received: 6 December 2026/); assert.equal(sent.jobKind, 'internship');
  assert.doesNotMatch(sent.pastApplicationsForStyleOnly[0], /stipend/, 'older stored references are cleaned before use');
  assert.match(request.messages[0].content, /Ask no questions/); assert.match(request.messages[0].content, /Never mention, ask about or negotiate pay/);
  assert.equal(letter.subject, 'Application for Backend Intern - Alex Example');
  assert.match(letter.body, /^Dear Nimbus Hiring Team,\n\nI am applying for the Backend Intern role at Nimbus\. I built/); assert.doesNotMatch(letter.body, / {2,}|\n{3,}/);
  assert.deepEqual(letter.notes, [], 'a link from the resume or an earlier letter of the person’s own is not flagged');
});

test('a removed letter stays out of the learned style, and a learned signature follows the new references', async () => {
  const letter = (who, sign) => `Dear ${who},\n\nI am applying for the Data Intern role at Orbit Labs. My SQL work fits the duties described.\n\n${prose}\n\nMy resume is attached. Thank you for your time.\n\n${sign}`;
  const messages = { new1: { id: 'new1', ...sent('Full-Stack Intern', letter('Hiring Team', 'Kind regards,\nAlex Example'), '2026-12-06') }, old1: { id: 'old1', ...sent('Application for Data Intern - Alex Example', letter('Ms Iyer', 'Best regards,\nAlex Example\n+91 9000000000').replace(prose, prose2), '2026-12-02') } };
  const state = initialState(); state.accounts = [{ id: 'a1', email: 'alex@example.com', scopes: [], tokens: {} }];
  const store = new MemoryStore(state), google = { listMessages: async () => ({ messages: [{ id: 'new1' }, { id: 'old1' }] }), message: async (_account, id) => messages[id] };
  const engine = new Automation({ store, google, mail: google, provider: {}, now: () => Date.parse('2026-12-07T00:00:00Z') });
  await engine.learnStyle('a1');
  assert.equal(store.read().settings.signature, 'Kind regards,\nAlex Example');
  const result = await engine.excludeStyleLetter('a1', 'new1');
  assert.deepEqual(store.read().style.excluded, ['new1']); assert.deepEqual(store.read().style.examples.map(example => example.id), ['old1']);
  assert.equal(result.signature, 'Best regards,\nAlex Example\n+91 9000000000', 'the learned signature follows the remaining letters');
  await store.update(data => { data.settings.signature = 'Warm regards,\nAlex'; });
  await engine.learnStyle('a1');
  assert.equal(store.read().settings.signature, 'Warm regards,\nAlex', 'a signature the person edited is kept');
  await assert.rejects(engine.excludeStyleLetter('a1', '../x'), /Choose a learned letter/);
});

test('joining and work-location lines never count as acceptable letter content',async()=>{
  const { LOGISTICS }=await import('../src/application-writer.mjs');
  assert.ok(LOGISTICS.test('I am an immediate joiner.'));assert.ok(LOGISTICS.test('I can join immediately.'));assert.ok(!LOGISTICS.test('I built an immediate-mode renderer.'));
});

test('an email that failed processing (no company, role or recipient) can still be drafted by hand', async () => {
  const { engine, store, message } = fixture({ letters: [clean] });
  // The shape stored when a scan could not analyse an email.
  const failed = { id: 'failed1', accountId: 'a1', messageId: 'm1', subject: 'Hiring', category: 'general', importance: 'high', matches: [], skills: [], resumeSuggestions: [], attachmentNotes: ['Processing failed.'], links: [] };
  const draft = await engine.prepareDraft(failed, { ...message, replyTo: '' }, { manual: true });
  assert.equal(draft.status, 'review'); assert.equal(draft.to, ''); assert.equal(engine.mail.box.sent.length, 0);
  assert.match(draft.reviewNotes.join(' '), /No recruiter address/);
  assert.equal(store.read().drafts.length, 1);
});

test('a date followed by a new sentence is not taken for a detail from an earlier letter', () => {
  const examples = [{ body: 'Dear Hiring Team,\n\nI am applying for the Analyst role shared by Placement Office on 2 December. My SQL work fits the role.\n\nBest regards,\nAlex Example' }];
  const letter = { subject: 'Application for Support Engineer - Alex Example', body: 'Dear Evertz Hiring Team,\n\nI am writing about the Support Engineer role shared on 6 December. My Linux work fits the role.\n\nBest regards,\nAlex Example' };
  const notes = checkLetter(letter, { sources: 'Alex Example Linux', examples, jobText: 'Evertz hires a Support Engineer. Linux skills needed.' }).join(' ');
  assert.doesNotMatch(notes, /earlier application/);
  const copied = { ...letter, body: letter.body.replace('shared on', 'shared by Placement Office on') };
  assert.match(checkLetter(copied, { sources: 'Alex Example Linux', examples, jobText: 'Evertz hires a Support Engineer. Linux skills needed.' }).join(' '), /earlier application.*Placement Office/);
});

test('technologies taken from the job email but missing from the resume are flagged', () => {
  const jobText = 'Evertz hires a Technical Support Engineer. Needs Linux/Unix, TCP/IP networking, SQL, Python, Tomcat and strong problem-solving.';
  const jobSkills = ['Linux', 'SQL', 'Python', 'Tomcat', 'Problem Solving', 'customer communication'];
  const candidate = 'Alex Example. Skills: Python, SQL, PostgreSQL, REST APIs, Docker. Diagnosed retrieval failures.';
  const letterWith = middle => ({ subject: 'Application for Technical Support Engineer - Alex Example', body: `Dear Evertz Hiring Team,\n\n${middle}\n\nBest regards,\nAlex Example` });
  const check = middle => checkLetter(letterWith(middle), { sources: `${candidate}\n${jobText}`, examples: [], jobText, candidate, jobSkills }).join(' ');
  const invented = check('My experience with Linux systems, Python and SQL fits this role. I also handled Tomcat servers and strong problem solving.');
  assert.match(invented, /from the job email, not your resume or profile: Linux, Tomcat\./);
  // Skills the resume names, soft skills and an honest learning sentence are fine.
  assert.doesNotMatch(check('My experience with Python, SQL and PostgreSQL fits this role, and I enjoy problem solving. Linux administration is something I would be learning.'), /from the job email/);
  // Without the candidate's own material (older callers), the check is skipped.
  assert.doesNotMatch(checkLetter(letterWith('My Linux work fits this role.'), { sources: jobText, examples: [], jobText }).join(' '), /from the job email/);
});
