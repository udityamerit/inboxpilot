// "Your message could not be delivered": what a mail server sends back when an email did not arrive. Code reads it, not
// the model: the address that failed, and why, in plain words. The rest of such an email is mail headers and a copy of
// your own message, which nobody needs to see.
import { address } from '../mail.mjs';

const SUBJECT = /^\W*(?:undeliver(?:able|ed)\b|delivery status notification|mail delivery (?:failed|failure|subsystem|system)|returned mail|delivery (?:has )?fail(?:ed|ure)|failure notice|message (?:not delivered|undeliverable)|non-?\s?delivery)/i;
const SENDER = /^(?:postmaster|mailer-daemon|mail-daemon|mdaemon|microsoftexchange[^@]*)@/i;
const FAILED = /\b(?:undeliver(?:able|ed)|(?:not|n[’']t|never)\s+(?:be\s+|been\s+)?(?:delivered|found)|not? such (?:user|recipient)|user unknown|address not found|delivery (?:has )?(?:failed|incomplete)|unable to deliver|returned to sender|5\d\d[ -]#?5\.\d)/i;
const DELAYED = /\b(?:delay(?:ed)?|will (?:keep trying|retry|be retried|try again)|delivery incomplete|no action is required)\b/i;
const MACHINE = /^(?:postmaster|mailer-daemon|no-?reply|do-?not-?reply|bounces?|microsoftexchange)[^@]*@|@(?:[\w-]+\.)*(?:prod\.outlook\.com|mimecast\.com|mail\.gmail\.com|mx\.google\.com)$/i;
const EMAIL = /[a-z0-9._%+'-]+@(?:[a-z0-9-]+\.)+[a-z]{2,}/gi;
// What follows is for the sender's mail administrator, or your own message sent back to you.
const COPY = /^\W*(?:diagnostic information|original message(?: headers| follows)?|message headers|received\s*:|-+\s*(?:original|forwarded|this is a copy))/im;
const REASONS = [
  [/\b(?:mailbox|quota|inbox)\b[^.\n]{0,30}\b(?:full|exceeded)\b|over ?quota|5\.2\.2/i, 'their mailbox is full', 'Try again in a few days.'],
  [/\b(?:too large|size limit|exceeds?[^.\n]{0,30}size)\b|5\.3\.4|5\.2\.3/i, 'the email was too large for them', 'Send it again with a smaller resume file.'],
  [/(?:\bnot|n[’']t) (?:be )?found|no such (?:user|recipient)|user unknown|does(?: not|n[’']t) exist|recipient (?:address )?rejected|invalid recipient|5\.1\.(?:0|1|10)\b/i, 'this address does not exist', 'Look for the right address in the job email or on the company’s website, then send it again.'],
  [/\b(?:blocked|spam|policy|not (?:allowed|authori[sz]ed)|access denied|permission|restricted)\b|5\.7\.\d/i, 'their mail server does not accept it', 'Look for another address, or apply on the company’s website.'],
];

// { to, why, next, delayed } or null. `own` holds your own addresses, `applied` the ones your applications went to: an
// email that only claims mail failed, without an address you could have written to, is no delivery notice.
export function bounceOf({ subject = '', from = '', text = '' }, { own = [], applied = new Set() } = {}) {
  const sender = address(from) || '', named = SUBJECT.test(subject), machine = SENDER.test(sender);
  if (!named && !machine) return null;
  const whole = `${subject}\n${text}`, delayed = DELAYED.test(subject) || !FAILED.test(whole) && DELAYED.test(text);
  if (!delayed && !FAILED.test(whole)) return null;
  const mine = new Set(own.map(item => String(item).toLowerCase())), theirs = item => !mine.has(item) && item !== sender && !MACHINE.test(item);
  const stated = [...text.matchAll(/(?:final|original)-recipient:\s*rfc822;\s*<?([^\s<>;]+@[^\s<>;]+)/gi)].map(match => match[1].toLowerCase()).filter(theirs);
  const cut = text.search(COPY), all = (cut > 0 ? text.slice(0, cut) : text).match(EMAIL)?.map(item => item.toLowerCase()).filter(theirs) || [];
  const to = [...stated, ...all].find(item => applied.has(item)) || stated[0] || all[0];
  if (!to || (!machine && !applied.has(to))) return null;
  if (delayed) return { to, why: 'it is delayed', next: 'Your mail service is still trying. There is nothing for you to do yet.', delayed: true };
  const [, why, next] = REASONS.find(([pattern]) => pattern.test(whole)) || [null, 'their mail server returned it', 'Check the address, then send it again.'];
  return { to, why, next, delayed: false };
}
const APPLICATION = /\b(?:appl(?:y|ying|ication)|resume|cv|intern(?:ship)?|position|role|engineer|developer|analyst|trainee)\b/i;
// The summary on the card.
export function bounceSummary(bounce, subject, { role = '', company = '' } = {}) {
  const what = APPLICATION.test(subject) || role || company ? 'application' : 'email', job = [role, company].filter(Boolean).join(' at ');
  return bounce.delayed ? `Your ${what} to ${bounce.to}${job ? ` (${job})` : ''} has not arrived yet: ${bounce.why}. ${bounce.next}`
    : `Your ${what} to ${bounce.to}${job ? ` (${job})` : ''} was not delivered: ${bounce.why}. ${bounce.next}`;
}
