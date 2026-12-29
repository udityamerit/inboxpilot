// What stands where in a resume, read from its lines by code: the sections, the skills and the points of each job. The
// ATS check (ats.mjs) and the profile import (profile-extract.mjs) read a resume the same way.
import { namesOf, skillsNamed } from './profile/match.mjs';
import { splitTop } from './profile/markdown.mjs';

// ---------- Headings ----------
const AND = '(?: (?:and|&) [a-z][a-z &-]{2,34})?';
const HEADINGS = [
  ['summary', 'Summary', /^(?:professional |career |executive |personal )?(?:summary|profile|objective|statement|about(?: me)?|overview)$/],
  ['experience', 'Experience', new RegExp(`^(?:(?:work|professional|relevant|industry|industrial|employment|internships?|research|practical|teaching|corporate|freelance|hands-on|job) )*(?:experiences?|employment(?: history)?|work history|career history|internships?|professional background)(?: (?:details|summary))?${AND}$|^trainings? (?:and|&) internships?$`)],
  ['education', 'Education', /^(?:education(?:al)?(?: (?:qualifications?|background|details|history|credentials))?|(?:academics?|scholastic)(?: (?:background|details|qualifications?|profile|records?|credentials))?|qualifications?|education (?:and|&) [a-z ]+)$/],
  ['skills', 'Skills', new RegExp(`^(?:[a-z-]+ ){0,2}skills?(?: ?(?:sets?|summary|overview|section|profile|matrix|highlights))?${AND}$|^(?:(?:technical|key|core|professional) )?(?:competenc(?:y|ies)|expertise|proficienc(?:y|ies)|strengths|knowledge)${AND}$|^(?:technologies|(?:technical|tech|technology) stack|tools|programming languages?)${AND}$|^areas? of expertise$`)],
  ['projects', 'Projects', new RegExp(`^(?:[a-z-]+ ){0,3}projects?(?: (?:experience|work|undertaken|details|portfolio))?${AND}$|^open[- ]source(?: [a-z&-]+){0,4}$`)],
  ['certifications', 'Certifications', new RegExp(`^(?:(?:[a-z-]+ ){0,2}certifi(?:cations?|cates?)|licen[sc]es?|(?:online |relevant |key )?(?:courses?(?:work)?|trainings?))(?: (?:completed|details))?${AND}$`)],
  ['achievements', 'Achievements', new RegExp(`^(?:(?:[a-z-]+ ){0,2}(?:achievements?|accomplishments?|awards?|honou?rs?)|scholarships?)${AND}$`)],
  ['publications', 'Publications', new RegExp(`^(?:(?:research )?publications?|research papers?|patents?|research(?: work)?)${AND}$`)],
  ['activities', 'Activities', /^(?:(?:extra-? ?curricular|co-? ?curricular|volunteer(?:ing)?|leadership)(?: (?:activities|experience|work|roles?|(?:and|&) \w+))?|activities|positions? of responsibility|leadership|(?:areas? of )?interests?|hobbies(?: (?:and|&) \w+)?|languages?(?: known)?|(?:coding|online|competitive) (?:profiles?|platforms?|programming))$/],
  // Read as the end of what stands above it, and not counted as a heading that matters.
  ['other', '', /^(?:contact(?: (?:me|info(?:rmation)?|details?))?|personal (?:details?|info(?:rmation)?|data)|references?|declaration|links?)$/],
];
// A skill a line may name alone, never a heading.
const SKILL_ITEM = /^(?:communication|interpersonal|analytical|leadership|presentation|problem[- ]solving|writing|written|verbal|management|people|organi[sz]ational|research|social|teamwork|negotiation|customer\w*|listening|strong|good|excellent|basic|my|new|these|those|the|of|with|and) /;
const plainHeading = line => line.toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/\s*\/\s*/g, ' & ').replace(/[^a-z&\s-]+/g, ' ').replace(/\s+/g, ' ').replace(/^[\s&-]+|[\s&-]+$/g, '');
// "S K I L L S", with or without room between the words.
const SPACED = new Map(['technical skills', 'key skills', 'core skills', 'skills', 'work experience', 'professional experience', 'internship experience', 'experience', 'education', 'projects', 'academic projects', 'personal projects', 'summary', 'professional summary', 'profile', 'certifications', 'achievements', 'languages', 'interests', 'contact'].map(name => [name.replace(/ /g, ''), name.toUpperCase()]));
const unspace = line => { if (!/^(?:[\p{L}&] ){3,}[\p{L}&]$/u.test(line)) return line; const joined = line.replace(/ /g, ''); return SPACED.get(joined.toLowerCase()) || joined; };
const titled = line => line.split(/[\s/-]+/).every(word => !/^[a-z]{4,}/.test(word));

// A line that is a heading on its own, or "Skills: Python, SQL" with its text behind it.
export function headingOf(line) {
  const text = unspace(String(line).trim()); if (!text || text.length > 60 && !/^[^:]{3,40}:/.test(text)) return null;
  const before = text.match(/^([^:]{3,40}):\s*(\S.*)?$/), name = before ? before[1] : text, plain = plainHeading(name);
  if (!plain || plain.split(' ').length > 6 || (!before && /[.!?,;]$/.test(text)) || /,/.test(name)) return null;
  const found = HEADINGS.find(([, , pattern]) => pattern.test(plain));
  // A heading starts with a capital, and so do its longer words: "worked on two projects" is a sentence.
  return found && /^[^a-z]*[A-Z]/.test(name) && titled(name) && !SKILL_ITEM.test(plain) ? { id: found[0], label: found[1], rest: before?.[2] || '' } : null;
}
export const BULLET = /^\s*(?:[•◦▪▸►‣●○■□➢➤✓✔·∙⁃*]|[\uE000-\uF8FF]|[-–—](?=\s)|o(?=\s+[A-Z]))\s*/;
const HUMAN = /^(?:english|hindi|tamil|telugu|kannada|malayalam|marathi|gujarati|bengali|bangla|punjabi|odia|oriya|urdu|assamese|sanskrit|konkani|maithili|bhojpuri|nepali|french|german|spanish|italian|portuguese|russian|chinese|mandarin|cantonese|japanese|korean|arabic|dutch|polish|turkish|vietnamese|indonesian|swedish|greek|hebrew|persian|farsi|thai)\b/i;
const spoken = text => HUMAN.test(String(text || '').replace(BULLET, '').trim());

// Where a new section begins. A resume's own order decides what a line such as "Languages: Python, SQL" is: a row of the
// skills section, never the end of it. The same goes for "Tech stack: …" inside a project.
function startOf(line, open, next) {
  const heading = headingOf(line); if (!heading) return null;
  const label = plainHeading(line.split(':')[0]), languages = /^(?:programming )?languages?(?: known)?$/.test(label), work = open === 'experience' || open === 'projects';
  if (languages) {
    const human = spoken(heading.rest || next); if (human) return open === 'skills' && heading.rest ? 'row' : { ...heading, id: 'activities', label: 'Activities' };
    return open === 'skills' ? heading.rest ? null : 'row' : { ...heading, id: 'skills', label: 'Skills' };
  }
  if (!heading.rest) return open === 'skills' && heading.id === 'skills' ? 'row' : heading;
  if (BULLET.test(line) && !(heading.id === 'skills' && !work)) return null;
  if (open === 'skills' && (heading.id === 'skills' || /course|training/.test(label))) return null;
  if (open === 'education' && /course|training/.test(label)) return null;
  if (work && !(heading.id === 'education' || heading.id === 'other' || (heading.id === 'skills' && /skill|competenc|proficienc|expertise/.test(label)) || (heading.id === 'certifications' && /certif|licen/.test(label)) || (heading.id === 'activities' && /interest|hobbies/.test(label)) || !/[a-z]/.test(line.split(':')[0]))) return null;
  return heading;
}

// The text without the reader's page marks, with words that run over a line end put together.
export const resumeBody = source => String(source || '').replace(/\r/g, '').split(/\n+Document links\n/)[0].replace(/\n?--\s*\d+\s*of\s*\d+\s*--\n?/g, '\n').replace(/([A-Za-z]+)-\n([a-z]+)/g, (_, a, b) => known(`${a}-${b}`) ? `${a}-${b}` : `${a}${b}`);
// Every section with its lines. `wide` keeps the gaps of a table as "|", so its cells stay apart.
export function sectionsOf(source) {
  const rows = resumeBody(source).split('\n').map(raw => ({ line: unspace(raw.replace(/\s+/g, ' ').trim()), wide: raw.trim().replace(/\t+| {3,}/g, ' | ').replace(/\s+/g, ' ') })).filter(row => row.line);
  const sections = []; let open = { id: 'top', label: '', title: '', lines: [], wide: [] };
  rows.forEach(({ line, wide }, index) => {
    const start = startOf(line, open.id, rows[index + 1]?.line);
    if (start === 'row') return;
    if (start) { sections.push(open); open = { id: start.id, label: start.label, title: line.replace(/:.*$/, '').replace(BULLET, ''), lines: [], wide: [] }; if (start.rest) { open.lines.push(start.rest); open.wide.push(wide.replace(/^[^:]*:\s*/, '')); } } else { open.lines.push(line); open.wide.push(wide); }
  });
  return { lines: rows.map(row => row.line), sections: [...sections, open] };
}

// ---------- Skills ----------
export const MORE_SKILLS = ['python', 'java', 'kotlin', 'swift', 'golang', 'rust', 'ruby', 'php', 'scala', 'matlab', 'perl', 'bash', 'linux', 'git', 'github', 'docker', 'terraform', 'ansible', 'jenkins', 'html', 'css', 'tailwind', 'bootstrap', 'angular', 'vue', 'next.js', 'express', 'django', 'flask', 'fastapi', 'spring boot', 'spring', '.net', 'graphql', 'microservices', 'system design', 'pandas', 'numpy', 'matplotlib', 'seaborn', 'spark', 'pyspark', 'hadoop', 'kafka', 'airflow', 'snowflake', 'databricks', 'dbt', 'etl', 'data analysis', 'data visualization', 'data engineering', 'data modeling', 'data warehousing', 'tableau', 'looker', 'langchain', 'opencv', 'yolo', 'xgboost', 'time series', 'a/b testing', 'probability', 'linear algebra', 'reinforcement learning', 'recommendation systems', 'speech recognition', 'model evaluation', 'fine-tuning', 'firebase', 'redis', 'elasticsearch', 'oracle', 'nosql', 'unit testing', 'selenium', 'cypress', 'test automation', 'manual testing', 'jira', 'agile', 'scrum', 'devops', 'cloud computing', 'networking', 'cybersecurity', 'penetration testing', 'embedded systems', 'arduino', 'raspberry pi', 'iot', 'verilog', 'vhdl', 'fpga', 'plc', 'scada', 'autocad', 'solidworks', 'catia', 'ansys', 'creo', 'fusion 360', 'cad', 'cam', 'six sigma', 'lean manufacturing', 'quality control', 'supply chain', 'logistics', 'procurement', 'sap', 'erp', 'crm', 'salesforce', 'financial modeling', 'financial analysis', 'valuation', 'accounting', 'tally', 'gst', 'auditing', 'budgeting', 'forecasting', 'market research', 'seo', 'sem', 'google analytics', 'google ads', 'content writing', 'copywriting', 'social media marketing', 'email marketing', 'digital marketing', 'brand management', 'figma', 'adobe xd', 'photoshop', 'illustrator', 'ui design', 'ux design', 'user research', 'wireframing', 'prototyping', 'product management', 'project management', 'business analysis', 'stakeholder management', 'recruitment', 'payroll', 'onboarding', 'android', 'ios', 'flutter', 'react native', 'blockchain', 'solidity', 'web scraping', 'robotics', 'ros'];
const known = value => { const names = namesOf(value); return names.length > 1 || names.some(name => MORE_SKILLS.includes(name)); };
const LABEL = /^(?:[^:,]{2,40}|[A-Z][^:()]{1,50}):(?!\/\/)\s*/;
const GROUP_NAME = /^(?:(?:ai|ml|web|data|cloud|developer|dev|programming|technical|soft|other|core|key|backend|frontend|testing) ?)?(?:&|and)? ?(?:frameworks?|librar(?:y|ies)|tools|languages?|platforms?|others?|technologies|skills|databases?|operating systems?|concepts|frameworks (?:and|&) librar(?:y|ies)|libraries (?:and|&) frameworks|tools (?:and|&) (?:technologies|platforms))$/i;
const RATING = /\s*(?:[★☆●○◉◯■□▪]{2,}.*|[(\[–-]?\s*\d{1,3}\s*%\s*[)\]]?|[(–-]\s*(?:advanced|intermediate|beginner|expert|proficient|basics?|elementary|fluent|native|working knowledge|\d+\+?\s*(?:years?|yrs?))\s*\)?)$/i;
const tail = value => value.split(/[,;|•·]/).at(-1).replace(LABEL, '').trim(), front = value => value.split(/[,;|•·]/)[0].trim();
const listed = value => /[,;|•·]/.test(value);

// The skills under the skills heading, as they are written there.
export function skillsOf(rows) {
  const entries = [];
  for (const raw of rows) {
    const marked = BULLET.test(raw), line = raw.replace(BULLET, '').trim(); if (!line || GROUP_NAME.test(line.replace(/:$/, ''))) continue;
    const last = entries.at(-1), labelled = LABEL.test(line);
    if (!last || marked || labelled) { entries.push({ text: line, labelled }); continue; }
    // A row that runs on: "…, vector" and "databases, …" are one skill; "…, Flask" and "Docker, …" are two.
    const a = tail(last.text), b = front(line), open = (last.text.match(/\(/g) || []).length > (last.text.match(/\)/g) || []).length;
    if (/[,;|•·(&-]$/.test(last.text) || /^(?:and|&)\s|^[,;)]/i.test(line) || open) last.text += ` ${line}`;
    else if (!last.labelled && !(listed(last.text) && listed(line))) entries.push({ text: line, labelled: false });
    else last.text += known(`${a} ${b}`) ? ` ${line}` : known(a) || known(b) ? `, ${line}` : last.labelled ? ` ${line}` : `, ${line}`;
  }
  const out = new Map(), add = value => {
    const item = value.replace(RATING, '').replace(/^[\s:–-]+|[\s.:–-]+$/g, '').replace(/\s+/g, ' ');
    if (!item || (item.length === 1 && !/^[CR]$/.test(item)) || spoken(item) || GROUP_NAME.test(item) || /@|https?:|^\d+$/.test(item)) return;
    if (item.length > 60 || item.split(' ').length > 6) { for (const name of namedIn(item)) if (!out.has(name.toLowerCase())) out.set(name.toLowerCase(), name); return; }
    if (!out.has(item.toLowerCase())) out.set(item.toLowerCase(), item);
  };
  for (const { text } of entries) {
    const label = text.match(LABEL)?.[0].replace(/:\s*$/, '') || ''; if (label && known(label) && !GROUP_NAME.test(label)) add(label);
    for (const raw of splitTop(text.replace(LABEL, '').replace(/[|•·▪●◦∙⁃‣]|\s\/\s/g, ','))) {
      const part = raw.replace(/[\s.]+$/, ''), pair = part.trim().split(/\s+(?:and|&)\s+/), names = part.trim().split(' ');
      if (pair.length > 1 && !known(part) && pair.every(known)) pair.forEach(add);
      // "Python Java SQL Git" without a sign between them.
      else if (names.length > 2 && !known(part) && names.filter(known).length >= 3) namedIn(part).forEach(add);
      else add(part);
    }
  }
  return [...out.values()].slice(0, 80);
}
// Words that are skills only when they are written as names: "REST", not "the rest".
const EVERYDAY = new Set(['rest', 'excel', 'express', 'spring', 'node', 'agents', 'transformers', 'deployment', 'oracle', 'spark', 'looker', 'rust', 'swift', 'ruby', 'scala', 'perl', 'bash', 'angular', 'ai', 'statistics', 'algorithms', 'probability', 'apis']);
// The skills a text names anywhere, spelled as it spells them.
export function namedIn(text) {
  const source = String(text || '').replace(/\s+/g, ' '), out = new Map();
  for (const skill of skillsNamed(source, MORE_SKILLS)) for (const name of namesOf(skill)) {
    const found = source.match(new RegExp(`(?<![A-Za-z0-9+#])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9+#])`, EVERYDAY.has(name) ? '' : 'i')) || (EVERYDAY.has(name) ? source.match(new RegExp(`(?<![A-Za-z0-9+#])(?:${name.toUpperCase()}|${name[0].toUpperCase()}${name.slice(1)})(?![A-Za-z0-9+#])`)) : null);
    if (found && !(EVERYDAY.has(name) && found[0] === name)) { out.set(found[0], found.index); break; }
  }
  return [...out].sort((a, b) => a[1] - b[1]).map(([name]) => name);
}

// ---------- Points ----------
const DATED = /\b(?:19|20)\d\d\b/;
// Each bullet with the lines it runs on over. Without bullet marks: nothing, the caller decides.
export function bulletsOf(lines) {
  const wide = [...lines].map(line => line.length).sort((a, b) => a - b)[Math.floor(lines.length * 0.9)] || 0, out = []; let before = '';
  for (const line of lines) {
    if (BULLET.test(line)) out.push(line.replace(BULLET, ''));
    else if (out.length && before && (/^[a-z(&]/.test(line) || (before.length >= wide * 0.8 && !/[.!?:]$/.test(before) && !DATED.test(line)))) out[out.length - 1] += ` ${line}`;
    else { before = ''; continue; }
    before = line;
  }
  return out.map(item => item.trim()).filter(Boolean);
}
const flat = value => String(value || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const holds = (line, phrase) => Boolean(phrase) && ` ${flat(line)} `.includes(` ${flat(phrase)} `);
// The bullet points of each job, in the resume's own words. `jobs` are { role, organization } in any order.
export function jobPoints(source, jobs) {
  const lines = sectionsOf(source).sections.filter(section => section.id === 'experience' || section.id === 'activities').flatMap(section => section.lines);
  const heads = jobs.map(job => {
    const both = lines.findIndex((line, index) => !BULLET.test(line) && holds(line, job.organization) && (!job.role || [line, lines[index - 1], lines[index + 1]].some(near => holds(near, job.role))));
    return both >= 0 ? both : lines.findIndex(line => !BULLET.test(line) && (job.organization ? holds(line, job.organization) : holds(line, job.role)));
  });
  return jobs.map((job, index) => {
    const from = heads[index]; if (from < 0 || heads.indexOf(from) !== index) return [];
    const next = Math.min(...heads.filter(at => at > from), lines.length);
    return bulletsOf(lines.slice(from + 1, next)).map(point => point.slice(0, 400)).slice(0, 12);
  });
}
