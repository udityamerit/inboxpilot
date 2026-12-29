// What a letter may say about the person and the job, worked out by code before and after a small model writes it: which
// requirements of the job their own material shows, which it does not, and wording that has no place in a letter.
import { linksTwice } from './signature.mjs';

// ---------- Words that mean the same ----------
const SAME = [[/artificial intelligence/g, 'ai'], [/machine[- ]learning/g, 'ml'], [/large language models?/g, 'llm'], [/natural language processing/g, 'nlp'], [/gen(?:erative)?[- ]?ai\b/g, 'genai'], [/retrieval[- ]augmented generation/g, 'rag'],
  [/restful/g, 'rest'], [/\bapis\b/g, 'api'], [/postgres(?:ql)?\b/g, 'postgresql'], [/node\.?js\b/g, 'nodejs'], [/react\.?js\b/g, 'react'], [/next\.?js\b/g, 'nextjs'], [/full[- ]?stack/g, 'fullstack'], [/back[- ]end/g, 'backend'], [/front[- ]end/g, 'frontend'], [/scikit[- ]learn|sklearn/g, 'scikitlearn']];
// Words that name no skill by themselves: "cloud technologies" is about cloud.
const GENERIC = new Set('a an and or of in on with using for to the as at by from into its their your our my this that these those tool technology skill concept framework programming development developer engineering fundamental foundation basic basics knowledge principle system platform based modern relevant related strong solid good hands-on core various other both practice practical application software project product solution service work workflow environment language library stack technique method experience industry real world real-world problem building build daily scalable efficient complex advanced technical professional prototype idea initiative model open source structured unstructured microsoft scalable robust efficient reliable production ready real-world end-to-end internal external daily new feature design implement build develop deploy create involve handle perform conduct integrate integration powered driven pipeline'.split(' '));
const singular = word => word.length > 3 && /[^s]s$/.test(word) && !/(?:us|is)$/.test(word) ? word.slice(0, -1) : word;
// "Statistical" and "statistics", "cleaned" and "cleaning" are one word here.
const ENDING = /(?:izations?|ations?|ating|ated|ate|ically|ical|ics?|ions?|izing|ized|ize|ing|ed|ers?|al)$/;
const stem = word => /^analy[sztc]/.test(word) ? 'analy' : (cut => cut.length >= 4 ? cut : word)(word.replace(ENDING, ''));
function wordsOf(text) {
  let plain = String(text || '').normalize('NFKC').toLowerCase();
  for (const [pattern, word] of SAME) plain = plain.replace(pattern, word);
  return (plain.match(/[a-z0-9][a-z0-9+#.]*/g) || []).map(word => singular(word.replace(/\.+$/, ''))).filter(Boolean);
}
const naming = term => wordsOf(term).filter(word => !GENERIC.has(word)).map(stem).filter(word => !GENERIC.has(word));

// Whether a text shows a skill: its naming words stand there close together, in any order. "Image processing" is not shown
// by "images" in one project and "text processing" in another.
// With `tools` the tools it names also stand for what they are: FAISS shows vector databases, and Pandas data analysis.
export function vocabulary(text, { tools = false } = {}) {
  const places = new Map(), joined = new Set();
  let from = 0;
  for (const part of [text, ...(tools ? KIND_OF.filter(([, names]) => names.test(text)).flatMap(([kinds]) => kinds) : [])]) {
    const all = wordsOf(part).map(stem);
    all.forEach((word, index) => { const at = from + index; if (!places.has(word)) places.set(word, []); places.get(word).push(at); if (index) joined.add(all[index - 1] + word); });
    from += all.length + 10;
  }
  return { places, joined };
}
// Posts name a kind of tool where a resume names the tool itself.
const KIND_OF = [
  [['vector database', 'vector store', 'embeddings', 'semantic search'], /\b(?:faiss|qdrant|chroma(?:db)?|pinecone|weaviate|milvus|pgvector)\b/i],
  [['deep learning', 'neural networks'], /\b(?:pytorch|tensorflow|keras|transformers?|cnns?|lstm)\b/i],
  [['machine learning'], /\b(?:scikit-?learn|sklearn|xgboost|lightgbm|pytorch|tensorflow)\b/i],
  [['natural language processing'], /\b(?:spacy|nltk|hugging ?face|sentence transformers|llms?|langchain)\b/i],
  [['large language models', 'generative AI', 'prompt engineering', 'LLM frameworks'], /\b(?:langchain|langgraph|llama ?index|openai|gemini|gpt-?\d?|claude|ollama)\b/i],
  [['AI agents', 'agentic AI', 'multi-agent workflows'], /\b(?:langgraph|crewai|autogen|agentic)\b/i],
  [['retrieval-augmented generation'], /\bRAG\b/],
  [['computer vision', 'image processing'], /\b(?:opencv|yolo\w*)\b/i],
  [['databases', 'SQL', 'DBMS'], /\b(?:mysql|postgres(?:ql)?|sqlite|sql server|oracle)\b/i],
  [['databases', 'NoSQL'], /\b(?:mongodb|redis|cassandra|dynamodb|firestore)\b/i],
  [['REST API', 'API development', 'API integration', 'backend development'], /\b(?:fastapi|flask|django|express(?:\.js)?|spring boot|node\.?js)\b/i],
  [['frontend development', 'JavaScript', 'web development'], /\b(?:react(?:\.?js)?|next\.?js|angular|vue(?:\.?js)?|typescript)\b/i],
  [['full-stack development'], /(?=[\s\S]*\b(?:react|angular|vue|next\.?js|front-?end)\b)(?=[\s\S]*\b(?:fastapi|flask|django|express|node\.?js|back-?end|spring boot)\b)/i],
  [['data analysis', 'data manipulation'], /\bpandas\b/i],
  [['data cleaning', 'data preprocessing'], /\b(?:data|text)[- ](?:clean|pre-?process)\w*/i],
  [['dashboards', 'BI tools'], /\b(?:power ?bi|tableau|looker|grafana|streamlit)\b/i],
  [['data visualization'], /\b(?:power ?bi|tableau|matplotlib|seaborn|plotly|looker)\b/i],
  [['cloud platforms', 'cloud computing'], /\b(?:aws|azure|gcp|google cloud)\b/i],
  [['containers', 'containerization', 'DevOps'], /\b(?:docker|kubernetes)\b/i],
  [['version control', 'Git'], /\bgit(?:hub|lab)?\b/i],
];
// The kinds of tools and work a text names, for a post whose skills were not read one by one.
export const kindsIn = text => { const known = vocabulary(text); return [...new Set(KIND_OF.flatMap(([kinds]) => kinds.slice(0, 2)))].filter(kind => shows(known, kind)); };
export function shows({ places, joined }, term) {
  const [first, ...rest] = naming(term);
  if (!first) return true;
  if (rest.length && (places.has([first, ...rest].join('')) || joined.has([first, ...rest].join('')))) return true;
  return (places.get(first) || []).some(at => rest.every(word => (places.get(word) || []).some(other => Math.abs(other - at) <= 4)));
}

// ---------- What the job asks for ----------
// The job's named skills, split into those the person's own material shows and those it does not. What every course teaches
// (data structures, system design) is neither: a letter should not offer to learn it.
const BASICS = /^(?:dsa|data structures?(?: (?:and|&) algorithms?)?|algorithms?|oops?|object[- ]oriented.*|system design|(?:cs|computer science)(?: fundamentals)?|programming|coding)$/i;
export function requirements(skills, candidate) {
  const known = vocabulary(candidate, { tools: true }), seen = new Set(), met = [], notMet = [];
  for (const skill of skills) {
    const name = String(skill || '').trim(), key = naming(name).join(' ');
    if (!key || name.length > 40 || seen.has(key)) continue;
    seen.add(key); if (shows(known, name)) met.push(name); else if (!BASICS.test(name)) notMet.push(name);
  }
  return { met: met.slice(0, 12), notMet: notMet.slice(0, 8) };
}

// "a strong foundation in data analysis, customer research and product thinking": what such words are followed by is a claim.
const CLAIM = /\b(?:experience|expertise|proficien(?:t|cy)|foundations?|background|skilled|skills|knowledge|understanding|familiar(?:ity)?|exposure|trained|strengths?)\s+(?:in|with|of|on|to|across)\s+([^.;:!?]+)/gi;
const DONE = /\b(?:involv|design|implement|build|develop|deploy|creat|handl|perform|conduct)(?:ed|ing|es|s)?\s+([^.;:!?]+)/gi;
const CLAIM_ENDS = /\b(?:which|that|while|where|when|who|aligns?|has|have|I|from|through|by|for|to|as|at|during|gained|under|into|my|is|are|was|were|will|would)\b/i;
// With `done`, also what the letter says they built or did, when a word of it stands nowhere in their own material.
export function borrowedClaims(sentence, known, job, { done = false } = {}) {
  const found = [];
  const claims = [...String(sentence).matchAll(CLAIM)].map(match => [match[1], item => !shows(known, item)]);
  if (done) claims.push(...[...String(sentence).matchAll(DONE)].map(match => [match[1], item => naming(item).some(word => !known.places.has(word) && !known.joined.has(word))]));
  for (const [tail, unknown] of claims) {
    for (const part of tail.split(CLAIM_ENDS)[0].split(/,|&|\(|\)|\b(?:and|or|including|such as|with|using|like)\b/)) {
      const item = part.replace(/\s+/g, ' ').trim();
      // Only words taken from the job email count: how the person words their own work is theirs.
      if (item && item.split(' ').length <= 5 && naming(item).length && unknown(item) && shows(job, item)) found.push(item.replace(/^(?:(?:a|an|the|strong|solid|basic|core|various|relevant|modern|other|both|related|growing|designing|implementing|building|developing|creating|deploying)\s+)+/i, ''));
    }
  }
  return found;
}
// A sentence about the job itself ("your work on computer vision") claims nothing about the person.
const JOB_ITSELF = /\b(?:your|you|(?:the|this)\s+(?:[\w/&-]+\s+){0,5}(?:role|position|internship|opportunity|opening|team|company))\b/i;
const POLITE = /\bI (?:am (?:writing|applying|interested|keen)|would (?:like|welcome|be glad)|wish to|look forward|can contribute|hope)\b|\bmy (?:interest|application|candidature)\b/gi;
export const aboutTheJob = sentence => JOB_ITSELF.test(sentence) && !/\b(?:I|my|me|mine)\b/i.test(sentence.replace(POLITE, ''));

// ---------- Which job or project shows what ----------
const HEADING = /\b(?:experience|employment|education|projects?|certifications?|training|courses|achievements?|awards|leadership|activities|publications|volunteer|libraries|summary|objective|interests|languages|coursework|skills)\b/i;
// Under these headings stand no jobs or projects.
const NO_WORK = /\b(?:education|certifications?|training|courses|achievements?|awards|leadership|activities|publications|summary|objective|interests|languages|coursework|skills)\b/i;
const BULLET = /^\s*(?:[•●▪◦‣*]|[-–]\s)/, WORKS_AS = /\b(?:intern|engineer|developer|analyst|trainee|associate|assistant|consultant|lead|manager|member|freelancer|scientist|designer|researcher)\b/i;
const escaped = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// The resume's jobs and projects: { name, text, named, job }. An entry starts at the line before its bullet points that names it.
// One with only a few words says too little to judge a claim by, and is left out.
export function entriesOf(resume) {
  const lines = String(resume || '').split('\n').map(line => line.trim()).filter(Boolean), entries = [];
  let entry = null, open = false, other = false, job = false;
  lines.forEach((line, at) => {
    if (BULLET.test(line)) { open = false; entry?.lines.push(line); return; }
    const words = line.split(/\s+/).length;
    if (HEADING.test(line) && words <= 6 && !/[–—|]/.test(line)) { entry = null; open = false; job = /experience|employment/i.test(line); other = NO_WORK.test(line) && !/experience|projects?/i.test(line); return; }
    if (other) return;
    const parts = line.split(/\s*[–—|(,]\s*|\s-\s|\s+(?=(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.? \d{4}|\d{4}\b)/).map(part => part.trim()), first = WORKS_AS.test(parts[0]) ? parts[1] : parts[0], name = /^[A-Z][\w.&'’ -]{2,59}(?<!\.)$/.test(first || '') && !WORKS_AS.test(first) ? first : '';
    if (!open && name && (/[–—|(]|\s-\s|\b20\d\d\b/.test(line) || (words <= 8 && !/[.;]$/.test(line))) && lines.slice(at + 1, at + 4).some(next => BULLET.test(next))) { entry = { name, lines: [line], job }; open = true; entries.push(entry); return; }
    entry?.lines.push(line);
  });
  return entries.map(({ name, lines: own, job: worked }) => {
    // A letter may shorten the name: "Contoso Labs" for the whole company, "TextTidy" for a project with a subtitle.
    const all = name.split(' '), short = /[a-z][A-Z]|[A-Z]{2}[a-z]/.test(all[0]) ? all[0] : all.length > 2 ? all.slice(0, 2).join(' ') : name;
    return { name, job: worked, text: own.join('\n'), named: new RegExp(`(?<![\\w])${escaped(short)}(?![\\w])`, 'i') };
  }).filter(item => item.text.split(/\s+/).length >= 20);
}
// Wide terms say little about one job or project, so they are not held against it.
const WIDE = /^(?:(?:applied |generative |gen ?)?(?:ai|artificial intelligence)(?: tools)?|machine learning|ml|deep learning|nlp|natural language processing|llms?|large language models?|rag|python|(?:rest )?apis?|git(?:hub)?|(?:software|web|backend|full[- ]?stack) development|databases?)$/i;
// The jobs, and the two or three projects, that show the most of what this job asks for, each with the skills it shows. A
// skill few of them show counts for more: one project in SQL says more to an analyst's job than five in Python.
export function workFor(skills, entries) {
  const rows = entries.map(entry => { const known = vocabulary(entry.text, { tools: true }); return { ...entry, shown: skills.filter(skill => shows(known, skill)) }; });
  const weight = skill => (WIDE.test(skill) ? 0.4 : 1) / rows.filter(row => row.shown.includes(skill)).length;
  const worth = row => row.shown.reduce((sum, skill) => sum + weight(skill), 0), say = ({ name, shown }) => ({ name, shows: shown });
  const projects = rows.filter(row => !row.job).map((row, at) => ({ row, at })).sort((a, b) => worth(b.row) - worth(a.row) || a.at - b.at).map(item => item.row);
  const fit = projects.filter(row => row.shown.length).slice(0, 3);
  return { experience: rows.filter(row => row.job).slice(0, 2).map(say), projects: (fit.length >= 2 ? fit : projects.slice(0, 2)).map(say) };
}
// Skills said of a job or project whose own entry does not show them: [{ sentence, skills, name }].
export function misplaced(body, entries, skills) {
  const found = [], narrow = skills.filter(skill => !WIDE.test(skill));
  if (!narrow.length) return found;
  for (const paragraph of String(body || '').split('\n\n')) {
    let about = [];
    for (const sentence of split(paragraph)) {
      const named = entries.filter(entry => entry.named.test(sentence));
      if (named.length) about = named; else if (/\b(?:these|both|projects?|libraries|overall|together)\b/i.test(sentence)) about = [];
      if (!about.length || /\blearn(?:ing|t)?\b/i.test(sentence) || aboutTheJob(sentence)) continue;
      const said = vocabulary(sentence), known = vocabulary(about.map(entry => entry.text).join('\n'), { tools: true }), wrong = narrow.filter(skill => shows(said, skill) && !shows(known, skill));
      if (wrong.length) found.push({ sentence, skills: wrong, name: about.map(entry => entry.name).join(' or ') });
    }
  }
  return found;
}

// ---------- Names and titles ----------
// Posts typed from a picture or a styled font write "Al" with a small L for "AI". Only next to a word that says so.
const AFTER_AI = /^(?:first|native|ml|powered|driven|based|enabled|agents?|engineers?|engineering|interns?|internships?|developers?|tools?|solutions?|systems?|models?|automation|research\w*|trainees?|software|generalists?|applications?|builders?|products?|workflows?|assistants?|assisted|enhanced|focused|led)$/i;
export const readAI = text => String(text || '').replace(/\bAl\b([-\s/]*)([A-Za-z]+)/g, (all, gap, next) => AFTER_AI.test(next) ? `AI${gap}${next}` : all).replace(/\b(agentic|generative|gen|applied|conversational|explainable|responsible) Al\b/gi, '$1 AI');
// Posts shout ("FULL STACK AI ENGINEER") or whisper ("research intern") their titles; a letter writes them as a title.
const IN_CAPITALS = new Set('AI ML NLP LLM LLMS RAG CV OCR UI UX QA IT HR PR SEO SEM CRM ERP SAP SQL AWS GCP API APIS IOT AR VR BI BA PMO R&D CAD CAM CNC GIS GPU VLSI RTL FPGA ASIC HTML CSS PHP MERN MEAN SDE SDET SWE SRE DBA BDE BPO KPO MIS CSR CRO B2B B2C D2C II III IV EV PLC SOC NOC OSINT VAPT'.split(' '));
const OWN_SPELLING = Object.fromEntries(['DevOps', 'MLOps', 'LLMOps', 'DevSecOps', 'GenAI', 'JavaScript', 'TypeScript', 'GitHub', 'LangChain', 'PostgreSQL', 'MySQL', 'NoSQL', 'MongoDB', 'PyTorch', 'TensorFlow', 'FastAPI', 'iOS', 'WordPress', 'PowerBI', 'FinTech', 'EdTech', 'SaaS'].map(name => [name.toUpperCase(), name]));
const JOINING = new Set(['of', 'and', 'for', 'in', 'the', 'to', 'with', 'at', 'or', 'on', 'by', 'a', 'an']), SHORT_WORDS = new Set(['web', 'app', 'dev', 'lab', 'job', 'new', 'law', 'art', 'tax', 'car', 'ads', 'day', 'pre', 'non', 'co', 'sub', 'big', 'net', 'sr', 'jr', 'key']);
const titled = text => text.replace(/[A-Za-z][A-Za-z0-9+#&]*(?:\.[A-Za-z0-9]+)*/g, (word, at) => {
  const up = word.toUpperCase(), low = word.toLowerCase(), first = low[0].toUpperCase() + low.slice(1);
  if (IN_CAPITALS.has(up) || (up === 'NET' && text[at - 1] === '.')) return up;
  if (OWN_SPELLING[up]) return OWN_SPELLING[up];
  if (at && JOINING.has(low)) return low;
  // Three letters in capitals that are no word are a name of their own.
  return word === up && up.length <= 3 && !SHORT_WORDS.has(low) ? word : first;
});
const TITLE_WORD = /\b(?:INTERN(?:SHIP)?|TRAINEE|ENGINEER(?:ING)?|DEVELOPER|ANALYST|SCIENTIST|DESIGNER|ARCHITECT|CONSULTANT|ASSOCIATE|MANAGER|ADMINISTRATOR|TESTER|PROGRAMMER|RESEARCHER|SPECIALIST|EXECUTIVE|APPRENTICE|FRESHER)S?\b/;
const CAPITALS = /(?<![\w@/.-])[A-Z][A-Z0-9&/+#.-]*(?:[ \t]+(?:[-–&|][ \t]+)?\(?[A-Z&][A-Z0-9&/+#.-]*\)?)*(?![\w@])/g;
const calmTitles = text => String(text || '').replace(CAPITALS, run => TITLE_WORD.test(run) ? titled(run) : run);
const asTitle = role => !/[A-Z]/.test(role) || (role === role.toUpperCase() && /[A-Z]{4}/.test(role)) ? titled(role) : calmTitles(role);
// A company looks for "AI Interns"; one person applies as "AI Intern". "Python Developer | AI Engineer" is read as one line.
export const roleForOne = role => asTitle(readAI(role).replace(/\s*\|\s*/g, ' / ').replace(/\b(intern|internship|trainee|engineer|developer|analyst|scientist|designer|architect|consultant|associate|manager|administrator|tester|programmer|researcher|specialist|executive|apprentice)s\b/gi, '$1').trim());
// The job a letter names in its subject, or '' where it only says "the opportunity".
const UNNAMED = /^(?:the )?(?:opportunity|advertised role|advertised|position|role|job|internship)$/i;
export function titleIn(subject, name = '') {
  const said = String(subject || '').match(/^Application for (.+)$/i)?.[1]?.trim() || '', end = ` - ${name}`, title = name && said.toLowerCase().endsWith(end.toLowerCase()) ? said.slice(0, -end.length) : said.replace(/ - [^-]+$/, '');
  return UNNAMED.test(title.trim()) ? '' : title.trim();
}
// The company a letter greets: "Contoso" in "Dear Contoso Hiring Team,".
export const greetedCompany = body => String(body || '').trim().split('\n')[0].match(/^Dear (?:the )?(\S.*?)(?:['’]s)? (?:Hiring|Recruitment|Recruiting|Recruiter|Talent|HR|Human Resources|Selection)\b/i)?.[1]?.trim() || '';
// A subject says which job it is about, written as a title: by its role, else by the company. One a post asked for, or an
// answer in a conversation, is not of this kind and stays as it is.
export function properSubject({ subject, body = '' }, { role = '', company = '', name = '' } = {}) {
  if (!/^Application for\b/i.test(String(subject || ''))) return subject;
  const title = titleIn(subject, name) || role, at = company || greetedCompany(body);
  return (title ? `Application for ${roleForOne(title)} - ${name}` : at ? `Application to ${at} - ${name}` : subject).slice(0, 300);
}
// Does a letter greet the company the job is at? Its name may be written shorter ("Fabrikam" for "Fabrikam Innovations"), and a
// name the post writes itself is right too. One taken from the recruiter's address is not. Returns the wrong name, or ''.
const ANY_COMPANY = new Set('technologies technology tech solutions solution systems labs lab software softwares services service private pvt limited ltd llp inc india the group global company by and of ai infotech innovations consulting'.split(' '));
export function wrongGreeting(body, company, post) {
  const greeted = greetedCompany(body); if (!greeted || !company) return '';
  const words = text => String(text).toLowerCase().match(/[\p{L}\p{N}]+/gu) || [], own = words(company), said = words(greeted), whole = own.join(''), short = said.join('');
  if (whole.includes(short) || short.includes(whole) || said.some(word => own.includes(word) && !ANY_COMPANY.has(word)) || short === own.map(word => word[0]).join('')) return '';
  const text = String(post || '').replace(/\S+@\S+|https?:\/\/\S+|\b[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\b\S*/gi, ' '), [first, ...rest] = [...greeted.replace(/[^\p{L}\p{N}]+/gu, '')];
  const spelled = new RegExp(`(?<![\\p{L}\\p{N}])${escaped(first)}${rest.map(letter => `[\\s.&'’-]?${letter.toLowerCase() === letter.toUpperCase() ? letter : `[${letter.toLowerCase()}${letter.toUpperCase()}]`}`).join('')}(?![\\p{L}\\p{N}])`, 'u');
  return spelled.test(text) ? '' : greeted;
}

// ---------- Is the degree still ahead? ----------
const STUDY = /b\.?\s?tech|bachelor|master|m\.?\s?tech|university|college|institute|degree|cgpa|gpa|graduat|expected|passout/i;
export function studying(candidate, today) {
  const now = new Date(today), year = now.getFullYear();
  return String(candidate || '').split('\n').some(line => STUDY.test(line) && (line.match(/\b20\d\d\b/g) || []).some(found => Number(found) > year || (Number(found) === year && /expected|pursuing/i.test(line))));
}
export const GRADUATED = /\b(?:recently|just|already|have) graduated\b|\bI graduated\b|\b(?:recent|fresh) graduate\b|\bcompleted (?:my|a|the) (?:b\.?\s?tech|bachelor|degree|master)/i;

// ---------- Wording ----------
// The same run of words in two places, such as a closing remark copied from one paragraph to the next.
const RUN = 12;
export function repeatedRun(text) {
  const words = String(text || '').match(/[\p{L}\p{N}][\p{L}\p{N}'’+#./-]*/gu) || [], seen = new Map();
  for (let at = 0; at + RUN <= words.length; at++) {
    const key = words.slice(at, at + RUN).join(' ').toLowerCase().replace(/[.]/g, '');
    if (seen.has(key) && at - seen.get(key) >= RUN) return words.slice(at, at + RUN).join(' ');
    if (!seen.has(key)) seen.set(key, at);
  }
  return '';
}
// Names such as BM25 or PostgreSQL that a letter spells unlike the resume and the job do: a model sometimes garbles one, or
// makes one up.
const EVERYDAY = /^(?:github|linkedin|leetcode|phd|btech|mtech|\d+(?:st|nd|rd|th|x|k|m|h|am|pm))$/i;
export function strangeNames(text, sources) {
  const plain = String(text || '').replace(/https?:\/\/\S+|\S+@\S+|\b[\w-]+(?:\.[\w-]+)+(?:\/\S*)?/g, ' '), parts = String(sources || '').toLowerCase().match(/[a-z0-9]+/g) || [];
  // "GPT-4" and "Fast API" are also "GPT4" and "FastAPI"; "LLMs" are more than one "LLM".
  const have = new Set(parts); parts.forEach((part, at) => { if (at) have.add(parts[at - 1] + part); });
  const known = name => have.has(name) || have.has(name.replace(/s$/, ''));
  const names = plain.match(/\b(?:[A-Za-z]+\d\w*|\d+[A-Za-z]\w*|[A-Z][a-z]+[A-Z]\w*)\b/g) || [];
  return [...new Set(names)].filter(name => !EVERYDAY.test(name) && !known(name.toLowerCase())).concat([...plain.matchAll(/\b([A-Za-z]{2,}\d+) ([A-Z])\b(?!\.)/g)].map(match => match[0]).filter(name => !known(name.toLowerCase().replace(' ', ''))));
}
// The longest run of words a letter takes over from the resume as they stand there, when it is long enough to be a copied
// bullet point.
const COPIED = 16;
export function copiedRun(text, resume) {
  const words = value => String(value || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [], own = words(resume), seen = new Set(), said = words(String(text || '').replace(/https?:\/\/\S+|\S+@\S+/g, ' '));
  for (let at = 0; at + COPIED <= own.length; at++) seen.add(own.slice(at, at + COPIED).join(' '));
  for (let at = 0; at + COPIED <= said.length; at++) if (seen.has(said.slice(at, at + COPIED).join(' '))) return said.slice(at, at + COPIED).join(' ');
  return '';
}
export const SLOGAN_NAME = /\b(?:at|with|join|joining|to|Dear)\s+(?:we(?:['’]?\s?re| are)|now|urgently)\s+hiring\b/i;

const split = text => String(text).split(/(?<=[.?!])\s+/);
const PROFILE_LINKS = /\b(?:github|linkedin|leetcode|kaggle|hackerrank|portfolio|profiles?|links?|repositor(?:y|ies))\b/i;
const POINTS = /\b(?:attach\w*|enclosed|below|following|along with|find|available|links? to)\b/i;
const LOOK = /\b(?:review|visit|see|explore|refer|view|browse|check)\b/i;
// "I have not yet worked with X" has no place in a letter: what is missing is something to learn.
export const LACKS = /\b(?:have|had) (?:not|never) (?:yet |previously )?(?:worked|used|had|been|gained|explored)\b|\b(?:have|had) (?:not|never) (?:yet|previously|so far) \w+|\b(?:lack|lacking)\b[^.]*\b(?:experience|knowledge|exposure)\b|\b(?:no|limited|little) (?:\w+ )?(?:experience|exposure|knowledge)\b/i;
// "I would be learning Python" of someone whose resume names Python: what such a sentence names must be new to them.
export function knownAlready(sentence, candidate, company = '') {
  const tail = String(sentence).match(/\blearn(?:ing)?\b(.*)$/is)?.[1] || '', own = new Set(String(company).split(/\W+/));
  const names = (tail.match(/[A-Za-z0-9][\w.+#]*/g) || []).map(word => word.replace(/\.+$/, '')).filter(word => /[A-Z]|[a-z]\d/.test(word) && !/^(?:I|AI|ML|GenAI|LLMs?)$/.test(word) && !own.has(word));
  return names.length > 0 && names.every(word => new RegExp(`(?<!\\w)${escaped(word.replace(/^([A-Z]{2,})s$/, '$1'))}s?(?!\\w)`).test(candidate)) ? [...new Set(names)] : [];
}
export const HAS_LINK = /https?:\/\/|\b[\w-]+\.(?:com|app|io|dev|in|me|org|net)\/?\S*/i;
const RESUME_ATTACHED = /\br[ée]sum[ée]\b[^.]*\b(?:attach\w*|enclosed)\b|\b(?:attach\w*|enclosed)\b[^.]*\br[ée]sum[ée]\b/i;
// "GitHub: https://… Portfolio: https://…" on lines of their own becomes a sentence with the first two; LinkedIn is in the signature.
const NOT_WORK = /linkedin\.com|leetcode\.com|hackerrank\.com|codechef\.com|codeforces\.com/i;
const LINK_LIST = /^(?:[-•*\s]*[A-Za-z][\w /&’'-]{1,40}:\s*https?:\/\/\S+[\s,;]*)+$/;
function linkSentence(text) {
  if (!LINK_LIST.test(text)) return text;
  const links = [...text.matchAll(/([A-Za-z][\w /&’'-]{1,40}):\s*(https?:\/\/[^\s,;]+)/g)].map(match => [match[1].trim(), match[2].replace(/[.]+$/, '')]), work = links.filter(([, url]) => !NOT_WORK.test(url));
  return seeWork(work.length ? work : links);
}
const seeWork = links => `My work can be seen at ${links.slice(0, 2).map(([name, url]) => `${url} (${name})`).join(' and ')}.`;
// For a post that asks for links to your work and a letter that has none: your GitHub and portfolio, as your resume or
// signature names them.
// What the signature carries already is not said again.
export function addLinks(body, sources, signature = '') {
  const urls = [...new Set(String(sources || '').match(/https?:\/\/[^\s)>\]"]+/g) || [])].map(url => url.replace(/[.,;]+$/, ''));
  const github = urls.find(url => /^https?:\/\/(?:www\.)?github\.com\/[\w-]+\/?$/i.test(url)), portfolio = String(sources || '').match(/portfolio[^\n]*?(https?:\/\/[^\s)>\]"]+)/i)?.[1]?.replace(/[.,;]+$/, '');
  const links = [github && ['GitHub', github], portfolio && portfolio !== github && ['Portfolio', portfolio]].filter(item => item && !linksTwice(item[1], signature).length), at = body.lastIndexOf('\n\n');
  if (!links.length || at < 0 || HAS_LINK.test(body)) return body;
  const closing = split(body.slice(at + 2)), thanks = closing.findIndex(sentence => /\bthank/i.test(sentence));
  closing.splice(thanks < 0 ? closing.length : thanks, 0, seeWork(links));
  return `${body.slice(0, at)}\n\n${closing.join(' ')}`;
}
// Whether a letter still reads as one after sentences were taken out of it: every paragraph keeps most of its words and its
// beginning makes sense alone. Only a sentence about what they would be learning may go as a whole paragraph.
export function standsWithout(whole, less) {
  const count = text => (text.match(/\S+/g) || []).length, left = less.split('\n\n');
  for (const paragraph of whole.split('\n\n')) {
    const own = split(paragraph).map(sentence => sentence.trim()), rest = left[0] === undefined ? [] : split(left[0]).map(sentence => sentence.trim()), kept = rest.length > 0 && rest.every(sentence => own.includes(sentence));
    if (!kept) { if (own.every(sentence => /\bbe learning\b/i.test(sentence))) continue; return false; }
    left.shift();
    if (count(rest.join(' ')) * 2 < count(paragraph) || (rest[0] !== own[0] && /^(?:these|this|those|both|they|it|also|i also|additionally|furthermore|moreover)\b/i.test(rest[0]))) return false;
  }
  return !left.length;
}
// The town a job is in, as the opening of a letter may name it: one the post gives as its place, or a well-known one.
const TOWNS = 'Ahmedabad|Bangalore|Bengaluru|Bhopal|Bhubaneswar|Chandigarh|Chennai|Coimbatore|Dehradun|Delhi|New Delhi|Delhi NCR|Faridabad|Ghaziabad|Goa|Greater Noida|Gurgaon|Gurugram|Hyderabad|Indore|Jaipur|Kanpur|Kochi|Kolkata|Lucknow|Mangalore|Mohali|Mumbai|Navi Mumbai|Mysore|Mysuru|Nagpur|Nashik|Noida|Patna|Pune|Raipur|Ranchi|Surat|Thane|Thiruvananthapuram|Trivandrum|Udaipur|Vadodara|Vijayawada|Visakhapatnam'.split('|');
function inTown(jobText) {
  const towns = [...String(jobText).matchAll(/(?:\b(?:[Ll]ocation|LOCATION)\s*[:–-]|📍)[ \t]*(?:(?:[Ll]ocation|LOCATION)\s*[:–-][ \t]*)?([A-Z][\p{L}]+(?: [A-Z][\p{L}]+)?)/gu)].map(match => match[1]).filter(town => !/^(?:remote|india|hybrid|on|work|anywhere|online)$/i.test(town));
  return new RegExp(`,?\\s+(?:based\\s+)?in\\s+(?:${[...towns, ...TOWNS].map(escaped).join('|')})(?:,\\s+[A-Z][\\p{L}]+)?(?=[\\s,.])`, 'u');
}
const openingOf = paragraphs => /^dear\b/i.test(paragraphs[0] || '') ? 1 : 0;
// What of the mistakes below a letter still has. A letter from before is read for them too, so both use the same rules.
const PAGES_ATTACHED = sentence => /\b(?:attach\w*|enclosed)\b/i.test(sentence) && /\b(?:github|linkedin|leetcode|kaggle|hackerrank|portfolio|profiles)\b/i.test(sentence) && !HAS_LINK.test(sentence);
export function smallMistakes(body, { jobText = '' } = {}) {
  const text = String(body || ''), paragraphs = text.split('\n\n'), notes = [], place = (paragraphs[openingOf(paragraphs)] || '').match(inTown(jobText))?.[0].replace(/^[,\s]+/, '');
  if (readAI(text) !== text) notes.push('The letter writes “Al”, with a small L, where it means “AI”.');
  if (calmTitles(text) !== text) notes.push('The letter writes a job title in capital letters.');
  if (place) notes.push(`The opening says where the job is (“${place}”). Leave the place out.`);
  if (split(text).some(PAGES_ATTACHED)) notes.push('The letter says that your profile pages are attached. Only your resume is.');
  if (!/\bthank/i.test(text)) notes.push('The letter does not close with thanks.');
  return notes;
}
// Small mistakes a model makes again and again, put right without asking it: a slogan as the company, "Al" for "AI", a title in
// capitals, the town of the job, and a closing that says profile pages are attached. Every letter ends with the resume and a
// thank-you.
export function polish(body, { jobText = '', resume = true } = {}) {
  const paragraphs = calmTitles(readAI(body)).replace(/(\bbe learning\b[^.]*?),? (?:as|since|because|which|where) [^.]*\b(?:not|never|no|limited|new to)\b[^.]*\./gi, '$1.').replace(/(^|[.\n]\s*)I would be learning (?![^.]*\b(?:role|position|internship|team)\b)/g, '$1In this role I would be learning ').replace(/(^|[.\n]\s*)(?:The|A copy of my) (r[ée]sum[ée]) is (attached|enclosed)/g, '$1My $2 is $3').replace(/\s+(?:at|with)\s+(?:we(?:['’]?\s?re| are)|now|urgently)\s+hiring\b/gi, '').split('\n\n').map(text => linkSentence(text.trim())).filter(Boolean);
  if (paragraphs.length < 3) return paragraphs.join('\n\n');
  const opening = openingOf(paragraphs); paragraphs[opening] = paragraphs[opening].replace(inTown(jobText), '');
  const last = paragraphs.length - 1;
  for (const at of [last - 1, last]) if (at > 1) paragraphs[at] = split(paragraphs[at]).filter(sentence => !(PROFILE_LINKS.test(sentence) && (POINTS.test(sentence) || LOOK.test(sentence)) && !HAS_LINK.test(sentence))).join(' ');
  // A long last paragraph is still about the person's work, so the closing becomes one of its own.
  const long = paragraphs[last].split(/\s+/).length > 60, closing = long ? '' : paragraphs[last], rest = (long ? paragraphs : paragraphs.slice(0, last)).filter(Boolean);
  // "My resume is attached." in a paragraph of its own belongs to the closing.
  const alone = closing && rest.length > 2 && RESUME_ATTACHED.test(rest.at(-1)) && rest.at(-1).split(/\s+/).length < 20 ? rest.pop() : '';
  const attached = alone || (resume && !RESUME_ATTACHED.test([...rest, closing].join(' ')) ? 'My resume is attached for your review.' : '');
  const thanks = /\bthank/i.test(`${rest.at(-1)} ${closing}`) ? '' : 'Thank you for your time and consideration.';
  return [...rest, [attached, closing, thanks].filter(Boolean).join(' ')].filter(Boolean).join('\n\n');
}
