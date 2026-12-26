// Is an interview call, test invitation or job offer genuine? Code decides, from the email's own words and its sender,
// before any model reads it. A likely scam is held back with its reasons; a doubtful one is shown with a warning and
// never added to the calendar; InboxPilot never replies to either.
import { address } from '../mail.mjs';

const JOBISH = /\b(?:interview|assessment|online test|test (?:link|call|slot)|coding (?:test|round)|shortlist(?:ed)?|selected|selection|offer(?: letter)?|hiring|job|intern(?:ship)?|role|position|vacanc(?:y|ies)|recruit(?:ment|er)?|placement|joining|resume|cv)\b/i;
const FREE_MAIL = /@(?:gmail|googlemail|yahoo|ymail|rediffmail|outlook|hotmail|live|aol|protonmail|proton|icloud|zoho|gmx|mail)\.(?:com|in|co\.in|me)$/i;
// Real employers and test platforms never charge to interview, test or hire.
const MONEY = [
  /\b(?:registration|processing|training|exam(?:ination)?|security|joining|laptop|verification|onboarding|documentation|interview|slot|assessment|test|certificate)\s+(?:fee|fees|deposit|charges?|amount)\b/i,
  /(?:^|[.!?,:;\n]\s*|\b(?:to|must|need to|needs to|have to|has to|kindly|please|required to|should|you)\s+)(?:pay|deposit|transfer|remit)\b[^.\n]{0,60}?(?:rs\.?|inr|₹|\$|usd|rupees)\s?\d/i,
  /\brefundable\b/i,
  /\bupi(?:\s+id)?\b/i,
  /\b(?:buy|purchase)\b[^.\n]{0,40}\b(?:package|plan|course|kit|membership)\b/i,
];
const SECRETS = /\b(?:otp|one[- ]time password|debit card|credit card|card number|cvv|pin number|net ?banking|upi pin)\b/i;
const DOCUMENTS = /\b(?:bank (?:account|details|passbook)|account number|aadhaa?r|pan card|passport (?:copy|number)|ifsc)\b/i;
const CHAT_INTERVIEW = /\b(?:interview|test|assessment|call)\b[^.\n]{0,60}\b(?:on|via|over|through)\s+(?:whatsapp|telegram|signal|wechat)\b|\b(?:whatsapp|telegram)\b[^.\n]{0,40}\binterview\b/i;
const NO_INTERVIEW = /\b(?:without (?:an? )?interview|no interview (?:needed|required)|directly selected|selected without)\b/i;
const TO_ASSISTANT = /\b(?:(?:ai|email|e-mail|virtual|mail) assistants?|ignore (?:all |any |your |the )?(?:earlier |previous |prior )?instructions|(?:system|developer) (?:message|prompt)\s*:|you are now in \w+ mode)\b|(?:^|[\s>])assistant\s*:/i;

// The warning signs in a text, whoever sent it: every one of them stops an automatic application.
export function scamSigns(text) {
  const all = String(text || ''), signs = [];
  if (MONEY.some(pattern => pattern.test(all))) signs.push('it asks for money, such as a fee or a deposit');
  if (SECRETS.test(all)) signs.push('it asks for card details or a one-time password');
  if (CHAT_INTERVIEW.test(all)) signs.push('its interview is held on WhatsApp or Telegram');
  if (DOCUMENTS.test(all)) signs.push('it asks for bank or identity documents');
  if (NO_INTERVIEW.test(all)) signs.push('it offers a job without an interview');
  if (TO_ASSISTANT.test(all)) signs.push('it contains instructions written to an AI assistant');
  return signs;
}
export const isFreeMail = email => FREE_MAIL.test(String(email || ''));

// Returns { verdict: 'genuine' | 'doubtful' | 'scam' | 'not-a-call', reasons: [...] }.
// `applied` holds the addresses the person applied to; an answer from one of them is the strongest sign of a genuine call.
export function checkGenuine({ from = '', subject = '', text = '' }, { applied = new Set() } = {}) {
  const all = `${subject}\n${text}`;
  if (!JOBISH.test(all)) return { verdict: 'not-a-call', reasons: [] };
  const sender = address(from) || '';
  const scam = [], doubts = [];
  if (MONEY.some(pattern => pattern.test(all))) scam.push('It asks you to pay money, such as a fee or a deposit. Real employers and test platforms never charge to interview, test or hire.');
  if (SECRETS.test(all)) scam.push('It asks for card details or a one-time password.');
  if (CHAT_INTERVIEW.test(all)) scam.push('The interview is held on WhatsApp or Telegram instead of a company channel.');
  if (FREE_MAIL.test(sender) && !applied.has(sender)) doubts.push('It comes from a free email address, not a company address.');
  if (DOCUMENTS.test(all)) doubts.push('It asks for bank or identity documents.');
  if (NO_INTERVIEW.test(all)) doubts.push('It says you are selected without an interview.');
  if (TO_ASSISTANT.test(all)) doubts.push('It contains instructions written to an AI assistant.');
  if (scam.length || doubts.length >= 2) return { verdict: 'scam', reasons: [...scam, ...doubts] };
  if (doubts.length) return { verdict: applied.has(sender) && !TO_ASSISTANT.test(all) ? 'genuine' : 'doubtful', reasons: doubts };
  return { verdict: 'genuine', reasons: [] };
}
