// The ATS score: the same file gets the same score, a layout that software misreads scores low, and every fix can be done.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { ATS_PARTS, checkResume, explainResume, headingOf, jobsToCompare, parseResume, scoreResume } from '../src/ats.mjs';
import { automationApi } from '../src/automation-api.mjs';
import { world } from '../eval/commands/world.mjs';

async function pdf(draw) { const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), page = doc.addPage([595, 842]); draw((text, x, y, size = 10) => page.drawText(text, { x, y, size, font })); return Buffer.from(await doc.save()).toString('base64'); }
const LINES = ['Asha Verma', 'Pune, India | +91 90000 00000 | asha@example.com | github.com/asha-example', 'SUMMARY', 'Machine learning engineer who builds language and vision systems in Python.', 'EXPERIENCE', 'Data Science Intern, Contoso      Jun 2025 - Aug 2025', '- Built a churn model with scikit-learn that reached 91% accuracy on 40,000 customers', '- Reduced the daily report time from 3 hours to 20 minutes with Pandas and SQL', 'PROJECTS', 'Resume parser      Jan 2025 - Apr 2025', '- Developed a transformer based parser with PyTorch and FastAPI, tested on 1,200 resumes', '- Deployed it with Docker and cut the response time by 45%', 'EDUCATION', 'B.Tech in Computer Science, Example Institute      Aug 2023 - May 2027', 'SKILLS', 'Python, PyTorch, scikit-learn, Pandas, SQL, FastAPI, Docker, Git, NLP'];
const SIDE = ['CONTACT', 'asha@example.com', 'SKILLS', 'Python', 'SQL', 'Excel', 'LANGUAGES', 'English', 'Hindi', 'HOBBIES', 'Chess', 'Running'], MAIN = ['Asha Verma', 'My journey', 'I worked on many things in a company', 'and I was responsible for reports there', 'I helped the team with several tasks', 'and also took part in some meetings', 'Where I studied', 'Example Institute, computer science', 'I also like working with other people', 'and I learn quickly when I need to', 'Hobby work', 'A small website for a local shop'];
const good = await pdf(draw => LINES.forEach((line, index) => draw(line, 50, 790 - index * 22, index ? 9.5 : 18))), poor = await pdf(draw => { SIDE.forEach((line, index) => draw(line, 40, 780 - index * 30)); MAIN.forEach((line, index) => draw(line, 260, 780 - index * 30)); });
const state = { attachments: [], alerts: [], drafts: [], settings: {}, profile: {} };

test('the points add up to 100, and the score is their sum', async () => {
  assert.equal(ATS_PARTS.reduce((sum, part) => sum + part.points, 0), 100);
  const first = await checkResume({ name: 'resume.pdf', data: good }, state), again = await checkResume({ name: 'resume.pdf', data: good }, state);
  assert.deepEqual(first, again, 'the same file always gets the same score');
  assert.ok(first.score >= 85, `${first.score}`); assert.equal(first.level, 'strong'); assert.equal(Math.round(first.parts.reduce((sum, part) => sum + part.got, 0)), first.score);
  for (const part of first.parts) { assert.ok(part.got >= 0 && part.got <= part.points + 0.01); assert.ok(Math.abs(part.checks.reduce((sum, item) => sum + item.points, 0) - part.points) < 0.11, part.id); }
  assert.deepEqual([first.read.name, first.read.email, first.read.phone, first.read.pages], ['Asha Verma', 'asha@example.com', '+91 90000 00000', 1]);
  assert.ok(first.read.skills.includes('PyTorch'));
});
test('two columns, odd headings and no numbers cost points, and each lost point comes with a fix', async () => {
  const result = await checkResume({ name: 'resume.pdf', data: poor }, state);
  assert.ok(result.score < 60, `${result.score}`); assert.equal(result.level, 'low'); assert.ok(result.fixes.length >= 4);
  assert.ok(result.fixes.some(item => /column/i.test(item.title))); assert.ok(result.fixes.some(item => /number/i.test(item.title)));
  for (const item of result.parts.flatMap(part => part.checks)) if (item.state !== 'good') assert.ok(item.fix, `${item.id} says what to do`);
  assert.deepEqual(result.fixes.map(item => item.gain), [...result.fixes.map(item => item.gain)].sort((a, b) => b - a), 'the most useful first');
});
test('a job post brings its own keywords, and never asks you to invent a skill', async () => {
  const result = await checkResume({ name: 'resume.pdf', data: good, job: 'We are hiring a Machine Learning Engineer. You know Python, PyTorch, Kubernetes and AWS. Docker is a plus.' }, state);
  assert.deepEqual([...result.job.missing].map(item => item.toLowerCase()).sort(), ['aws', 'kubernetes']); assert.ok(result.job.matched.length >= 3);
  assert.match(JSON.stringify(result.parts.at(-1)), /really|only/i);
  const run = await world(), jobs = jobsToCompare(run.store.read()); assert.ok(jobs.length > 5);
  const against = await automationApi('/api/ats/check', { name: 'resume.pdf', data: good, jobKey: jobs[0].key }, run.engine); assert.equal(against.job.company, 'Contoso');
  assert.equal((await automationApi('/api/ats/jobs', {}, run.engine)).parts.length, ATS_PARTS.length); assert.ok(!JSON.stringify(run.store.read()).includes('40,000 customers'), 'a checked file is not kept');
});
test('what cannot be read is said plainly', async () => {
  const blank = await pdf(() => {});
  await assert.rejects(checkResume({ name: 'scan.pdf', data: blank }, state), { code: 'NO_TEXT' });
  await assert.rejects(checkResume({ name: 'photo.png', data: good }, state), { code: 'FILE_TYPE' });
  await assert.rejects(checkResume({ name: 'resume.pdf', data: '<html>' }, state), { code: 'FILE_DATA' });
  await assert.rejects(checkResume({ resumeId: 'gone' }, state), { code: 'FILE_MISSING' });
  await assert.rejects(checkResume({ name: 'resume.pdf', data: good, job: 'too short' }, state), { code: 'JOB_TEXT' });
  assert.match((await explainResume(state)).text, /no resume to check yet/);
});
test('headings and contact details are found the way they are written', () => {
  assert.ok(headingOf('WORK EXPERIENCE') && headingOf('Technical Skills:') && !headingOf('I have experience with Python and other tools'));
  const read = parseResume(LINES.join('\n')); assert.deepEqual(Object.keys(read.sections || {}).length > 3 || read.sections.length > 3, true);
  assert.ok(scoreResume({ text: '' }).score < 20, 'an empty text has next to nothing');
});
