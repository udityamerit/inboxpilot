import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStore, initialState } from '../src/store.mjs';
import { AppError } from '../src/errors.mjs';
import { hubOf } from '../src/profile/hub.mjs';
import { ProfileService } from '../src/profile/service.mjs';
import { phoneFrom, portfolioFrom, resumeFacts } from '../src/profile/importers.mjs';
import { resumeFacts as readByCode, sourceIndex } from '../src/profile-extract.mjs';
import { completeness, skillList } from '../src/profile/hub.mjs';
import { skillCoverage } from '../src/profile/match.mjs';
import { splitTop } from '../src/profile/markdown.mjs';
import { PDFDocument, PDFName, PDFString, StandardFonts } from 'pdf-lib';
import { isRole, jobTypesFor, rolesFromSkills, suggestRoles, tidyRole } from '../src/profile/roles.mjs';

const RESUME = `Asha Verma
Pune, India | +91 90000 11122 | asha.verma.synthetic@gmail.com | GitHub | LinkedIn | Portfolio
Education
Univ Institute of Technology, B.Tech in Computer Science and Engineering, August 2023 - May 2027
CGPA 8.1/10
Skills
Languages: Python, SQL
Libraries: PyTorch, Transformers, FastAPI, OpenCV
Experience
Data Science Intern, Tailspin Analytics, June 2026 - Present
Built a churn-prediction model for a healthcare client.
Projects
ResumeLens
A transformer resume parser served with FastAPI.
TrafficCount
Counts vehicles in video with OpenCV.
Achievements
Winner, Contoso Hackathon 2025, among 120 teams
that built tools for hospitals.
Solved 450+ problems on LeetCode.

-- 1 of 1 --

Document links
GitHub: https://github.com/asha-synthetic
LinkedIn: https://www.linkedin.com/in/asha-verma-synthetic
Portfolio: https://asha-verma.example.net/
`;
const READ = {
  name: 'Asha Verma', persona: 'student', skills: ['Python', 'SQL', 'PyTorch', 'Transformers', 'FastAPI', 'OpenCV', 'Kubernetes'], interests: [],
  experience: [{ role: 'Data Science Intern', organization: 'Tailspin Analytics', dates: 'June 2026 - Present', summary: 'Built a churn-prediction model for a healthcare client.' }],
  projects: [{ name: 'ResumeLens', role: '', summary: 'A transformer resume parser served with FastAPI.' }, { name: 'TrafficCount', role: '', summary: 'Counts vehicles in video with OpenCV.' }],
  education: { degree: 'B.Tech', branch: 'Computer Science and Engineering', university: 'Univ Institute of Technology', startYear: '2023', endYear: '2027', cgpa: '8.1', class10: '95', class12: '' },
};
const ROLES = {
  strengths: [{ area: 'Machine learning', proof: ['PyTorch', 'ResumeLens'] }], industries: ['healthcare', 'aerospace'],
  roles: [
    { title: 'Machine Learning Engineer Intern', because: ['PyTorch', 'ResumeLens', 'Kubernetes'] }, { title: 'NLP Engineer', because: ['Transformers', 'ResumeLens'] },
    { title: 'Senior Data Scientist', because: ['Python', 'SQL'] }, { title: 'DevOps Engineer', because: ['Kubernetes', 'Terraform'] }, { title: 'Computer Vision Engineer', because: ['OpenCV', 'TrafficCount'] }, { title: 'Healthcare', because: ['Python', 'SQL'] },
  ],
};
const answers = { generate: async ({ schema }) => ({ model: 'qwen3:8b', text: JSON.stringify(schema.properties.roles ? ROLES : READ) }), embeddingModel: async () => null };
const upload = (text = RESUME, name = 'resume.txt') => ({ name, data: Buffer.from(text).toString('base64') });
function service({ provider = answers, runtime, state = initialState() } = {}) { const store = new MemoryStore(state); return { store, profiles: new ProfileService({ store, provider, now: () => Date.parse('2026-12-27T10:00:00Z'), ...(runtime ? { runtime } : {}) }) }; }
const chosen = () => { const state = initialState(); state.settings.model = 'qwen3:8b'; return state; };

test('one upload fills the whole profile, and nothing the resume does not say', async () => {
  const { store, profiles } = service({ state: chosen() });
  const result = await profiles.fillFromResume(upload()), { profile } = store.read(), hub = hubOf(profile);
  assert.equal(profile.name, 'Asha Verma'); assert.equal(profile.email, 'asha.verma.synthetic@gmail.com');
  assert.equal(hub.phone.replace(/\s/g, ''), '+919000011122');
  assert.equal(hub.links.github, 'https://github.com/asha-synthetic'); assert.equal(hub.links.linkedin, 'https://www.linkedin.com/in/asha-verma-synthetic'); assert.equal(hub.links.portfolio, 'https://asha-verma.example.net/');
  assert.equal(hub.academics.university, 'Univ Institute of Technology'); assert.equal(hub.academics.graduationYear, '2027'); assert.equal(hub.academics.cgpa, '8.1');
  assert.equal(hub.academics.class10, '', 'marks the resume does not state stay empty');
  assert.deepEqual(hub.projects.map(project => project.name), ['ResumeLens', 'TrafficCount']); assert.equal(hub.experience[0].organization, 'Tailspin Analytics');
  assert.doesNotMatch(profile.skills, /Kubernetes/);
  assert.deepEqual(hub.preferences.targetRoles, ['Machine Learning Engineer', 'NLP Engineer', 'Computer Vision Engineer']); assert.deepEqual(hub.preferences.domains, ['healthcare']);
  assert.deepEqual(result.roles[0], { title: 'Machine Learning Engineer', because: ['ResumeLens', 'PyTorch'] });
  assert.deepEqual(hub.preferences.jobTypes, ['Internship', 'Full-time']); assert.deepEqual(result.jobTypes, ['Internship', 'Full-time']);
  assert.deepEqual(hub.achievements.map(item => item.title), ['Winner, Contoso Hackathon 2025, among 120 teams that built tools for hospitals', 'Solved 450+ problems on LeetCode']);
  assert.equal(result.review, null); assert.ok(result.missing.length > 0); assert.equal(result.complete, true);
});

test('nothing is sent automatically from a filled profile until you confirm it', async () => {
  const { store, profiles } = service({ state: chosen() });
  await profiles.fillFromResume(upload());
  assert.equal((await profiles.publicState()).reviewPending, true);
  const { automationApi } = await import('../src/automation-api.mjs');
  await automationApi('/api/profile', { ...Object.fromEntries(['name', 'email', 'identity', 'skills', 'projects', 'interests', 'persona'].map(key => [key, store.read().profile[key] || ''])), confirmed: true }, { store, profiles, publicState: () => ({}) });
  assert.equal(store.read().profile.confirmed, true); assert.equal((await profiles.publicState()).reviewPending, false);
});

test('details you already have are kept; a different one is offered, not taken', async () => {
  const state = chosen(); Object.assign(state.profile, { name: 'Asha Verma', email: 'asha@example.com', confirmed: true });
  const { store, profiles } = service({ state });
  const result = await profiles.fillFromResume(upload());
  assert.equal(store.read().profile.email, 'asha@example.com');
  assert.ok(result.review.changes.some(change => change.field === 'email' && !change.checked), 'the other address is offered');
  const again = await profiles.fillFromResume(upload());
  assert.equal(again.filled, 0, 'the same resume adds nothing the second time');
  assert.equal(hubOf(store.read().profile).projects.length, 2);
});

test('no model has to be chosen first: an installed one is used, and Ollama is started when it is not running', async () => {
  const calls = []; let running = false;
  const runtime = { inspect: async () => ({ installed: true, running, models: running ? [{ name: 'huge:70b', size: 40e9, eligible: true, fits: false }, { name: 'gpt-oss:20b', size: 13e9, eligible: true, fits: true }, { name: 'qwen3:8b', size: 5e9, eligible: true, fits: true }, { name: 'tiny:1b', size: 1e9, eligible: true, fits: true }] : [] }), start: async () => { running = true; } };
  const provider = { ...answers, generate: async options => { calls.push(options.model); return answers.generate(options); } };
  const { store, profiles } = service({ provider, runtime });
  await profiles.fillFromResume(upload());
  assert.deepEqual([...new Set(calls)], ['qwen3:8b']); assert.equal(hubOf(store.read().profile).projects.length, 2);
});

test('without any AI model the contact details, links, education, skills and roles are still filled', async () => {
  for (const provider of [{ embeddingModel: async () => null }, { embeddingModel: async () => null, generate: async () => { throw new AppError('OLLAMA_OFFLINE', 'Ollama is not running.'); } }]) {
    const { store, profiles } = service({ provider, state: provider.generate ? chosen() : initialState() });
    const result = await profiles.fillFromResume(upload()), hub = hubOf(store.read().profile);
    assert.equal(store.read().profile.name, 'Asha Verma'); assert.equal(hub.links.github, 'https://github.com/asha-synthetic'); assert.equal(hub.academics.cgpa, '8.1'); assert.match(store.read().profile.skills, /PyTorch/);
    assert.ok(result.notes.some(note => /projects and work experience were not read/.test(note))); assert.equal(result.complete, false);
  }
});

test('two uploads at once: the second waits its turn politely, and a failure frees the next one', async () => {
  const { profiles } = service({ state: chosen() });
  const first = profiles.fillFromResume(upload());
  await assert.rejects(profiles.fillFromResume(upload()), /already reading a resume/);
  await first; await assert.rejects(profiles.fillFromResume(upload('', 'resume.pdf')), AppError);
  assert.equal(profiles.filling, null);
});

test('a role must be a real job title with at least two reasons from the resume', async () => {
  assert.equal(tidyRole('Junior Backend Developer (Python) Intern'), 'Backend Developer'); assert.equal(isRole('Healthcare'), false); assert.equal(isRole('Machine Learning Engineer'), true);
  const facts = { persona: 'student', academics: {}, preferences: { targetRoles: ['Data Analyst'] }, skills: [{ name: 'Python' }, { name: 'SQL' }], experience: [], projects: [] };
  const { roles } = await suggestRoles({ provider: answers, model: 'm', facts });
  assert.deepEqual(roles[0], { title: 'Data Analyst', because: [], stated: true }, 'a role the resume names comes first');
  // A model that writes sentences instead of names still gives usable reasons.
  const talkative = { generate: async () => ({ text: JSON.stringify({ strengths: [], industries: ['Technology', 'telecom'], roles: [{ title: 'Data Engineer', because: ['Built a pipeline in Python as Intern, Tailspin Technology for a telecom client'] }] }) }) };
  const worked = await suggestRoles({ provider: talkative, model: 'm', facts: { ...facts, preferences: { targetRoles: [] }, experience: [{ role: 'Intern', organization: 'Tailspin Technology', summary: 'Built a pipeline for a telecom client.' }] } });
  assert.deepEqual(worked, { roles: [{ title: 'Data Engineer', because: ['Intern, Tailspin Technology', 'Python'] }], industries: ['telecom'] });
  assert.equal(roles.some(role => /Senior|DevOps|Healthcare/.test(role.title)), false);
  assert.deepEqual(rolesFromSkills(['React', 'TypeScript', 'CSS', 'Python']).map(role => role.title), ['Frontend Developer']);
  assert.deepEqual(rolesFromSkills(['LangChain', 'FAISS'], [{ name: 'AskMyNotes', summary: 'Answers questions with retrieval augmented generation.' }]), [{ title: 'Generative AI Engineer', because: ['LangChain', 'FAISS', 'AskMyNotes'] }]); assert.deepEqual(rolesFromSkills(['Python']), []);
});

test('in a resume with two columns, the name after the side column is not an achievement', () => {
  const text = 'Skills\nTally Prime, GST filing\nCertifications\nExcel Expert, Contoso Learning, 2024\nRohan Nair\nCommerce graduate looking for a role in accounts\nWork Experience\nAccounts Assistant, Fabrikam Traders';
  const facts = resumeFacts({ profile: { name: 'Rohan Nair', skills: 'Tally Prime' } }, text);
  assert.deepEqual(facts.achievements.map(item => item.title), ['Excel Expert, Contoso Learning, 2024']);
});

test('job types follow from when the degree ends', () => {
  const now = Date.parse('2026-12-27T10:00:00Z'), of = (persona, graduationYear) => jobTypesFor({ persona, academics: { graduationYear } }, now);
  assert.deepEqual(of('student', '2029'), ['Internship']); assert.deepEqual(of('student', '2027'), ['Internship', 'Full-time']); assert.deepEqual(of('student', '2024'), ['Full-time']); assert.deepEqual(of('employee', ''), ['Full-time']); assert.deepEqual(of('', ''), []);
});

test('a portfolio is a page of your own, not a profile site or a project demo; a phone number is not a year range', () => {
  assert.equal(portfolioFrom('Asha Verma | asha-verma.dev | asha@gmail.com', 'Asha Verma'), 'https://asha-verma.dev/');
  assert.equal(portfolioFrom('Asha Verma\nPortfolio: www.example.org/asha', 'Asha Verma'), 'https://www.example.org/asha');
  assert.equal(portfolioFrom('Asha Verma\n\nDocument links\nLive demo: https://resumelens.example.net/\nGitHub: https://github.com/asha-verma', 'Asha Verma'), '');
  assert.equal(phoneFrom('Asha Verma\n2023 - 2027\n+91-90000-11122'), '+91-90000-11122'); assert.equal(phoneFrom('Asha\n2022-2023 2024-2025'), '');
});

test('a skills group whose name has a comma is a group, not a skill', () => {
  const { skills } = readByCode('ASHA VERMA\nTECHNICAL SKILLS\nLanguages: Python\nAI, ML & Data Science: Generative AI (LLMs, RAG), Deep Learning, Pandas\nFrameworks & Libraries: LangChain,\nFastAPI\nPROJECTS');
  assert.deepEqual(skills, ['Python', 'Generative AI (LLMs, RAG)', 'Deep Learning', 'Pandas', 'LangChain', 'FastAPI']);
});

test('every list the model writes for roles has a limit, so its answer cannot run on until it is lost', async () => {
  let schema; const provider = { generate: async request => { schema = request.schema; return { text: '{}' }; } };
  await suggestRoles({ provider, model: 'm', facts: { persona: 'student', academics: {}, preferences: { targetRoles: [] }, skills: [{ name: 'Python' }], experience: [], projects: [] } });
  const lists = []; (function walk(node) { if (node?.type === 'array') lists.push(node); for (const child of Object.values(node || {})) if (child && typeof child === 'object') walk(child); })(schema);
  assert.equal(lists.length, 5); assert.ok(lists.every(list => list.maxItems > 0 && list.maxItems <= 5));
});

test('an email behind a link is found, and only what is missing is named as missing', async () => {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), page = doc.addPage([500, 400]);
  ['Asha Verma', 'Pune, India | Email | GitHub', 'Skills', 'Languages: Python, SQL'].forEach((line, index) => page.drawText(line, { x: 40, y: 350 - index * 24, font, size: 12 }));
  const link = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [110, 320, 150, 340], Border: [0, 0, 0], A: { Type: 'Action', S: 'URI', URI: PDFString.of('mailto:asha.verma.synthetic@gmail.com?subject=Hello') } }));
  page.node.set(PDFName.of('Annots'), doc.context.obj([link]));
  const { store, profiles } = service({ provider: { embeddingModel: async () => null } });
  await profiles.fillFromResume({ name: 'resume.pdf', data: Buffer.from(await doc.save()).toString('base64') });
  assert.equal(store.read().profile.email, 'asha.verma.synthetic@gmail.com');
  const label = profile => completeness({ ...initialState().profile, ...profile }).items[0].label;
  assert.deepEqual([label({ name: 'Asha' }), label({ email: 'a@example.com' }), label({})], ['Email address', 'Your name', 'Name and email']);
});

test('a skill with a list in brackets stays one skill, and matches a job that asks for a name in its brackets', () => {
  const profile = { ...initialState().profile, skills: 'Python, Structured Query Language (SQL), Generative AI (LLMs, RAG), Data Structures and Algorithms, Excel (basic)' };
  assert.deepEqual(skillList(profile), ['Python', 'Structured Query Language (SQL)', 'Generative AI (LLMs, RAG)', 'Data Structures and Algorithms', 'Excel (basic)']);
  const { matched, missing } = skillCoverage(['SQL', 'RAG', 'LLM', 'Generative AI', 'Visual Basic', 'Go'], profile);
  assert.deepEqual([matched, missing], [['SQL', 'RAG', 'LLM', 'Generative AI'], ['Visual Basic', 'Go']]);
  assert.deepEqual(splitTop('Python (basic, SQL, Java').map(item => item.trim()), ['Python (basic', 'SQL', 'Java'], 'a bracket that is never closed does not swallow the rest');
  assert.deepEqual(rolesFromSkills(['Generative AI (LLMs, RAG)', 'LangChain', 'FAISS'])[0].because, ['Generative AI (LLMs, RAG)', 'LangChain', 'FAISS']);
});

test('a name the model misspells while copying gets the spelling in the resume', () => {
  const { spelled } = sourceIndex('Detects leaf disease with a PyTorch model. Fine-tuned Scikit-learn and Node.js services.');
  assert.equal(spelled('A Py.Torch model, fine-tuned with Scikit-learn and Node.js for a real-time demo.'), 'A PyTorch model, fine-tuned with Scikit-learn and Node.js for a real-time demo.');
});
test('the profile is shown at once, however long Ollama takes', async () => {
  let answer; const { profiles } = service({ provider: { embeddingModel: () => new Promise(resolve => { answer = resolve; }) } }), first = await Promise.race([profiles.publicState(), new Promise(resolve => setTimeout(() => resolve('waited'), 1000))]);
  assert.notEqual(first, 'waited'); assert.equal(first.knowledge.checking, true); assert.ok(Number.isFinite(first.completeness.percent));
  answer('nomic-embed-text:latest'); await new Promise(resolve => setImmediate(resolve)); const next = await profiles.publicState(); assert.equal(next.knowledge.checking, false); assert.equal(next.knowledge.model, 'nomic-embed-text:latest');
});
