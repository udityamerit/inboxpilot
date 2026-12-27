// The open jobs in your mail, as a command works on them: one entry for each job email, and one for each post in a list of
// openings. Built only from what InboxPilot has read and stored, for the account you chose.
import { accountKind } from '../pipeline/rules.mjs';
import { active, companyKey, sameCompany } from '../pipeline/link.mjs';
import { jobKind } from '../application-writer.mjs';
import { jobKey } from './actions.mjs';
import { aboutJob } from './select.mjs';

const DAY = 86400000;
export const JOB_DAYS = 14;        // how far back a command looks when it names no days
export const NAMED_DAYS = 45;      // and when it names a company

const postsOf = alert => alert.openings?.length ? alert.openings.map(opening => ({ ...opening, recruiterEmail: opening.recruiterEmail || '' }))
  : alert.category === 'job' && (alert.company || alert.role) ? [{ ...alert, recruiterEmail: '', single: true }] : [];

export function jobsIn(state) {
  return state.alerts.filter(alert => !alert.genuine).flatMap(alert => postsOf(alert).map(post => ({
    key: jobKey(alert.id, post.recruiterEmail), alertId: alert.id, recruiterEmail: post.recruiterEmail || (post.single ? alert.recruiterEmail || '' : ''),
    company: post.company || alert.company || '', role: post.role || '', skills: post.skills || [], subject: alert.subject, from: alert.from,
    score: Number.isFinite(post.match?.score) ? post.match.score : null, fitText: post.match?.text || '', match: post.match || null,
    eligibility: post.eligibilityCheck || alert.eligibilityCheck || null, deadline: post.deadline || (post.single ? alert.deadline : null) || null,
    at: +new Date(alert.receivedAt) || 0, readAt: +new Date(alert.createdAt || alert.receivedAt) || 0, toDo: alert.toDo || '', kind: jobKind(`${post.role || ''}\n${alert.subject || ''}\n${alert.summary || ''}`),
  })));
}
const newestFirst = (a, b) => b.at - a.at;
const bestFirst = (a, b) => (b.score ?? -1) - (a.score ?? -1) || newestFirst(a, b);

// The jobs a find_jobs step means. `closed` counts those whose last date has passed.
export function findJobs(state, args, now) {
  const every = jobsIn(state);
  // A list you were shown, item by item.
  if (args.jobs) return { jobs: args.jobs.map(key => every.find(job => job.key === key)).filter(Boolean), closed: 0, label: '' };
  const named = args.companies?.length, from = args.range ? args.range.from : now - (named ? NAMED_DAYS : JOB_DAYS) * DAY, to = args.range ? args.range.to : Infinity;
  const about = every.filter(job => job.at >= from && job.at < to
    && (!args.since || job.readAt >= args.since)
    && (!named || args.companies.some(name => sameCompany(name, job.company)))
    && !(args.notCompanies || []).some(name => sameCompany(name, job.company))
    && (!args.about?.length || aboutJob(job, args.about)) && !(args.notAbout?.length && aboutJob(job, args.notAbout))
    && (!args.kind || job.kind === 'not stated' || job.kind.includes(args.kind))
    && (!args.closing || (job.deadline && +new Date(job.deadline.at) >= args.closing.from && +new Date(job.deadline.at) < args.closing.to)));
  const open = about.filter(job => !job.deadline || +new Date(job.deadline.at) > now);
  return { jobs: open.sort(bestFirst), closed: about.length - open.length, label: args.range ? args.range.label : named ? '' : `in the last ${JOB_DAYS} days` };
}

// ---------- What your words are read against ----------
// Names and lists of the chosen account. The model never sees any of this; only code compares your words with it.
export function commandContext(state, { now, spoken = false, shown = null, pending = null, asked = null, running = false, previous = null } = {}) {
  const jobs = jobsIn(state), files = state.attachments, scoreOf = draft => draft.fit?.score ?? null;
  const drafts = state.drafts.map(draft => ({ id: draft.id, company: draft.company, role: draft.role, skills: [], to: draft.to, status: draft.status, score: scoreOf(draft), resume: draft.attachmentIds?.[0] || '' }));
  const events = state.alerts.filter(alert => active(alert) && !alert.genuine).map(alert => ({ id: alert.id, company: alert.company || '', role: '', title: alert.event.title || alert.subject, kind: alert.event.kind || '', start: +new Date(alert.event.start), added: alert.calendarStatus === 'added' }));
  const emails = state.alerts.map(alert => ({ id: alert.id, company: alert.company || '', role: alert.role || '', subject: alert.subject, read: !!alert.read, at: +new Date(alert.receivedAt) || 0 }));
  // A doubtful email names no company InboxPilot listens for.
  const doubtful = new Set(state.alerts.filter(alert => alert.genuine).map(alert => alert.id));
  const companies = [...new Map([...jobs, ...drafts, ...events, ...emails.filter(email => !doubtful.has(email.id))].map(item => item.company).filter(Boolean).map(name => [companyKey(name), name])).values()];
  const pools = { jobs: new Map(jobs.map(job => [job.key, job])), drafts: new Map(drafts.map(draft => [draft.id, draft])), events: new Map(events.map(event => [event.id, event])), emails: new Map(emails.map(email => [email.id, email])) };
  return {
    now, timeZone: state.settings.timezone, spoken, jobs, drafts, events, emails, companies, doubtful: [...new Set(state.alerts.filter(alert => alert.genuine && alert.company).map(alert => alert.company))], alerts: state.alerts, previous, running, asked,
    resumes: files.map(({ id, name, tags, approved }) => ({ id, name, tags, approved })),
    accounts: (state.everyAccount || state.accounts).map(account => ({ id: account.id, email: account.email, kind: accountKind(account.email) })), account: state.settings.account,
    shown: shown?.ids?.length && pools[shown.kind] ? { kind: shown.kind, items: shown.ids.map(id => pools[shown.kind].get(id)).filter(Boolean) } : null,
    pending,
  };
}

// The first ordinary link in a post, for a job that wants a form or a website. A shortened link hides where it leads, so
// it is left to the email itself.
const HIDDEN = /^(?:bit\.ly|tinyurl\.com|t\.co|goo\.gl|rb\.gy|cutt\.ly|is\.gd|ow\.ly|buff\.ly|shorturl\.at|tiny\.cc|rebrand\.ly|lnkd\.in|t\.ly|s\.id)$/i;
export function applyLink(text) {
  for (const found of String(text || '').match(/https:\/\/[^\s<>"')\]]+/g) || []) {
    try {
      const url = new URL(found.replace(/[).,;]+$/, ''));
      if (url.username || url.password || HIDDEN.test(url.hostname) || /unsubscribe|preferences|optout/i.test(url.href) || url.href.length > 500) continue;
      return url.href;
    } catch { /* not a link */ }
  }
  return '';
}
