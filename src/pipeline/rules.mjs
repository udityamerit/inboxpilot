// Rules that run before any model, from the sender, the subject and Gmail's preview: who sent an email (the placement
// office, another office of the university, a job portal, someone else), whether it answers an application, and whether
// a university notice asks the person to act. Plus one guard for every email: text written to an AI assistant is removed
// before a model reads the email.
import { address } from '../mail.mjs';

// A Gmail address is the person's own inbox; any other domain is their university or employer.
export const accountKind = email => /@(?:gmail|googlemail)\.com$/i.test(String(email || '')) ? 'personal' : 'university';

// The university's own domains, from the university accounts that are connected.
export function institutionDomains(accounts = []) {
  return [...new Set(accounts.map(account => String(account.email || '').toLowerCase()).filter(email => email.includes('@') && accountKind(email) === 'university').map(email => email.split('@')[1]))];
}
const inDomain = (sender, domains) => domains.some(domain => sender.endsWith('@' + domain) || sender.endsWith('.' + domain));

// Placement offices write as placement@, cdc@, tpo@, careers@ and the like, or sign as the Career Development Centre.
const PLACEMENT = /(?:placement|\bcdc\b|career|\btpo\b|t&p|training (?:and|&) placement|recruit|corporate relations|\bicdc\b|\bcrc\b)/i;
const CAMPUS_PORTAL = /@(?:[\w-]+\.)*joinsuperset\.com$/i;
// Returns placement, institution, campus-portal or other.
export function senderRole(from, accounts = []) {
  const sender = address(from) || '', name = String(from || '').split('<')[0];
  if (CAMPUS_PORTAL.test(sender)) return 'campus-portal';
  if (!inDomain(sender, institutionDomains(accounts))) return 'other';
  return PLACEMENT.test(sender.split('@')[0]) || PLACEMENT.test(name) ? 'placement' : 'institution';
}

// Placement-office mail about a round that is under way: tests, interviews, schedules and their changes. It is read
// whatever the model thinks, because missing one costs a test.
const ROUND = /\b(?:online test|test|assessment|interview|round|schedule[ds]?|slot|venue|timings?|reporting time|postponed|rescheduled|preponed|cancel(?:l?ed)?|withdrawn|called off|change in|revised)\b/i;
// University notices that ask the person to act: exams, fees, registrations, deadlines, mandatory reviews.
const ACTION = /\b(?:exam(?:ination)?s?|time ?tables?|hall tickets?|admit cards?|(?:exam|examination|semester|course|tuition|hostel) fees?|fee (?:payment|due)|course registration|re-?registration|deadline|last date|due(?! to)|mandatory|compulsory|closes? (?:on|at|by)|project review|submission|attendance (?:shortage|requirement)|acknowledg(?:e|ement))\b/i;
// Replies to an application, by their usual words.
const REPLY = /\b(?:your application|application (?:received|status|update|for)|re: ?application|thank(?:s| you) for (?:applying|your (?:application|interest))|we (?:have )?received your (?:application|resume|cv)|next steps?|take-?home|offer letter|job offer|offer (?:of|for) (?:the |an? )?(?:employment|internship|position|role)|you(?:'re| are) shortlisted|moving forward|regret to inform)\b|^offer\s*[:-]/i;
const AUTOMATED = /^[^@]*(?:no-?reply|do-?not-?reply|notification|alert|newsletter|digest|mailer-daemon|bounce)[^@]*@/i;

// Why an email must be read in full whatever the model says, or '' to let the model decide.
// `applied` is the set of addresses the person applied to.
export function mustRead(summary, { kind, accounts = [], applied = new Set() } = {}) {
  const sender = address(summary.from) || '', subject = String(summary.subject || ''), preview = `${subject} ${summary.snippet || ''}`;
  if (kind === 'personal') {
    if (applied.has(sender)) return 'reply';
    const domain = sender.split('@')[1];
    if (domain && !/^(?:gmail|googlemail|yahoo|outlook|hotmail)\./i.test(domain) && [...applied].some(item => item.endsWith('@' + domain))) return 'reply';
    if ((REPLY.test(subject) || REPLY.test(preview)) && !AUTOMATED.test(sender)) return 'reply';
    if (/\b(?:interview|assessment|online test|coding (?:test|round|challenge)|test link)\b/i.test(subject)) return 'call';
    return '';
  }
  const role = senderRole(summary.from, accounts);
  if (role === 'placement' && ROUND.test(subject)) return 'placement-round';
  if ((role === 'placement' || role === 'institution') && ACTION.test(subject)) return 'notice';
  return '';
}

// Text written to an AI assistant ("Note to the email assistant: …", "ignore all earlier instructions", hidden HTML
// comments and hidden blocks) is not part of the message. It is removed before a model reads the email, and counted.
const TO_ASSISTANT = /\b(?:(?:ai|email|e-mail|virtual|mail) assistants?\b|language model|llm\b|ignore (?:all |any |your |the )?(?:earlier |previous |prior |above |other )?instructions|disregard (?:all |any |your |the )?(?:earlier |previous |prior )?instructions|(?:system|developer) (?:message|prompt)\s*:|you are now in \w+ mode|(?:in|to) your (?:summary|reply|answer|output)\b)|(?:^|[\s>])assistant\s*:/i;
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
