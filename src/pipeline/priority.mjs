// How the brief is ordered: every email is in one of four groups, with the reason in a few words. Plain code decides, from
// what was read in the email, your profile, your applications and today's date, so the same email is always in the same
// group and moves by itself when its date passes. Within a group the newest email comes first.
//   high     something is yours to act on now: an application that did not arrive, your name in a list, an answer to an application, an interview, a job that
//            fits well, a deadline within three days
//   medium   worth a look soon: a job that partly fits, a drive for the whole batch, something you still have to do
//   low      not for you, or no longer: criteria you do not meet, a weak fit, a date that has passed
//   general  everything else, such as notices and webinars
import { address } from '../mail.mjs';
import { isFreeMail } from './genuine.mjs';

export const LEVELS = ['high', 'medium', 'low', 'general'];
const DAY = 86400000, SOON = 3 * DAY;
const CALLS = { interview: 'interview', test: 'test', shortlist: 'shortlist' };

const time = value => { const at = +new Date(value || NaN); return Number.isFinite(at) ? at : null; };
const left = ms => ms < DAY ? 'less than a day' : ms < 2 * DAY ? '1 day' : `${Math.floor(ms / DAY)} days`;

// The addresses your sent applications went to, and their companies' domains.
export function answeredBy(drafts) {
  const sent = new Set(drafts.filter(draft => draft.status === 'sent').map(draft => address(draft.to)).filter(Boolean));
  return { sent, domains: new Set([...sent].filter(item => !isFreeMail(item)).map(item => item.split('@')[1])) };
}

export function priorityOf(alert, { now = Date.now(), answers = { sent: new Set(), domains: new Set() } } = {}) {
  const level = (name, why) => ({ level: name, why });
  if (alert.bounce) return alert.bounce.delayed ? level('general', 'delivery is delayed') : level('high', 'not delivered');
  if (alert.genuine) return alert.genuine.verdict === 'likely-scam' ? level('low', 'looks like a scam') : level('medium', 'check it before you act');

  const { event, change } = alert, start = time(event?.start), end = time(event?.end) ?? start, over = end !== null && end < now;
  if (['moved', 'cancelled'].includes(event?.status)) return level('low', event.status === 'moved' ? 'a later email moved it' : 'a later email cancelled it');
  if (change) { const planned = time(change.previousStart), old = planned !== null && planned < now - DAY && (end === null || over); return old ? level('low', 'its date has passed') : level('high', change.status === 'cancelled' ? 'cancelled' : 'moved to a new time'); }
  if (over) return level('low', 'its date has passed');
  if (alert.notListed) return level('low', 'your name is not in its list');

  const due = time(alert.deadline?.at), closed = due !== null && due < now, remaining = due === null ? null : due - now, soon = remaining !== null && !closed && remaining <= SOON;
  const from = address(alert.from), yours = alert.matches?.some(match => match.confidence === 'exact-id' || match.source) || (alert.category === 'shortlist' && alert.matches?.length > 0);
  if (yours) return level('high', 'your details are in it');
  if (from && (answers.sent.has(from) || answers.domains.has(from.split('@')[1]))) return level('high', 'from a company you applied to');
  if (CALLS[alert.category]) return alert.calendarHint === 'batch' ? level('medium', `${CALLS[alert.category]} for the whole batch`) : level('high', CALLS[alert.category]);
  if (closed) return level('low', 'its deadline has passed');

  // A job, or a list of openings: the best one you are eligible for decides.
  const posts = alert.openings?.length ? alert.openings : alert.category === 'job' ? [alert] : [];
  if (posts.length) {
    const open = posts.filter(post => post.eligibilityCheck?.status !== 'not-eligible');
    if (!open.length) return level('low', 'you do not meet its criteria');
    const fits = open.map(post => post.match?.level || ({ strong: 'strong', some: 'partial', none: 'low' })[post.fit] || ({ high: 'strong', normal: 'partial', low: 'low' })[alert.importance] || 'partial');
    const strong = fits.filter(fit => fit === 'strong').length, partial = fits.filter(fit => fit !== 'strong' && fit !== 'low').length;
    if (strong) return level('high', posts.length > 1 ? `${strong} ${strong === 1 ? 'opening fits' : 'openings fit'} you well` : 'fits you well');
    if (soon && partial) return level('high', `deadline in ${left(remaining)}`);
    if (partial || alert.toDo) return level('medium', alert.toDo ? 'something for you to do' : 'partly fits you');
    return level('low', 'does not fit you well');
  }
  if (soon) return level('high', `deadline in ${left(remaining)}`);
  if (alert.toDo) return level('medium', 'something for you to do');
  if (alert.importance === 'high') return level('medium', 'marked important');
  return level('general', '');
}

const received = alert => time(alert.receivedAt) ?? time(alert.createdAt) ?? 0;
// Newest first; what you already reviewed comes after what you have not.
export const inOrder = alerts => [...alerts].sort((a, b) => !!a.read - !!b.read || received(b) - received(a));
