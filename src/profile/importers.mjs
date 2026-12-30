import { AppError } from '../errors.mjs';
import { sections as readSections, plainLine, plainText, labelled, splitList } from './markdown.mjs';
import { inlineScripts, laterScripts, scriptsOf, scriptsToMarkdown } from './site-text.mjs';

// Imports turn a source into facts for the merge review and sections for the knowledge base. Code reads every source
// that has structure (a master profile in Markdown, LaTeX, a LinkedIn export, GitHub, a web page); only a resume without
// headings is read by the model, through the resume reader in profile-extract.mjs.

export const CATEGORY_LABELS = { identity: 'Contact and links', academics: 'Education', skills: 'Skills', experience: 'Experience', projects: 'Projects', achievements: 'Achievements and training', summary: 'Summary', preferences: 'Preferences', rules: 'Writing rules', notes: 'Notes and logs', private: 'Personal details', evidence: 'Other details' };
// What goes into the knowledge base unless you untick it. Personal details never do.
export const KNOWLEDGE_DEFAULT = new Set(['academics', 'skills', 'experience', 'projects', 'achievements', 'summary', 'evidence']);

// ---------- Sorting sections by their heading ----------
// The order matters: personal details and logs first, so that "Application log" is a log and not experience.
const PRIVATE = /\b(?:personal (?:details|information|info|data)|date of birth|birthday|(?:home|postal|residential|permanent|current) address|salary|stipend|compensation|ctc|expected pay|marital|gender|passwords?|bank details|aadhaar|pan card|passport|family details)\b/i;
const STRONG_NOTES = /\b(?:logs?|audit|open questions|questions for|source register|changelog|portals?|naukri|research coverage|next priorities|variants created|completeness|follow-?up|to-?do)\b/i;
const ORDER = [
  ['rules', /\b(?:rules?|guidelines?|polic(?:y|ies)|never claim|do not claim|instructions?)\b/i],
  ['identity', /\b(?:identity|contact|links|online profiles?|social(?: media)?)\b/i],
  ['academics', /\b(?:education|academics|academic (?:record|details|history|background)|qualifications?|schooling|cgpa|gpa)\b/i],
  // "Institute of Technology" names a college, not a skills section.
  ['skills', /\b(?:skills?|(?<!(?:institute|university|college|school) of )technolog(?:y|ies)|tech stack|competenc(?:y|ies)|expertise)\b/i],
  ['preferences', /\b(?:preferences?|targets?|goals?|looking for|job[- ]search|availability|career objective)\b/i],
  ['experience', /\b(?:experience|employment|internships?|work history|jobs?|positions?|leadership|volunteer(?:ing)?|club roles?|roles?)\b/i],
  ['projects', /\b(?:projects?|open[- ]source|librar(?:y|ies)|packages?|products?|repositories)\b/i],
  ['achievements', /\b(?:achievements?|awards?|honou?rs|prizes?|certifications?|certificates?|credentials?|courses?|training|publications?|accomplishments|coding profile|leetcode|competitive programming|hackathons?)\b/i],
  ['summary', /\b(?:summary|about(?: me)?|objective|overview|headline|introduction)\b/i],
  ['notes', /\b(?:confirmations?|findings|decisions?|snapshot|assessment|editorial|status|updates?|refresh|answers?|questions?|history|research|setup|sync|ordering|workspace|positioning)\b/i],
];
const headingCategory = heading => PRIVATE.test(heading) ? 'private' : STRONG_NOTES.test(heading) ? 'notes' : ORDER.find(([, pattern]) => pattern.test(heading))?.[0] || '';

// ---------- Small readers ----------
const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DATE_RANGE = new RegExp(`\\b(${MONTH}\\.?\\s+\\d{4}|\\d{4})\\s*(?:–|—|-|--|to)\\s*(${MONTH}\\.?\\s+\\d{4}|\\d{4}|present|ongoing|current|now|today)\\b`, 'i');
const URL_PATTERN = /https?:\/\/[^\s)>\]"'`]+/g;
const urls = value => (String(value).match(URL_PATTERN) || []).map(url => url.replace(/[.,;:]+$/, ''));
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// "Name — explicitly confirmed by the user" keeps "Name"; "Data Structures — Credit Course" is all a title.
export function factValue(value) {
  let out = String(value || '').replace(/\s+/g, ' ').trim();
  const dash = out.search(/\s—\s+(?=[a-z(]|user\b|base resume|exact|explicitly|directly|confirmed|updated|preferred|supplied)/);
  if (dash >= 0) out = out.slice(0, dash);
  return out.replace(/\s*\((?:user|explicitly|directly|confirmed|updated|previously|base resume)[^)]*\)\s*/gi, ' ').replace(/[.;,\s]+$/, '').replace(/^[“"']|[”"']$/g, '').trim();
}
const firstSentence = (value, max = 300) => { const clean = String(value || '').replace(/\s+/g, ' ').trim(), end = clean.search(/(?<=[a-z0-9)%”"])[.!?](?=\s+[A-Z]|$)/); const sentence = end > 0 ? clean.slice(0, end + 1) : clean; return sentence.length <= max ? sentence : sentence.slice(0, max).replace(/\s+\S*$/, '') + '…'; };
const lines = section => section.text.split('\n');
const isBullet = line => /^\s*(?:[-*+•]|\d+[.)])\s+/.test(line);
const bulletText = line => plainLine(line).replace(/^\s*(?:[-*+•]|\d+[.)])\s+/, '').trim();
// Lines about how a fact was checked, or what is still open, describe the record, not you.
export const META = /\b(?:do not|don't|never|clarify|to establish|unverified|not (?:yet )?(?:verified|established|confirmed|supplied|reviewed)|source claims?|numerical claims|remaining|todo|ask before|supersed\w*|(?:user|person|candidate) (?:states|supplied|confirmed|said|asked|selected|explicitly)|confirmed by|reviewed (?:on|in)|evidence (?:level|status|scope)|backups?|was (?:uploaded|rebuilt|replaced)|resumes? (?:updated|rebuilt)|portal|naukri|placeholder)\b/i;

function tables(section) {
  const rows = lines(section).filter(line => /^\s*\|.*\|\s*$/.test(line)), out = [];
  if (rows.length < 3) return out;
  const cells = line => line.trim().replace(/^\||\|$/g, '').split('|').map(cell => plainLine(cell).trim());
  const header = cells(rows[0]).map(cell => cell.toLowerCase());
  for (const row of rows.slice(2)) { const values = cells(row); out.push(Object.fromEntries(header.map((name, index) => [name, values[index] || '']))); }
  return out;
}
const column = (row, pattern) => { const key = Object.keys(row).find(name => pattern.test(name)); return key ? row[key] : ''; };

// ---------- Facts by kind ----------
const NAME_TITLE = /\s*[—–-]\s*(?:master\s+)?(?:profile|resume|cv|curriculum vitae|portfolio)\b.*$/i;
function identityFacts(title, found, facts) {
  const name = factValue(title.replace(NAME_TITLE, ''));
  if (/^\p{L}[\p{L}.'’-]*(?:\s+\p{L}[\p{L}.'’-]*){1,4}$/u.test(name) && !/\b(?:profile|resume|template|your|full name)\b/i.test(name)) facts.name = name;
  const links = { github: [], linkedin: [], leetcode: [], portfolio: [], other: [] };
  for (const section of found) for (const raw of lines(section)) {
    const line = plainLine(raw), field = labelled(raw), label = field?.label.toLowerCase() || '';
    if (/^(?:full )?name$/.test(label)) facts.name = factValue(field.value);
    for (const email of line.match(EMAIL) || []) facts.emails.push({ email: email.replace(/\.$/, ''), personal: /personal|primary|default/i.test(label), institutional: /college|university|institut|official|work/i.test(label) || /\.(?:ac|edu)(?:\.[a-z]{2})?$/i.test(email) });
    if (/phone|mobile|whatsapp|contact number/i.test(label || line)) { const phone = (field?.value || line).match(/\+?\d[\d\s-]{8,16}\d/)?.[0]; if (phone && !facts.phone) facts.phone = phone.replace(/\s+/g, ' ').trim(); }
    if (/^(?:student|employee|registration|register|roll|enrol?ment|university|college)?\s*(?:ids?|numbers?|no\.?)$/i.test(label) && /id|number|no/.test(label)) for (const id of splitList(factValue(field.value))) if (/^[A-Z0-9][A-Z0-9/-]{3,24}$/i.test(id) && /\d/.test(id)) facts.identity.push(id);
    for (const url of urls(line)) {
      let host; try { host = new URL(url).hostname.replace(/^www\./, ''); } catch { continue; }
      if (host === 'github.com' && /^https?:\/\/(?:www\.)?github\.com\/[\w-]+\/?$/i.test(url)) links.github.push({ url, direct: true });
      else if (/github/i.test(label) && !/github\.com/i.test(host)) links.github.push({ url, direct: false });
      else if (host.endsWith('linkedin.com') && /\/in\//.test(url)) links.linkedin.push({ url, direct: true });
      else if (/linkedin/i.test(label)) links.linkedin.push({ url, direct: false });
      else if (host === 'leetcode.com') links.leetcode.push({ url, direct: true });
      else if (/leetcode/i.test(label)) links.leetcode.push({ url, direct: false });
      else if (/portfolio|website|personal site|home ?page/i.test(label)) links.portfolio.push({ url, direct: true });
      else if (field && /hackerrank|kaggle|hugging ?face|medium|codeforces|codechef|knowledge base|blog/i.test(label)) links.other.push({ url, direct: true });
    }
  }
  // A link straight to the service beats a short link that only points to it.
  for (const key of ['github', 'linkedin', 'leetcode', 'portfolio']) { const pick = links[key].find(item => item.direct) || links[key][0]; if (pick) facts.links[key] = pick.url; }
  facts.links.other = [...new Set(links.other.map(item => item.url))].slice(0, 6);
}

const CLASS12 = /\b(?:class\s*(?:xii|12)(?:th)?|12th|xii(?:th)?\b|intermediate|hsc|higher secondary|senior secondary|plus two)\b/i;
const CLASS10 = /\b(?:class\s*(?:x(?!i)|10)(?:th)?\b|10th|\bssc\b|secondary school certificate|matriculation|matric)\b|\bhigh school\b(?![^.]*intermediate)/i;
function academicFacts(found, facts) {
  const a = facts.academics;
  for (const section of found) for (const raw of lines(section)) {
    const line = plainLine(raw), field = labelled(raw), label = field?.label.toLowerCase() || '', value = factValue(field?.value || '');
    if (/^(?:degree|programme|program|course|qualification)$/.test(label) && !a.degree) {
      a.degree = value;
      const branch = value.match(/\b(?:in|of)\s+((?:computer|information|electronics|electrical|mechanical|civil|chemical|data|artificial|ai\b|bio)[^,;]*)/i)?.[1];
      if (branch && !a.branch) a.branch = branch.replace(/\s+/g, ' ').trim();
    }
    if (/^(?:branch|specialization|specialisation|major|stream|department|discipline)$/.test(label)) a.branch = value;
    if (/^(?:institution|university|college|institute)$/.test(label) && !a.university) a.university = value;
    if (/start|joined|from|admitted/.test(label) && !a.startYear) a.startYear = value.match(/\b(?:19|20)\d\d\b/)?.[0] || '';
    if (/graduat|batch|passing|class of|expected|completion/.test(label) && !a.graduationYear) a.graduationYear = value.match(/\b(?:19|20)\d\d\b/)?.[0] || '';
    // The degree's period, written on one line: "August 2022 – May 2026".
    if (!a.graduationYear && /b\.?\s?tech|bachelor|degree|b\.?e\.?\b|m\.?\s?tech|mca|bca|b\.?sc/i.test(line)) { const range = line.match(DATE_RANGE); if (range && /\d{4}/.test(range[2])) { a.startYear ||= range[1].match(/\d{4}/)[0]; a.graduationYear = range[2].match(/\d{4}/)[0]; } }
    if (/\b(?:c\.?g\.?p\.?a|gpa|cpi|cumulative grade)\b/i.test(label || line) && !CLASS12.test(line) && !CLASS10.test(line) && !a.cgpa) {
      const source = field && /\b(?:c\.?g\.?p\.?a|gpa|cpi|cumulative)\b/i.test(label) ? value : factValue(line);
      // The number after the word (CGPA 8.1/10), else one before it (8.1 CGPA); never part of a year.
      const GRADE = /(?<![\d.])(\d{1,2}(?:\.\d{1,2})?)(?![\d])\s*(?:\/\s*(10|4)(?:\.0+)?|out of (10|4)|on a (10|4)[- ]point)?/i;
      const at = source.search(/c\.?g\.?p\.?a|\bgpa|\bcpi|cumulative/i);
      const after = at >= 0 ? source.slice(at).replace(/\((?:out of|on a)[^)]*\)/gi, ' ') : '';
      const grade = (after ? after.match(GRADE) : null) || source.match(GRADE);
      if (grade && Number(grade[1]) <= 10) { a.cgpa = String(Number(grade[1])); a.cgpaScale = grade[2] || grade[3] || grade[4] || (Number(grade[1]) <= 4 ? '' : '10'); if (!a.cgpaScale) a.cgpaScale = '10'; }
    }
    const percent = line.match(/\b(\d{2,3}(?:\.\d{1,2})?)\s*%/)?.[1];
    if (percent && Number(percent) <= 100) {
      if (CLASS12.test(label || line) && !a.class12) a.class12 = String(Number(percent));
      else if (CLASS10.test(label || line) && !a.class10) a.class10 = String(Number(percent));
    }
    if (/backlogs?/i.test(label || line) && a.backlogs === '') { const count = (field?.value || line).match(/\b(\d{1,2})\b(?=\s*(?:active\s+)?backlogs?|\s*$)/)?.[1] ?? (/\b(?:no|none|nil|zero)\b/i.test(field?.value || line) ? '0' : ''); a.backlogs = count; }
  }
}

function skillFacts(found, facts) {
  for (const section of found) for (const raw of lines(section)) {
    const field = labelled(raw);
    if (!field && !isBullet(raw)) continue;
    const group = field ? field.label : '', value = field ? field.value : bulletText(raw);
    for (const item of splitList(value)) {
      const name = item.replace(/^(?:and|or)\s+/i, '').trim();
      if (name.length >= 1 && name.length <= 40 && name.split(/\s+/).length <= 5 && !/[.!?]\s/.test(name) && !META.test(name)) facts.skills.push({ name, group });
    }
  }
}

// "Rust: the person states they do not know it." and "Do not list Kotlin/Swift as hands-on skills" are skills to never claim.
function neverClaimFacts(found, all, facts) {
  for (const section of found) for (const raw of lines(section)) {
    const line = bulletText(raw);
    const named = line.match(/^([A-Za-z][\w+#./ -]{0,30}?):\s.*\b(?:do(?:es)? not know|don't know|never claim|not (?:a )?confirmed (?:skill|proficiency)|do not list it)/i);
    if (named) facts.neverClaim.push(named[1].trim());
    if (/^never claim$/i.test(section.heading) && isBullet(raw)) facts.neverClaim.push(...splitList(line).filter(item => item.length <= 40));
  }
  for (const section of all) for (const raw of lines(section)) {
    const match = plainLine(raw).match(/\b[Dd]o not (?:list|claim|add|include) ([A-Z][\w+#.-]*(?:\s*\/\s*[A-Z][\w+#.-]*)*) as (?:a |an |hands-on |personal )?(?:skills?|proficienc(?:y|ies))/);
    if (match) facts.neverClaim.push(...match[1].split('/').map(item => item.trim()));
  }
}

const ROLE_LABEL = /^(?:preferred )?(?:role|title|position|designation|job title)$/i;
const DATES_LABEL = /^(?:preferred )?(?:dates?|period|duration|tenure|when)$/i;
const STACK_LABEL = /^(?:(?:tech(?:nology)? )?stack|named technologies|technologies(?: used)?|tools(?: used)?|built with|languages and tools)$/i;
const LINK_LABEL = /^(?:repository|repo|github|link|code|source(?: code)?|url|website|demo|live demo|hosted application|package)$/i;
// The first line that says what a project or job is, skipping labels and notes about the record.
function summaryOf(section) {
  let quote = '', described = '';
  for (const raw of lines(section)) {
    const field = labelled(raw);
    if (field && /resume-ready wording|^summary$|^description$|^about$|^what (?:it does|i did)$/i.test(field.label)) { quote = field.value.match(/[“"]([^”"]{20,400})[”"]/)?.[1] || factValue(field.value); if (quote) break; }
    // A bold lead ("**Overview.** A parser that …") is a label, not the summary.
    const line = bulletText(raw.replace(/^(\s*(?:[-*+]\s+)?)\*\*[^*]{2,80}?[.:]\*\*\s*/, '$1'));
    if (!described && !field && line.split(/\s+/).length >= 6 && !META.test(line) && !/^\|/.test(line)) described = line;
  }
  return firstSentence(quote || described);
}
function projectName(heading) {
  const parts = heading.split(/\s+[—–]\s+|:\s+/).map(part => part.trim()).filter(Boolean);
  const strip = value => value.replace(/\s*\([^)]*\)\s*$/, '').replace(/\s+(?:library|package|project|tool|app|application)$/i, '').trim();
  const name = strip(parts[0] || heading);
  const aliases = [...new Set([...parts.slice(1).filter(part => part.split(/\s+/).length <= 3 && /[A-Z]/.test(part) && !/\b(?:co-?authored|implementation|evidence|open-source|library|toolkit|extension|engine|package)\b/i.test(part)).map(strip), ...(heading.match(/\(([\w.-]{4,40})\)/g) || []).map(item => item.slice(1, -1))])].filter(alias => alias && alias.toLowerCase() !== name.toLowerCase());
  return { name, aliases };
}
function projectFacts(entries, facts) {
  for (const section of entries) {
    const { name, aliases } = projectName(section.heading), project = { name, aliases, role: '', summary: summaryOf(section), link: '', stack: [] }, links = [];
    if (name.length < 2 || name.length > 80) continue;
    // "Faster parsing in ResumeLens" is more about a project already listed, not a new one.
    if (facts.projects.some(other => [other.name, ...other.aliases].some(known => known.length >= 4 && new RegExp(`(^|[^\\w])${known.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^\\w]|$)`, 'i').test(section.heading)))) continue;
    for (const raw of lines(section)) {
      const field = labelled(raw); if (!field) continue;
      const label = field.label.replace(/\s*\(.*\)$/, '').trim();
      if ((LINK_LABEL.test(label) || /repositor|github/i.test(label)) && urls(field.value)[0]) links.push(urls(field.value)[0]);
      if (STACK_LABEL.test(label)) project.stack.push(...splitList(factValue(field.value)).filter(item => item.length <= 40));
      if (/^(?:role|my role|ownership|development ownership|contribution)$/i.test(label) && !project.role) project.role = /co-?author/i.test(field.value) ? 'Co-author' : /individual|personal project|solo|end to end/i.test(field.value) ? 'Individual project' : factValue(field.value).slice(0, 60);
    }
    if (!project.role && /co-?authored/i.test(section.heading)) project.role = 'Co-author';
    const repository = url => /github\.com\/[\w-]+\/[\w.-]+\/?$/i.test(url);
    project.link = links.find(repository) || urls(section.text).find(repository) || links[0] || '';
    // Your listed skills that the project's own text names are its stack too.
    const own = plainText(section.text).toLowerCase();
    for (const skill of facts.skills) if (skill.name.length >= 2 && !/^(?:git|github|vs ?code|jupyter(?: notebooks?)?|kaggle)$/i.test(skill.name) && new RegExp(`(^|[^\\w])${skill.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^\\w]|$)`).test(own)) project.stack.push(skill.name);
    project.stack = [...new Map(project.stack.map(item => [item.toLowerCase(), item])).values()].slice(0, 20);
    facts.projects.push(project);
  }
}
// Several sections about one organisation become one entry.
function addJob(facts, job) {
  if (!job.organization && !job.role) return;
  const key = String(job.organization || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const current = key && facts.experience.find(item => item.organization.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() === key);
  if (!current) { facts.experience.push({ role: '', organization: '', dates: '', summary: '', tools: [], ...job }); return; }
  for (const field of ['role', 'dates', 'summary']) if (!current[field] && job[field]) current[field] = job[field];
  current.tools = [...new Set([...current.tools, ...(job.tools || [])])].slice(0, 20);
}
const GENERIC_ROLE = /^(?:internship|job|work|role|position|experience)$/i;
function experienceFacts(found, entriesOf, facts) {
  for (const section of found) {
    // A table of roles: one entry per row.
    const rows = tables(section).filter(row => column(row, /organi[sz]ation|company|employer|club/));
    for (const row of rows) addJob(facts, { organization: factValue(column(row, /organi[sz]ation|company|employer|club/)), role: factValue(column(row, /role|title|position/)), dates: factValue(column(row, /dates?|period|duration/)), summary: '' });
    if (!entriesOf(section) || rows.length) continue;
    const parts = section.heading.split(/\s+—\s+/), head = parts[0];
    let role = '', organization = '';
    const tail = parts[1] && !/user (?:supplied|confirmed)|\d{4}-\d{2}-\d{2}|evidence|base resume|supersed/i.test(parts[1]) ? parts[1] : '';
    const at = head.match(/^(.+?)\s+(?:at|@)\s+(.+)$/i);
    if (tail) { role = head; organization = tail; }
    else if (at) { role = GENERIC_ROLE.test(at[1]) ? '' : at[1]; organization = at[2]; }
    else organization = head.split(/:\s+/)[0].replace(/\s+(?:internship|job|work)$/i, '');
    const job = { role, organization: organization.replace(/\s*\(.*$/, '').trim(), dates: '', summary: summaryOf(section), tools: [] };
    for (const raw of lines(section)) {
      const field = labelled(raw);
      if (field && ROLE_LABEL.test(field.label) && !job.role) job.role = factValue(field.value);
      if (field && DATES_LABEL.test(field.label) && !job.dates) job.dates = factValue(field.value);
      if (field && STACK_LABEL.test(field.label)) job.tools.push(...splitList(factValue(field.value)).filter(item => item.length <= 40).map(item => item.replace(/\s*\((?:not|no)\b[^)]*\)$/i, '')));
    }
    const plain = plainText(section.text);
    if (!job.role) job.role = plain.match(/\b(?:is|as|works? as|working as) an? ([A-Z][\w&/+ -]{2,60}?) (?:at|with) [A-Z]/)?.[1] || '';
    if (!job.dates) job.dates = plain.match(DATE_RANGE)?.[0] || '';
    addJob(facts, job);
  }
}
function achievementFacts(found, entriesOf, facts) {
  for (const section of found) {
    const rows = tables(section).filter(row => column(row, /title|name|course|credential|certification|award/));
    for (const row of rows) { const title = factValue(column(row, /title|name|course|credential|certification|award/)); if (title) facts.achievements.push({ title, detail: [column(row, /issuer|provider|organi[sz]er|source/), column(row, /date|period|completed|year|when/)].map(factValue).filter(Boolean).join(', ').slice(0, 300) }); }
    if (rows.length) continue;
    if (entriesOf(section)) {
      const preferred = lines(section).map(labelled).find(field => field && /title/i.test(field.label));
      facts.achievements.push({ title: firstSentence(preferred ? factValue(preferred.value) : section.heading, 160).replace(/[.]$/, ''), detail: summaryOf(section) });
      continue;
    }
    for (const raw of lines(section)) {
      if (!isBullet(raw) || /^\s{2,}/.test(raw)) continue;
      const field = labelled(raw), line = field && /title/i.test(field.label) ? field.value : bulletText(raw);
      const title = firstSentence(factValue(line), 160);
      if (title && title.split(/\s+/).length >= 2 && !META.test(title.slice(0, 60))) facts.achievements.push({ title, detail: '' });
    }
  }
}
function preferenceFacts(found, facts) {
  const p = facts.preferences;
  for (const section of found) for (const raw of lines(section)) {
    const field = labelled(raw);
    // An unlabelled line of a preferences section that names internships or full-time jobs states the job types.
    if (!field) { const line = plainLine(raw); if (/\binternships?\b/i.test(line) && !/\bpaid|stipend\b/i.test(line)) p.jobTypes.push('Internship'); if (/\bfull[- ]time\b/i.test(line)) p.jobTypes.push('Full-time'); continue; }
    const label = field.label.toLowerCase(), value = firstSentence(factValue(field.value), 400).replace(/[.]$/, '');
    if (/job types?|employment types?|target opportunit|opportunit(?:y|ies) (?:wanted|sought)|looking for/.test(label)) {
      if (/intern/i.test(value)) p.jobTypes.push('Internship');
      if (/full[- ]?time|\bjobs?\b|permanent/i.test(value)) p.jobTypes.push('Full-time');
    } else if (/target roles?|role families|desired roles?|roles? (?:i|you) want|preferred roles?/.test(label)) p.targetRoles.push(...splitList(value).filter(item => item.length <= 60 && !/^(?:any|all)\b/i.test(item)));
    else if (/domains?|industries|sectors?/.test(label)) p.domains.push(...splitList(value).filter(item => item.length <= 60));
    else if (/compan(?:y|ies) to (?:skip|avoid)|skip|avoid|exclude/.test(label)) p.skipCompanies.push(...splitList(value).filter(item => item.length <= 80));
  }
}

// ---------- A Markdown profile ----------
const PROJECT_CONTAINER = /\b(?:projects|libraries|packages|products|repositories|open[- ]source (?:work|contributions|projects))\b/i;
const EXPERIENCE_CONTAINER = /\b(?:experience|employment|internships|work history|leadership|positions|club roles)\b/i;
const ACHIEVEMENT_CONTAINER = /\b(?:awards|honou?rs|achievements|prizes)\b/i;
const NOT_AN_ENTRY = /\b(?:exercises?|learning (?:work|modules?|notes|exercises)|notebooks|tutorials?|courses?|additional|other|evidence|links|architecture|history|dates|scope|version|observations|approach|documentation|wording|selection|implementation)\b/i;

export const emptyFacts = () => ({ name: '', emails: [], email: '', identity: [], phone: '', links: { github: '', linkedin: '', portfolio: '', leetcode: '', other: [] }, academics: { degree: '', branch: '', university: '', startYear: '', graduationYear: '', cgpa: '', cgpaScale: '10', class10: '', class12: '', backlogs: '' }, skills: [], projects: [], experience: [], achievements: [], preferences: { targetRoles: [], jobTypes: [], domains: [], skipCompanies: [] }, neverClaim: [] });

export function readMarkdownProfile(markdown, { projectChecked } = {}) {
  const { title, sections } = readSections(markdown);
  // Pass 1: each section's kind, from its own heading or else its parent's.
  for (const section of sections) section.category = headingCategory(section.heading) || (section.parent >= 0 ? sections[section.parent].category : '') || 'evidence';
  const container = (section, pattern) => section.parent >= 0 && pattern.test(sections[section.parent].heading) && !PRIVATE.test(sections[section.parent].heading) && !STRONG_NOTES.test(sections[section.parent].heading);
  const facts = emptyFacts();
  // Projects are the entries under a "Projects" or "Libraries" heading.
  const projectEntries = sections.filter(section => section.category === 'projects' && container(section, PROJECT_CONTAINER) && !NOT_AN_ENTRY.test(section.heading));
  // Skills first: a project's stack includes the listed skills its text names.
  skillFacts(sections.filter(section => section.category === 'skills'), facts);
  projectFacts(projectEntries, facts);
  // Pass 2: a section about one of your projects ("ResumeLens — how it works") belongs to that project.
  const names = facts.projects.flatMap(project => [project.name, ...project.aliases].filter(name => name.length >= 4).map(name => [name, project.name]));
  for (const section of sections) {
    const own = names.find(([name]) => new RegExp(`(^|[^\\w])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^\\w]|$)`, 'i').test(section.heading))?.[1];
    section.project = own || (section.parent >= 0 ? sections[section.parent].project : '') || '';
    if (section.project && !['private', 'notes', 'rules'].includes(section.category)) section.category = 'projects';
  }
  for (const project of facts.projects) if (!project.link || !/github\.com/i.test(project.link)) {
    const repository = sections.filter(section => section.project === project.name).flatMap(section => urls(section.text)).find(url => /github\.com\/[\w-]+\/[\w.-]+\/?$/i.test(url));
    if (repository) project.link = repository;
  }
  const of = category => sections.filter(section => section.category === category);
  identityFacts(title, [...of('identity'), ...sections.filter(section => section.heading === 'Introduction')], facts);
  academicFacts(of('academics'), facts);
  neverClaimFacts(of('rules'), sections.filter(section => section.category !== 'private'), facts);
  const hasEntries = section => sections.some(other => other.parent === section.index && other.category === section.category);
  experienceFacts(of('experience'), section => !STRONG_NOTES.test(section.heading) && (container(section, EXPERIENCE_CONTAINER) || (section.level === 2 && !hasEntries(section)) || /\b(?:internship|job|role) at\b|\binternship\b/i.test(section.heading)) && !/\b(?:additional|other)\b.*\broles\b/i.test(section.heading), facts);
  achievementFacts(of('achievements'), section => section.level >= 3 && container(section, /./) && (ACHIEVEMENT_CONTAINER.test(sections[section.parent].heading) || /prize|award|winner|program/i.test(section.heading)), facts);
  preferenceFacts(of('preferences'), facts);
  const personal = facts.emails.find(item => item.personal) || facts.emails.find(item => !item.institutional);
  facts.email = personal?.email || '';
  if (projectChecked !== undefined) for (const project of facts.projects) project.checked = projectChecked(project);
  return { title, sections, facts: tidy(facts) };
}

function tidy(facts) {
  const unique = (items, key = item => item.toLowerCase()) => { const seen = new Set(); return items.filter(item => { const id = key(item); if (!id || seen.has(id)) return false; seen.add(id); return true; }); };
  facts.identity = unique(facts.identity);
  facts.skills = unique(facts.skills, item => item.name.toLowerCase());
  facts.neverClaim = unique(facts.neverClaim);
  for (const item of facts.achievements) item.title = item.title.replace(/[.;,]+$/, '');
  const titleKey = item => item.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  facts.achievements = unique(facts.achievements, titleKey).filter((item, index, all) => !all.some((other, at) => at !== index && titleKey(item).startsWith(titleKey(other) + ' ') && titleKey(other).split(' ').length >= 3)).slice(0, 40);
  facts.projects = unique(facts.projects, item => item.name.toLowerCase());
  for (const key of Object.keys(facts.preferences)) facts.preferences[key] = unique(facts.preferences[key]);
  return facts;
}

// The sections for the review and the knowledge base: what each is, and whether it is used by default.
export function reviewSections(sections, { source }) {
  return sections.map((section, index) => {
    const body = plainText(section.text);
    return { id: `s${index}`, path: section.path.join(' › '), heading: section.heading, category: section.category, project: section.project || '', chars: body.length, text: body, use: KNOWLEDGE_DEFAULT.has(section.category), locked: section.category === 'private', source };
  }).filter(section => section.chars >= 40);
}

// ---------- Other formats, read into the same Markdown shape ----------
export function latexToMarkdown(tex) {
  let body = String(tex || '').replace(/(?<!\\)%.*$/gm, '');
  const begin = body.indexOf('\\begin{document}'); if (begin >= 0) body = body.slice(begin + 16);
  const end = body.indexOf('\\end{document}'); if (end >= 0) body = body.slice(0, end);
  body = body.replace(/\\(?:sub)?section\*?\{([^{}]*)\}/g, (match, title) => `\n${match.includes('subsection') ? '###' : '##'} ${title}\n`)
    .replace(/\\href\{([^{}]*)\}\{([^{}]*)\}/g, '$2 ($1)').replace(/\\url\{([^{}]*)\}/g, '$1')
    .replace(/\\item\b\s*/g, '\n- ').replace(/\\\\(?:\[[^\]]*\])?/g, '\n').replace(/\}\s*\{/g, ' | ');
  for (let pass = 0; pass < 4; pass++) body = body.replace(/\\[a-zA-Z@]+\*?(?:\[[^\]]*\])?\{([^{}]*)\}/g, '$1');
  body = body.replace(/\\(?:begin|end)\{[^}]*\}/g, '\n').replace(/\\[a-zA-Z@]+\*?(?:\[[^\]]*\])?/g, ' ').replace(/[{}]/g, '')
    .replace(/\\([%&$#_])/g, '$1').replace(/~/g, ' ').replace(/--/g, '–').replace(/\s*&\s*/g, ' | ');
  return body.split('\n').map(line => line.replace(/[ \t]+/g, ' ').trim()).filter((line, index, all) => line || all[index - 1]).join('\n');
}

const RESUME_HEADING = /^(?:professional |technical |work |key |core |relevant |academic )?(?:summary|objective|profile|about me|education|experience|employment|internships?|projects?|skills|technical skills|certifications?|achievements|awards|honou?rs|publications|leadership|activities|extracurricular(?: activities)?|training|courses|open[- ]source(?: libraries)?(?: and tools)?|languages|interests|positions of responsibility|coding profiles?)$/i;
// A resume's text, with its section headings ("EXPERIENCE", "Projects") marked as Markdown headings.
export function resumeToMarkdown(text, name = '') {
  const out = [];
  let list = false;
  for (const line of String(text || '').replace(/\r/g, '').split('\n')) {
    const trimmed = line.trim();
    // In a resume with two columns, the text of the side column ends where your name begins.
    if (name && trimmed.toLowerCase() === name.toLowerCase()) { list = false; out.push(`# ${trimmed}`); continue; }
    if (/^-- \d+ of \d+ --$/.test(trimmed)) continue;
    if (trimmed === 'Document links') { list = false; out.push('## Links'); continue; }
    if (RESUME_HEADING.test(trimmed.replace(/[:\s]+$/, ''))) { const heading = trimmed.replace(/[:\s]+$/, ''); list = /certif|achievement|award|honou?r/i.test(heading); out.push(`## ${heading}`); continue; }
    // PDF text often loses its bullets. Each line of a list of achievements is one, unless it carries on the line before.
    if (list && trimmed && !isBullet(line)) { if (/^[a-z(]/.test(trimmed) && isBullet(out.at(-1) || '')) out.push(`${out.pop()} ${trimmed}`); else out.push(`- ${trimmed.replace(/^[•●▪◦–-]\s*/, '')}`); continue; }
    out.push(line);
  }
  return out.join('\n');
}

const LINKEDIN_HEADINGS = ['Contact', 'Top Skills', 'Languages', 'Certifications', 'Honors-Awards', 'Publications', 'Patents', 'Summary', 'Experience', 'Education', 'Volunteer Experience', 'Projects'];
export const looksLikeLinkedIn = text => /linkedin\.com\/in\//i.test(text) && /\bTop Skills\b/.test(text) && /\bExperience\b/.test(text);
// LinkedIn's "Save to PDF": a column of contact, skills and certificates, then the summary, experience and education.
// LinkedIn's PDF puts the side column (contact, top skills, languages, certifications) first, then your name, headline
// and location, then the main column. Reading back from the first main heading finds the name past the location and
// the headline: a line of two to five capitalised words that names no job.
const PERSON_NAME = /^[A-Z][\p{L}'.-]+(?:\s+[A-Z][\p{L}'.-]*){1,4}$/u;
const JOB_WORDS = /\b(?:engineer|student|developer|intern|scientist|analyst|manager|consultant|founder|lead|researcher|designer|specialist|architect|officer|director|learning|data|ai|ml|university|institute|college|technology|india)\b/i;
const MAIN_HEADINGS = new Set(['Summary', 'Experience', 'Education']);
export function linkedinToMarkdown(text) {
  const source = String(text || '').replace(/\r/g, '').replace(/^\s*Page \d+ of \d+\s*$/gm, '').split('\n').map(line => line.trim());
  const out = [], heading = line => LINKEDIN_HEADINGS.find(name => name.toLowerCase() === line.toLowerCase());
  let current = '', name = '', headline = [], side = [];
  const takeName = () => {
    const recent = side.slice(-5);
    for (let k = recent.length - 1; k >= 0; k--) {
      const line = out[recent[k]].replace(/^- /, '');
      if (PERSON_NAME.test(line) && !JOB_WORDS.test(line) && !/\d|,/.test(line)) {
        name = line; headline = recent.slice(k + 1).map(index => out[index].replace(/^- /, ''));
        for (const index of recent.slice(k).reverse()) out.splice(index, 1);
        return;
      }
    }
  };
  const DATE_LINE = new RegExp(`^${MONTH}\\s+\\d{4}\\s*-\\s*(?:present|${MONTH}\\s+\\d{4})`, 'i');
  for (let index = 0; index < source.length; index++) {
    const line = source[index];
    if (!line) continue;
    const found = heading(line);
    if (found && MAIN_HEADINGS.has(found) && !name) takeName();
    if (found) { current = found; side = []; out.push('', `## ${found === 'Honors-Awards' ? 'Honors and awards' : found}`, ''); continue; }
    // Lines of the side column are remembered by position, so the name block after them can be found and moved.
    const sideLine = text => { if (!name && !MAIN_HEADINGS.has(current)) side.push(out.length); out.push(text); };
    if (['Top Skills', 'Certifications', 'Honors-Awards', 'Languages', 'Publications'].includes(current)) { sideLine(`- ${line}`); continue; }
    if (current === 'Contact') {
      const before = out.length;
      for (const url of [...line.matchAll(/(?:https?:\/\/)?(?:www\.)?linkedin\.com\/in\/[\w-]+/gi)].map(match => match[0])) out.push(`- LinkedIn: ${url.startsWith('http') ? url : 'https://' + url}`);
      for (const email of line.match(EMAIL) || []) out.push(`- Email: ${email}`);
      // With no side sections after Contact, the name and headline follow its lines.
      if (out.length === before && !/\(linkedin\)|^\+?[\d\s()-]{8,}$|^\(?(?:mobile|home|work)\)?$/i.test(line)) sideLine(`- ${line}`);
      continue;
    }
    if (!name && !MAIN_HEADINGS.has(current)) side.push(out.length);
    if (current === 'Experience' && DATE_LINE.test(line)) {
      // The lines before a date are the role and, before it, the company (LinkedIn omits the company for a second role there).
      const role = out.pop() || '', company = out.at(-1)?.startsWith('###') ? '' : (out.pop() || '');
      out.push(`### ${role.replace(/^- /, '')}${company ? ` — ${company.replace(/^- /, '')}` : ''}`, `- Dates: ${line.replace(/\s*\(.*\)\s*$/, '')}`);
      continue;
    }
    if (current === 'Education') {
      const period = line.match(/\((?:[A-Za-z]+\s+)?(\d{4})\s*-\s*(?:[A-Za-z]+\s+)?(\d{4})\)/);
      if (period) { out.push(`- Degree: ${line.replace(/\s*·?\s*\(.*\)\s*$/, '').replace(/\s+-\s+[A-Z.]+,/, ' in')}`, `- Start: ${period[1]}`, `- Graduation: ${period[2]}`); continue; }
      out.push(out.at(-1)?.startsWith('## ') ? `- University: ${line}` : line);
      continue;
    }
    out.push(line);
  }
  // The headline line ("Student at …") stays as the summary's first line; the location after it is dropped.
  const intro = headline.filter(line => !/,/.test(line) || /\b(?:at|\|)\b/.test(line));
  return `${name ? `# ${name}\n\n` : ''}${intro.length ? `${intro.join(' ')}\n` : ''}${out.join('\n')}`;
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', hellip: '…', middot: '·', copy: '©' };
const decode = value => value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code) => code[0] === '#' ? String.fromCodePoint(code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1))) : ENTITIES[code.toLowerCase()] ?? match);
// A web page's text as Markdown: headings, list items and links kept; scripts, styles and markup dropped.
export function htmlToMarkdown(html) {
  let body = String(html || '').replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|noscript|svg|template|iframe|head)\b[\s\S]*?<\/\1>/gi, '');
  body = body.replace(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (match, href, inner) => { const label = inner.replace(/<[^>]+>/g, '').trim(); return /^https?:/i.test(href) && label && label !== href ? `${label} (${href})` : /^https?:/i.test(href) ? href : label; })
    .replace(/<h1\b[^>]*>/gi, '\n# ').replace(/<h2\b[^>]*>/gi, '\n## ').replace(/<h[3-6]\b[^>]*>/gi, '\n### ').replace(/<\/h[1-6]>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n- ').replace(/<(?:br|hr)\b[^>]*>/gi, '\n').replace(/<\/(?:p|div|section|article|li|ul|ol|tr|header|footer|main|nav|table)>/gi, '\n').replace(/<t[dh]\b[^>]*>/gi, ' | ').replace(/<[^>]+>/g, ' ');
  return decode(body).split('\n').map(line => line.replace(/[ \t]+/g, ' ').trim()).filter((line, index, all) => line || all[index - 1]).join('\n').trim();
}

// ---------- GitHub and a portfolio page ----------
export const GITHUB_USER = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
// `again` is when GitHub allows reads again, so that InboxPilot can wait for it by itself.
const githubLimit = again => Object.assign(new AppError('GITHUB_LIMIT', `GitHub allows 60 reads an hour from one internet connection, and they are used up.${again ? ` Try again after ${new Date(again).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}.` : ' Try again in an hour.'}`, 429), again ? { again } : {});
async function githubJson(fetchImpl, path) {
  const response = await fetchImpl(`https://api.github.com${path}`, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'InboxPilot', 'X-GitHub-Api-Version': '2022-11-28' }, signal: AbortSignal.timeout(20000), redirect: 'error' });
  if (response.status === 404) return null;
  if (response.status === 403 || response.status === 429) throw githubLimit(Number(response.headers.get('x-ratelimit-reset')) * 1000 || 0);
  if (!response.ok) throw new AppError('GITHUB_ERROR', 'GitHub could not be read right now. Try again later.', 502);
  return response.json();
}
// A README is read as a plain file. That does not count against GitHub's 60 reads an hour, so one import takes two of them,
// however many projects you have. One that cannot be read is left out.
async function githubReadme(fetchImpl, name, repo) {
  for (const file of ['README.md', 'readme.md', 'Readme.md']) {
    const response = await fetchImpl(`https://raw.githubusercontent.com/${name}/${encodeURIComponent(repo)}/HEAD/${file}`, { headers: { 'User-Agent': 'InboxPilot' }, signal: AbortSignal.timeout(20000), redirect: 'error' }).catch(() => null);
    if (response?.ok) return (await response.text().catch(() => '')).slice(0, 200_000);
    if (response?.status !== 404) return '';
  }
  return '';
}
// Your public repositories, their descriptions, languages and topics, and the start of each README, as a profile in Markdown.
export async function readGitHub(username, { fetchImpl = globalThis.fetch, readmes = 15 } = {}) {
  const name = String(username || '').trim().replace(/^@/, '').replace(/^https?:\/\/(?:www\.)?github\.com\//i, '').replace(/\/.*$/, '');
  if (!GITHUB_USER.test(name)) throw new AppError('GITHUB_USER', 'Enter your GitHub username, such as octocat.');
  const user = await githubJson(fetchImpl, `/users/${name}`);
  if (!user) throw new AppError('GITHUB_USER', `GitHub has no user named ${name}.`);
  const repos = (await githubJson(fetchImpl, `/users/${name}/repos?per_page=100&type=owner&sort=pushed`)) || [];
  const own = repos.filter(repo => !repo.fork && !repo.archived).sort((a, b) => (b.stargazers_count || 0) - (a.stargazers_count || 0) || String(b.pushed_at).localeCompare(String(a.pushed_at)));
  const forks = repos.filter(repo => repo.fork && repo.description).slice(0, 5);
  const chosen = [...own.slice(0, 40), ...forks];
  const lines = [`# ${user.name || name}`, '', '## Links', `- GitHub: https://github.com/${name}`];
  if (user.blog) lines.push(`- Portfolio: ${/^https?:/i.test(user.blog) ? user.blog : 'https://' + user.blog}`);
  if (user.bio) lines.push('', '## Summary', user.bio);
  const texts = new Map(), waiting = chosen.filter(repo => !repo.fork).slice(0, readmes);
  await Promise.all(Array.from({ length: 5 }, async () => { for (let repo; (repo = waiting.shift());) texts.set(repo.name, await githubReadme(fetchImpl, name, repo.name)); }));
  // README headings become plain lines, so a README is one section of its project.
  const flat = readme => plainText(readme.replace(/^#{1,6}\s+(.*)$/gm, '$1:').replace(/<[^>]+>/g, ' ')).slice(0, 3000);
  // The repository with your own name is the text GitHub shows on your profile, not a project.
  const about = chosen.find(repo => repo.name.toLowerCase() === name.toLowerCase());
  if (texts.get(about?.name)) lines.push(...(user.bio ? [''] : ['', '## Summary']), flat(texts.get(about.name)));
  lines.push('', '## Projects');
  for (const repo of chosen) if (repo !== about) {
    lines.push('', `### ${repo.name}`, `- Link: ${repo.html_url}`);
    const stack = [repo.language, ...(repo.topics || [])].filter(Boolean);
    if (stack.length) lines.push(`- Stack: ${[...new Set(stack)].join(', ')}`);
    if (repo.description) lines.push(`- Summary: ${repo.description}`);
    if (repo.fork) lines.push('- Role: Fork of another repository');
    if (texts.get(repo.name)) lines.push('', flat(texts.get(repo.name)));
  }
  return { name, markdown: lines.join('\n'), repositories: chosen.length, own: own.length };
}

const PRIVATE_HOST = /^(?:localhost|.*\.local|.*\.internal|.*\.localhost|.*\.lan|.*\.home|\[.*\]|0\.0\.0\.0|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+|169\.254\.\d+\.\d+|::1)$/i;
export function portfolioUrl(value) {
  let url; try { url = new URL(String(value || '').trim()); } catch { throw new AppError('PORTFOLIO_URL', 'Enter your portfolio address, such as https://your-name.example.com.'); }
  if (url.protocol !== 'https:') throw new AppError('PORTFOLIO_URL', 'Enter an https:// address. InboxPilot reads only secure pages.');
  if (PRIVATE_HOST.test(url.hostname) || /^\d+\.\d+\.\d+\.\d+$/.test(url.hostname) || url.username || url.password || (url.port && url.port !== '443')) throw new AppError('PORTFOLIO_URL', 'Enter the public address of your portfolio site.');
  url.hash = '';
  return url;
}
const PAGE_LIMIT = 3 * 1024 ** 2, PAGE_FILES = 8;
async function readText(response, limit = PAGE_LIMIT) {
  const reader = response.body.getReader(), chunks = []; let size = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > limit) { await reader.cancel(); break; } chunks.push(value); }
  return Buffer.concat(chunks).toString('utf8');
}
const enough = markdown => plainText(markdown).replace(/\s+/g, ' ').length >= 200;
// The words of a page that a browser would have to build first: from its own script files, read as text and never run.
async function readScripts(html, base, fetchImpl) {
  const scripts = inlineScripts(html), queue = scriptsOf(html, base), seen = new Set(queue.map(url => url.href)), later = [];
  let files = 0, found = scriptsToMarkdown(scripts);
  while (files < PAGE_FILES && (queue.length || (!enough(found.markdown) && later.length))) {
    const url = queue.shift() || later.shift(); files++;
    const response = await fetchImpl(url.href, { headers: { 'User-Agent': 'InboxPilot' }, signal: AbortSignal.timeout(20000) }).catch(() => null);
    if (!response?.ok || !/javascript|json|text\/plain/i.test(response.headers.get('content-type') || '')) continue;
    const text = await readText(response).catch(() => ''); scripts.push(text);
    for (const next of laterScripts(text, url.href)) if (!seen.has(next.href)) { seen.add(next.href); later.push(next); }
    if (!queue.length) found = scriptsToMarkdown(scripts);
  }
  return found;
}
// Reads one page, once, with the files it is made of: no links are followed beyond the redirects the site itself sends
// within the same site.
export async function readPortfolio(url, { fetchImpl = globalThis.fetch } = {}) {
  const response = await fetchImpl(url.href, { headers: { Accept: 'text/html,application/xhtml+xml', 'User-Agent': 'InboxPilot' }, signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new AppError('PORTFOLIO_ERROR', `${url.host} could not be opened. Check the address, or try again later.`, 502);
  if (!/html/i.test(response.headers.get('content-type') || '')) throw new AppError('PORTFOLIO_ERROR', 'That address is not a web page.', 422);
  const html = await readText(response); let markdown = htmlToMarkdown(html), profiles = {};
  if (!enough(markdown)) ({ markdown, links: profiles } = await readScripts(html, response.url || url.href, fetchImpl));
  if (!enough(markdown)) throw new AppError('PORTFOLIO_EMPTY', 'InboxPilot could not find any text on this page. Your resume and GitHub can fill your profile instead.', 422);
  const title = html.match(/<title[^>]*>([^<]{1,120})<\/title>/i)?.[1]?.trim() || url.host;
  // Links to your other profiles, so the review can offer them.
  const found = [...html.matchAll(/href\s*=\s*["'](https:\/\/(?:www\.)?(?:github\.com\/[\w-]+|linkedin\.com\/in\/[\w-]+|leetcode\.com\/(?:u\/)?[\w-]+)\/?)["']/gi)].map(match => match[1]);
  const links = [...new Set([...found, ...Object.values(profiles)])].map(link => `- ${/github/i.test(link) ? 'GitHub' : /linkedin/i.test(link) ? 'LinkedIn' : 'LeetCode'}: ${link}`);
  return { title, markdown: `# ${decode(title)}\n\n## Links\n- Portfolio: ${url.href}\n${links.join('\n')}\n\n${markdown.replace(/^# .*$/m, '')}` };
}

// ---------- Facts from the model's reading of a resume ----------
// Sites that hold profiles, code, certificates or files; none of them is a portfolio page of its own.
const NOT_PORTFOLIO = /(?:^|\.)(?:github\.com|gitlab\.com|linkedin\.com|leetcode\.com|hackerrank\.com|codechef\.com|codeforces\.com|geeksforgeeks\.org|kaggle\.com|huggingface\.co|medium\.com|hashnode\.dev|dev\.to|twitter\.com|x\.com|instagram\.com|facebook\.com|youtube\.com|youtu\.be|google\.com|goo\.gl|bit\.ly|credly\.com|coursera\.org|udemy\.com|nptel\.ac\.in|pypi\.org|npmjs\.com|streamlit\.app|doi\.org|arxiv\.org|researchgate\.net|dropbox\.com|overleaf\.com|gmail\.com|outlook\.com|yahoo\.com|w3\.org)$/i;
// Your portfolio page: a link labelled as one, or a site whose address carries your name. A project's demo is neither.
export function portfolioFrom(text, name = '') {
  const parts = String(name).toLowerCase().split(/[^a-z]+/).filter(part => part.length >= 3), own = host => parts.some(part => host.toLowerCase().replace(/[^a-z]/g, '').includes(part));
  const read = value => { try { const url = new URL(/^https?:/i.test(value) ? value : `https://${value}`); return NOT_PORTFOLIO.test(url.hostname.replace(/^www\./, '')) || /\.(?:ac|edu)(?:\.[a-z]{2})?$/i.test(url.hostname) ? null : url; } catch { return null; } };
  const [body, links = ''] = String(text).split(/\n+Document links\n/);
  const secure = url => url.href.replace(/^http:/, 'https:');
  for (const line of links.split('\n')) { const at = line.search(/https?:\/\//), url = at >= 0 ? read(line.slice(at).trim()) : null; if (url && /\b(?:portfolio|web ?site|personal site|home ?page)\b/i.test(line.slice(0, at))) return secure(url); }
  for (const line of body.split('\n')) { const labelled = line.match(/\b(?:portfolio|web ?site|personal site|home ?page)\b\s*[:|–-]?\s*((?:https?:\/\/)?(?:[\w-]+\.)+[a-z]{2,}(?:\/[^\s|,)]*)?)/i), url = labelled ? read(labelled[1]) : null; if (url) return secure(url); }
  for (const candidate of [...urls(links), ...(body.split('\n').slice(0, 10).join(' ').match(/(?<![@\w.])(?:https?:\/\/)?(?:[\w-]+\.)+(?:com|dev|me|in|io|app|net|org|tech|site|xyz|co|ai)(?:\/[^\s|,)]*)?/gi) || [])]) { const url = read(candidate); if (url && url.pathname.length <= 1 && own(url.hostname)) return secure(url); }
  return '';
}
// A phone number from the contact lines at the top; never a year range or an ID.
export function phoneFrom(text) {
  for (const line of String(text).split('\n').slice(0, 14)) for (const [value] of line.matchAll(/(?<![\w./-])\+?\(?\d[\d\s().-]{8,18}\d(?![\w/])/g)) { const digits = value.replace(/\D/g, ''); if (digits.length >= 10 && digits.length <= 13 && !/^(?:19|20)\d\d\s*[-–]/.test(value)) return value.replace(/[().]/g, ' ').replace(/\s+/g, ' ').trim(); }
  return '';
}

export function resumeFacts(extracted, text) {
  const facts = emptyFacts(), profile = extracted.profile || {};
  facts.name = profile.name || ''; facts.email = profile.email || ''; if (profile.persona) facts.persona = profile.persona;
  if (profile.identity) facts.identity.push(profile.identity);
  facts.skills = String(profile.skills || '').split(/,\s*/).map(name => name.replace(/;/g, ',').trim()).filter(Boolean).map(name => ({ name, group: '' }));
  facts.preferences.targetRoles = String(profile.interests || '').split('\n').map(item => item.trim()).filter(item => item && item.length <= 60);
  for (const job of extracted.structured?.experience || []) facts.experience.push({ role: job.role, organization: job.organization, dates: job.dates, summary: job.summary, points: job.points || [], tools: [] });
  for (const project of extracted.structured?.projects || []) facts.projects.push({ name: project.name, aliases: [], role: project.role, summary: project.summary, points: project.points || [], link: '', stack: [] });
  // The education section and links are read by code from the resume's own lines.
  const markdown = readMarkdownProfile(resumeToMarkdown(text, extracted.profile?.name));
  facts.academics = markdown.facts.academics;
  // A resume without an Education heading: its CGPA, marks and years are read from all of its lines.
  if (!facts.academics.cgpa && !facts.academics.degree) { const whole = emptyFacts(); academicFacts([{ heading: 'Education', path: ['Education'], text: String(text).split(/\n+Document links\n/)[0] }], whole); facts.academics = whole.academics; }
  // What the model read of your education fills only what code could not read itself.
  const education = extracted.structured?.education || {}, a = facts.academics;
  for (const [key, from] of [['degree', 'degree'], ['branch', 'branch'], ['university', 'university'], ['startYear', 'startYear'], ['graduationYear', 'endYear'], ['cgpa', 'cgpa'], ['class10', 'class10'], ['class12', 'class12']]) if (!a[key] && education[from]) a[key] = education[from];
  if (a.cgpa && !a.cgpaScale) a.cgpaScale = '10';
  facts.phone = markdown.facts.phone || phoneFrom(text);
  facts.achievements = markdown.facts.achievements;
  for (const key of ['github', 'linkedin', 'leetcode']) facts.links[key] = markdown.facts.links[key];
  const linkLines = String(text).split(/\n+Document links\n/)[1] || '';
  for (const url of urls(linkLines)) {
    if (!facts.links.github && /^https:\/\/(?:www\.)?github\.com\/[\w-]+\/?$/i.test(url)) facts.links.github = url;
    if (!facts.links.linkedin && /linkedin\.com\/in\//i.test(url)) facts.links.linkedin = url;
    if (!facts.links.leetcode && /leetcode\.com\//i.test(url)) facts.links.leetcode = url;
  }
  // Written without https://, as resumes often do: "github.com/asha-verma".
  const typed = (pattern, make) => { const match = String(text).match(pattern); return match ? make(match) : ''; };
  facts.links.github ||= typed(/(?<![\w.])(?:www\.)?github\.com\/([A-Za-z0-9][A-Za-z0-9-]{0,38})(?![\w/-])/i, match => `https://github.com/${match[1]}`) || typed(/\bgithub\s*[:|–-]\s*@?([A-Za-z0-9][A-Za-z0-9-]{1,38})(?=\s|$|[|,;])/i, match => `https://github.com/${match[1]}`);
  // A resume that links only its repositories still names the account, when every one of them is yours.
  if (!facts.links.github) { const owners = [...new Set([...String(text).matchAll(/github\.com\/([A-Za-z0-9][A-Za-z0-9-]{0,38})\/[\w.-]+/gi)].map(match => match[1].toLowerCase()))]; if (owners.length === 1) facts.links.github = `https://github.com/${owners[0]}`; }
  facts.links.linkedin ||= typed(/(?<![\w.])(?:www\.)?linkedin\.com\/in\/([\w%-]+)/i, match => `https://www.linkedin.com/in/${match[1]}`);
  facts.links.leetcode ||= typed(/(?<![\w.])(?:www\.)?leetcode\.com\/((?:u\/)?[\w-]+)/i, match => `https://leetcode.com/${match[1]}`);
  facts.links.portfolio = markdown.facts.links.portfolio || portfolioFrom(text, facts.name);
  return tidy(facts);
}
