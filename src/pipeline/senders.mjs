// Senders nobody reads: job portals, alert services and no-reply addresses. An application is never written to one.
import { address } from '../mail.mjs';

// Job boards and alert services deliver postings; nobody there reads an application sent to them.
const JOB_BOARDS = /@(?:[\w-]+\.)*(?:hirist\.(?:com|tech)|naukri(?:gulf)?\.com|ambitionbox\.com|internshala\.com|linkedin\.com|indeed\.com|unstop\.com|cutshort\.io|instahyre\.com|foundit\.in|monster(?:india)?\.com|glassdoor\.(?:com|co\.in)|wellfound\.com|angel\.co|apna\.co|shine\.com|timesjobs\.com|iimjobs\.com|weekday\.(?:team|works)|joinweekday\.com|ziprecruiter\.com|hirect\.in|workindia\.in|letsintern\.com|freshersworld\.com|joinsuperset\.com|academia(?:-mail)?\.(?:com|edu))$/i;
// Portals you add in Settings count too, matched by sender domain the same way.
let ownPortals = [];
export function setJobPortals(domains = []) { ownPortals = domains.map(domain => String(domain).toLowerCase()).filter(Boolean); }
export const isJobBoard = value => { const sender = String(address(value) || value || '').toLowerCase(); return JOB_BOARDS.test(sender) || ownPortals.some(domain => sender.endsWith('@' + domain) || sender.endsWith('.' + domain)); };
const AUTOMATED_LOCAL = /^[^@]*(?:no-?reply|do-?not-?reply|notification|alert|newsletter|digest|mailer-daemon|bounce)[^@]*@/i;
export const automatedSender = value => AUTOMATED_LOCAL.test(value || '') || isJobBoard(value || '');
