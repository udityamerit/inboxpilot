// Is this really a company, or a role? Posts open with slogans ("🚀 We're Hiring", "Join our team") and praise the people
// they look for ("talented", "passionate individuals"), and a small model or a layout pattern can take those words for a
// name. Code turns such a reading away; an empty name is better than a wrong one.

const SYMBOLS = /[\p{Extended_Pictographic}\p{Emoji_Modifier}\u200D\uFE0F\u20E3]+/gu;
// Posts write names in styled letters (𝗗𝗲𝘃𝗢𝗽𝘀), which are read as plain ones.
const tidy = value => String(value || '').normalize('NFKC').replace(SYMBOLS, ' ').replace(/\[(?:link|image|form link|short link)\b[^\]]*\]?/gi, ' ').replace(/\s+/g, ' ').replace(/^[\s"'“”‘’*•·|\-–—:!#>]+|[\s"'“”‘’*•·|.,;:!#\-–—]+$/g, '').trim();

const SLOGAN = /\b(?:we['’]?\s?(?:re|are)|now hiring|(?:is|are) hiring|urgent(?:ly)?|hiring (?:alert|now|update|drive|for|post)|join (?:us|our)|(?:exciting|great|golden|amazing|new) (?:hiring|opportunit(?:y|ies)|news|team|openings?|requirements?))\b|^(?:hiring|we|our|your|you|the team|opportunit(?:y|ies)|openings?|vacanc(?:y|ies)|job (?:alert|opening|opportunity|description|post)|internship(?:s| alert| opportunity)?|off-?campus|on-?campus|company|organi[sz]ation|about us|dear|hello|hi|greetings|god bless you|important|urgent|update|apply(?: now)?|not (?:mentioned|specified|given|available)|n\/?a|none|unknown|null|confidential)$/i;
const DESCRIBING = /^(?:(?:a|an|the|some|our|few|several|multiple|highly|very|and|&|,|talented|passionate|motivated|self-?motivated|enthusiastic|skilled|dynamic|experienced|driven|energetic|dedicated|hard-?working|bright|young|curious|aspiring|exceptional|ambitious|proactive|detail-?oriented|result-?oriented|brilliant|innovative|awesome)[\s,]+)+/i;
const ONLY_DESCRIBING = /^(?:talented|passionate|motivated|self-?motivated|enthusiastic|skilled|dynamic|experienced|driven|creative|energetic|dedicated|hard-?working|bright|young|smart|curious|aspiring|exceptional|ambitious|proactive|fresh|brilliant|innovative|awesome)$/i;
const PEOPLE = /^(?:individuals?|people|persons?|candidates?|students?|freshers?|graduates?|minds?|professionals?|talents?|members?|someone|folks?|team ?mates?|interns?(?= who)|applicants?|you|multiple (?:roles|positions)|various (?:roles|positions)|roles?|positions?|openings?|opportunit(?:y|ies)|hiring|jobs?|not (?:mentioned|specified|given)|n\/?a|none|unknown|null)(?:$|[\s,]+(?:who|with|to|for|and|having|that|from|in|like)\b)/i;

// A sentence, a requirement or a cut-off phrase taken for a name: "Start your career", "Write solid Python and have worked",
// "candidates passionate about research in". A title that ends in what the person would be ("Build and Release Engineer") stays.
const SENTENCE = /\?|!|\b(?:start|build|launch|kick-?start|grow|shape|boost) your\b|\b(?:passionate|enthusiastic|curious|excited) about\b|\b(?:in|at|for|with|and|or|to|of|the|by)$|^(?:write|build|develop|design|create|deploy|work)\b.*\b(?:have|has|with|to|using)\b|^(?:have|has|must|should|you|your|ability|able|solid|strong|proven|hands-on|experienced? (?:in|with)|knowledge|understanding|familiar|proficien\w+|apply|send|share)\b.*\b(?:and|have|has|with|in|to|using|of)\b/i;
const ENDS_AS_TITLE = /\b(?:intern(?:ship)?|trainee|engineer(?:ing)?|developer|analyst|scientist|designer|architect|consultant|associate|manager|administrator|tester|programmer|researcher|specialist|executive|lead|sde|sdet|automation)s?(?: *\([^)]*\))?$/i;

// A label, a place, a table row, a line of a letter's footer or half of a bracket: words around a company, not its name.
const NOT_A_COMPANY = /^(?:subject|location|venue|address|from|to|cc|date|sent|re|fwd?|website)\s*:|^(?:follow|connect with) us\b|^base!|^>|^\p{Emoji}?\s*\d[\d.,]*$|\b(?:openings?|opportunit(?:y|ies)|registrations?)\b|\b(?:is|are|was|were|will|be)$|\bfollow us\b/iu;
const PLACE = /^\s*\p{Emoji_Presentation}?\s*📍/u;
const halfBracket = text => (text.match(/[([]/g) || []).length !== (text.match(/[)\]]/g) || []).length;
export function companyName(value) {
  const name = tidy(value).replace(/\s+(?:in|at|for|with|and|or|to|of|the|by)$/i, '');
  if (PLACE.test(String(value || '')) || NOT_A_COMPANY.test(name) || halfBracket(name)) return '';
  if (/^(?:we['’]?\s?(?:re|are) )?hiring\b|\?|\b(?:or|and have|and has)\b/i.test(name)) return '';
  return name.length >= 2 && /\p{L}/u.test(name) && !SLOGAN.test(name) && !ONLY_DESCRIBING.test(name) ? name : '';
}
// A role says what the person would be ("Data Analyst", "Trainee") or names a field of work ("Digital Marketing"). Without
// either it is something else that stood where a role was expected: "Work From Office", "6 months", "Selection Process".
const JOB_WORD = /\b(?:interns?|internships?|trainees?|traineeship|apprentices?|apprenticeship|freshers?|associates?|assistants?|sde|sdet|sre|swe|dba|cto|ceo|hod|heads?|leads?|secretar(?:y|ies)|attorneys?|coach|cooks?|barista|hosts?|hostess|stewards?|staff|crew|faculty|fellows?|fellowship|nurses?|chefs?|clerks?|cashiers?|agents?|guards?|pilots?|tutors?|interpreters?|full[- ]?stack|[a-z]{3,}(?:eer|yst|ist|ian|ician|ant|ive|tect|per|cher|ger|ner|ter|der|ver|ser|cer|ker|yer|her|tor|sor|or)s?)\b/i;
const NOT_JOB_WORD = /\b(?:offers?|computers?|centers?|winters?|summers?|septembers?|octobers?|novembers?|decembers?|numbers?|members?|registers?|letters?|orders?|matters?|papers?|powers?|chapters?|semesters?|quarters?|headquarters|masters?|bachelors?|newsletters?|containers?|servers?|routers?|filters?|parameters?|clusters?|posters?|banners?|folders?|headers?|footers?|users?|customers?|consumers?|joiners?|starters?|makers?|togethers?|whethers?|eithers?|neithers?|others?|anothers?|furthers?|rathers?|afters?|unders?|overs?|nevers?|evers?|howevers?|hers?|theirs?|pers?|supers?|propers?|uppers?|majors?|minors?|priors?|floors?|doors?|poors?|fors?|ors?|nors?|sectors?|factors?|vectors?|errors?|mirrors?|colors?|humors?|honors?|monitors?|importants?|relevants?|significants?|instants?|constants?|restaurants?|plants?|grants?|wants?|fives?|lives?|gives?|drives?|actives?|natives?|creatives?|innovatives?|collaboratives?|competitives?|comprehensives?|interactives?|extensives?|intensives?|effectives?|objectives?|initiatives?|alternatives?|perspectives?|archives?|receives?|generatives?|lists?|exists?|assists?|consists?|resists?|shortlists?|wishlists?|checklists?|twists?|delivers?|discovers?|covers?|answers?|considers?|remembers?|enters?|refers?|prefers?|transfers?|differs?|careers?|peers?|fevers?|rivers?|silvers?|genders?|tenders?|wonders?|reminders?|borders?|corners?|dinners?|inners?|manners?|winners?|partners?|strongers?|biggers?|longers?|dangers?|fingers?|passengers?|triggers?|messengers?|waters?)\b/gi;
const FIELD_WORD = /\b(?:marketing|design|science|learning|development|engineering|sales|finance|accounting|accounts|operations|testing|support|research|resources|human resources|hr|qa|security|cybersecurity|writing|content|analytics|automation|consulting|logistics|procurement|administration|teaching|nursing|devops|mlops|strategy|recruitment|networking|programming|editing|animation|photography|law|legal|audit|banking|infrastructure|data|product|ux|ui)$/i;
const RUNNING_TEXT = /\b(?:to|by|from|your|you|we|is|are|was|were|will|be|if|who|get|gain|gains|have|has|this|that|not|no)\b/i;
const TIDY_END = /\s+(?:in|at|for|with|and|or|to|of|the|by|on|&)$/i;
function namesAJob(role) {
  const said = role.replace(NOT_JOB_WORD, ' ');
  return JOB_WORD.test(said) || (FIELD_WORD.test(role) && !RUNNING_TEXT.test(role) && role.split(' ').length <= 6);
}
// "talented Full Stack Developers" is a role with praise in front; "talented" or "passionate individuals" is none.
export function roleName(value) {
  const plain = tidy(value), role = tidy(plain.replace(DESCRIBING, '').replace(/\b((?:intern|trainee|fresher|engineer|developer|analyst|scientist|designer|associate|executive)s?) (?:with|having|who|for|to|passionate|interested|skilled)\b.*$/i, '$1')).replace(TIDY_END, '');
  if (halfBracket(role) || /^(?:subject\s*:|(?:if|when|while|as|all|any|only|for)\b)/i.test(plain) || !namesAJob(role)) return '';
  if (SENTENCE.test(role) && !ENDS_AS_TITLE.test(role)) return '';
  return role.length >= 2 && /\p{L}/u.test(role) && !ONLY_DESCRIBING.test(role) && !PEOPLE.test(role) && !/\b(?:we['’]?\s?re|we are) hiring\b/i.test(role) ? role : '';
}

const EMAIL = /[^\s@<>()[\]]+@[^\s@<>()[\]]+/g;
const SUFFIX = new Set(['com', 'co', 'org', 'net', 'ac', 'edu', 'gov', 'res', 'ind', 'firm', 'gen', 'in', 'io', 'ai', 'uk', 'us']);
const NOT_NAMES = new Set(['gmail', 'googlemail', 'outlook', 'hotmail', 'yahoo', 'rediffmail', 'icloud', 'protonmail', 'proton', 'live', 'mail', 'email', 'careers', 'career', 'jobs', 'talent', 'hiring', 'hr', 'recruit', 'recruitment']);
// The company a post names in its own words when its recruiter's address is at that company: "GammaEdge" for
// hr@gammaedge.io, "Nimbus Analytics" for talent@nimbusanalytics.com. '' when the post never writes it.
export function companyFromAddress(text, email) {
  const labels = String(email || '').toLowerCase().split('@')[1]?.split('.') || [];
  const label = labels.filter((part, index) => index < labels.length - 1 && !SUFFIX.has(part) && !NOT_NAMES.has(part)).at(-1)?.replace(/[^a-z0-9]/g, '') || '';
  if (label.length < 4) return '';
  const spelled = [...label].join("[\\s.&'’-]?");
  const found = String(text || '').replace(EMAIL, ' ').match(new RegExp(`(?<![\\p{L}\\p{N}/.@-])${spelled}(?![\\p{L}\\p{N}@]|\\.[a-z]{2,})(?:[ \\t]+(?:technologies|technology|solutions|systems|labs|software|services|analytics|private|pvt\\.?|limited|ltd\\.?|llp|inc\\.?)(?![\\p{L}]))*`, 'iu'));
  return found ? tidy(found[0]) : '';
}

const ROLE_NOUN = '(?:intern(?:ship)?|trainee|engineer|developer|analyst|scientist|designer|architect|consultant|associate|manager|administrator|tester|programmer|researcher|specialist|executive|sde|sdet)s?';
// A role a post names when no layout gave it: "… looking for talented Full Stack Developers …". The words just before the
// noun count only when they are written as a title.
export function roleFromText(text) {
  for (const match of String(text || '').matchAll(new RegExp(`((?:(?:[A-Z][\\w+#./-]*|&|of|and|in|AI/ML)[ \\t]+){0,4})(${ROLE_NOUN})\\b(?:[ \\t]+(?:Intern|Internship|Trainee)\\b)?`, 'gi'))) {
    const words = match[0].split(/\s+/), noun = words.findIndex(word => new RegExp(`^${ROLE_NOUN}$`, 'i').test(word));
    let start = noun;
    while (start > 0 && /^(?:[A-Z][\w+#./-]*|&)$/.test(words[start - 1]) && !/^(?:We|Our|The|A|An|Hiring|For|Is|Are|As|Your|Join|Dear|Hello|Apply)$/i.test(words[start - 1])) start--;
    const role = roleName(words.slice(start).join(' '));
    if (role && role.split(' ').length > 1) return role;
  }
  return '';
}
