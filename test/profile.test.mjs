import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MemoryStore, initialState } from '../src/store.mjs';
import { sections, plainLine, labelled, splitList } from '../src/profile/markdown.mjs';
import { readMarkdownProfile, reviewSections, latexToMarkdown, linkedinToMarkdown, looksLikeLinkedIn, readGitHub, portfolioUrl, readPortfolio, factValue } from '../src/profile/importers.mjs';
import { scriptsToMarkdown } from '../src/profile/site-text.mjs';
import { hubOf, proposeChanges, applyChanges, completeness, validateHubForm, removeHubItem, skillList } from '../src/profile/hub.mjs';
import { chunkSections, forLetters, Knowledge, pack, unpack, similarity } from '../src/profile/knowledge.mjs';
import { eligibilityCriteria, checkEligibility, fitScore, fitReason, skillCoverage } from '../src/profile/match.mjs';
import { ProfileService } from '../src/profile/service.mjs';
import { destinationFor, allowPage } from '../src/security/egress.mjs';
import { checkLetter } from '../src/application-writer.mjs';

// A synthetic master profile laid out like a real one: confirmations after values, a private section, logs and notes.
const MASTER = readFileSync(new URL('./fixtures/master-profile.md', import.meta.url), 'utf8');
// The template that versions before 0.6.1 offered. Someone may still upload the copy they saved.
const TEMPLATE = readFileSync(new URL('./fixtures/older-profile-template.md', import.meta.url), 'utf8');
const base64 = text => Buffer.from(text).toString('base64');

// A stand-in embedding model: content words hashed into 1024 dimensions, so texts that share words point the same way.
const STOP = new Set(['the', 'and', 'with', 'for', 'from', 'that', 'this', 'are', 'was', 'its', 'into', 'your', 'you', 'our', 'their', 'they', 'them', 'has', 'have', 'all', 'any', 'can', 'not']);
const WORDS = text => (String(text).toLowerCase().replace(/^search_(?:document|query): /, '').match(/[a-z][a-z0-9+#.-]{2,}/g) || []).map(word => word.replace(/(?<=[a-z]{3})(?:es|s)$/, '')).filter(word => !STOP.has(word));
function wordVector(text) {
  const vector = new Array(1024).fill(0);
  for (const word of new Set(WORDS(text))) { let h = 0; for (const c of word) h = (h * 31 + c.charCodeAt(0)) >>> 0; vector[h % 1024] += 1; }
  return vector.some(Boolean) ? vector : vector.map((_, i) => i === 0 ? 1 : 0);
}
const embedder = (calls = { embed: 0 }) => ({ calls, embeddingModel: async () => 'nomic-embed-text:latest', embed: async ({ input }) => { calls.embed++; return input.map(wordVector); } });

function service({ provider = embedder(), state = initialState() } = {}) {
  const store = new MemoryStore(state);
  return { store, profiles: new ProfileService({ store, provider }) };
}
async function imported(options) {
  const { store, profiles } = service(options);
  const review = await profiles.importFile({ name: 'master_profile.md', data: base64(MASTER) });
  const result = await profiles.applyProposal({ id: review.id, accept: review.changes.filter(c => c.checked).map(c => c.id), sections: review.sections.filter(s => s.use).map(s => s.id), confirmed: true });
  return { store, profiles, review, result };
}

test('markdown: sections keep their heading path; links, bold and tables become plain text', () => {
  const read = sections('# Asha\n\nIntro line\n\n## Projects\n\n### Alpha\n\n- Link: [repo](https://github.com/a/alpha)\n\n```\n## not a heading\n```\n<!-- ## nor this -->\n## Skills\n\n| Name | Level |\n| --- | --- |\n| Python | **good** |');
  assert.equal(read.title, 'Asha');
  assert.deepEqual(read.sections.map(s => s.path.join(' › ')), ['Introduction', 'Projects', 'Projects › Alpha', 'Skills']);
  assert.equal(read.sections[2].parent, 1);
  assert.equal(plainLine('- Link: [repo](https://github.com/a/alpha)'), '- Link: repo (https://github.com/a/alpha)');
  assert.equal(plainLine('| Python | **good** |'), 'Python · good');
  assert.equal(plainLine('| --- | --- |'), '');
  assert.deepEqual(labelled('- CGPA: 8.1 / 10'), { label: 'CGPA', value: '8.1 / 10' });
  assert.equal(labelled('- Built a parser that reads: PDFs'), null, 'a sentence is not a label');
  assert.deepEqual(splitList('Python, SQL; PyTorch (CNNs, RNNs) and Docker.'), ['Python', 'SQL', 'PyTorch (CNNs, RNNs)', 'Docker']);
  assert.equal(factValue('Asha Verma — confirmed by the person on 2026-11-02.'), 'Asha Verma');
  assert.equal(factValue('Machine Learning — Credit Course'), 'Machine Learning — Credit Course');
});

test('master profile: code reads identity, education, skills, projects, experience, achievements and preferences', () => {
  const { facts, sections: parts } = readMarkdownProfile(MASTER);
  assert.equal(facts.name, 'Asha Verma');
  assert.equal(facts.email, 'asha.verma.synthetic@gmail.com', 'the personal email, not the college one');
  assert.equal(facts.phone, '+91 90000 11122');
  assert.equal(facts.links.github, 'https://github.com/asha-verma-synthetic', 'the direct link, not the short link');
  assert.equal(facts.links.linkedin, 'https://www.linkedin.com/in/asha-verma-synthetic/');
  assert.deepEqual({ ...facts.academics }, { degree: 'Bachelor of Technology in Computer Science and Engineering (AI & ML)', branch: 'Computer Science and Engineering (AI & ML)', university: 'Univ Institute of Technology', startYear: '2023', graduationYear: '2027', cgpa: '8.1', cgpaScale: '10', class10: '88', class12: '84', backlogs: '' });
  assert.deepEqual(facts.skills.map(s => s.name), ['Python', 'SQL', 'PyTorch', 'TensorFlow', 'scikit-learn', 'Pandas', 'NLP', 'Computer Vision', 'FastAPI', 'Docker', 'Git']);
  assert.deepEqual(facts.projects.map(p => [p.name, p.role, p.link]), [
    ['ResumeLens', 'Individual project', 'https://github.com/asha-verma-synthetic/resumelens'],
    ['TrafficCount', 'Co-author', 'https://github.com/asha-verma-synthetic/TrafficCount'],
    ['Retail Insights', 'Individual project', ''],
  ]);
  assert.deepEqual(facts.projects[0].stack, ['PyTorch', 'FastAPI', 'Hugging Face Transformers']);
  assert.equal(facts.projects[1].summary, 'Co-authored a YOLO-based toolkit that counts vehicles from traffic camera video with OpenCV and PyTorch.', 'the resume-ready wording, without what follows the quote');
  assert.deepEqual(facts.projects[2].stack, ['SQL', 'Pandas'], 'listed skills the project names join its stack');
  assert.deepEqual(facts.experience.map(e => [e.role, e.organization, e.dates]), [
    ['Technical Lead', 'Contoso Robotics Club, Univ Institute of Technology', 'January 2025 – December 2025'],
    ['Core Member', 'Fabrikam Coding Society', 'August 2024–May 2026'],
    ['Data Science Intern', 'Tailspin Analytics', 'June 2026 – ongoing'],
  ]);
  assert.equal(facts.experience[2].summary, 'Built a churn-prediction model and a weekly report pipeline for the analytics team.', 'a sentence about what the record says is not the summary');
  assert.deepEqual(facts.experience[2].tools, ['Python', 'Pandas', 'scikit-learn', 'Airflow']);
  assert.deepEqual(facts.achievements.map(a => a.title), ['Published and maintained one open-source Python library', 'Second Prize, Northwind Hackathon, Univ Institute of Technology', 'Applied Machine Learning']);
  assert.equal(facts.achievements[2].detail, 'Litware Online, March 2026');
  assert.deepEqual(facts.preferences.targetRoles, ['Machine learning engineer', 'NLP engineer', 'data scientist']);
  assert.deepEqual(facts.preferences.jobTypes, ['Internship', 'Full-time']);
  assert.deepEqual(facts.neverClaim, ['Rust']);
  // Sections: personal details are locked out; logs, rules and preferences are not knowledge unless ticked.
  const review = reviewSections(parts, { source: 's' }), byPath = path => review.find(s => s.path === path);
  assert.equal(byPath('Education › Personal details — added 2026-10-05').locked, true);
  assert.equal(byPath('Education › Personal details — added 2026-10-05').use, false);
  assert.equal(byPath('Application log — 2026-10-12').use, false);
  assert.equal(byPath('Rules for using this profile').use, false);
  assert.equal(byPath('ResumeLens — how it works').project, 'ResumeLens', 'a later section about a project belongs to it');
  assert.equal(byPath('Projects › ResumeLens: Transformer Resume Parser').use, true);
});

test('an older profile template that was never filled in proposes no sample values as facts', () => {
  const { facts } = readMarkdownProfile(TEMPLATE);
  const changes = proposeChanges(initialState().profile, facts, 'template');
  const values = changes.map(change => JSON.stringify(change.proposed));
  assert.equal(values.some(value => /example\.com|your-username|Your University|Project name|Organisation name|90000 00000/i.test(value)), false, values.join('\n'));
});

test('LaTeX and LinkedIn PDFs are turned into headed text that the same reader understands', () => {
  const md = latexToMarkdown('\\documentclass{article}\\begin{document}\\section{Projects}\\textbf{ResumeLens} -- parser in \\textit{PyTorch}\\\\\n\\href{https://github.com/a/r}{repo}\\section{Skills}Python, SQL\\end{document}');
  assert.match(md, /## Projects/); assert.match(md, /ResumeLens/); assert.match(md, /repo \(https:\/\/github\.com\/a\/r\)/);
  const linkedin = 'Contact\nwww.linkedin.com/in/asha-verma-synthetic (LinkedIn)\nTop Skills\nPyTorch\nPython\nAsha Verma\nStudent at Univ Institute of Technology\nSummary\nBuilds NLP tools.\nExperience\nTailspin Analytics\nData Science Intern\nJune 2026 - Present (7 months)\nEducation\nUniv Institute of Technology\nBachelor of Technology - BTech, Computer Science · (2023 - 2027)';
  assert.equal(looksLikeLinkedIn(linkedin), true);
  const read = readMarkdownProfile(linkedinToMarkdown(linkedin));
  assert.equal(read.facts.name, 'Asha Verma');
  assert.ok(read.facts.skills.some(skill => skill.name === 'PyTorch'));
  assert.equal(read.facts.experience[0]?.organization, 'Tailspin Analytics');
  assert.equal(read.facts.experience[0]?.role, 'Data Science Intern');
});

test('merge review: only the facts you accept change your profile, and the flat fields follow', () => {
  const { facts } = readMarkdownProfile(MASTER);
  const profile = { ...initialState().profile, name: 'Asha Verma', skills: 'Python' };
  const changes = proposeChanges(profile, facts, 'Master profile: test');
  assert.equal(changes.some(change => change.field === 'name'), false, 'an unchanged value is not proposed');
  assert.equal(changes.some(change => change.field === 'skills' && change.proposed === 'Python'), false, 'a skill you have is not proposed again');
  const cgpa = changes.find(change => change.field === 'academics.cgpa'), project = changes.find(change => change.field === 'projects' && change.proposed.name === 'ResumeLens');
  assert.equal(cgpa.checked, true, 'an empty field is filled by default');
  const { profile: next } = applyChanges(profile, changes, new Set([cgpa.id, project.id]));
  const hub = hubOf(next);
  assert.equal(hub.academics.cgpa, '8.1');
  assert.deepEqual(hub.projects.map(p => p.name), ['ResumeLens']);
  assert.equal(hub.academics.class10, '', 'facts you did not tick are left out');
  assert.match(next.projects, /ResumeLens/, 'the project also reaches the flat field older features read');
  assert.equal(next.skills, 'Python', 'skills you did not tick are not added');
  // Removing an entry, and never claiming a skill even if a project names it.
  const removed = removeHubItem(next, 'projects', hub.projects[0].id);
  assert.equal(hubOf(removed).projects.length, 0);
  assert.doesNotMatch(removed.projects, /ResumeLens/, 'the line the import added goes too');
  const never = { ...next, hub: { ...hub, neverClaim: ['FastAPI'] } };
  assert.equal(skillList(never).some(skill => /fastapi/i.test(skill)), false);
});

test('profile form: links must be https, marks within range and the fit minimum a whole number', () => {
  const previous = hubOf(initialState().profile);
  assert.throws(() => validateHubForm({ links: { github: 'http://github.com/a' } }, previous), /https/);
  assert.throws(() => validateHubForm({ academics: { cgpa: '11', cgpaScale: '10' } }, previous), /CGPA/);
  assert.throws(() => validateHubForm({ academics: { class12: '101' } }, previous), /0 to 100|between 0 and 100/);
  assert.throws(() => validateHubForm({ academics: { graduationYear: '27' } }, previous), /year/i);
  assert.throws(() => validateHubForm({ preferences: { minFit: 101 } }, previous), /0 to 100|between 0 and 100/);
  assert.throws(() => validateHubForm({ preferences: { jobTypes: ['Contract'] } }, previous));
  const ok = validateHubForm({ academics: { cgpa: '8.10', cgpaScale: '10', backlogs: '0' }, preferences: { minFit: 60, jobTypes: ['Internship'] }, neverClaim: ['Rust', 'Rust'] }, previous);
  assert.equal(ok.academics.cgpa, '8.1'); assert.equal(ok.preferences.minFit, 60); assert.deepEqual(ok.neverClaim, ['Rust']);
});

test('completeness counts what matching and letters need, and says why each missing item matters', async () => {
  const empty = completeness(initialState().profile);
  assert.equal(empty.percent, 0);
  assert.ok(empty.items.every(item => item.why));
  const { store, profiles } = await imported();
  const meter = (await profiles.publicState()).completeness;
  assert.ok(meter.percent >= 70, String(meter.percent));
  assert.deepEqual(meter.items.filter(item => !item.done).map(item => item.key).sort(), ['backlogs', 'identity', 'resume']);
  assert.equal(store.read().profile.confirmed, true);
});

test('knowledge: passages carry their heading path and project; letters never see pay, dates of birth or record notes', () => {
  const parts = reviewSections(readMarkdownProfile(MASTER).sections, { source: 's' }).map(section => ({ ...section, use: true }));
  const chunks = chunkSections(parts, { sourceId: 'src1' });
  assert.equal(chunks.some(chunk => /1 January 2005|12 Example Street/.test(chunk.text)), false, 'a locked section never becomes a passage, even if ticked');
  const lens = chunks.filter(chunk => chunk.ref?.name === 'ResumeLens');
  assert.equal(lens.length, 2);
  assert.ok(lens[0].text.startsWith('Projects › ResumeLens'));
  assert.ok(chunks.every(chunk => chunk.text.length <= 1700));
  const cleaned = forLetters('Built a churn model.\n- Expected CTC: 6 LPA\n- Stipend at least 20k per month.\n- Date of birth: 1 January 2005\nNumerical claims in the source:\n  - Accuracy improved by 30%.\n- Clarify before using exact figures.\nServes predictions through FastAPI.');
  assert.equal(cleaned, 'Built a churn model.\nServes predictions through FastAPI.');
  assert.ok(Math.abs(similarity(pack([1, 0, 0]), pack([2, 0, 0])) - 1) < 1e-6);
  assert.equal(unpack(pack([3, 4])).length, 2);
});

test('knowledge search: by meaning with an embedding model, by shared words without one', async () => {
  const chunks = [
    { id: 'a', sourceId: 's', path: 'Projects › ResumeLens', category: 'projects', ref: { kind: 'project', name: 'ResumeLens' }, text: 'ResumeLens parses resumes with a fine-tuned BERT transformer served by FastAPI.' },
    { id: 'b', sourceId: 's', path: 'Projects › TrafficCount', category: 'projects', ref: { kind: 'project', name: 'TrafficCount' }, text: 'TrafficCount counts vehicles in traffic video with YOLO and OpenCV.' },
  ];
  const words = await new Knowledge(null).search(chunks, 'vehicle counting with YOLO');
  assert.equal(words.mode, 'words'); assert.equal(words.results[0].chunk.id, 'b');
  const calls = { embed: 0 }, knowledge = new Knowledge(embedder(calls));
  const { changed } = await knowledge.embedChunks(chunks);
  assert.equal(changed.length, 2);
  const meaning = await knowledge.search(changed, 'transformer resume parser FastAPI');
  assert.equal(meaning.mode, 'meaning'); assert.equal(meaning.results[0].chunk.id, 'a');
  await knowledge.search(changed, 'transformer resume parser FastAPI');
  assert.equal(calls.embed, 2, 'one call for the passages and one for the query; the repeated query is cached');
  assert.equal((await knowledge.embedChunks(changed)).changed.length, 0, 'passages with a vector for this model are not embedded again');
});

test('eligibility: code compares the stated criteria with your academics, and never guesses a missing fact', () => {
  const profile = { ...initialState().profile, hub: { academics: { degree: 'B.Tech', branch: 'Computer Science and Engineering (AI & ML)', graduationYear: '2027', cgpa: '8.1', cgpaScale: '10', class10: '88', class12: '84', backlogs: '' } } };
  const check = text => checkEligibility(eligibilityCriteria(text), profile);
  assert.equal(eligibilityCriteria('We are hiring interns. Apply by Friday.'), null, 'no criteria, no line');
  const ok = check('Eligibility: B.Tech CSE and IT, 2027 batch, CGPA 7.5 and above, 60% in 10th and 12th.');
  assert.equal(ok.status, 'eligible', JSON.stringify(ok));
  assert.ok(ok.met.some(line => /CSE specialisation/.test(line)), 'a CSE specialisation counts as CSE, and the line says so');
  assert.equal(check('Eligibility: CGPA 8.5 and above.').status, 'not-eligible');
  assert.match(check('Eligibility: CGPA 8.5 and above.').summary, /8\.1 is below 8\.5/);
  assert.equal(check('Open to the 2026 batch only.').status, 'not-eligible');
  assert.equal(check('Eligible branches: ECE, EEE and Mechanical.').status, 'not-eligible');
  const backlogs = check('Eligibility: CGPA 7 and above, no active backlogs.');
  assert.equal(backlogs.status, 'unknown', 'a fact missing from your profile is unknown, not a failure');
  assert.match(backlogs.summary, /backlogs/);
  assert.equal(check('Minimum 75% throughout, or CGPA 7.5.').status === 'not-eligible', false, 'a degree percentage is estimated from the CGPA');
});

test('fit: the model\'s judgement sets the band and code places the score, with a reason that names your work', () => {
  assert.ok(fitScore({ label: 'strong', coverage: 0, closeness: 0, role: 0 }) >= 70);
  assert.ok(fitScore({ label: 'none', coverage: 1, closeness: 1, role: 1 }) <= 45);
  assert.equal(fitScore({ coverage: 1, closeness: 1, role: 1 }), 100);
  const reason = fitReason({ score: 88, matched: ['Python', 'FastAPI'], missing: ['Java'], cited: [{ kind: 'project', name: 'ResumeLens' }, { kind: 'experience', name: 'Tailspin Analytics' }] });
  assert.equal(reason.text, 'Strong fit (88): Python and FastAPI match; closest to your project ResumeLens and your work at Tailspin Analytics. Missing: Java.');
  assert.equal(fitReason({ score: 20, cited: [{ kind: 'project', name: 'ResumeLens' }] }).text, 'Weak fit (20).', 'a weak fit names no work as close');
  const coverage = skillCoverage(['Python 3', 'scikit learn', 'ReactJS'], { skills: 'Python, scikit-learn' });
  assert.deepEqual(coverage.matched, ['Python 3', 'scikit learn']); assert.deepEqual(coverage.missing, ['ReactJS']);
});

test('exit check: the master profile imports cleanly and fit reasons cite your own projects', async () => {
  const { profiles, review, result } = await imported();
  assert.equal(review.source.kind, 'markdown');
  assert.ok(review.notes.some(line => /personal details/.test(line)));
  assert.equal(result.mode, 'meaning');
  const [parser, vision, sales] = await profiles.fitMany([
    { role: 'NLP Engineer Intern', company: 'Contoso', skills: ['Python', 'PyTorch', 'Transformers', 'FastAPI'], label: 'strong', text: 'Fine-tune transformer models to parse resumes and documents; serve them with FastAPI.' },
    { role: 'Computer Vision Intern', company: 'Fabrikam', skills: ['Python', 'OpenCV', 'YOLO'], label: 'strong', text: 'Count and track vehicles in traffic camera video using YOLO and OpenCV.' },
    { role: 'Sales Executive', company: 'Litware', skills: ['negotiation', 'field sales'], label: 'none', text: 'Meet clients and close deals.' },
  ]);
  assert.match(parser.text, /^Strong fit \(\d+\): .*ResumeLens/, parser.text);
  assert.match(vision.text, /TrafficCount/, vision.text);
  assert.equal(sales.level, 'low'); assert.doesNotMatch(sales.text, /closest/);
  // Letters get passages of your own work, cleaned of record notes and claims to clarify.
  const evidence = await profiles.evidence('NLP Engineer Intern. Fine-tune a transformer to parse resumes; FastAPI.');
  assert.ok(evidence.length >= 1 && evidence.some(text => /BERT|transformer/i.test(text)), evidence.join('\n---\n'));
  assert.equal(evidence.some(text => /Clarify|30%|LPA|1 January 2005/.test(text)), false, evidence.join('\n---\n'));
});

test('without an embedding model the profile still imports, matches by words, and can be indexed later', async () => {
  let installed = false;
  const provider = { embeddingModel: async () => installed ? 'nomic-embed-text:latest' : null, embed: async ({ input }) => input.map(wordVector) };
  const { profiles, result, store } = await imported({ provider });
  assert.equal(result.mode, 'words');
  const [fit] = await profiles.fitMany([{ role: 'NLP Engineer Intern', skills: ['Python', 'PyTorch'], label: 'strong', text: 'Fine-tune transformer models to parse resumes.' }]);
  assert.match(fit.text, /ResumeLens/);
  installed = true;
  const rebuilt = await profiles.rebuild();
  assert.equal(rebuilt.embedded, store.read().knowledge.length);
  assert.equal((await profiles.publicState()).knowledge.mode, 'meaning');
});

test('imports need a tick to apply; a source can be removed and imported again without duplicates', async () => {
  const { store, profiles } = service();
  const review = await profiles.importFile({ name: 'master_profile.md', data: base64(MASTER) });
  await assert.rejects(profiles.applyProposal({ id: review.id, accept: [], sections: [], confirmed: false }), /Tick/);
  await profiles.applyProposal({ id: review.id, accept: review.changes.map(c => c.id), sections: review.sections.map(s => s.id), confirmed: true });
  const passages = store.read().knowledge.length;
  assert.equal(store.read().knowledge.some(chunk => /1 January 2005/.test(chunk.text)), false, 'a private section stays out even when its id is sent');
  const again = await profiles.importFile({ name: 'master_profile.md', data: base64(MASTER) });
  assert.ok(again.notes.some(line => /already in your profile/.test(line)), 'nothing new to add the second time');
  await profiles.applyProposal({ id: again.id, accept: [], sections: again.sections.filter(s => s.use).map(s => s.id), confirmed: true });
  assert.ok(store.read().knowledge.length <= passages, 'the same source replaces its own passages');
  assert.equal(store.read().profileSources.length, 1);
  await profiles.removeSource(store.read().profileSources[0].id);
  assert.equal(store.read().knowledge.length, 0);
  assert.equal(hubOf(store.read().profile).projects.length, 3, 'accepted facts stay after their source is removed');
  await assert.rejects(profiles.applyProposal({ id: again.id, accept: [], sections: [], confirmed: true }), /expired/);
  await assert.rejects(profiles.importFile({ name: 'notes.exe', data: base64('x') }), /PDF or Word/);
});

test('GitHub import needs consent, reads only public repositories, and offers them unticked', async () => {
  const { profiles } = service();
  await assert.rejects(profiles.importGitHub({ username: 'octocat' }), /Choose Read my GitHub/);
  const seen = [];
  const fetchImpl = async url => {
    seen.push(String(url));
    const path = new URL(url).pathname;
    if (path === '/users/asha-synthetic') return Response.json({ login: 'asha-synthetic', name: 'Asha Verma', blog: 'https://asha-verma.example.net', html_url: 'https://github.com/asha-synthetic' });
    if (path === '/users/asha-synthetic/repos') return Response.json([
      { name: 'resumelens', fork: false, html_url: 'https://github.com/asha-synthetic/resumelens', description: 'Transformer resume parser', language: 'Python', topics: ['nlp', 'fastapi'], stargazers_count: 3, pushed_at: '2026-11-01T00:00:00Z' },
      { name: 'dotfiles', fork: false, html_url: 'https://github.com/asha-synthetic/dotfiles', description: '', language: 'Shell', topics: [], stargazers_count: 0, pushed_at: '2026-01-01T00:00:00Z' },
    ]);
    if (path === '/asha-synthetic/resumelens/HEAD/README.md') return new Response('# ResumeLens\n\nParses PDF resumes with a fine-tuned BERT model and serves results through FastAPI.');
    return new Response('{}', { status: 404 });
  };
  const read = await readGitHub('asha-synthetic', { fetchImpl });
  assert.match(read.markdown, /### resumelens/); assert.match(read.markdown, /Stack: Python/);
  assert.match(read.markdown, /fine-tuned BERT model/, 'the README is in the text to learn from');
  assert.equal(seen.filter(url => url.startsWith('https://api.github.com/')).length, 2, 'however many projects there are, an import takes two of GitHub\'s 60 reads an hour');
  assert.ok(seen.filter(url => !url.startsWith('https://api.github.com/')).every(url => url.startsWith('https://raw.githubusercontent.com/asha-synthetic/')));
  assert.equal(destinationFor(new URL('https://raw.githubusercontent.com/asha-synthetic/resumelens/HEAD/setup.py')), null, 'only the README of a project, no other file');
  assert.ok(seen.every(url => destinationFor(new URL(url))?.service === 'GitHub profile'), 'every request passes the network gate as GitHub profile');
  await assert.rejects(readGitHub('bad name!', { fetchImpl }), /GitHub username/);
  await assert.rejects(readGitHub('nobody-here', { fetchImpl: async () => new Response('{}', { status: 404 }) }), /no user named nobody-here/);
  await assert.rejects(readGitHub('asha-synthetic', { fetchImpl: async () => new Response('{}', { status: 403, headers: { 'x-ratelimit-remaining': '0' } }) }), /60 reads an hour from one internet connection/);
  const limit = await readGitHub('asha-synthetic', { fetchImpl: async () => new Response('{}', { status: 403, headers: { 'x-ratelimit-reset': '1800000000' } }) }).catch(error => error);
  assert.deepEqual([limit.code, limit.again], ['GITHUB_LIMIT', 1800000000000], 'when it works again is known, so that InboxPilot can wait for it');
});

test('one GitHub README that cannot be read does not stop the import', async () => {
  const fetchImpl = async url => {
    const { hostname, pathname } = new URL(url);
    if (pathname.endsWith('/repos')) return Response.json(['tidy', 'silent', 'lower', 'Asha-Synthetic'].map(name => ({ name, fork: false, html_url: `https://github.com/asha-synthetic/${name}`, description: `${name} tool for invoices`, topics: [] })));
    if (hostname === 'api.github.com') return Response.json({ login: 'asha-synthetic' });
    if (pathname === '/asha-synthetic/Asha-Synthetic/HEAD/README.md') return new Response('# Hello\n\nI build tools that read documents.');
    if (pathname.includes('/silent/')) throw new Error('connection lost');
    if (pathname === '/asha-synthetic/lower/HEAD/readme.md') return new Response('Reads invoices from a folder every night.');
    return new Response('', { status: 404 });
  };
  const read = await readGitHub('asha-synthetic', { fetchImpl });
  for (const name of ['tidy', 'silent', 'lower']) assert.match(read.markdown, new RegExp(`### ${name}\n`));
  assert.match(read.markdown, /invoices from a folder every night/);
  assert.match(read.markdown, /## Summary\n[^#]*I build tools that read documents/); assert.doesNotMatch(read.markdown, /### Asha-Synthetic/, 'the text of your GitHub profile is not a project');
});

test('portfolio import reads one https page once; private and plain-http addresses are refused', async () => {
  assert.throws(() => portfolioUrl('http://asha.example.net'), /https/);
  for (const url of ['https://localhost/', 'https://127.0.0.1/', 'https://192.168.1.4/', 'https://10.0.0.2/', 'https://printer.local/']) assert.throws(() => portfolioUrl(url), /public/, url);
  assert.equal(destinationFor(new URL('https://asha-verma.example.net/')), null, 'the site is blocked until you import it');
  allowPage('https://asha-verma.example.net/');
  assert.equal(destinationFor(new URL('https://www.asha-verma.example.net/about'))?.service, 'Your portfolio page', 'the www. form of the site is the same site');
  allowPage('https://expired.example.net/', 60_000, Date.now() - 120_000);
  assert.equal(destinationFor(new URL('https://expired.example.net/')), null, 'the permit lasts one minute');
  const html = '<html><head><title>Asha Verma</title><script>steal()</script></head><body><h1>Asha Verma</h1><h2>Projects</h2><h3>ResumeLens</h3><p>A transformer resume parser in PyTorch that extracts skills and roles from PDF resumes and serves them through FastAPI.</p><h3>TrafficCount</h3><p>A co-authored toolkit that counts vehicles in traffic camera video with YOLO and OpenCV, with tracking across frames.</p><a href="https://github.com/asha-synthetic">GitHub</a></body></html>';
  const read = await readPortfolio(new URL('https://asha-verma.example.net/'), { fetchImpl: async () => new Response(html, { headers: { 'content-type': 'text/html' } }) });
  assert.match(read.markdown, /## Projects/); assert.doesNotMatch(read.markdown, /steal/);
  await assert.rejects(readPortfolio(new URL('https://asha-verma.example.net/'), { fetchImpl: async () => new Response('%PDF', { headers: { 'content-type': 'application/pdf' } }) }), /not a web page/);
});

// A page that a browser builds from its script files: the HTML has no words of its own.
const FRAME = '<!doctype html><html><head><title>Asha Verma</title><link rel="modulepreload" href="/assets/vendor.js"><script type="module" crossorigin src="/assets/index-1a2b.js"></script><script src="https://cdn.example.com/other.js"></script></head><body><div id="root"></div></body></html>';
const SCRIPT = `import{r as e}from"./vendor.js";const _={github:"https://github.com/asha-synthetic",mail:"x"},c={wrap:"grid h-11 w-11 place-items-center rounded-xl",title:"flex text-sm"};
function T(){throw Error("Minified error; visit https://example.com for the full message")}window.stolen=1;
const P=[{title:"ResumeLens: Resume Parser",summary:"Reads PDF resumes, finds skills and roles, and answers in under a second. It has a text-to-speech mode.",tech:["Python","PyTorch","FastAPI"],github:"https://github.com/asha-synthetic/resumelens",demo:_.demo,featured:!0},{title:"TrafficCount",summary:"Counts vehicles in camera video \\u2013 day and night.",tech:["YOLO","OpenCV"],github:"https://github.com/asha-synthetic/traffic-count",icon:Car}],
E=[{type:"experience",title:"Data Science Intern",org:"Contoso Labs",period:"Jan \\u2013 Jun 2026",text:"Built a churn model that the support team uses every morning.",tags:["Pandas","scikit-learn"]},{type:"education",title:"B.Tech, Computer Science",org:"Example Institute",period:"Aug 2022 \\u2013 May 2026",text:"Coursework in machine learning and databases.",tags:["Databases"]},{type:"award",title:"First Prize, Fabrikam Expo",org:"Fabrikam",period:"Mar 2025",text:"Team award for a reading aid for children."}],
S=[{title:"Languages",items:["Python","SQL","TypeScript"]},{title:"Tools",items:["Docker","Git"]}],A=[{title:"Fabrikam Expo: 1st Place",text:"First prize for a reading aid built in two days."}];
export{P,E,S,A};`;
const site = files => { const seen = []; return { seen, fetchImpl: async url => { seen.push(String(url)); const body = files[new URL(url).pathname]; return body === undefined ? new Response('', { status: 404, headers: { 'content-type': 'text/html' } }) : new Response(body, { headers: { 'content-type': new URL(url).pathname === '/' ? 'text/html' : 'text/javascript' } }); } }; };

test('a portfolio built from script files is read as text: projects, experience, education, skills and awards', async () => {
  const { seen, fetchImpl } = site({ '/': FRAME, '/assets/index-1a2b.js': SCRIPT, '/assets/vendor.js': 'export const r={version:"19.0.0",name:"library"};' });
  const { markdown } = await readPortfolio(new URL('https://asha-verma.example.net/'), { fetchImpl });
  assert.deepEqual(seen.sort(), ['https://asha-verma.example.net/', 'https://asha-verma.example.net/assets/index-1a2b.js', 'https://asha-verma.example.net/assets/vendor.js'], 'only files of the same site');
  assert.equal(globalThis.window?.stolen, undefined, 'nothing from the page is run');
  assert.doesNotMatch(markdown, /rounded-xl|Minified|flex text/);
  const { facts } = readMarkdownProfile(markdown);
  assert.deepEqual(facts.projects.map(project => project.name), ['ResumeLens', 'TrafficCount']);
  assert.equal(facts.projects[0].link, 'https://github.com/asha-synthetic/resumelens'); assert.ok(facts.projects[0].stack.includes('PyTorch'));
  assert.match(facts.projects[1].summary, /video – day and night/, 'coded characters are read');
  assert.deepEqual([facts.experience.length, facts.experience[0].role, facts.experience[0].organization, facts.experience[0].dates], [1, 'Data Science Intern', 'Contoso Labs', 'Jan – Jun 2026']);
  assert.deepEqual([facts.academics.degree, facts.academics.university, facts.academics.startYear, facts.academics.graduationYear], ['B.Tech, Computer Science', 'Example Institute', '2022', '2026']);
  assert.deepEqual(facts.achievements.map(item => item.title), ['First Prize, Fabrikam Expo'], 'one award told twice is one achievement');
  assert.match(facts.achievements[0].detail, /reading aid for children \(Fabrikam, Mar 2025\)/);
  for (const skill of ['Python', 'TypeScript', 'Docker']) assert.ok(facts.skills.some(item => item.name === skill), skill);
  assert.match(markdown, /GitHub: https:\/\/github\.com\/asha-synthetic/);
});

test('a portfolio with its words inside the page parts is read too; one without words says so', async () => {
  const written = 'const App=()=>(0,j.jsxs)("main",{children:[(0,j.jsx)("h1",{className:"text-4xl font-bold",children:"Asha Verma"}),(0,j.jsx)("h2",{children:"Projects"}),(0,j.jsx)("h3",{className:"x",children:"ResumeLens"}),(0,j.jsx)("p",{className:"mt-4 text-sm",children:"A resume parser in PyTorch that finds skills and roles in PDF resumes and serves them through FastAPI."}),g.createElement("h3",null,"TrafficCount"),g.createElement("p",{className:"y"},"A toolkit that counts vehicles in traffic camera video, with tracking across frames and a daily report.")]});';
  const { markdown } = await readPortfolio(new URL('https://asha-verma.example.net/'), site({ '/': FRAME, '/assets/index-1a2b.js': written }));
  assert.deepEqual(readMarkdownProfile(markdown).facts.projects.map(project => project.name), ['ResumeLens', 'TrafficCount']);
  // The words can be in a part that the page loads later.
  const later = await readPortfolio(new URL('https://asha-verma.example.net/'), site({ '/': FRAME, '/assets/index-1a2b.js': 'const H=lazy(()=>import("./Home-9f.js"));', '/assets/Home-9f.js': SCRIPT }));
  assert.match(later.markdown, /### TrafficCount/);
  await assert.rejects(readPortfolio(new URL('https://asha-verma.example.net/'), site({ '/': FRAME, '/assets/index-1a2b.js': 'console.log("hello");' })), /could not find any text/);
  const slow = Date.now(); scriptsToMarkdown(['{a:"'.repeat(200_000), '[['.repeat(200_000)]); assert.ok(Date.now() - slow < 6000, 'a script made to waste time does not hold InboxPilot up');
});

test('a project you already have is recognised under its short name or its repository, and only its gaps are filled', () => {
  const mine = { hub: { projects: [
    { name: 'ResumeLens – AI Resume Parser', role: 'Individual project', summary: 'My own words.', points: ['Reads PDF resumes.', 'Finds skills.'], link: '', stack: ['Python'] },
    { name: 'Vehicle counter', summary: 'Counts cars.', points: [], link: 'https://github.com/asha-synthetic/traffic-count', stack: ['OpenCV'] },
  ] } };
  const facts = { projects: [
    { name: 'ResumeLens', aliases: [], role: '', summary: 'Words of the page.', link: 'https://github.com/asha-synthetic/resumelens', stack: ['python', 'FastAPI'] },
    { name: 'TrafficCount', aliases: [], role: '', summary: 'A toolkit that counts vehicles.', link: 'https://github.com/Asha-Synthetic/traffic-count/', stack: ['YOLO'] },
    { name: 'InvoiceSort', aliases: [], role: '', summary: 'Sorts invoices.', link: '', stack: [] },
  ] };
  const changes = proposeChanges(mine, facts, 'Portfolio');
  assert.deepEqual(changes.map(change => [change.proposed.name, Boolean(change.current), change.checked]), [['ResumeLens – AI Resume Parser', true, true], ['Vehicle counter', true, false], ['InvoiceSort', false, true]], 'other words for a full entry are yours to tick');
  const { profile } = applyChanges(mine, changes, new Set(changes.map(change => change.id))), [lens, counter] = profile.hub.projects;
  assert.equal(profile.hub.projects.length, 3, 'nothing is added twice');
  assert.deepEqual([lens.summary, lens.role, lens.points.length, lens.link, lens.stack], ['My own words.', 'Individual project', 2, 'https://github.com/asha-synthetic/resumelens', ['Python', 'FastAPI']]);
  assert.deepEqual([counter.summary, counter.stack.sort()], ['A toolkit that counts vehicles.', ['OpenCV', 'YOLO']]);
});

test('resume choice: the approved resume closest to the job; your default wins a near tie', async () => {
  const { profiles } = service();
  const file = (id, text) => ({ id, name: `${id}.pdf`, mimeType: 'application/pdf', approved: true, text, sha256: id });
  const files = [file('vision', 'Computer vision: YOLO, OpenCV, vehicle counting, object detection.'), file('nlp', 'NLP: transformers, BERT, resume parsing, FastAPI.'), { ...file('draft', 'NLP everything'), approved: false }];
  const pick = await profiles.chooseResume(files, { role: 'NLP Engineer Intern', skills: ['transformers', 'BERT'], text: 'Parse resumes with BERT transformers.' }, 'vision');
  assert.equal(pick.file.id, 'nlp'); assert.match(pick.reason, /nlp\.pdf/);
  const tie = await profiles.chooseResume([file('a', 'Python developer'), file('b', 'Python developer')], { role: 'Python developer', text: 'Python developer' }, 'b');
  assert.equal(tie.file.id, 'b');
  assert.equal((await profiles.chooseResume([files[2]], { role: 'x' })).file, null, 'an unapproved resume is never chosen');
});

test('letters: a skill you never claim is flagged even when the job asks for it', () => {
  const letter = { subject: 'Application', body: 'Dear Hiring Team,\n\nI have built production services in Rust and Python.\n\nRegards,\nAsha Verma' };
  const notes = checkLetter(letter, { sources: 'Rust Python Asha Verma', examples: [], jobText: 'Rust developer', candidate: 'Python Asha Verma', jobSkills: ['Rust'], neverClaim: ['Rust'] });
  assert.ok(notes.some(line => /never to claim Rust/.test(line)), notes.join('\n'));
  const learning = checkLetter({ ...letter, body: 'Dear Hiring Team,\n\nI am learning Rust and have built services in Python.\n\nRegards,\nAsha Verma' }, { sources: 'Rust Python Asha Verma', examples: [], jobText: 'Rust developer', candidate: 'Python Asha Verma', neverClaim: ['Rust'] });
  assert.equal(learning.some(line => /never to claim/.test(line)), false, 'saying you are learning it is not a claim');
  // A GitHub link written in another case is the same repository; any other changed link is flagged.
  const linked = body => checkLetter({ subject: 'Application', body: `Dear Hiring Team,\n\nMy project is at ${body}.\n\nRegards,\nAsha Verma` }, { sources: 'https://github.com/asha-verma-synthetic/TrafficCount Asha Verma', examples: [], jobText: '', candidate: 'Asha Verma' });
  assert.equal(linked('https://github.com/asha-verma-synthetic/trafficcount').some(line => /links/.test(line)), false);
  assert.ok(linked('https://github.com/asha-verma-synthetic/trafficcount-v2').some(line => /links/.test(line)));
});

// ---------- In the scan ----------
import { Automation } from '../src/automation.mjs';
import { automationApi } from '../src/automation-api.mjs';
import { SCOPES } from '../src/google.mjs';
import { hash } from '../src/mail.mjs';
import { withDrafts } from '../eval/drafts.mjs';

const now = Date.parse('2026-12-06T02:00:00Z');
function scanFixture({ text, analysis, auto = false, hub = {}, learning = '' }) {
  const state = initialState();
  state.profile = { name: 'Asha Verma', email: 'asha.verma.synthetic@gmail.com', identity: '', persona: 'student', skills: 'Python, PyTorch, FastAPI', projects: 'ResumeLens: transformer resume parser.', interests: 'NLP engineer', confirmed: true,
    hub: { academics: { degree: 'B.Tech', branch: 'Computer Science and Engineering', graduationYear: '2027', cgpa: '8.1', cgpaScale: '10', class10: '88', class12: '84', backlogs: '0' }, preferences: { minFit: 75 }, ...hub } };
  state.settings = { ...state.settings, scanMode: 'all', enabled: true, model: 'custom:local', applications: auto ? 'automatic' : 'manual', undoMinutes: 0, resumeId: 'r1', notifications: false };
  state.accounts = [{ id: 'a1', email: 'asha.verma.synthetic@gmail.com', enabled: true, scopes: Object.values(SCOPES), tokens: { access_token: 'secret', refresh_token: 'refresh', expiresAt: now + 99999999 } }];
  const bytes = Buffer.from('Asha Verma\nPython, PyTorch, FastAPI\nResumeLens');
  state.attachments = [{ id: 'r1', name: 'resume.txt', mimeType: 'text/plain', data: bytes.toString('base64'), size: bytes.length, text: bytes.toString(), sha256: hash(bytes), approved: true, tags: '' }];
  const message = { id: 'm1', threadId: 't1', subject: `${analysis.role} at Contoso`, from: 'hr@contoso.example', replyTo: 'hr@contoso.example', messageId: '<m1@contoso.example>', text, receivedAt: new Date(now).toISOString(), attachments: [], calendars: [] };
  const store = new MemoryStore(state);
  const google = { listMessages: async () => ({ messages: [{ id: 'm1' }] }), messageSummary: async (_a, id) => ({ id, from: message.from, subject: message.subject, snippet: text.slice(0, 200), labels: ['INBOX'] }), message: async () => structuredClone(message), close() {} };
  withDrafts(google);
  const provider = { inspect: async () => ({ running: true, models: [] }), start: async () => ({}), embeddingModel: async () => null,
    generate: async request => ({ text: JSON.stringify(request.schema.properties.category ? analysis : { subject: 'Application for the role', body: 'Dear Hiring Team,\n\nI am applying for the NLP Engineer Intern role at Contoso. I built ResumeLens, a transformer resume parser, with PyTorch and FastAPI, and I use Python for this kind of work. The parser reads resumes in many layouts, finds the fields that matter and serves them through a small API that other programs can call, which taught me to test language models on untidy text and to keep the code around them simple.\n\nI would like to bring the same care to the language tools your team builds, from cleaning text and training models to serving them reliably. I enjoy measuring a change before I keep it, and I write down what I learn so that others can use it. ' + learning + 'Reading how a team works is part of the job for me: I follow its conventions, ask when something is unclear and leave each file a little easier to read than I found it.\n\nMy resume is attached. Thank you for considering my profile.\n\nRegards,\nAsha Verma', reviewNotes: [] }), model: 'custom:local', durationMs: 1 }) };
  return { store, sent: google.box.sent, engine: new Automation({ store, google, mail: google, provider, now: () => now }) };
}
const job = { category: 'job', importance: 'high', summary: 'Contoso is hiring an NLP Engineer Intern.', company: 'Contoso', role: 'NLP Engineer Intern', recruiterEmail: 'hr@contoso.example', skills: ['Python', 'PyTorch'], resumeSuggestions: [] };

test('scan: an email you are not eligible for gets no draft, and says why', async () => {
  const { engine, store } = scanFixture({ analysis: job, text: 'Contoso is hiring an NLP Engineer Intern. Eligibility: B.Tech, CGPA 9.0 and above. Python and PyTorch required. Send your resume to hr@contoso.example.' });
  await engine.scan('a1');
  const alert = store.read().alerts[0];
  assert.equal(alert.eligibilityCheck.status, 'not-eligible');
  assert.equal(store.read().drafts.length, 0);
  assert.ok(alert.attachmentNotes.some(line => /No application was drafted for NLP Engineer Intern at Contoso: .*8\.1 is below 9/.test(line)), alert.attachmentNotes.join('\n'));
  assert.match(alert.match.text, /^Strong fit/);
});

test('scan: an eligible job is drafted with its fit; a fit below your minimum holds an automatic send for review', async () => {
  const eligible = scanFixture({ analysis: job, text: 'Contoso is hiring an NLP Engineer Intern. Eligibility: B.Tech CSE, 2027 batch, CGPA 7.0 and above. Python and PyTorch required. Send your resume to hr@contoso.example.' });
  await eligible.engine.scan('a1');
  assert.equal(eligible.store.read().alerts[0].eligibilityCheck.status, 'eligible');
  assert.equal(eligible.store.read().drafts.length, 1);
  assert.match(eligible.store.read().drafts[0].fit.text, /fit \(\d+\)/);
  // The same job when it asks for skills you lack: partial fit, below a minimum of 75, so the automatic send waits.
  const partial = { ...job, importance: 'normal', skills: ['Python', 'Kubernetes', 'Go', 'Terraform'] };
  const held = scanFixture({ auto: true, analysis: partial, text: 'Contoso is hiring an NLP Engineer Intern. Python, Kubernetes, Go and Terraform required. Send your resume to hr@contoso.example.' });
  await held.engine.scan('a1'); await held.engine.outbox.deliver();
  const draft = held.store.read().drafts[0];
  assert.equal(held.sent.length, 0);
  assert.equal(draft.status, 'review');
  assert.ok(draft.held.some(line => /below your minimum of 75/.test(line)), draft.held.join('\n'));
  // With the minimum lowered in Profile, the same job goes out.
  const sent = scanFixture({ auto: true, analysis: partial, learning: 'I would be learning Kubernetes and Terraform in this role. ', hub: { preferences: { minFit: 40 } }, text: 'Contoso is hiring an NLP Engineer Intern. Python, Kubernetes, Go and Terraform required. Send your resume to hr@contoso.example.' });
  await sent.engine.scan('a1'); await sent.engine.outbox.deliver();
  assert.equal(sent.sent.length, 1, sent.store.read().drafts[0].held.join('\n'));
});

test('profile routes: import, review, apply, edit the hub and read it back through the app state', async () => {
  const { engine, store } = scanFixture({ analysis: job, text: 'x' });
  const review = await automationApi('/api/profile/import', { name: 'master_profile.md', data: base64(MASTER) }, engine);
  assert.ok(review.sections.every(section => !('text' in section) && typeof section.preview === 'string'), 'the review shows previews, not whole sections');
  await automationApi('/api/profile/merge', { id: review.id, accept: review.changes.filter(c => c.field === 'projects').map(c => c.id), sections: review.sections.filter(s => s.use).map(s => s.id), confirmed: true }, engine);
  await automationApi('/api/profile/hub', { academics: { cgpa: '8.4', cgpaScale: '10', backlogs: '0' }, preferences: { minFit: 70, jobTypes: ['Internship'] }, neverClaim: ['Rust'] }, engine);
  const state = (await automationApi('/api/automation/state', undefined, engine)).profileHub;
  assert.equal(state.hub.academics.cgpa, '8.4');
  assert.equal(state.hub.academics.branch, 'Computer Science and Engineering', 'fields the form did not send keep their values');
  assert.equal(state.hub.preferences.minFit, 70);
  assert.deepEqual(state.hub.projects.map(p => p.name), ['ResumeLens', 'TrafficCount', 'Retail Insights']);
  assert.equal(state.sources.length, 1); assert.ok(state.knowledge.passages > 5); assert.equal(state.knowledge.mode, 'words');
  const found = await automationApi('/api/profile/knowledge/search', { query: 'vehicle counting video' }, engine);
  assert.match(found.results[0].path, /TrafficCount/);
  await automationApi('/api/profile/hub/remove', { kind: 'projects', id: state.hub.projects[2].id }, engine);
  assert.equal(hubOf(store.read().profile).projects.length, 2);
  // Saving the flat profile form keeps the hub.
  await automationApi('/api/profile', { ...store.read().profile, confirmed: true }, engine);
  assert.equal(hubOf(store.read().profile).academics.cgpa, '8.4');
});

test('a resume without headings is read by the model, and code keeps only what the resume says', async () => {
  const state = initialState(); state.settings.model = 'qwen3:8b';
  const provider = { embeddingModel: async () => null, generate: async () => ({ model: 'qwen3:8b', text: JSON.stringify({
    name: 'Asha Verma', skills: ['Python', 'SQL', 'Kubernetes'], interests: 'NLP roles',
    experience: [{ role: 'Data Science Intern', organization: 'Tailspin Analytics', dates: 'June 2026 - Present', summary: 'Built a churn-prediction model.' }, { role: 'Staff Engineer', organization: 'Imaginary Corp', dates: '', summary: '' }],
    projects: [{ name: 'ResumeLens', role: '', summary: 'A transformer resume parser.' }, { name: 'Invented Project', role: '', summary: '' }],
  }) }) };
  const { store, profiles } = service({ provider, state });
  const resume = 'Asha Verma\nasha.verma.synthetic@gmail.com | +91 90000 11122\nB.Tech in Computer Science and Engineering, Univ Institute of Technology, 2023 - 2027. CGPA 8.1/10\nSkills: Python, SQL\nData Science Intern, Tailspin Analytics, June 2026 - Present. Built a churn-prediction model.\nResumeLens: a transformer resume parser.';
  const review = await profiles.importFile({ name: 'resume.txt', data: base64(resume) });
  const proposed = review.changes.map(change => typeof change.proposed === 'string' ? change.proposed : change.proposed.name || change.proposed.organization);
  assert.ok(proposed.includes('Tailspin Analytics') && proposed.includes('ResumeLens'), proposed.join(', '));
  assert.equal(proposed.some(value => /Imaginary Corp|Invented Project|Kubernetes/.test(value)), false, 'what the resume does not contain is left out');
  assert.equal(review.changes.find(change => change.field === 'academics.cgpa')?.proposed, '8.1', 'code reads the CGPA itself');
  await profiles.applyProposal({ id: review.id, accept: review.changes.map(c => c.id), sections: [], confirmed: true });
  assert.equal(store.read().profile.email, 'asha.verma.synthetic@gmail.com');
});
