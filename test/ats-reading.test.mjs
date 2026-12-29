// How a resume is read: the many ways people write their skills, headings, links and jobs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { answers, headingOf, jobWords, jobsToCompare, linksIn, parseResume } from '../src/ats.mjs';
import { jobPoints } from '../src/resume-sections.mjs';

const TOP = 'Asha Verma\nPune, India | +91 90000 00000 | asha@contoso.example | linkedin.com/in/asha-example\n', EDU = '\nEDUCATION\nB.Tech Computer Science, Example Institute 2023 - 2027\n';
const SHAPES = {
  'rows with a label': ['TECHNICAL SKILLS\nLanguages: Python, SQL, C++\nFrameworks: Flask, React\nDatabases: PostgreSQL, Redis\nTools: Git, Docker\nPROJECTS\nSales App\n• Built a thing with Flask' + EDU, ['Python', 'SQL', 'C++', 'Flask', 'React', 'PostgreSQL', 'Redis', 'Git', 'Docker']],
  'rows that run over the line': ['Technical Skills\nLanguages: Python, SQL\nGen AI: LangChain, LangGraph, prompt\nengineering, vector\ndatabases, hybrid\nsearch\nML and NLP: PyTorch, scikit-\nlearn, spaCy\nEXPERIENCE\nIntern, Contoso Jun 2026 – Present' + EDU, ['Python', 'SQL', 'LangChain', 'prompt engineering', 'vector databases', 'hybrid search', 'PyTorch', 'scikit-learn', 'spaCy']],
  'one skill a line, then spoken languages': ['Skills\nPython\nMachine Learning\nPower BI\nC\nR\nExcel\nLanguages\nEnglish\nHindi\nEducation\nB.Tech', ['Python', 'Machine Learning', 'Power BI', 'C', 'R', 'Excel'], ['English', 'Hindi']],
  'bullets with a rating': ['KEY SKILLS\n• Python (Advanced)\n• SQL ★★★★☆\n• Tableau - 80%\n• Java – 2 years\nEXPERIENCE\nx', ['Python', 'SQL', 'Tableau', 'Java']],
  'cells of a table': ['SKILLS\nPython\tJava\tSQL\nReact\tNode.js\tDocker\nPROJECTS\nx', ['Python', 'Java', 'SQL', 'React', 'Node.js', 'Docker']],
  'no sign between them': ['SKILLS\nPython Java SQL Docker Git\nPROJECTS\nx', ['Python', 'Java', 'SQL', 'Docker', 'Git']],
  'lines and dots between them': ['Core Competencies\nPython | SQL | Machine Learning\nTableau • Power BI • Excel\nWork Experience\nx', ['Python', 'SQL', 'Machine Learning', 'Tableau', 'Power BI', 'Excel']],
  'a heading in spaced letters': ['T E C H N I C A L  S K I L L S\nPython, SQL, Flask\nP R O J E C T S\nx', ['Python', 'SQL', 'Flask']],
  'a heading with a sign': ['★ Skills & Tools\nPython, SQL, Flask\n♦ Projects\nx', ['Python', 'SQL', 'Flask']],
  'brackets': ['SKILLS\nGenerative AI (LLMs, RAG), Python, Cloud (AWS, GCP)\nPROJECTS\nx', ['Generative AI (LLMs, RAG)', 'Python', 'Cloud (AWS, GCP)']],
  'headings below the heading': ['Technical Skills\nProgramming Languages\nPython, Java\nFrameworks\nDjango, Spring Boot\nSoft Skills\nTeamwork, Communication\nProjects\nx', ['Python', 'Java', 'Django', 'Spring Boot', 'Teamwork']],
  'no heading at all': ['Data analyst who works with Python, SQL, Tableau and Excel for the rest of the team.\nEXPERIENCE\nIntern\n- Built reports in Power BI', ['Python', 'SQL', 'Tableau', 'Excel', 'Power BI'], ['rest']],
  'programming and spoken languages': ['Programming Languages: Python, Kotlin, Go\nLanguages: English, Hindi\nPROJECTS\nx', ['Python', 'Kotlin'], ['English']],
  'the tools of a project stay there': ['PROJECTS\nSales App\nTech Stack: Flask, Vue\n• Built the thing in 3 weeks\nTechnologies: Redis\n• Cut the time by 40%\nSKILLS\nPython, SQL', ['Python', 'SQL'], ['Vue']],
  'a sentence that ends with and': ['SKILLS: Python, SQL and Docker.\nINTERESTS: Chess, Music\nPROJECTS\nx', ['Python', 'SQL', 'Docker'], ['Chess']],
};
test('skills are found in every usual way of writing them', () => {
  for (const [name, [text, want, never = []]] of Object.entries(SHAPES)) {
    const { skills } = parseResume(TOP + text), has = skill => skills.some(item => item.toLowerCase() === skill.toLowerCase());
    assert.deepEqual(want.filter(skill => !has(skill)), [], `${name}: missing in ${skills.join(', ')}`); assert.deepEqual(never.filter(has), [], `${name}: does not belong there`);
  }
  const windows = parseResume((TOP + 'SKILLS\nPython, SQL,\n\n-- 1 of 2 --\n\nDocker\nEDUCATION\nx').replace(/\n/g, '\r\n')); assert.deepEqual(windows.skills, ['Python', 'SQL', 'Docker'], 'over a page break');
  assert.equal(parseResume(TOP + SHAPES['no heading at all'][0]).skillsFrom, 'text'); assert.equal(parseResume(TOP + SHAPES.brackets[0]).skillsFrom, 'section');
});
test('headings are known by many names, and sentences are none', () => {
  for (const [line, id] of Object.entries({ 'Selected Web Projects': 'projects', 'Open-Source Packages and Tools': 'projects', 'Work Experience & Internships': 'experience', 'Positions of Responsibility': 'activities', 'Licenses & Certifications': 'certifications', 'Skills & Interests': 'skills', 'Technical Proficiency': 'skills', 'Academic Qualification': 'education', 'Career Objective': 'summary', 'Projects (Academic)': 'projects', 'Honors & Awards': 'achievements' })) assert.equal(headingOf(line)?.id, id, line);
  for (const line of ['Worked on two projects', 'Built three projects with Python', 'Managed projects', 'strong communication skills', 'Led data projects for 3 clients.', 'Google Cloud']) assert.equal(headingOf(line), null, line);
});
test('every link says what it is', () => {
  const links = linksIn('github.com/asha-example | linkedin.com/in/asha-example | asha@contoso.example | https://asha.example.dev Python 3.11 e.g. v1.2/x', ['Repository: https://github.com/asha-example/sales-dashboard', 'Live: https://sales.streamlit.app', 'AWS Cloud Foundations: https://www.credly.com/badges/123', 'https://pypi.org/project/tinytool/', '12,345 downloads: https://pepy.tech/project/tinytool', 'Code: https://github.com/asha-example/Chat_App.git', 'LinkedIn: https://www.linkedin.com/in/asha-example/', 'broken: https://%zz', 'Portfolio: https://asha.vercel.app'].join('\n')).map(link => link.label);
  assert.deepEqual([...links].sort(), ['Certificate, AWS Cloud Foundations', 'GitHub', 'GitHub, Chat_App', 'GitHub, sales-dashboard', 'LinkedIn', 'Live demo', 'Portfolio', 'Portfolio or website', 'PyPI downloads, tinytool', 'PyPI, tinytool'].sort());
  assert.ok(links.indexOf('GitHub') < links.indexOf('GitHub, sales-dashboard'), 'your own pages come first');
});
test('what a job asks for is found by its meaning, and nothing is found that is not there', () => {
  const cv = 'Built RAG search with LangGraph and AWS, PostgreSQL, OOP and fine tuning in Python\nAWS Academy Graduate – Cloud Architecting';
  for (const skill of ['RAG pipelines', 'agentic workflows', 'databases', 'relational and NoSQL databases', 'Cloud Technologies', 'object-oriented programming', 'fine-tuning', 'React or Python', 'AWS Academy Cloud Architecting']) assert.ok(answers(cv, skill), skill);
  for (const skill of ['backend development', 'Kubernetes', 'Java', 'JavaScript', 'CI/CD', 'A/B testing', 'Google Cloud Platform']) assert.ok(!answers(cv, skill), skill);
  assert.deepEqual(jobWords({ skills: ['Basic knowledge of Python', 'Understanding of REST APIs and Git', 'Strong programming fundamentals in Go or C++, OOP', 'Good communication skills', 'logical thinking skills', 'Prompt Engineering'] }).skills, ['Python', 'REST APIs', 'Git', 'Go or C++', 'OOP', 'Prompt Engineering']);
});
test('the jobs to compare with are the newest first, once each, without a fit score', () => {
  const alert = (id, company, day, score) => ({ id, genuine: false, company, receivedAt: `2026-12-${day}T06:00:00Z`, subject: 'x', openings: [{ company, role: 'Data analyst', skills: ['SQL'], match: { score } }] });
  const jobs = jobsToCompare({ alerts: [alert('a', 'Contoso', '01', 95), alert('b', 'Fabrikam', '09', 40), alert('c', 'Contoso', '05', 70)] });
  assert.ok(jobs.length); assert.ok(jobs.every(job => Object.keys(job).sort().join() === 'key,label' && !/fit|\d\d/i.test(job.label)), JSON.stringify(jobs)); assert.equal(new Set(jobs.map(job => job.label)).size, jobs.length);
});
test('each job keeps its own points, word for word', () => {
  const text = 'EXPERIENCE\nData Intern Jun 2026 – Present\nContoso Private Limited Pune\n• Built the first thing for 40 people and it ran over the\nPython service.\n• Second point\nWeb Developer, Fabrikam Jan 2025 – May 2025\n• Third point\nEDUCATION\nx';
  assert.deepEqual(jobPoints(text, [{ role: 'Data Intern', organization: 'Contoso Private Limited' }, { role: 'Web Developer', organization: 'Fabrikam' }, { role: 'Ghost', organization: 'Northwind' }]), [['Built the first thing for 40 people and it ran over the Python service.', 'Second point'], ['Third point'], []]);
});
