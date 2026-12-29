import test from 'node:test';
import assert from 'node:assert/strict';
import { extractProfile, resumeFacts, cleanResumeText } from '../src/profile-extract.mjs';

const resume = `PRIYA SHARMA
Data Engineer | Analytics | Python
Pune, India | +91 9000000000 | priya.sharma@example.com
Registration No: 21BCE10456
Technical Skills
Languages: Python, SQL
Data: Apache Spark, Airflow, dense re-
trieval (BM25, RRF), PostgreSQL
Experience
Acme Analytics – Data Engineering Intern Jan 2026 – Present
• Built Airflow pipelines that load 2 million rows a day into PostgreSQL.
Education
Pune University, B.Tech Computer Engineering, expected 2027
Projects
StreamLens – Realtime Dashboard Individual project
• Built a Spark streaming dashboard with alerting.
Certifications
Cloud Fundamentals | ID: CERT-2025-99881
Open to internships and full-time roles`;

test('deterministic facts come from the resume text, never from certificate IDs', () => {
  const facts = resumeFacts(cleanResumeText(resume));
  assert.equal(facts.name, 'Priya Sharma');
  assert.deepEqual(facts.emails, ['priya.sharma@example.com']);
  assert.equal(facts.identity, '21BCE10456');
  assert.deepEqual(facts.skills, ['Python', 'SQL', 'Apache Spark', 'Airflow', 'dense retrieval (BM25, RRF)', 'PostgreSQL']);
  assert.equal(resumeFacts('JOHN DOE\nCertificate ID: CC-ML-2025-1').identity, '', 'a credential ID is not a student or employee ID');
});

test('invented or misread model output is corrected or left out', async () => {
  let request;
  const provider = { generate: async options => { request = options; return { model: 'qwen3:8b', text: JSON.stringify({
    name: 'PRIYA_SHARMA', persona: 'student',
    skills: ['Languages: Python, Kubernetes', 'Airflow'],
    experience: [{ role: 'Data Engineering Intern', organization: 'Acme Analytics', dates: 'Jan 2026 – Present', summary: 'Built Airflow pipelines that load 9 million rows a day into PostgreSQL.' },
      { role: 'Senior Architect', organization: 'Globex', dates: '2020', summary: 'Led everything.' }],
    projects: [{ name: 'StreamLens – Realtime Dashboard', role: 'Individual project', summary: 'Built a Spark streaming dashboard with alerting.' },
      { name: 'MoonBase', role: '', summary: 'Invented.' }],
    interests: ['Data Engineer', 'Open to internships and full-time roles', 'Quantum astrophysics leadership'],
  }) }; } };
  const result = await extractProfile({ provider, model: 'qwen3:8b', resume });
  assert.equal(request.numCtx, 8192); assert.ok(request.numPredict >= 2000, 'the whole profile fits in the output budget');
  assert.doesNotMatch(request.messages[1].content, /re-\ntrieval/, 'line-break hyphens are rejoined before the model reads the text');
  const { profile } = result;
  assert.equal(profile.name, 'Priya Sharma', 'a name not in the resume falls back to the header line');
  assert.equal(profile.email, 'priya.sharma@example.com');
  assert.equal(profile.identity, '21BCE10456');
  assert.equal(profile.persona, 'student');
  assert.equal(profile.skills, 'Python, SQL, Apache Spark, Airflow, dense retrieval (BM25; RRF), PostgreSQL');
  assert.equal(profile.projects, 'Data Engineering Intern – Acme Analytics (Jan 2026 – Present): Built Airflow pipelines that load 2 million rows a day into PostgreSQL.\nStreamLens – Realtime Dashboard (Individual project): Built a Spark streaming dashboard with alerting.',
    'an invented number is replaced by the line of the resume; invented jobs and projects are removed');
  assert.equal(profile.interests, 'Data Engineer\nOpen to internships and full-time roles');
  assert.match(result.notes.join(' '), /Left out 4 suggested items/);
});

test('an unreadable model answer fails clearly instead of filling the form', async () => {
  const provider = { generate: async () => ({ model: 'm', text: 'not json' }) };
  await assert.rejects(extractProfile({ provider, model: 'm', resume }), { code: 'PROFILE_PARSE' });
  await assert.rejects(extractProfile({ provider, model: 'm', resume: '   ' }), { code: 'PROFILE_PARSE' });
});
