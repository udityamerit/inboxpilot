// Which account an application goes out from, and which conversation it joins. Applications leave from the personal
// Gmail only. A university or work account is read-only: InboxPilot never sends from it and never asks Google to let it.
import { address } from '../mail.mjs';
import { SCOPES } from '../google.mjs';
import { accountKind, institutionDomains, senderRole } from '../pipeline/rules.mjs';

const has = (account, scope) => !!account?.scopes?.includes(scope);
export const isPersonal = account => !!account && accountKind(account.email) === 'personal';
// Keeping drafts in Gmail and sending them needs gmail.compose. An account connected before 0.7 may hold gmail.send
// alone: it can send a letter you approve, but InboxPilot cannot keep drafts there or send by itself.
export const canDraft = account => isPersonal(account) && has(account, SCOPES.compose);
export const canSend = account => isPersonal(account) && (has(account, SCOPES.compose) || has(account, SCOPES.send));

// The personal account an application goes out from, or null when none is connected: the one the email came to, else the
// one that may keep drafts and send.
export function sendingAccount(accounts, accountId) {
  const personal = accounts.filter(isPersonal), own = personal.find(account => account.id === accountId);
  if (own) return own;
  return personal.find(canDraft) || personal.find(canSend) || personal[0] || null;
}

const reSubject = subject => `Re: ${String(subject || '').replace(/^(?:\s*re\s*:\s*)+/i, '').replace(/[\r\n]+/g, ' ').trim()}`.slice(0, 300);
// An application to the person who wrote the email answers it: in the same conversation when it reached the personal
// inbox, and with the email's Message-ID when it reached the university one, so it still joins the recruiter's
// conversation. An application to an address found inside an email (a list of openings) is a new message.
export function conversation({ message, recipient, account, accountId, subject }) {
  const answers = !!recipient && (recipient === message.replyTo || recipient === address(message.from));
  if (!answers || !message.messageId) return { threadId: '', messageId: '', subject };
  return { threadId: account?.id === accountId ? message.threadId || '' : '', messageId: message.messageId, subject: reSubject(message.originalSubject || message.subject) };
}

// The subject a post asks for, word for word ("with the subject “ML Intern - 2027”"), or ''. A pattern to fill in, such as
// "<Role> - <Your name>", is left to the person.
export function askedSubject(text) {
  const found = String(text || '').match(/\bsubject(?:\s+line)?\b[^"“‘\n]{0,30}["“]([^"”\n]{4,150})["”]/i)?.[1]?.replace(/\s+/g, ' ').trim() || '';
  return found && !/[<>[\]{}_]|\b(?:your|full|candidate|student)\s?name\b|\bname\b\s*[-–|]/i.test(found) ? found : '';
}

// Emails only you can answer. Some say to apply from the college address; some want a reply to the placement office.
// InboxPilot sends nothing for these: they become a to-do, with the reason. Returns '' for every other email.
const COLLEGE_ADDRESS = /\b(?:from|using|use|via|through|only|(?:apply|register|sign in|log in) with)\s+(?:only\s+)?(?:your\s+|the\s+|an?\s+)?(?:official\s+|registered\s+)?(?:college|university|institute|institutional|institution|campus|student)\s+(?:e-?mail|mail)\b|\b(?:official|college|university|institute|institutional|campus)\s+(?:e-?mail|mail)\s+(?:id|address|account)s?\s+only\b|\b(?:personal|gmail)\s+(?:e-?mail\s+|mail\s+)?(?:ids?|address(?:es)?|accounts?)\s+(?:will|shall|are|is)\s+not\b/i;
const REPLY_HERE = /\b(?:reply|respond|revert|write back)\b[^.!?\n]{0,60}\b(?:this|the)\s+(?:e-?mail|mail|message|thread)\b[^.!?\n]{0,80}|\b(?:reply|respond|revert)(?:\s+back)?\s+(?:to (?:us|me)\s+)?with\s+(?:your|the)\b/i;
const APPLYING = /\b(?:resumes?|cvs?|apply|application|interested|willing(?:ness)?|consent|confirm(?:ation)?|details)\b/i;
export function yoursToAnswer(message, accounts, recipients = []) {
  const text = String(message.text || '');
  const college = text.split(/\n|(?<=[.!?])\s+/).find(line => COLLEGE_ADDRESS.test(line) && /\b(?:apply|appl(?:y|ications?)|send|mail|share|submit|write|resumes?|cvs?|accepted|considered|entertained)\b/i.test(line));
  if (college) return 'This email asks you to apply from your college address. InboxPilot never sends from there, so apply yourself from your university mail.';
  if (recipients.length || !['placement', 'institution'].includes(senderRole(message.from, accounts))) return '';
  const own = institutionDomains(accounts), asked = text.split(/\n|(?<=[.!?])\s+/).find(line => REPLY_HERE.test(line) && APPLYING.test(line))
    || text.split('\n').find(line => /\b(?:send|share|mail|submit|forward)\b[^\n]{0,80}\b(?:resumes?|cvs?|applications?)\b/i.test(line) && (line.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi) || []).some(email => own.some(domain => email.toLowerCase().endsWith('@' + domain) || email.toLowerCase().endsWith('.' + domain))));
  return asked ? 'Your placement office asks for a reply. InboxPilot never sends from your university account, so answer it yourself from your university mail.' : '';
}

// Which job of its email an application answers, by the address that job names: '' for an email read as one job, null when
// the email lists several and none of them is this one. Applications from early versions did not keep that address
// (`checkedTo`); theirs is the recipient.
export function jobAddress(draft, alert) {
  const openings = alert?.openings || [], written = draft.checkedTo ?? draft.to ?? '';
  if (!openings.length) return draft.checkedTo || '';
  if (openings.some(item => (item.recruiterEmail || '') === written)) return written;
  return draft.checkedTo === '' ? '' : null;
}
