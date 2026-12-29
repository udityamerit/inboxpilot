import { hubOf, skillList } from './hub.mjs';
import { splitTop } from './markdown.mjs';
import { sameCompany } from '../pipeline/link.mjs';

// Matching: eligibility is plain code (cut-offs against your academics); fit combines the model's judgement of the post
// with code's measures (skills covered, closeness to your own work, target roles) and names the projects closest to the
// job. A missing fact in your profile makes a criterion unknown, never a reason to call you ineligible.

// ---------- Eligibility ----------
// Each branch by its name (any case) or its short form (capitals only, so "it" and "me" in a sentence are not branches).
const either = (words, short) => ({ test: text => words.test(text) || (short ? short.test(text) : false) });
const BRANCH_CODES = [
  ['CSE', either(/\b(?:computer science(?: (?:and|&) engineering)?|computer engineering|comp\.? sci\.?)\b/i, /\b(?:CSE|CS|COE)\b/)],
  ['AIML', /\b(?:artificial intelligence(?: (?:and|&) machine learning)?|ai\s*(?:&|and|\/)\s*ml|aiml|ai-ml)\b/i],
  ['AIDS', /\b(?:artificial intelligence (?:and|&) data science|ai\s*(?:&|and)\s*ds)\b/i],
  ['DS', either(/\bdata science\b/i, /\bDS\b/)],
  ['IT', either(/\binformation technology\b/i, /\bIT\b/)],
  ['ECE', /\b(?:electronics (?:and|&) communications?(?: engineering)?|ece|e&c|e&tc)\b|\bEC\b/i],
  ['EEE', /\b(?:electrical (?:and|&) electronics(?: engineering)?|eee)\b/i],
  ['EE', either(/\belectrical engineering\b/i, /\bEE\b/)],
  ['EIE', /\b(?:electronics (?:and|&) instrumentation|eie)\b/i],
  ['ME', either(/\bmechanical(?: engineering)?\b/i, /\bME\b/)],
  ['CE', /\bcivil(?: engineering)?\b/i],
  ['CHE', /\bchemical(?: engineering)?\b/i],
  ['BT', /\bbio-?tech(?:nology)?\b|\bbio-?engineering\b/i],
];
const ALL_BRANCHES = /\b(?:all|any|every) (?:branches|branch|streams?|disciplines|specialisations|specializations|departments)\b|\bopen to all\b/i;
const CIRCUIT = /\bcircuit branches\b/i;
const DEGREE_CODES = [['BTECH', /\bb\.?\s?tech\b|\bbachelor of technology\b|\bb\.e\.?(?=[\s,/)]|$)|\bbachelor of engineering\b|\bBE\b/], ['MTECH', /\bm\.?\s?tech\b|\bmaster of technology\b|\bm\.e\.(?=[\s,/)]|$)/i], ['MCA', /\bmca\b/i], ['BCA', /\bbca\b/i], ['BSC', /\bb\.?\s?sc\b/i], ['MSC', /\bm\.?\s?sc\b/i], ['MBA', /\bmba\b/i], ['BBA', /\bbba\b/i]];
const codes = (text, table) => new Set(table.filter(([, pattern]) => pattern.test(text)).map(([code]) => code));
// The lines that state criteria: "Eligibility: …", "CGPA 7.0 and above", "no active backlogs".
const CRITERIA_LINE = /\b(?:eligib\w*|criteria|cgpa|cpi|gpa|backlogs?|batch|branch(?:es)?|percentage|passing year|year of passing|yop|pass-?outs?|graduat\w*)\b|\d{2}\s*%/i;

export function eligibilityCriteria(text) {
  const lines = String(text || '').replace(/\r/g, '').split(/\n|(?<=[.;])\s+(?=[A-Z])/).filter(line => CRITERIA_LINE.test(line) && line.length <= 400);
  if (!lines.length) return null;
  const joined = lines.join('\n'), out = { quote: lines.filter(line => /eligib|criteria|cgpa|backlog|batch|branch|%/i.test(line)).slice(0, 3).join(' ').replace(/\s+/g, ' ').trim().slice(0, 300) };
  const cgpa = joined.match(/\b(?:cgpa|cpi|gpa)\b[^\n\d]{0,30}?(\d{1,2}(?:\.\d{1,2})?)(?!\s*%)/i) || joined.match(/\b(\d{1,2}(?:\.\d{1,2})?)\s*(?:\/\s*10\s*)?(?:cgpa|cpi|gpa)\b/i);
  if (cgpa && Number(cgpa[1]) > 0 && Number(cgpa[1]) <= 10) out.cgpa = Number(cgpa[1]);
  // "60% in 10th and 12th", "70% throughout", "75% in Class 12".
  const marks = [...joined.matchAll(/(\d{2}(?:\.\d{1,2})?)\s*%\s*(?:(?:and above|or above|or more|minimum)\s*)?(?:(?:in|for|across)\s+)?([^\n%]{0,60})/gi)];
  for (const [, value, after] of marks) {
    const scope = after.toLowerCase(), level = Number(value);
    if (level > 100) continue;
    if (/throughout|all (?:academics|exams)|10th\s*(?:,|and|&)\s*12th|x\s*(?:,|and|&)\s*xii|class 10 and 12/.test(scope)) { out.class10 ??= level; out.class12 ??= level; if (/throughout|graduation|ug/.test(scope)) out.degreePercent ??= level; continue; }
    if (/\b(?:12th|xii|class 12|hsc|intermediate)\b/.test(scope)) out.class12 ??= level;
    if (/\b(?:10th|class 10|ssc|matric)\b|\bx\b/.test(scope)) out.class10 ??= level;
    if (/graduation|degree|b\.?\s?tech|ug\b|aggregate/.test(scope)) out.degreePercent ??= level;
  }
  const backlogs = joined.match(/\b(?:no|zero|nil|0)\s+(?:active\s+|current\s+|standing\s+|live\s+)?backlogs?\b/i) ? 0 : Number(joined.match(/\b(?:max(?:imum)?\.?|up to|upto|not more than)\s*(\d)\s+(?:active\s+)?backlogs?\b/i)?.[1] ?? NaN);
  if (Number.isFinite(backlogs)) out.backlogs = backlogs;
  // Batches: "2027 batch", "batch of 2026 and 2027", "2026/2027 pass-outs", "graduating in 2027", "YOP: 2027".
  const batchLine = lines.filter(line => /\b(?:batch(?:es)?|pass(?:ing)?[- ]?outs?|passing year|year of passing|yop|graduat\w*|class of)\b/i.test(line)).join(' ');
  const years = [...new Set([...batchLine.matchAll(/\b(20[2-4]\d)\b/g)].map(match => Number(match[1])))].filter(year => year >= 2020 && year <= 2040);
  if (years.length && years.length <= 4) out.batches = years;
  const branchText = lines.filter(line => /\b(?:branch(?:es)?|stream|eligib\w*|discipline|b\.?\s?tech|b\.e\.|degree|department)\b/i.test(line)).join(' ');
  if (ALL_BRANCHES.test(branchText)) out.branches = { any: true, codes: [] };
  else {
    const found = codes(branchText, BRANCH_CODES);
    if (CIRCUIT.test(branchText)) for (const code of ['CSE', 'IT', 'ECE', 'EEE', 'EE', 'EIE']) found.add(code);
    if (found.size) out.branches = { any: false, codes: [...found] };
  }
  const degrees = codes(branchText, DEGREE_CODES);
  if (degrees.size) out.degrees = [...degrees];
  return Object.keys(out).length > 1 ? out : null;
}

const percentText = value => `${Number(value)}%`;
// Your eligibility for one post or drive: met, failed and unknown criteria, each in a short line.
export function checkEligibility(criteria, profile) {
  if (!criteria) return null;
  const a = hubOf(profile).academics, met = [], failed = [], unknown = [];
  const cgpa = Number(a.cgpa), scale = Number(a.cgpaScale) || 10;
  if (criteria.cgpa !== undefined) {
    if (!a.cgpa) unknown.push(`a CGPA of ${criteria.cgpa}: add your CGPA`);
    else if (scale !== 10) unknown.push(`a CGPA of ${criteria.cgpa} on 10: yours is on a scale of ${scale}`);
    else (cgpa >= criteria.cgpa ? met : failed).push(`CGPA ${cgpa} ${cgpa >= criteria.cgpa ? 'meets' : 'is below'} ${criteria.cgpa}`);
  }
  for (const [key, label] of [['class10', 'Class 10'], ['class12', 'Class 12']]) if (criteria[key] !== undefined) {
    if (!a[key]) unknown.push(`${percentText(criteria[key])} in ${label}: add your ${label} marks`);
    else (Number(a[key]) >= criteria[key] ? met : failed).push(`${label} ${percentText(a[key])} ${Number(a[key]) >= criteria[key] ? 'meets' : 'is below'} ${percentText(criteria[key])}`);
  }
  // A percentage for the degree, against a CGPA: estimated as CGPA × 9.5, and said so.
  if (criteria.degreePercent !== undefined) {
    if (!a.cgpa || scale !== 10) unknown.push(`${percentText(criteria.degreePercent)} in your degree: add your CGPA`);
    else { const estimate = Math.round(cgpa * 9.5 * 10) / 10; (estimate >= criteria.degreePercent ? met : failed).push(`degree about ${estimate}% (CGPA × 9.5) ${estimate >= criteria.degreePercent ? 'meets' : 'is below'} ${percentText(criteria.degreePercent)}`); }
  }
  if (criteria.backlogs !== undefined) {
    if (a.backlogs === '') unknown.push(criteria.backlogs ? `at most ${criteria.backlogs} backlogs: add your backlogs` : 'no active backlogs: add your backlogs in Profile, 0 if none');
    else (Number(a.backlogs) <= criteria.backlogs ? met : failed).push(Number(a.backlogs) <= criteria.backlogs ? (Number(a.backlogs) ? `${a.backlogs} backlogs allowed` : 'no backlogs') : `${a.backlogs} active backlogs; ${criteria.backlogs ? `at most ${criteria.backlogs}` : 'none'} allowed`);
  }
  if (criteria.batches) {
    if (!a.graduationYear) unknown.push(`the ${criteria.batches.join(' or ')} batch: add your graduation year`);
    else (criteria.batches.includes(Number(a.graduationYear)) ? met : failed).push(criteria.batches.includes(Number(a.graduationYear)) ? `${a.graduationYear} batch` : `for the ${criteria.batches.join(' and ')} batch; yours is ${a.graduationYear}`);
  }
  if (criteria.branches && !criteria.branches.any) {
    const own = codes(`${a.branch} ${a.degree}`, BRANCH_CODES);
    if (!own.size) unknown.push(`branches ${criteria.branches.codes.join(', ')}: add your branch`);
    else {
      const listed = criteria.branches.codes, shared = [...own].filter(code => listed.includes(code));
      // A specialisation of CSE ("CSE (AI & ML)") is usually accepted where CSE is; the line says it is counted that way.
      if (shared.length) met.push(shared.includes('CSE') && own.size > 1 && !listed.some(code => code !== 'CSE' && own.has(code)) ? 'CSE is listed (yours is a CSE specialisation)' : `your branch (${shared.join(', ')}) is listed`);
      else failed.push(`branches ${listed.join(', ')}; yours is ${a.branch || [...own].join(', ')}`);
    }
  }
  if (criteria.degrees?.length) {
    const own = codes(a.degree, DEGREE_CODES);
    if (own.size) { if ([...own].some(code => criteria.degrees.includes(code))) met.push(`${[...own][0] === 'BTECH' ? 'B.Tech' : [...own][0]} is listed`); else failed.push(`for ${criteria.degrees.join(', ')} students`); }
  }
  if (!met.length && !failed.length && !unknown.length) return null;
  const status = failed.length ? 'not-eligible' : unknown.length ? 'unknown' : 'eligible';
  const summary = status === 'eligible' ? `You meet the criteria: ${met.join(', ')}.` : status === 'not-eligible' ? `You do not meet: ${failed.join('; ')}.` : `Not sure yet. It asks for ${unknown.map(item => item.replace(/: (.+)$/, (match, fix) => ` (${/Profile/.test(fix) ? fix : `${fix} in Profile`})`)).join('; ')}.${met.length ? ` You meet: ${met.join(', ')}.` : ''}`;
  return { status, met, failed, unknown, summary, quote: criteria.quote };
}

// ---------- Fit ----------
// Names that mean the same skill. The first name in each row is how a skill is compared.
const SYNONYMS = [
  ['machine learning', 'ml'], ['deep learning', 'dl'], ['natural language processing', 'nlp'], ['large language models', 'large language model', 'llms', 'llm'],
  ['retrieval augmented generation', 'retrieval-augmented generation', 'rag'], ['generative ai', 'genai', 'gen ai'], ['artificial intelligence', 'ai'], ['computer vision'],
  ['javascript', 'js'], ['typescript', 'ts'], ['postgresql', 'postgres'], ['scikit-learn', 'sklearn', 'scikit learn'], ['tensorflow', 'tf', 'keras'], ['pytorch', 'torch'],
  ['node.js', 'nodejs', 'node'], ['react', 'reactjs', 'react.js'], ['aws', 'amazon web services'], ['gcp', 'google cloud', 'google cloud platform'], ['azure', 'microsoft azure'],
  ['kubernetes', 'k8s'], ['ci/cd', 'cicd', 'continuous integration'], ['rest apis', 'rest api', 'restful apis', 'rest', 'apis', 'api development'], ['sql', 'mysql', 'sqlite'],
  ['mongodb', 'mongo'], ['hugging face', 'huggingface', 'transformers'], ['data structures', 'dsa', 'data structures and algorithms', 'algorithms'], ['object oriented programming', 'oop', 'oops'],
  ['c++', 'cpp'], ['c#', 'csharp'], ['power bi', 'powerbi'], ['excel', 'ms excel', 'microsoft excel'], ['statistics', 'statistical analysis'], ['model deployment', 'mlops', 'deployment'],
  ['vector databases', 'vector database', 'vector stores', 'vector store', 'faiss', 'chromadb', 'qdrant', 'pinecone'], ['agents', 'ai agents', 'agentic ai', 'langgraph'], ['prompt engineering', 'prompting'],
];
const canonicalMap = new Map(SYNONYMS.flatMap(row => row.map(name => [name, row[0]])));
const tidySkill = value => String(value || '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9+#./\s-]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/(?<=[a-z]{3})s$/, '');
export const canonical = value => { const clean = tidySkill(value); return canonicalMap.get(clean) || canonicalMap.get(clean + 's') || canonicalMap.get(String(value || '').toLowerCase().trim()) || clean; };
// Soft skills are not matched: whole phrases only, so "machine learning" and "data analytics" stay technical skills.
const SOFT = /\b(?:problem[- ]solving|communicat\w*|team ?work|team players?|debugging|troubleshoot\w*|analytical (?:skills?|thinking|mind\w*)|customer (?:service|support|handling)|leadership|collaborat\w*|english|written|verbal|interpersonal|attention to detail|detail[- ]oriented|ownership|(?:willing\w*|eager\w*|ability) to learn|quick learner|(?:learning|positive) attitude|self[- ]motivated|motivat\w*|time management|documentation|negotiat\w*|field sales|client relations|coordination|ms office)\b/i;
export const isSoft = value => SOFT.test(String(value || ''));
const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const contains = (text, phrase) => phrase.length >= 2 && new RegExp(`(^|[^a-z0-9+#])${escape(phrase)}($|[^a-z0-9+#])`).test(text);

// Which of the job's skills you have. "Node.js or Python" counts when you have either.
export function skillCoverage(jobSkills, profile) {
  const own = skillList(profile), ownSet = new Set(own.map(canonical)), never = new Set(hubOf(profile).neverClaim.map(canonical));
  const ownText = ` ${[...ownSet].join(' | ')} `;
  // "Structured Query Language (SQL)" and "Generative AI (LLMs, RAG)" name the skills in their brackets too.
  const inBrackets = new Set(own.flatMap(skill => [...skill.matchAll(/\(([^()]*)\)/g)].flatMap(match => splitTop(match[1]))).map(canonical).filter(Boolean));
  const matched = [], missing = [];
  for (const raw of (jobSkills || []).map(item => String(item || '').trim()).filter(item => item && item.length <= 60 && !SOFT.test(item))) {
    const options = raw.split(/\s+or\s+|\//i).map(item => item.trim()).filter(Boolean);
    const hit = options.find(option => { const key = canonical(option); return !never.has(key) && (ownSet.has(key) || inBrackets.has(key) || (key.length >= 3 && contains(ownText, key)) || [...ownSet].some(skill => skill.length >= 3 && contains(` ${key} `, skill))); });
    (hit ? matched : missing).push(hit || raw);
  }
  const total = matched.length + missing.length;
  return { matched: [...new Set(matched)], missing: [...new Set(missing)], share: total ? matched.length / total : null };
}

const ROLE_WORDS = new Set(['intern', 'internship', 'trainee', 'junior', 'senior', 'associate', 'engineer', 'engineering', 'developer', 'development', 'graduate', 'fresher', 'role', 'roles', 'position', 'opening', 'and', 'or', 'the', 'a', 'an', 'for', 'of', 'in', 'any', 'related', 'to', 'jobs', 'job', 'specialist', 'analyst', 'executive', 'officer', 'lead']);
const roleTerms = value => tidySkill(SYNONYMS.reduce((text, row) => row.slice(1).filter(name => name.length > 2).reduce((out, name) => out.replace(new RegExp(`(^|[^a-z])${escape(name)}($|[^a-z])`, 'g'), `$1${row[0]}$2`), text), ` ${String(value || '').toLowerCase()} `)).split(/\s+/).filter(word => word && !ROLE_WORDS.has(word));
// How well a role title matches the roles you aim for: 1 for a match, 0.5 for a shared field, 0 otherwise.
export function roleMatch(role, profile) {
  const hub = hubOf(profile), targets = [...hub.preferences.targetRoles, ...String(profile?.interests || '').split(/[\n,;]|\band\b/)].map(item => item.trim()).filter(Boolean);
  const own = new Set(roleTerms(role));
  if (!own.size || !targets.length) return 0;
  let best = 0;
  for (const target of targets) {
    const terms = roleTerms(target);
    if (!terms.length) continue;
    if (terms.every(term => own.has(term))) return 1;
    if (terms.some(term => own.has(term))) best = 0.5;
  }
  return best;
}

const LEVEL_WORDS = new Set(['intern', 'internship', 'trainee', 'junior', 'graduate', 'fresher', 'role', 'position', 'opening', 'the', 'a', 'an', 'for', 'of', 'in', 'and', 'summer', 'winter']);
// Do two titles name the same role? "ML Intern" and "Machine Learning Intern" do; so do "Data Analyst" and "Data Analyst
// (Python)". When one says less than the other they count as the same, because this guards against applying twice.
export function sameRole(a, b) {
  if (!tidySkill(a) || !tidySkill(b)) return false;
  const terms = value => new Set(tidySkill(value).split(/[\s/.-]+/).filter(word => word && !LEVEL_WORDS.has(word)).flatMap(word => (canonicalMap.get(word) || word).split(' ')));
  const [x, y] = [terms(a), terms(b)];
  if (!x.size || !y.size) return !x.size && !y.size;
  const [few, many] = x.size <= y.size ? [x, y] : [y, x];
  return [...few].every(word => many.has(word));
}

const LEVEL = score => score >= 75 ? 'strong' : score >= 50 ? 'partial' : 'low';
const BAND = { strong: [70, 100], some: [45, 80], none: [0, 45] };
// The fit score from 0 to 100. With the model's judgement (strong, some or none), the score stays in that judgement's
// band and code's measures place it within the band; without one, code's measures give the whole score.
export function fitScore({ label = '', coverage = null, closeness = null, role = 0, importance = '' }) {
  const parts = [[coverage, 0.5], [closeness, 0.25], [role, 0.25]].filter(([value]) => value !== null && value !== undefined);
  const weight = parts.reduce((sum, [, w]) => sum + w, 0) || 1, raw = parts.reduce((sum, [value, w]) => sum + value * w, 0) / weight;
  const band = BAND[label];
  let score = band ? band[0] + raw * (band[1] - band[0]) : raw * 100;
  if (!band && importance === 'low') score = Math.min(score, 45);
  return Math.round(Math.max(0, Math.min(100, score)));
}

// What in your preferences speaks against a job, in words, or '': a company you skip, or a kind of job you do not look for.
// `kind` is what the post says it is (application-writer.mjs jobKind); a post that does not say is never ruled out by it.
export function preferenceConflict({ company = '', kind = '' }, profile) {
  const { skipCompanies, jobTypes } = hubOf(profile).preferences;
  if (company && skipCompanies.some(name => sameCompany(name, company))) return `${company} is on your list of companies to skip`;
  if (jobTypes.length === 1) {
    if (jobTypes[0] === 'Internship' && kind === 'full-time job') return 'it is a full-time job, and your profile looks for internships';
    if (jobTypes[0] === 'Full-time' && kind === 'internship') return 'it is an internship, and your profile looks for full-time jobs';
  }
  return '';
}

// The projects and experience closest to the job, from the knowledge search, kept only when they are in your profile.
export function citedWork(results, profile, { limit = 2 } = {}) {
  const hub = hubOf(profile), names = new Map();
  for (const project of hub.projects) for (const name of [project.name, ...project.aliases]) names.set(name.toLowerCase(), { kind: 'project', name: project.name });
  for (const job of hub.experience) if (job.organization) names.set(job.organization.toLowerCase(), { kind: 'experience', name: job.organization });
  const best = results[0]?.score || 0, out = [];
  for (const { chunk, score, meaning, words } of results) {
    // The closest of your work, if it is near the job by meaning or shares some of its distinctive words.
    if (!chunk.ref || score < best * 0.8 || (meaning !== null ? meaning < 0.45 && words < 0.15 : words < 0.1)) continue;
    const own = names.get(chunk.ref.name.toLowerCase()) || [...names.entries()].find(([name]) => chunk.ref.name.toLowerCase().includes(name))?.[1];
    if (own && !out.some(item => item.name === own.name)) out.push({ ...own, path: chunk.path, chunkId: chunk.id });
    if (out.length >= limit) break;
  }
  return out;
}
// Without a knowledge base: the projects whose stack or summary names a skill the job asks for.
export function projectsBySkills(matched, profile, limit = 2) {
  const hub = hubOf(profile), wanted = matched.map(canonical);
  return hub.projects.map(project => ({ project, hits: wanted.filter(skill => contains(` ${[...project.stack.map(canonical), tidySkill(project.summary)].join(' | ')} `, skill)).length }))
    .filter(item => item.hits).sort((a, b) => b.hits - a.hits).slice(0, limit).map(({ project }) => ({ kind: 'project', name: project.name }));
}

const join = items => items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : items[0] || '';
// The reason shown with a score: what matches, the work of yours closest to the job, and what is missing.
export function fitReason({ score, matched = [], missing = [], cited: found = [], parts: measured = null }) {
  const level = LEVEL(score), head = { strong: 'Strong fit', partial: 'Partial fit', low: 'Weak fit' }[level];
  // Work is named only for a job worth applying to; for a weak fit, the closest project is not close.
  const cited = level === 'low' ? [] : found;
  const parts = [];
  if (matched.length) parts.push(`${join(matched.slice(0, 5))} ${matched.length === 1 ? 'matches' : 'match'}`);
  const projects = cited.filter(item => item.kind === 'project').map(item => item.name), jobs = cited.filter(item => item.kind === 'experience').map(item => item.name);
  if (projects.length || jobs.length) parts.push(`closest to ${[projects.length ? `your ${projects.length === 1 ? 'project' : 'projects'} ${join(projects)}` : '', jobs.length ? `your work at ${join(jobs)}` : ''].filter(Boolean).join(' and ')}`);
  const text = `${head} (${score})${parts.length ? `: ${parts.join('; ')}` : ''}.${missing.length ? ` Missing: ${join(missing.slice(0, 4))}.` : ''}`;
  return { score, level, matched: matched.slice(0, 8), missing: missing.slice(0, 6), cited, text, ...(measured ? { parts: measured } : {}) };
}

// Every name a skill goes by, its own first: "machine learning" and "ml".
export const namesOf = skill => { const name = canonical(skill), row = SYNONYMS.find(names => names[0] === name); return [...new Set([tidySkill(skill), name, ...(row || [])])].filter(Boolean); };
// The skill names of the list above that a text mentions, each once, by the first name of its row.
export function skillsNamed(text, extra = []) {
  const plain = ` ${String(text || '').toLowerCase().replace(/\s+/g, ' ')} `, out = [];
  for (const names of [...SYNONYMS, ...extra.map(name => [name])]) if (names.some(name => (name.length > 2 || /[+#]/.test(name)) && contains(plain, name)) && !out.includes(names[0])) out.push(names[0]);
  return out;
}
export const mentions = (text, skill) => { const plain = ` ${String(text || '').toLowerCase().replace(/\s+/g, ' ')} `; return namesOf(skill).some(name => contains(plain, name) || contains(plain, `${name}s`)); };
