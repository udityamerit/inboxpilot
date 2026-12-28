// The ATS check: how well the software recruiters use (an applicant tracking system) can read a resume, and how well the
// resume answers a job post. InboxPilot's own reader and rules, all in code: the same file always gets the same score, and
// nothing leaves this PC.
//
// There is no official ATS score. Each product reads and ranks in its own way, so the parts and their points stand here in
// the open, and the page shows every check behind the number. The points follow what career centres, recruiting software
// makers and resume tools agree on: text that can be read, usual headings, contact details, measured results, and the words
// of the job post.
import { AppError } from './errors.mjs';
import { readDocument } from './documents.mjs';
import { jobsIn } from './agent/jobs.mjs';
import { postSkills } from './pipeline/structure.mjs';
import { hubOf } from './profile/hub.mjs';
import { canonical, mentions, skillsNamed } from './profile/match.mjs';

export const ATS_PARTS = [
  { id: 'reading', label: 'Readable by software', points: 25 },
  { id: 'contact', label: 'Contact details', points: 10 },
  { id: 'sections', label: 'Sections and headings', points: 20 },
  { id: 'content', label: 'Experience and results', points: 20 },
  { id: 'keywords', label: 'Keywords', points: 25 },
];
const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const and = list => list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`;
const clamp = value => Math.max(0, Math.min(1, value));

// ---------- What the software reads ----------
const HEADINGS = [
  ['summary', 'Summary', /^(?:professional |career |executive |personal )?(?:summary|profile|objective|statement|about(?: me)?|overview)$/],
  ['experience', 'Experience', /^(?:(?:work|professional|relevant|industry|employment|internship|research|practical) )?(?:experiences?|employment(?: history)?|work history|career history|internships?)(?: (?:and|&) (?:internships?|training|projects))?$/],
  ['education', 'Education', /^(?:education(?:al)?(?: (?:qualifications?|background|details|history))?|academics?(?: (?:background|details|qualifications?|profile|record))?|qualifications?|education (?:and|&) \w+)$/],
  ['skills', 'Skills', /^(?:(?:technical|key|core|professional|relevant|hard|programming) )?(?:skills?(?: (?:set|summary|(?:and|&) (?:tools|technologies|interests|expertise|competencies)))?|competenc(?:y|ies)|technologies|expertise|tech stack|tools(?: (?:and|&) technologies)?|proficienc(?:y|ies)|areas? of expertise)$/],
  ['projects', 'Projects', /^(?:(?:academic|personal|key|selected|major|relevant|technical|side|notable|featured) )*projects?(?: (?:experience|work|(?:and|&) \w+))?$/],
  ['certifications', 'Certifications', /^(?:(?:professional )?certifi(?:cations?|cates?)|licen[sc]es?|courses?(?:work)?|training|relevant coursework)(?: (?:and|&) \w+)?$/],
  ['achievements', 'Achievements', /^(?:(?:key |academic )?(?:achievements?|accomplishments?|awards?|honou?rs?)|scholarships?)(?: (?:and|&) \w+)?$/],
  ['publications', 'Publications', /^(?:publications?|research papers?|patents?|research)(?: (?:and|&) \w+)?$/],
  ['activities', 'Activities', /^(?:(?:extra-? ?curricular|co-? ?curricular|volunteer(?:ing)?|leadership)(?: (?:activities|experience|work|roles?|(?:and|&) \w+))?|activities|positions? of responsibility|leadership|interests|hobbies|languages?)$/],
];
const plainHeading = line => line.toLowerCase().replace(/[^a-z&\s-]+/g, ' ').replace(/\s+/g, ' ').trim();
// A line that is a heading on its own, or "Skills: Python, SQL" with its text behind it.
export function headingOf(line) {
  const text = String(line).trim(); if (!text || text.length > 60) return null;
  const before = text.match(/^([^:]{3,32}):\s*(\S.*)?$/), plain = plainHeading(before ? before[1] : text);
  if (!plain || plain.split(' ').length > 5 || /[.!?]$/.test(text)) return null;
  const found = HEADINGS.find(([, , pattern]) => pattern.test(plain));
  // "Python: projects" inside a list is not a heading; a heading starts with a capital.
  return found && /^[^a-z]*[A-Z]/.test(text) ? { id: found[0], label: found[1], rest: before?.[2] || '' } : null;
}
const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DATE_STYLES = [['Month YYYY', new RegExp(`\\b${MONTH}\\.?,?\\s*['\u2019]?(?:(?:19|20)\\d\\d|\\d\\d)\\b`, 'gi')], ['MM/YYYY', /\b(?:0?[1-9]|1[0-2])\s*\/\s*(?:19|20)\d\d\b/g]];
const EMAIL = /[\w.%+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}/i, PHONE = /(?<![\w./-])\+?\d[\d\s().-]{8,17}\d(?![\w/])/;
const LINK = /\b(?:https?:\/\/)?(?:www\.)?((?:linkedin\.com\/in|github\.com|gitlab\.com|leetcode\.com|kaggle\.com|behance\.net|dribbble\.com|medium\.com|huggingface\.co)\/[\w./%-]+)/gi;
const PLACE = /\b[A-Z][a-z]+(?:[ -][A-Z][a-z]+)?,\s*(?:[A-Z][a-z]+(?: [A-Z][a-z]+)?|[A-Z]{2})\b/;
const BULLET = /^\s*(?:[•◦▪▸►‣●○■□➢➤✓✔·∙⁃*]|[\uE000-\uF8FF]|[-–—](?=\s)|o(?=\s+[A-Z]))\s*/;

// The resume as an applicant tracking system would store it: who, how to reach them, and what stands under each heading.
export function parseResume(source) {
  const [body, linkPart = ''] = String(source || '').replace(/\r/g, '').split(/\n+Document links\n/), text = body.replace(/\n?--\s*\d+\s*of\s*\d+\s*--\n?/g, '\n').replace(/\t+/g, '  ');
  const lines = text.split('\n').map(line => line.replace(/\s+/g, ' ').trim()).filter(Boolean), sections = []; let open = { id: 'top', label: '', lines: [] };
  for (const line of lines) {
    const heading = headingOf(line);
    if (heading) { sections.push(open); open = { id: heading.id, label: heading.label, title: line.replace(/:.*$/, ''), lines: heading.rest ? [heading.rest] : [] }; } else open.lines.push(line);
  }
  sections.push(open);
  const under = id => sections.filter(section => section.id === id).flatMap(section => section.lines), top = lines.slice(0, 12), everything = `${text}\n${linkPart}`;
  const name = lines.slice(0, 6).find(line => !headingOf(line) && /^[\p{L}][\p{L}.'’-]*(?:\s+[\p{L}][\p{L}.'’-]*){1,4}$/u.test(line) && !/\b(?:resume|curriculum|vitae|engineer|developer|student|analyst|manager|designer|intern|university|college)\b/i.test(line)) || lines.slice(0, 3).map(line => line.match(/^([\p{Lu}][\p{L}.'’-]*(?:\s+[\p{Lu}][\p{L}.'’-]*){1,3})(?=\s*[|,•·(]|\s{2,})/u)?.[1]).find(Boolean) || '';
  const links = [...new Set([...everything.matchAll(LINK)].map(match => match[1].replace(/[./]+$/, '')))].slice(0, 8), phone = top.join('\n').match(PHONE)?.[0] || text.match(PHONE)?.[0] || '';
  const skills = [...new Set(under('skills').flatMap(line => line.replace(/^[^:]{2,40}:\s*/, '').split(/[,;|•·]|\s{2,}/)).map(item => item.replace(BULLET, '').trim()).filter(item => item.length > 1 && item.length <= 40 && !/[.!?]$/.test(item)))].slice(0, 60);
  // A bullet and the lines it runs on over; without bullet marks, each full line of experience and projects.
  const work = [...under('experience'), ...under('projects')], bullets = [];
  for (const line of work) { if (BULLET.test(line)) bullets.push(line.replace(BULLET, '')); else if (bullets.length && /^[a-z(]/.test(line)) bullets[bullets.length - 1] += ` ${line}`; }
  const points = bullets.length >= 2 ? bullets : work.filter(line => line.split(' ').length >= 7);
  const styles = DATE_STYLES.map(([style, pattern]) => [style, (text.match(pattern) || []).length]).filter(([, count]) => count);
  return { text, lines, name, email: everything.match(EMAIL)?.[0] || '', phone: phone.trim(), links, place: top.join('\n').match(PLACE)?.[0] || '', sections: sections.filter(section => section.id !== 'top').map(({ id, label, title, lines: own }) => ({ id, label, title, count: own.length })), skills, work: work.join('\n'), bullets: points, marked: bullets.length >= 2, dates: { styles, years: (text.match(/\b(?:19|20)\d\d\b/g) || []).length }, words: (text.match(/[\p{L}\d][\p{L}\d+#.'’/-]*/gu) || []).length };
}

// ---------- How the page is laid out ----------
// Two columns side by side: a line down the middle that almost no text crosses, with a good part of the text on each side.
// Dates set to the right are no second column: the sentences under them cross the middle.
export function columnsIn(page) {
  const items = page.items.filter(([, , width]) => width > 0), total = items.reduce((sum, item) => sum + item[4], 0);
  if (items.length < 20 || total < 300) return 1;
  for (let share = 0.25; share <= 0.72; share += 0.01) {
    const at = page.width * share; let left = 0, right = 0, crossing = 0; const leftRows = new Set(), rightRows = new Set();
    for (const [x, y, width, , length] of items) {
      if (x + width <= at + 1) { left += length; leftRows.add(Math.round(y / 6)); } else if (x >= at - 1) { right += length; rightRows.add(Math.round(y / 6)); } else crossing += length;
    }
    if (crossing <= total * 0.06 && left >= total * 0.18 && right >= total * 0.18 && leftRows.size >= 8 && rightRows.size >= 8) return 2;
  }
  return 1;
}
export function layoutFacts(layout) {
  if (!layout) return null;
  if (layout.kind === 'docx') return { columns: layout.columns, tables: layout.tables, pictures: layout.pictures, boxes: layout.boxes, header: layout.header, pages: 0, size: 0 };
  const sizes = layout.pages.flatMap(page => page.items).flatMap(([, , , size, length]) => size > 0 ? [[size, length]] : []).sort((a, b) => a[0] - b[0]), half = sizes.reduce((sum, item) => sum + item[1], 0) / 2; let seen = 0;
  const size = sizes.find(item => (seen += item[1]) >= half)?.[0] || 0;
  return { columns: Math.max(1, ...layout.pages.map(columnsIn)), tables: 0, pictures: layout.pages.reduce((sum, page) => sum + page.pictures, 0), boxes: false, header: false, pages: layout.pageCount, size };
}

// ---------- The words of a job ----------
const MORE_SKILLS = ['python', 'java', 'kotlin', 'swift', 'golang', 'rust', 'ruby', 'php', 'scala', 'matlab', 'perl', 'bash', 'linux', 'git', 'github', 'docker', 'terraform', 'ansible', 'jenkins', 'html', 'css', 'tailwind', 'bootstrap', 'angular', 'vue', 'next.js', 'express', 'django', 'flask', 'fastapi', 'spring boot', 'spring', '.net', 'graphql', 'microservices', 'system design', 'pandas', 'numpy', 'matplotlib', 'seaborn', 'spark', 'pyspark', 'hadoop', 'kafka', 'airflow', 'snowflake', 'databricks', 'dbt', 'etl', 'data analysis', 'data visualization', 'data engineering', 'data modeling', 'data warehousing', 'tableau', 'looker', 'langchain', 'opencv', 'yolo', 'xgboost', 'time series', 'a/b testing', 'probability', 'linear algebra', 'reinforcement learning', 'recommendation systems', 'speech recognition', 'model evaluation', 'fine-tuning', 'firebase', 'redis', 'elasticsearch', 'oracle', 'nosql', 'unit testing', 'selenium', 'cypress', 'test automation', 'manual testing', 'jira', 'agile', 'scrum', 'devops', 'cloud computing', 'networking', 'cybersecurity', 'penetration testing', 'embedded systems', 'arduino', 'raspberry pi', 'iot', 'verilog', 'vhdl', 'fpga', 'plc', 'scada', 'autocad', 'solidworks', 'catia', 'ansys', 'creo', 'fusion 360', 'cad', 'cam', 'six sigma', 'lean manufacturing', 'quality control', 'supply chain', 'logistics', 'procurement', 'sap', 'erp', 'crm', 'salesforce', 'financial modeling', 'financial analysis', 'valuation', 'accounting', 'tally', 'gst', 'auditing', 'budgeting', 'forecasting', 'market research', 'seo', 'sem', 'google analytics', 'google ads', 'content writing', 'copywriting', 'social media marketing', 'email marketing', 'digital marketing', 'brand management', 'figma', 'adobe xd', 'photoshop', 'illustrator', 'ui design', 'ux design', 'user research', 'wireframing', 'prototyping', 'product management', 'project management', 'business analysis', 'stakeholder management', 'recruitment', 'payroll', 'onboarding', 'android', 'ios', 'flutter', 'react native', 'blockchain', 'solidity', 'web scraping', 'robotics', 'ros'];
const TITLES = /\b((?:[A-Z][\w+#./&-]*\s+){0,4}(?:Engineer|Developer|Analyst|Scientist|Designer|Manager|Consultant|Architect|Associate|Executive|Intern|Internship|Specialist|Administrator|Researcher|Writer|Accountant|Officer|Trainee))\b/;
export function jobWords({ text = '', role = '', skills = [] }) {
  const named = [...skills, ...postSkills(text)].map(item => String(item).trim()).filter(item => item.length > 1 && item.length <= 40), found = skillsNamed(text, MORE_SKILLS), out = [];
  for (const skill of [...named, ...found]) if (!out.some(other => canonical(other) === canonical(skill))) out.push(skill);
  return { role: role || text.match(/\b(?:role|position|job title|title|designation)\s*[:\-]\s*([^\n]{3,80})/i)?.[1]?.trim() || text.match(TITLES)?.[1]?.trim() || '', skills: out.slice(0, 30) };
}

// ---------- The checks ----------
const VERBS = /^(?:achieved|administered|analy[sz]ed|architected|assembled|assessed|assisted|authored|automated|balanced|benchmarked|boosted|built|calculated|championed|coached|coded|collaborated|collected|compiled|completed|conceived|conducted|configured|constructed|consulted|containeri[sz]ed|contributed|converted|coordinated|created|cut|debugged|decreased|defined|delivered|deployed|derived|designed|detected|developed|devised|diagnosed|directed|documented|doubled|drafted|drove|earned|edited|eliminated|enabled|engineered|enhanced|established|evaluated|examined|executed|expanded|extracted|facilitated|fine-?tuned|fixed|formulated|founded|generated|guided|handled|headed|identified|implemented|improved|increased|initiated|inspected|installed|integrated|introduced|investigated|launched|led|maintained|managed|mapped|mentored|migrated|model+ed|monitored|negotiated|optimi[sz]ed|orchestrated|organi[sz]ed|oversaw|performed|pioneered|planned|predicted|prepared|presented|prevented|processed|produced|programmed|proposed|prototyped|published|raised|ranked|rebuilt|recruited|redesigned|reduced|refactored|researched|resolved|restructured|reviewed|saved|scaled|scraped|secured|segmented|served|set|shipped|simplified|simulated|solved|spearheaded|standardi[sz]ed|streamlined|strengthened|studied|supervised|supported|surveyed|taught|tested|tracked|trained|transformed|translated|tripled|troubleshot|tuned|unified|updated|upgraded|used|validated|visuali[sz]ed|won|worked|wrote)\b/i;
const MEASURED = text => /\d/.test(String(text).replace(/\b(?:19|20)\d\d\b/g, '').replace(/\b(?:v|version|python|class|grade|phase|round|level|top-?)\s?\d+(?:\.\d+)*\b/gi, '').replace(/\b\w*[a-z]\d+\w*\b/gi, '')) || /\b(?:doubled|tripled|halved)\b/i.test(text);
const check = (id, points, share, title, detail, fix = '') => ({ id, points, got: Math.round(points * clamp(share) * 10) / 10, state: share >= 0.99 ? 'good' : share >= 0.4 ? 'partly' : 'missing', title, detail, fix: share >= 0.99 ? '' : fix });

function readingChecks(resume, facts, file) {
  const odd = (resume.text.match(/[\uE000-\uF8FF\uFFFD]/g) || []).length, spaced = (resume.text.match(/(?:\b[A-Za-z] ){5,}[A-Za-z]\b/g) || []).length, kind = String(file.name || '').split('.').pop().toLowerCase(), small = facts?.size > 0 && facts.size < 9, out = [];
  out.push(check('text', 8, resume.words >= 80 ? 1 : 0.3, 'Text can be read', resume.words >= 80 ? `${resume.words} words were read from the file.` : `Only ${plural(resume.words, 'word')} could be read.`, 'Export the resume from Word, Google Docs or Overleaf instead of scanning it.'));
  if (facts) out.push(check('columns', 6, facts.columns > 1 ? 0 : 1, 'One column', facts.columns > 1 ? 'The text stands in two columns. Some systems read straight across and mix them up.' : 'The text runs in one column, top to bottom.', 'Put everything in one column, with skills and contact details in the same flow.'));
  if (facts) out.push(check('tables', 4, facts.tables || facts.boxes ? 0 : facts.pictures > 1 ? 0.5 : 1, 'No tables, text boxes or pictures', facts.tables ? `The file uses ${plural(facts.tables, 'table')}.` : facts.boxes ? 'The file uses text boxes, which some systems skip.' : facts.pictures ? `The file has ${plural(facts.pictures, 'picture')}. Text inside a picture is never read.` : 'Nothing in the file hides text.', 'Write the content as plain lines. Leave out photos, logos, skill bars and icons.'));
  out.push(check('signs', 3, odd > 3 || spaced > 1 ? 0 : odd || spaced ? 0.5 : 1, 'Plain characters', odd || spaced ? `${odd ? `${plural(odd, 'symbol')} could not be read as text` : 'Some words are spaced out letter by letter'}.` : 'No symbol or letter was lost.', 'Replace icons with words such as “Phone” or “Email”, and use a usual font.'));
  out.push(check('kind', 2, ['pdf', 'docx'].includes(kind) ? 1 : 0.4, 'A file type every system takes', ['pdf', 'docx'].includes(kind) ? `${kind === 'pdf' ? 'PDF' : 'Word'} is accepted everywhere.` : 'Many systems take only PDF and Word files.', 'Save it as PDF or Word.'));
  out.push(check('size', 2, (file.size > 2.5 * 1024 ** 2 ? 0 : 1) * (small ? 0.5 : 1), 'File and text size', file.size > 2.5 * 1024 ** 2 ? `The file has ${(file.size / 1024 ** 2).toFixed(1)} MB. Some systems stop at 2.5 MB.` : small ? `Most of the text is only ${facts.size} points high.` : 'The file is small enough and its text is large enough.', small ? 'Set the text in 10 to 12 points.' : 'Leave out large pictures and export it again.'));
  // A plain text file has no layout to judge: the checks that were made count for the whole part.
  return out;
}
function contactChecks(resume, facts) {
  return [
    check('name', 2, resume.name ? 1 : 0, 'Your name at the top', resume.name ? `Read as “${resume.name}”.` : 'No name was found in the first lines.', 'Write your full name alone on the first line.'),
    check('email', 3, resume.email ? 1 : 0, 'Email address', resume.email ? `Read as ${resume.email}.` : 'No email address was found.', 'Add your email address as text, not behind an icon.'),
    check('phone', 2, resume.phone ? 1 : 0, 'Phone number', resume.phone ? `Read as ${resume.phone}.` : 'No phone number was found.', 'Add your phone number with its country code.'),
    check('links', 2, resume.links.length ? 1 : 0, 'LinkedIn, GitHub or portfolio', resume.links.length ? `Found: ${resume.links.slice(0, 3).join(', ')}.` : 'No profile link was found.', 'Add your LinkedIn or GitHub address, written out.'),
    check('place', 1, facts?.header ? 0 : resume.place ? 1 : 0.4, facts?.header ? 'Not only in the page header' : 'City', facts?.header ? 'Contact details stand in the header or footer of the page, which some systems skip.' : resume.place ? `Read as ${resume.place}.` : 'No city was found near your name.', facts?.header ? 'Move them into the text of the page.' : 'Add your city and country, such as “Pune, India”.'),
  ];
}
function sectionChecks(resume) {
  const has = id => resume.sections.find(section => section.id === id), both = [has('experience'), has('projects')].filter(Boolean), known = resume.sections.length;
  const line = (found, missing) => found ? `Found under “${found.title}”.` : missing;
  return [
    check('experience', 6, both.length === 2 ? 1 : both.length ? 0.9 : 0, 'Experience or projects', both.length ? `Found under ${and(both.map(section => `“${section.title}”`))}.` : 'No heading for experience or projects was found.', both.length ? 'If you have both jobs and projects, give each its own heading.' : 'Add a heading “Experience” or “Projects”.'),
    check('education', 5, has('education') ? 1 : 0, 'Education', line(has('education'), 'No heading for education was found.'), 'Add a heading “Education” with degree, institute and year.'),
    check('skills', 5, has('skills') ? resume.skills.length >= 5 ? 1 : 0.6 : 0, 'Skills', has('skills') ? `${plural(resume.skills.length, 'skill')} read under “${has('skills').title}”.` : 'No heading for skills was found.', has('skills') ? 'List your main skills one by one, separated by commas.' : 'Add a heading “Skills” with your skills separated by commas.'),
    check('summary', 2, has('summary') ? 1 : 0, 'Short summary', line(has('summary'), 'No summary was found.'), 'Add two or three lines under “Summary” that name the role you aim for.'),
    check('headings', 2, known >= 4 ? 1 : known >= 2 ? 0.6 : 0, 'Usual headings', known ? `${plural(known, 'heading')} recognised: ${and([...new Set(resume.sections.map(section => section.label))])}.` : 'No usual heading was recognised.', 'Use the usual names: Summary, Experience, Education, Skills, Projects.'),
  ];
}
function contentChecks(resume, facts) {
  const { bullets, dates, words } = resume, measured = bullets.filter(MEASURED).length, verbs = bullets.filter(line => VERBS.test(line.trim())).length, share = count => bullets.length ? count / bullets.length : 0;
  const styled = dates.styles.reduce((sum, [, count]) => sum + count, 0), main = dates.styles.length ? Math.max(...dates.styles.map(([, count]) => count)) / styled : 0, long = facts?.pages > 2;
  return [
    check('results', 7, share(measured) / 0.4, 'Results with numbers', bullets.length ? `${measured} of ${plural(bullets.length, 'point')} name a number.` : 'No points were found under experience or projects.', 'Say how much, how many or how fast: “cut the loading time by 40%”.'),
    check('verbs', 5, share(verbs) / 0.6, 'Points begin with a verb', bullets.length ? `${verbs} of ${plural(bullets.length, 'point')} begin with a word such as “built” or “led”.` : 'No points were found under experience or projects.', 'Begin each point with what you did: built, led, reduced, designed.'),
    check('dates', 4, styled >= 2 ? main >= 0.8 ? 1 : 0.6 : dates.years >= 2 ? 0.6 : 0, 'Dates in one style', styled ? `${plural(styled, 'date')}, ${main >= 0.8 ? `written as ${dates.styles.sort((a, b) => b[1] - a[1])[0][0]}` : 'written in different ways'}.` : dates.years ? 'Only years were found.' : 'No dates were found.', 'Write every date the same way, such as “Jun 2025 – Aug 2025”.'),
    check('length', 4, long ? 0.5 : words < 200 ? 0.3 : words < 300 ? 0.7 : words > 1100 ? 0.6 : 1, 'Length', `${words} words${facts?.pages ? ` on ${plural(facts.pages, 'page')}` : ''}.`, words < 300 ? 'Say more about your projects and what came of them.' : 'Keep it to one page, or two with long experience.'),
  ];
}
function keywordChecks(resume, job, profile) {
  if (job) {
    const matched = job.skills.filter(skill => mentions(resume.text, skill)), missing = job.skills.filter(skill => !matched.includes(skill)), words = job.role.toLowerCase().split(/[^a-z0-9+#]+/).filter(word => word.length > 2 && !/^(?:and|the|for|intern|internship|trainee|junior|senior|associate)$/.test(word)), plain = resume.text.toLowerCase(), titled = words.filter(word => plain.includes(word)).length;
    return { matched, missing, checks: [
      check('skills-asked', 20, job.skills.length ? matched.length / job.skills.length / 0.8 : 0.5, 'Skills the job asks for', job.skills.length ? `${matched.length} of ${job.skills.length} stand in your resume.` : 'No skill was recognised in this job post.', missing.length ? `Missing: ${and(missing.slice(0, 8))}. Add only the ones you really have.` : 'Paste the full text of the job post.'),
      check('title', 5, words.length ? titled / words.length : 0.5, 'The job title', words.length ? titled === words.length ? `The words of “${job.role}” stand in your resume.` : `Not every word of “${job.role}” stands in your resume.` : 'The post names no job title.', 'Name the role you apply for in your summary, if it is what you do.'),
    ] };
  }
  const listed = resume.skills, proven = listed.filter(skill => mentions(resume.work, skill)), aims = [...new Set(hubOf(profile).preferences.targetRoles)].slice(0, 5), plain = resume.text.toLowerCase(), aimed = aims.find(role => role.toLowerCase().split(/[^a-z0-9+#]+/).filter(word => word.length > 2).every(word => plain.includes(word)));
  return { matched: [], missing: [], checks: [
    check('listed', 10, listed.length / 10, 'Enough skills to be found by', `${plural(listed.length, 'skill')} listed.`, 'Recruiters search by skill names. List the ten or more you really use.'),
    check('proven', 10, listed.length ? proven.length / listed.length / 0.5 : 0, 'Skills shown in your work', listed.length ? `${proven.length} of ${plural(listed.length, 'listed skill')} also ${proven.length === 1 ? 'stands' : 'stand'} in your experience or projects.` : 'No skills were listed.', 'Name the tools you used inside each project and job.'),
    check('aim', 5, aims.length ? aimed ? 1 : 0 : 0.5, 'The role you aim for', aims.length ? aimed ? `“${aimed}” stands in your resume.` : `None of your target roles stands in your resume.` : 'Your profile names no target role yet.', aims.length ? `Name it in your summary, for example “${aims[0]}”.` : 'Add target roles under Profile & resumes, or paste a job post here.'),
  ] };
}

export const atsLevel = score => score >= 80 ? 'strong' : score >= 60 ? 'partial' : 'low';
// The whole check. `job` is { text, role, company, skills } or null; `file` is { name, size }.
export function scoreResume({ text, layout = null, file = {}, job = null, profile = {} }) {
  const resume = parseResume(text), facts = layoutFacts(layout), wanted = job ? { ...jobWords(job), company: job.company || '' } : null, keywords = keywordChecks(resume, wanted, profile);
  const checks = { reading: readingChecks(resume, facts, file), contact: contactChecks(resume, facts), sections: sectionChecks(resume), content: contentChecks(resume, facts), keywords: keywords.checks };
  const parts = ATS_PARTS.map(part => { const own = checks[part.id], most = own.reduce((sum, item) => sum + item.points, 0), got = own.reduce((sum, item) => sum + item.got, 0); return { ...part, got: Math.round(got / most * part.points * 10) / 10, checks: own }; });
  const score = Math.round(parts.reduce((sum, part) => sum + part.got, 0)), level = atsLevel(score);
  // What would bring the most points, first.
  const fixes = parts.flatMap(part => part.checks.filter(item => item.fix).map(item => ({ part: part.label, title: item.title, fix: item.fix, gain: Math.round((item.points - item.got) * 10) / 10 }))).filter(item => item.gain >= 0.5).sort((a, b) => b.gain - a.gain).slice(0, 6);
  const verdict = { strong: 'Most systems should read this resume without trouble.', partial: 'Most of it can be read, with gaps worth closing.', low: 'Parts of this resume are likely to be lost or overlooked.' }[level];
  return { name: file.name || '', score, level, verdict, parts, fixes, job: wanted ? { role: wanted.role, company: wanted.company, matched: keywords.matched, missing: keywords.missing } : null,
    read: { name: resume.name, email: resume.email, phone: resume.phone, place: resume.place, links: resume.links, sections: [...new Set(resume.sections.map(section => section.label))], skills: resume.skills.slice(0, 30), points: resume.bullets.length, words: resume.words, pages: facts?.pages || 0 } };
}

// ---------- For the page and for Ask ----------
const TYPES = ['pdf', 'docx', 'txt', 'tex'];
const plainTex = text => text.replace(/(?<!\\)%.*$/gm, '').replace(/^[\s\S]*?\\begin\{document\}/, '').replace(/\\(?:section|subsection|cvsection|resumeSection)\*?\{([^}]*)\}/g, '\n$1\n').replace(/\\item\b/g, '\n• ').replace(/\\href\{([^}]*)\}\{([^}]*)\}/g, '$2 $1').replace(/\\\\/g, '\n').replace(/\\(?:begin|end)\{[^}]*\}(?:\[[^\]]*\])?/g, '\n').replace(/\\[a-zA-Z]+\*?(?:\[[^\]]*\])?/g, ' ').replace(/[{}$]/g, ' ').replace(/\\([&%#_])/g, '$1');
// A resume you choose here is read and forgotten; only its score goes back to the page.
export async function checkResume(input, state) {
  let file;
  if (input.resumeId) { file = state.attachments.find(item => item.id === input.resumeId); if (!file) throw new AppError('FILE_MISSING', 'That resume is no longer here. Choose another one.'); }
  else {
    const extension = String(input.name || '').split('.').pop().toLowerCase();
    if (!TYPES.includes(extension)) throw new AppError('FILE_TYPE', 'Choose a PDF, Word, TXT or LaTeX resume.');
    if (typeof input.data !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(input.data)) throw new AppError('FILE_DATA', 'This file could not be read. Choose it again.');
    const size = Buffer.from(input.data, 'base64').length; if (!size || size > 8 * 1024 ** 2) throw new AppError('FILE_SIZE', 'Choose a resume smaller than 8 MB.');
    file = { name: String(input.name).replace(/[\\/\r\n]/g, '_').slice(0, 150), data: input.data, size };
  }
  // A resume you keep here was read once before: its text still counts when the file cannot be opened again.
  const read = await readDocument(file.name, file.data, { images: false, layout: true }).catch(error => { if (input.resumeId && file.text?.trim()) return { text: file.text }; throw error; });
  if (read.scanned || !read.text?.trim()) throw new AppError('NO_TEXT', 'No text could be read from this file, so an applicant tracking system would see an empty page. If it is a scan or a picture, export your resume as a PDF from Word, Google Docs or Overleaf.');
  const pasted = String(input.job || '').trim().slice(0, 12000), key = String(input.jobKey || ''); let job = null;
  if (key) { const found = jobsIn(state).find(item => item.key === key); if (!found) throw new AppError('JOB_MISSING', 'That job is no longer in your mail.'); job = { text: '', role: found.role, company: found.company, skills: found.skills }; }
  else if (pasted) { if (pasted.length < 40) throw new AppError('JOB_TEXT', 'Paste the whole job post, or leave the box empty.'); job = { text: pasted }; }
  return scoreResume({ text: file.name.toLowerCase().endsWith('.tex') ? plainTex(read.text) : read.text, layout: read.layout || null, file: { name: file.name, size: file.size }, job, profile: state.profile });
}
// The jobs in your mail a resume can be compared with, best fit first.
export const jobsToCompare = state => jobsIn(state).filter(job => job.skills.length).sort((a, b) => (b.score ?? -1) - (a.score ?? -1)).slice(0, 40).map(({ key, role, company, score }) => ({ key, label: [role, company].filter(Boolean).join(' at '), score }));

export async function explainResume(state, id = '') {
  const page = { page: 'ats', pageName: 'ATS score' }, files = state.attachments, file = files.find(item => item.id === id) || files.find(item => item.id === state.settings.resumeId) || files.find(item => item.approved) || files[0];
  if (!file) return { topic: 'ats', text: 'There is no resume to check yet. Upload one on the ATS score page; it is read once and not kept.', ...page };
  const result = await checkResume({ resumeId: file.id }, state);
  return { topic: 'ats', text: `${file.name} gets ${result.score} of 100. ${result.verdict}`, cards: [{ title: 'Points by part', lines: result.parts.map(part => `${part.label}: ${Math.round(part.got)} of ${part.points}`) }, ...(result.fixes.length ? [{ title: 'What would help most', lines: result.fixes.slice(0, 4).map(item => `${item.title}: ${item.fix}`) }] : [])], ...page };
}
