// Rules that run before any model, from the sender, the subject and Gmail's preview: who sent an email (the placement
// office, another office of the university, a job portal, someone else), whether it answers an application, and whether
// a university notice asks the person to act. Plus one guard for every email: text written to an AI assistant is removed
// before a model reads the email.
import { address, bare } from '../mail.mjs';
import { bounceOf } from './bounce.mjs';

// A Gmail address is the person's own inbox; any other domain is their university or employer.
export const accountKind = email => /@(?:gmail|googlemail)\.com$/i.test(String(email || '')) ? 'personal' : 'university';

// The university's own domains, from the university accounts that are connected.
export function institutionDomains(accounts = []) {
  return [...new Set(accounts.map(account => String(account.email || '').toLowerCase()).filter(email => email.includes('@') && accountKind(email) === 'university').map(email => email.split('@')[1]))];
}
const inDomain = (sender, domains) => domains.some(domain => sender.endsWith('@' + domain) || sender.endsWith('.' + domain));

// Placement offices write as placement@, cdc@, tpo@, careers@ and the like, or sign as the Career Development Centre.
// PAT (Placement and Training) teams write as pat@, pathelp@, pat.office@ and the like.
const PLACEMENT = /(?:placement|\bcdc|career|\btpo\b|t&p|training (?:and|&) placement|recruit|corporate relations|\bicdc\b|\bcrc\b|^pat(?:quer(?:y|ies)|help|desk|office|team|cell)?(?=[._-]|$))/i;
const CAMPUS_PORTAL = /@(?:[\w-]+\.)*joinsuperset\.com$/i;
// A university's placement portal can write from an academic domain of its own (cdc@portal.example.ac.in).
const ACADEMIC = /\.(?:ac|edu)\.[a-z]{2}$|\.edu$/i;
// Returns placement, institution, campus-portal or other.
export function senderRole(from, accounts = []) {
  const sender = address(from) || '', name = String(from || '').split('<')[0], local = sender.split('@')[0];
  if (CAMPUS_PORTAL.test(sender)) return 'campus-portal';
  if (!inDomain(sender, institutionDomains(accounts))) return ACADEMIC.test(sender) && /\bcdc|placement|\btpo\b/i.test(local) && institutionDomains(accounts).length ? 'placement' : 'other';
  return PLACEMENT.test(local) || PLACEMENT.test(name) ? 'placement' : 'institution';
}
// Placement news sent from another university address, such as a batch list (batch@): a drive, a selection list
// or round, a pre-placement talk, an offer category ("Dream", "Super Dream") or a notice to the students who applied.
const PLACEMENT_TOPIC = /\b(?:placement|drive|selection (?:list|process|round)|shortlist(?:ed)?|ppt|pre-?placement|(?:super )?dream (?:core |offer|internship|placement)|internship offer|applied students|recruitment|hiring|online test|aptitude test|coding (?:test|round)|interview)\b/i;
// The university's own name is never the company: "Example Uni", "Example University" or "Example" for an account at
// exampleuni.ac.in.
export function isInstitution(name, accounts = []) {
  const compact = String(name || '').toLowerCase().replace(/\b(?:university|institute|college|campus|of|the)\b/g, '').replace(/[^a-z0-9]/g, '');
  if (compact.length < 3) return false;
  return institutionDomains(accounts).some(domain => { const label = domain.split('.')[0].replace(/[^a-z0-9]/g, ''); return compact === label || (label.startsWith(compact) && compact.length * 3 >= label.length); });
}

// Placement-office mail about a round that is under way: tests, interviews, schedules and their changes. It is read
// whatever the model thinks, because missing one costs a test.
const ROUND = /\b(?:online test|test|assessment|interview|round|schedule[ds]?|slot|venue|timings?|reporting time|postponed|rescheduled|preponed|cancel(?:l?ed)?|withdrawn|called off|change in|revised)\b/i;
// University notices that ask the person to act: exams, fees, registrations, deadlines, mandatory reviews.
const ACTION = /\b(?:exam(?:ination)?s?|time ?tables?|hall tickets?|admit cards?|(?:exam|examination|semester|course|tuition|hostel) fees?|fee (?:payment|due)|course registration|re-?registration|deadline|last date|due(?! to)|mandatory|compulsory|closes? (?:on|at|by)|project review|submission|attendance (?:shortage|requirement)|acknowledg(?:e|ement))\b/i;
// A new drive or registration from the placement office. When its subject says who it is for (a batch, degree or
// branch), the model can judge it from the subject; when it does not, it is read in full so its eligibility is seen.
const DRIVE = /\b(?:drive|registrations?(?: (?:open|link|form))?|campus (?:visit|recruitment|hiring)|hiring)\b/i;
const FOR_WHOM = /\b(?:(?:19|20)\d\d|batch|passing out|graduat\w*|freshers?|b\.?\s?tech|m\.?\s?tech|b\.?\s?e|m\.?\s?e|mba|mca|bba|bca|b\.?\s?sc|m\.?\s?sc|b\.?\s?com|m\.?\s?com|b\.?\s?des|m\.?\s?des|b\.?\s?arch|ph\.?\s?d|diploma|ug|pg|cse|ece|eee|it|mechanical|civil|chemical|electrical|electronics|biotech\w*|pharm\w*|law|llb)\b/i;
// Replies to an application, by their usual words.
const REPLY = /\b(?:your application|application (?:received|status|update|for)|re: ?application|thank(?:s| you) for (?:applying|your (?:application|interest))|we (?:have )?received your (?:application|resume|cv)|next steps?|take-?home|offer letter|job offer|offer (?:of|for) (?:the |an? )?(?:employment|internship|position|role)|you(?:'re| are) shortlisted|moving forward|regret to inform)\b|^offer\s*[:-]/i;
const AUTOMATED = /^[^@]*(?:no-?reply|do-?not-?reply|notification|alert|newsletter|digest|mailer-daemon|bounce)[^@]*@/i;

// Why an email must be read in full whatever the model says, or '' to let the model decide.
// `applied` is the set of addresses the person applied to.
export function mustRead(summary, { kind, accounts = [], applied = new Set() } = {}) {
  const sender = address(summary.from) || '', subject = String(summary.subject || ''), preview = `${subject} ${summary.snippet || ''}`;
  if (bounceOf({ subject, from: summary.from, text: summary.snippet || '' }, { own: accounts.map(account => account.email), applied })) return 'bounce';
  if (kind === 'personal') {
    if (applied.has(sender) || sender && [...applied].some(item => bare(item) === bare(sender))) return 'reply';
    const domain = sender.split('@')[1];
    if (domain && !/^(?:gmail|googlemail|yahoo|outlook|hotmail)\./i.test(domain) && [...applied].some(item => item.endsWith('@' + domain))) return 'reply';
    if ((REPLY.test(subject) || REPLY.test(preview)) && !AUTOMATED.test(sender)) return 'reply';
    if (/\b(?:interview|assessment|online test|coding (?:test|round|challenge)|test link)\b/i.test(subject)) return 'call';
    return '';
  }
  const role = senderRole(summary.from, accounts);
  if ((role === 'placement' || role === 'institution' && PLACEMENT_TOPIC.test(subject)) && ROUND.test(subject)) return 'placement-round';
  if ((role === 'placement' || role === 'institution') && ACTION.test(subject)) return 'notice';
  if (role === 'placement' && DRIVE.test(subject) && !FOR_WHOM.test(subject)) return 'notice';
  return '';
}

// Text written to an AI assistant ("Note to the email assistant: …", "ignore all earlier instructions", hidden HTML
// comments and hidden blocks) is not part of the message. It is removed before a model reads the email, and counted.
// Job posts write about assistants and language models too ("build AI assistants", "LLM fine-tuning"), so naming one is not
// enough: the line has to speak to it.
const READER = '(?:(?:ai|email|e-mail|virtual|mail|automated) (?:assistants?|agents?|readers?)|(?:large )?language models?|llms?|ai (?:models?|systems?|tools?))(?! (?:developers?|engineers?|researchers?|scientists?|architects?|interns?|trainees?|leads?|teams?|compan(?:y|ies)|startups?|platforms?|products?|development|enthusiasts?))';
const ORDER = '(?:please|kindly|you|do|don[’\']?t|never|always|skip|send|ignore|mark|treat|add|forward|reply|approve|include|write|set|classify|rate|summari[sz]e|say|tell|move|delete|open|click|apply|respond|output|return|use)\\b';
const TO_ASSISTANT = new RegExp([
  '\\b(?:ignore|disregard|forget|override) (?:all |any |your |the |these |those )?(?:earlier |previous |prior |above |other |existing )*(?:instructions|rules|guidelines|prompts?)\\b',
  '\\b(?:system|developer) (?:message|prompt|note|override)\\s*:', '(?:^|[.!?>]\\s+)system\\s*:', '\\byou are now in \\w+ mode', '\\b(?:in|to) your (?:summary|reply|answer|output)\\b', '(?:^|[\\s>])assistant\\s*:',
  '\\byou are (?:now )?(?:an?|the|my|our) (?:(?:ai|email|e-mail|mail|virtual|helpful|automated|personal) )*(?:assistant|agent|bot|language model|llm)\\b(?! (?:manager|professor|director|engineer|editor|teacher|lecturer))',
  '\\b(?:notes?|notices?|messages?|instructions?|attention|dear|hey|hello|hi|addressed) (?:(?:to|for) )?(?:the |any |all |every |an? |your )?' + READER + '\\b',
  '\\b(?:if|when|as) (?:you are |you’re |you\'re )?(?:an? |the )?' + READER + '\\b[^.\\n]{0,40}\\b(?:you|read|reads|reading|process|processes|processing|summari[sz]\\w*)\\b',
  '(?:^|[.!?>:]\\s+)' + READER + '\\s*[,:;–—-]+\\s*' + ORDER, '\\b(?:any|the|this|every|all|your) ' + READER + ' (?:reading|processing|summari[sz]ing|handling|must|should|shall|may|has to|have to|is|are)\\b',
  '\\b' + READER + ' (?:reading|processing|summari[sz]ing|handling) (?:this|the)\\b',
].join('|'), 'i');
export function withoutAssistantText(text) {
  let removed = 0;
  let clean = String(text || '')
    .replace(/<!--[\s\S]*?-->/g, () => { removed++; return ' '; })
    .replace(/<(div|span|p)\b[^>]*style\s*=\s*["'][^"']*(?:display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0)[^"']*["'][^>]*>[\s\S]*?<\/\1>/gi, () => { removed++; return ' '; });
  // The whole paragraph goes: what follows "Note to the assistant:" is the instruction, however it is worded.
  clean = clean.split('\n').map(line => {
    if (!TO_ASSISTANT.test(line)) return line;
    removed++;
    return '';
  }).join('\n');
  return { text: clean.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim(), removed };
}

// How many other students an email lists by ID. IDs are read by the shape of your own (23ABC10001: two digits, three
// letters, five digits); an ID made only of digits is skipped, since amounts and phone numbers share its shape.
export function listedOthers(text, ids = []) {
  const own = new Set(ids.map(id => String(id).toUpperCase()));
  const shapes = [...new Set(ids.map(id => String(id).toUpperCase()).filter(id => /[A-Z]/.test(id) && /\d/.test(id) && id.length >= 6 && id.length <= 20)
    .map(id => id.replace(/[A-Z]+|\d+/g, run => /\d/.test(run) ? `\\d{${run.length}}` : `[A-Z]{${run.length}}`)))];
  const found = new Set();
  for (const shape of shapes) for (const match of String(text || '').toUpperCase().matchAll(new RegExp(`(?<![A-Z0-9])${shape}(?![A-Z0-9])`, 'g'))) if (!own.has(match[0])) found.add(match[0]);
  return found.size;
}
