// The eleven checks between a written application and an automatic send. The model proposes; these decide. They are plain
// code: each returns whether it passed and, if not, why, in words shown under Applications to review.
//
// The first five depend on the email and are judged once, when the application is prepared (emailChecks). The other six
// depend on the moment and are judged when it is prepared and again right before it is sent (decide). Quiet hours and
// the time between two sends only delay an application; every other check holds it for you.
import { AppError } from '../errors.mjs';
import { address, hash } from '../mail.mjs';
import { isCloudModel } from '../cloud.mjs';
import { isFreeMail, scamSigns } from '../pipeline/genuine.mjs';
import { companyKey, sameCompany } from '../pipeline/link.mjs';
import { institutionDomains, senderRole } from '../pipeline/rules.mjs';
import { automatedSender } from '../pipeline/senders.mjs';
import { asksByEmail } from '../pipeline/structure.mjs';
import { hubOf } from '../profile/hub.mjs';
import { preferenceConflict, sameRole } from '../profile/match.mjs';
import { quietUntil, sameDay } from './hours.mjs';
import { canDraft, canSend, isPersonal } from './routing.mjs';

export const GATES = {
  asks: 'The email asks for applications by email',
  recipient: 'The address is in the email and belongs to a recruiter',
  scam: 'No sign of a scam',
  eligible: 'You meet the criteria',
  fit: 'The job fits you well enough',
  letter: 'The letter passed every check and the resume is approved',
  duplicate: 'You have not applied for this already',
  limits: 'Within your daily limit',
  account: 'It goes out from your personal Gmail',
  rules: 'Your profile and rules have not changed',
  quiet: 'Outside quiet hours',
};
export const SEND_GAP = 3 * 60000;
export const APPLIED_DAYS = 90;
const DAY = 86400000;

// ---------- Manual or Automatic ----------
// Where a job came from: the placement office and the campus portal, or a recruiter who wrote to you.
export const sourceOf = (from, accounts) => ['placement', 'institution', 'campus-portal'].includes(senderRole(from, accounts)) ? 'placement' : 'recruiter';
export function modeFor(settings, source) {
  const own = settings.sources?.[source];
  return own === 'manual' || own === 'automatic' ? own : settings.applications === 'automatic' ? 'automatic' : 'manual';
}
export const anyAutomatic = settings => ['recruiter', 'placement'].some(source => modeFor(settings, source) === 'automatic');

// What has to be in place before anything may be sent without asking you, by Automatic or by a routine. Every application
// still has to pass all eleven checks.
export function readyToSend(state, settings, before = 'you switch to Automatic') {
  const fail = message => { throw new AppError('AUTOMATIC_SETUP', message); };
  if (!state.profile.confirmed || state.profile.reviewPending) fail(`Confirm your profile before ${before}.`);
  if (!settings.model) fail(`Choose a model for scanning before ${before}.`);
  if (!state.attachments.some(file => file.approved)) fail(`Approve a resume before ${before}.`);
  if (!state.accounts.some(account => canDraft(account) && account.enabled !== false)) fail(`Connect your personal Gmail and allow drafts and sending before ${before}.`);
  if (isCloudModel(settings.model) && !settings.automaticCloud) fail('You use an online model. Allow automatic sending with an online model under Application rules, or choose a model on this computer.');
}

// What an automatic send rests on: your profile, your signature and your own rules about who may be written to. Changing
// any of them sends every application that is still waiting back to you.
export const ruleHash = (settings, profile) => hash({ onlyTo: settings.onlyTo || [], blocked: settings.blocked || [], signature: settings.signature || '', automaticCloud: !!settings.automaticCloud, profile });

// ---------- Reading the post ----------
const SHORT_LINK = /(?:https?:\/\/)?\b(?:bit\.ly|tinyurl\.com|t\.co|goo\.gl|rb\.gy|cutt\.ly|is\.gd|ow\.ly|buff\.ly|shorturl\.at|tiny\.cc|rebrand\.ly|lnkd\.in|t\.ly|s\.id|wa\.me|t\.me|chat\.whatsapp\.com)\/[^\s>)\]]*/gi;
const FORM_LINK = /(?:https?:\/\/)?\b(?:forms\.gle|docs\.google\.com\/forms|forms\.office\.com|(?:[\w-]+\.)?typeform\.com|airtable\.com|(?:[\w-]+\.)?jotform\.com|(?:[\w-]+\.)?zohopublic\.(?:com|in))\/[^\s>)\]]*/gi;
// Links as words, so the checks can tell a form or a shortened link from an ordinary one.
export const markLinks = text => String(text || '').replace(FORM_LINK, '[form link]').replace(SHORT_LINK, '[short link]').replace(/<?https?:\/\/[^\s>]+>?/gi, '[link]');

const RESUME = /\b(?:resumes?|résumés?|cvs?|curriculum vitae|appl(?:y|ying|ications?)|cover letters?|profiles?)\b/i;
const ELSEWHERE = /\b(?:apply|applications?|register|registrations?|fill|submit|upload|enrol|enroll)\b[^.\n]{0,90}(?:\[(?:link|form link|short link)\]|\b(?:portal|website|web ?page|web ?site|google forms?|application form|registration form|online form|(?:link|form) (?:below|given|provided|attached|here))\b)|\b(?:portal|website|link|form)\b[^.\n]{0,40}\bto (?:apply|register)\b|\[form link\]/i;
const ONLY_ELSEWHERE = /\bonly\s+(?:through|via|on|using|at|by)\s+(?:the |our |your )?(?:[\w-]+\s+){0,3}(?:portal|website|link|form|\[(?:link|form link|short link)\])|\b(?:portal|website|form)\s+only\b|\bapplications?\s+(?:sent |received |submitted )?(?:by|via|over|through)\s+e?-?mail\s+(?:will|shall|are|is|would)\s+not\b/i;
const NO_CONTACT = /\b(?:do not|don['’]?t|must not|should not|never|not allowed to|not permitted to|refrain from|avoid)\s+(?:directly\s+)?(?:contact(?:ing)?|e?-?mail(?:ing)?|writ(?:e|ing)|reach(?:ing)?|call(?:ing)?|approach(?:ing)?|send(?:ing)?|apply(?:ing)?)\b[^.\n]{0,60}\b(?:compan(?:y|ies)|recruiters?|hr|directly|employers?|organi[sz]ations?)\b/i;
const CAMPUS_DRIVE = /(?<!\boff[\s-]?)\b(?:campus|placement)\s+(?:drive|recruitment|hiring|visit|placement|interviews?)\b|\bon-?campus\b|\bpool(?:ed)?\s+(?:campus|drive)\b|\bvisiting (?:our |the )?campus\b/i;
const DRIVE_NEWS = /\b(?:drive|registrations?|registered|campus|ppt|pre-?placement|online test|shortlist(?:ed)?|selection|round)\b/i;
const HELPDESK = /^(?:support|help|helpdesk|grievances?|abuse|privacy|legal|billing|sales|webmaster|postmaster|unsubscribe)@/i;

// ---------- Whose address is it? ----------
const PUBLIC_SUFFIX = new Set(['com', 'co', 'org', 'net', 'ac', 'edu', 'gov', 'res', 'ind', 'firm', 'gen']);
const domainOf = email => String(email || '').toLowerCase().split('@')[1] || '';
// "talent@careers.acme.co.in" -> ["careers", "acme"]
function domainWords(email) {
  const parts = domainOf(email).split('.');
  if (parts.length > 1) parts.pop();
  if (parts.length > 1 && PUBLIC_SUFFIX.has(parts.at(-1))) parts.pop();
  return parts.map(part => part.replace(/[^a-z0-9]/g, '')).filter(Boolean);
}
const siteOf = email => { const parts = domainOf(email).split('.'); return parts.slice(-(parts.length > 2 && parts.at(-1).length === 2 && PUBLIC_SUFFIX.has(parts.at(-2)) ? 3 : 2)).join('.'); };
// Words that say little about whose address it is: many companies share them, or they are a place or a kind of company.
const COMMON = new Set(['data', 'digital', 'smart', 'tech', 'technology', 'technologies', 'software', 'ai', 'cloud', 'info', 'web', 'net', 'new', 'first', 'best', 'top', 'national', 'international', 'general', 'united', 'american', 'indian', 'global', 'pro', 'next', 'open', 'blue', 'green', 'red', 'bright', 'future', 'career', 'careers', 'jobs', 'job', 'talent', 'hr', 'hiring', 'recruitment', 'staffing', 'consultancy', 'consulting', 'mnc', 'startup', 'company', 'client', 'india', 'bangalore', 'bengaluru', 'mumbai', 'delhi', 'pune', 'hyderabad', 'chennai', 'kolkata', 'noida', 'gurgaon', 'gurugram']);
// What a company adds to its name in its own address. Anything else next to a known name ("contoso-hiring-desk",
// "contosojobs", "contoso-offers") is how a copied name looks, so it does not count as the company's own.
const ADDED = /^(?:tech|technolog(?:y|ies)|labs?|ai|io|apps?|group|inc|ltd|corp|co|hq|soft(?:ware)?|solutions?|systems?|services?|studios?|digital|data|analytics|research|health|fintech|robotics|cloud|pay)*$/;
const BEFORE = /^(?:get|try|the|go|use|my|team)?$/;
// Is this the company's own address? "Cobalt Ridge Technologies" owns hr@cobaltridge.com, "Tata Consultancy Services" tcs.com.
// Only the name someone registered counts: contoso.jobs-apply.com belongs to jobs-apply, not to Contoso.
export function companyOwns(company, email) {
  const words = companyKey(company).split(' ').filter(Boolean), full = words.join(''), label = domainWords(email).at(-1) || '';
  if (!full || !label || (words.length === 1 && COMMON.has(full))) return false;
  const initials = String(company).toLowerCase().replace(/&/g, ' ').replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(word => word && !['pvt', 'private', 'ltd', 'limited', 'inc', 'llp', 'llc', 'the', 'and', 'of'].includes(word)).map(word => word[0]).join('');
  if (initials.length >= 3 && label === initials) return true;
  const at = label.indexOf(full);
  if (at >= 0 && BEFORE.test(label.slice(0, at)) && ADDED.test(label.slice(at + full.length))) return true;
  // The start of a longer name: "meridian-cloud" for Meridian Cloudworks, "lumenlabs" for Lumen Health.
  const first = words[0], known = first.length >= 3 && !COMMON.has(first);
  return (full.startsWith(label) && label.length >= first.length && (label !== first || known)) || (known && label.startsWith(first) && ADDED.test(label.slice(first.length)));
}

const WRITTEN_ADDRESS = /[^\s@<>()[\]]+@[^\s@<>()[\]]+|(?:https?:\/\/|www\.)[^\s>)\]]+/gi;
// Does the email itself write this company's name? A name that stands only in an address or a site does not count: a
// model asked for the company reads "careers@brightpath-hiring.com" as "Brightpath Hiring", and that name then fits the
// address whoever is behind it.
export function writesCompany(company, text, addresses = []) {
  const name = companyKey(company).replace(/ /g, '');
  if (!name) return false;
  const plain = [...new Set(addresses.map(domainOf).filter(Boolean))].reduce((all, site) => all.replaceAll(site, ' '), String(text || '').replace(WRITTEN_ADDRESS, ' ').toLowerCase());
  const words = plain.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ').split(/[^a-z0-9]+/).filter(Boolean);
  // "Gamma Edge" and "GammaEdge" are one name.
  return words.some((_, start) => { let joined = ''; for (let index = start; index < words.length && joined.length < name.length; index++) joined += words[index]; return joined === name; });
}

// Could this mail be from the company? Generous on purpose, unlike companyOwns: it only ever holds an application back. A
// hiring system writes for a company from an address such as contoso@hiring-system.com or no-reply@contoso.hiring-system.com.
function mayBeFrom(company, mail) {
  const name = companyKey(company).replace(/ /g, ''), from = address(mail.from);
  return !!name && (sameCompany(mail.company, company) || companyOwns(company, from) || [from.split('@')[0].replace(/[^a-z0-9]/gi, '').toLowerCase(), ...domainWords(from)].some(word => word.includes(name)) || writesCompany(company, `${mail.from || ''}\n${mail.subject || ''}\n${mail.summary || ''}`));
}

const pass = id => ({ id, ok: true, why: '' }), hold = (id, why) => ({ id, ok: false, why });
export const named = (role, company) => [role, company].filter(Boolean).join(' at ') || 'this job';

// ---------- Checks 1 to 5: the email ----------
// `job` is the post's own text, `around` the rest of a list of openings, both with links marked (markLinks).
export function emailChecks({ job = '', around = '', message, recipient, company = '', role = '', kind = '', eligibility = null, fit = null, profile, accounts = [], alerts = [], alertId = '', removed = 0 }) {
  const all = `${job}\n${around}`, source = sourceOf(message.from, accounts), sender = address(message.from) || '';
  const drive = alerts.find(alert => alert.id !== alertId && !alert.openings?.length && alert.company && sameCompany(alert.company, company) && ['placement', 'campus-portal'].includes(senderRole(alert.from, accounts))
    && DRIVE_NEWS.test(`${alert.subject} ${alert.summary || ''}`) && (source === 'recruiter' || sameRole(alert.role, role)));
  const asks = () => {
    if (!recipient) return hold('asks', 'The email gives no address to send an application to.');
    if (NO_CONTACT.test(all)) return hold('asks', 'The email says not to write to the company directly.');
    if (ELSEWHERE.test(job) || ONLY_ELSEWHERE.test(all)) return hold('asks', 'The email asks you to apply on a website or in a form.');
    if (CAMPUS_DRIVE.test(job)) return hold('asks', 'This is a campus drive. Those applications go through your placement office.');
    if (drive) return hold('asks', `${company} also has a campus drive (“${String(drive.subject).slice(0, 80)}”), and placement offices ask students not to write to those companies directly.`);
    if (!asksByEmail(job, recipient) || !RESUME.test(job)) return hold('asks', `The email does not clearly ask for a resume or an application at ${recipient}.`);
    return pass('asks');
  };
  const person = () => {
    if (!recipient) return hold('recipient', 'There is no recipient yet.');
    if (!job.toLowerCase().includes(recipient)) return hold('recipient', `${recipient} is not written in the email.`);
    if (automatedSender(recipient)) return hold('recipient', `Nobody reads mail sent to ${recipient}.`);
    if (HELPDESK.test(recipient)) return hold('recipient', `${recipient} looks like a help desk, not a recruiter.`);
    if (institutionDomains(accounts).some(domain => recipient.endsWith('@' + domain) || recipient.endsWith('.' + domain)) || ['placement', 'institution', 'campus-portal'].includes(senderRole(recipient, accounts))) return hold('recipient', `${recipient} belongs to your placement office or university.`);
    return pass('recipient');
  };
  const scam = () => {
    if (removed) return hold('scam', 'The email contains text written to an AI assistant.');
    const signs = scamSigns(all);
    if (signs.length) return hold('scam', `There are signs of a scam: ${signs.join('; ')}.`);
    if (/\[short link\]/.test(job)) return hold('scam', 'The email hides where a link leads by shortening it.');
    if (!company || !writesCompany(company, `${message.subject || ''}\n${message.from || ''}\n${all}`, [recipient, sender])) return hold('scam', 'The email does not name the company, so InboxPilot cannot tell whose address it is.');
    if (isFreeMail(recipient)) return hold('scam', `${recipient} is at a free mail service, not at the company’s own address.`);
    if (!companyOwns(company, recipient)) return hold('scam', `${recipient} does not look like an address of ${company}.`);
    if (source === 'recruiter' && siteOf(sender) !== siteOf(recipient) && !companyOwns(company, sender)) return hold('scam', `The email came from ${sender}, which does not look like an address of ${company}.`);
    return pass('scam');
  };
  const eligible = () => !eligibility || eligibility.status === 'eligible' ? pass('eligible') : hold('eligible', eligibility.summary);
  const conflict = preferenceConflict({ company, kind }, profile);
  return [asks(), person(), scam(), eligible(), conflict ? hold('fit', `Your preferences speak against it: ${conflict}.`) : fitCheck(fit, profile)];
}
function fitCheck(fit, profile) {
  const minimum = hubOf(profile).preferences.minFit, score = fit?.score;
  if (!Number.isFinite(score)) return hold('fit', 'InboxPilot could not judge how well this job fits you.');
  return score >= minimum ? pass('fit') : hold('fit', `Its fit is ${score}, below your minimum of ${minimum} for automatic sending (Profile, Preferences).`);
}

// ---------- Checks 6 to 11: the moment ----------
const allows = (list, email) => (list || []).some(entry => entry.includes('@') ? entry === email : email.endsWith('@' + entry) || email.endsWith('.' + entry));
const sentTime = draft => +new Date(draft.sentAt || draft.approval?.at || draft.createdAt) || 0;
export const sentToday = (drafts, now, timeZone) => drafts.filter(draft => ['sent', 'uncertain', 'sending'].includes(draft.status) && sentTime(draft) && sameDay(sentTime(draft), now, timeZone)).length;
export const lastSent = drafts => Math.max(0, ...drafts.filter(draft => ['sent', 'uncertain', 'sending'].includes(draft.status)).map(sentTime));

const APPLIED_REPLY = /\b(?:thank(?:s| you) for (?:applying|your (?:application|interest))|your application|application (?:received|status|update)|(?:have )?received your (?:application|resume|cv))\b/i;
// The earlier application this one would repeat, in words, or ''. `written` is how many messages your Sent mail holds to
// the same address that InboxPilot did not send.
export function alreadyApplied(draft, state, now, written = 0) {
  if (!draft.company || !draft.role) return `The email does not name the ${draft.company ? 'role' : 'company'}, so InboxPilot cannot tell whether you applied already.`;
  const since = now - APPLIED_DAYS * DAY;
  const earlier = state.drafts.find(other => other.id !== draft.id && ['sent', 'uncertain', 'sending', 'outbox'].includes(other.status) && !other.bounced && sentTime(other) >= since && sameCompany(other.company, draft.company) && sameRole(other.role, draft.role)
    && (other.status !== 'outbox' || String(other.sendAt) + other.id < String(draft.sendAt || '~') + draft.id));
  if (earlier) return earlier.status === 'outbox' ? `Another application to ${draft.company} for the same role is waiting to go out.` : `You applied to ${draft.company} for the same role on ${new Date(sentTime(earlier)).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: state.settings.timezone })}.`;
  if (written) return `Your Sent mail shows you wrote to ${draft.to} in the last ${APPLIED_DAYS} days.`;
  // A confirmation counts even when it was left off the brief, and when only its sender or its words name the company.
  const reply = [...state.alerts, ...(state.filtered || [])].find(mail => mail.id !== draft.alertId && !mail.openings?.length && +new Date(mail.receivedAt || mail.at) >= since && mayBeFrom(draft.company, mail)
    && APPLIED_REPLY.test(`${mail.subject} ${mail.summary || ''}`) && (!mail.role || sameRole(mail.role, draft.role)));
  return reply ? `An email from ${draft.company} (“${String(reply.subject).slice(0, 80)}”) answers an application of yours.` : '';
}

// Every check for one application now. Returns { gates, held: [why…], until, passed }: `held` keeps it for you; `until` is
// the time a delay ends (0 when it may go out now).
// Why an address sent an earlier email of yours back, or ''.
const returnedFrom = (to, state) => state.drafts.find(draft => draft.bounced && String(draft.to).toLowerCase() === to)?.bounced.why || state.alerts.find(alert => alert.bounce?.to === to && !alert.bounce.delayed)?.bounce.why || '';
export function decide(draft, state, { now, written = 0 }) {
  const { settings, profile } = state, gates = [], stored = new Map((draft.checks || []).map(check => [check.id, check]));
  let until = 0;
  const account = state.accounts.find(item => item.id === draft.accountId);
  for (const id of ['asks', 'recipient', 'scam', 'eligible', 'fit']) gates.push(stored.get(id) || hold(id, 'This application was not checked for automatic sending.'));
  const at = id => gates.findIndex(gate => gate.id === id);
  // Your lists and your minimum fit count as they are now, not as they were when the application was written.
  if (gates[at('recipient')].ok) {
    if (draft.to !== draft.checkedTo) gates[at('recipient')] = hold('recipient', `The recipient was changed to ${draft.to || 'nobody'}.`);
    else if (returnedFrom(draft.to, state)) gates[at('recipient')] = hold('recipient', `An earlier email to ${draft.to} was not delivered: ${returnedFrom(draft.to, state)}.`);
    else if (allows(settings.blocked, draft.to)) gates[at('recipient')] = hold('recipient', `${draft.to} is on your list of addresses never to write to.`);
    else if (settings.onlyTo?.length && !allows(settings.onlyTo, draft.to)) gates[at('recipient')] = hold('recipient', `${draft.to} is not on your list of addresses that may be written to automatically.`);
  }
  if (gates[at('fit')].ok) gates[at('fit')] = fitCheck(draft.fit, profile);
  const problem = letterProblem(draft, state);
  gates.push(problem ? hold('letter', problem) : pass('letter'));
  const repeat = alreadyApplied(draft, state, now, written);
  gates.push(repeat ? hold('duplicate', repeat) : pass('duplicate'));
  const count = sentToday(state.drafts, now, settings.timezone);
  if (count >= settings.dailyCap) gates.push(hold('limits', `${count === 1 ? 'One application' : `${count} applications`} went out today, which is your daily limit.`));
  else {
    const next = lastSent(state.drafts) + SEND_GAP;
    if (next > now) until = next;
    gates.push(pass('limits'));
  }
  gates.push(!isPersonal(account) ? hold('account', 'No personal Gmail is connected. InboxPilot never sends from a university or work account.')
    : !canDraft(account) || account.enabled === false ? hold('account', `Connect ${account.email} again and allow drafts and sending.`) : pass('account'));
  gates.push(!profile.confirmed || profile.reviewPending ? hold('rules', 'Confirm your profile first.')
    : draft.ruleHash !== ruleHash(settings, profile) ? hold('rules', 'Your profile or your sending rules changed after this was written.')
    : (isCloudModel(draft.writer) || isCloudModel(settings.model)) && !settings.automaticCloud ? hold('rules', 'It was written with an online model, and you have not allowed automatic sending with one.') : pass('rules'));
  const quiet = quietUntil(now, settings);
  if (quiet) until = Math.max(until, quiet + settings.undoMinutes * 60000);
  gates.push({ ...pass('quiet'), ...(quiet ? { until: new Date(quiet).toISOString() } : {}) });
  const order = Object.keys(GATES);
  gates.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  const held = gates.filter(gate => !gate.ok).map(gate => gate.why);
  return { gates, held, until, passed: !held.length };
}
// "Connect your Gmail again" is saved on an application when it is written or checked. Once that account has the
// permission, the line is no longer true and comes off, in the words of every version so far. Nothing else about the
// application changes: it still waits for you, or goes out, as before.
const NO_SEND = /^(?:(?:Reconnect|Connect) \S+@\S+ (?:with Send permission|again and allow drafts and sending)|Connect your personal Gmail (?:with Send permission|and allow drafts and sending)) to send this application\./;
const NO_DRAFTS = /^(?:Connect \S+@\S+ again and allow drafts and sending\.|No personal Gmail is connected\.)/;
// What such a draft should say instead, or null when nothing on it is out of date.
export function withoutAccountNotes(draft, accounts) {
  const account = accounts.find(item => item.id === draft.accountId), notes = draft.reviewNotes || [], held = draft.held || [], gates = draft.gates || [], now = {};
  if (canSend(account) && notes.some(text => NO_SEND.test(text))) now.reviewNotes = notes.filter(text => !NO_SEND.test(text));
  if (canDraft(account) && account.enabled !== false) {
    if (held.some(text => NO_DRAFTS.test(text))) now.held = held.filter(text => !NO_DRAFTS.test(text));
    if (gates.some(gate => gate.id === 'account' && !gate.ok)) now.gates = gates.map(gate => gate.id === 'account' ? pass('account') : gate);
  }
  return Object.keys(now).length ? now : null;
}
export const dropAccountNotes = state => { for (const draft of state.drafts) Object.assign(draft, withoutAccountNotes(draft, state.accounts)); };

export const UNWRITTEN = 'The letter for this job is not written yet.';
function letterProblem(draft, state) {
  if (draft.unwritten) return UNWRITTEN;
  if (!draft.tailored) return draft.yours ? 'You wrote this letter yourself, so it goes out only with your approval.' : 'No letter could be written for this job; it holds your standard text.';
  if (draft.letterNotes?.length) return draft.letterNotes.length === 1 ? `The letter needs a look: ${draft.letterNotes[0]}` : `The letter needs a look (${draft.letterNotes.length} points, listed below).`;
  return blockers(draft, state)[0] || '';
}

// What keeps a draft from being sent at all, even by you: one recipient, no copies to others, approved resumes only.
export function blockers(draft, state) {
  const out = [], files = draft.attachmentIds.map(id => state.attachments.find(file => file.id === id));
  if (draft.unwritten) out.push(`${UNWRITTEN} InboxPilot writes it as soon as it can. You can also choose Write it myself.`);
  if (!address(draft.to)) out.push('Add the recipient’s address.');
  if (draft.others?.length) out.push(`The draft in Gmail also goes to ${draft.others.join(', ')}. InboxPilot sends an application to one address, without copies.`);
  if (draft.strangeFiles?.length) out.push(`The draft in Gmail carries a file that is not one of your approved resumes: ${draft.strangeFiles.join(', ')}.`);
  if (!files.length || files.some(file => !file?.approved)) out.push('Choose an approved resume.');
  return out;
}
