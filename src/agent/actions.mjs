// The fixed list of what a command can do (docs/roadmap/command-mode-plan.md, section 3). The model that reads your words
// may only pick names from this list; code fills in what each one works on, checks it against what InboxPilot has stored,
// and runs it. Nothing outside the list can be started by a command.
//
// Each action has a kind. `look` only reads. `prepare` changes something you can undo, and nothing leaves your PC except
// drafts in your own Gmail. `send` leaves your PC: you confirm one exact list first. `stop` works at once.
import { AppError } from '../errors.mjs';
import { ALL, inboxesOf, mayFetch, scoped } from './scope.mjs';
import { active } from '../pipeline/link.mjs';
import { checkChanges, settingOf } from './settings.mjs';

export const PAGES = {
  automation: 'Daily assistant', applications: 'Applications', ask: 'Ask', profile: 'Profile & resumes',
  ats: 'ATS score', accounts: 'Accounts & schedules', workspace: 'Email workspace', setup: 'Model & setup', health: 'App health',
};
// The lookups of Ask (ask.mjs) that an action answers with.
const LOOKUPS = { tests: 'events', deadlines: 'deadlines', agenda: 'agenda', shortlists: 'shortlists', openings: 'drives', placement: 'placement', replies: 'replies', latest: 'latest', email: 'search' };
const look = about => ({ kind: 'look', about }), text = (value, most) => typeof value === 'string' && value.trim().length > 0 && value.length <= most;

export const ACTIONS = {
  tests: look('when tests, assessments, interviews, talks or rounds are'),
  deadlines: look('last dates to apply, register or submit'),
  agenda: look('what is planned on a day, whether the person is free'),
  shortlists: look('results: whether the person was selected, shortlisted or cleared a round'),
  openings: look('questions about jobs, internships, drives, hiring companies, eligibility'),
  placement: look('what the placement office or university sent'),
  replies: look('whether recruiters answered applications already sent'),
  latest: look('a summary of new or important emails'),
  email: look('find or read one email about a subject, person or company'),
  applications: look('show the person’s own applications, drafts or letters and their status'),
  profile: look('show the person’s own profile, skills, resumes or preferences'),
  settings: look('what a setting of the app is now, such as the daily limit, the theme or quiet hours'),
  fit_score: look('how the fit score is worked out, or why one job got its score'),
  ats_score: look('the ATS score of a resume, or how good a resume is for applicant tracking systems'),
  scan: { kind: 'prepare', about: 'fetch and read new mail now' },
  change_setting: { kind: 'prepare', about: 'change a setting of the app, or a fact in the person’s profile', undo: true },
  choose_account: { kind: 'prepare', about: 'switch between the personal account, the university account and all accounts', undo: true },
  find_jobs: { kind: 'prepare', about: 'find open jobs and compare them with the profile and resume' },
  write_drafts: { kind: 'prepare', about: 'write application letters or drafts for jobs, without sending', undo: true },
  change_letter: { kind: 'prepare', about: 'change the text of a letter: shorter, more formal, mention something', undo: true },
  choose_resume: { kind: 'prepare', about: 'attach a different resume to an application', undo: true },
  mark_reviewed: { kind: 'prepare', about: 'mark emails as read or reviewed', undo: true },
  open_page: { kind: 'prepare', about: 'open a page of the app: applications, profile, ATS score, accounts, model and setup, app health' },
  send_applications: { kind: 'send', about: 'send applications, or apply to jobs' },
  add_calendar: { kind: 'send', about: 'put a test, interview or other event on the calendar' },
  pause_sending: { kind: 'stop', about: 'pause or stop all sending' },
  cancel_application: { kind: 'stop', about: 'cancel or hold back an application that is waiting to go out' },
  stop_command: { kind: 'stop', about: 'stop what InboxPilot is doing now' },
};
export const kindOf = action => ACTIONS[action]?.kind || '';
export const lookupOf = action => LOOKUPS[action] || '';
export const actionOfLookup = lookup => Object.keys(LOOKUPS).find(action => LOOKUPS[action] === lookup) || 'email';

// ---------- Checking a step ----------
const refuse = message => { throw new AppError('COMMAND_STEP', message); };
const ids = (value, most = 200) => Array.isArray(value) && value.length > 0 && value.length <= most && value.every(item => text(item, 400)) ? [...new Set(value)] : null;

// The jobs a command can work on, by key: one email's single job, or one post in a list of openings.
export const jobKey = (alertId, recruiterEmail = '') => `${alertId}|${recruiterEmail || ''}`;

// Checks one step against what is stored now, and returns it with exactly the inputs its action takes. Anything the step
// names must exist and belong to the account you chose: an unknown id, address, page or account is refused here, whoever
// asked for it.
// What each action takes besides `question`. Anything else in a step (an address, a path) is refused, not left out.
const TAKES = {
  applications: ['which', 'drafts', 'company'], choose_account: ['account'], write_drafts: [], change_letter: ['drafts', 'how'], choose_resume: ['drafts', 'resume'], send_applications: ['drafts'],
  find_jobs: ['jobs', 'companies', 'about', 'notCompanies', 'notAbout', 'notJobs', 'minFit', 'most', 'kind', 'range', 'closing', 'unread', 'since'], mark_reviewed: ['emails'], add_calendar: ['emails'], open_page: ['page', 'drafts'], cancel_application: ['drafts'],
  change_setting: ['changes', 'check'], settings: ['keys'], fit_score: ['company'], ats_score: ['resume'],
};
export function checkStep(step, whole, controls = null) {
  const action = String(step?.action || ''), args = step?.args || {}, state = scoped(whole);
  if (!Object.hasOwn(ACTIONS, action)) refuse('InboxPilot does not have that action.');
  if (Object.keys(args).some(name => name !== 'question' && !(TAKES[action] || ['company']).includes(name))) refuse('InboxPilot does not take that for this action.');
  const draftsOf = (list, statuses, what) => {
    const found = ids(list) || refuse(`Say which application ${what}.`);
    for (const id of found) {
      const draft = state.drafts.find(item => item.id === id);
      if (!draft) refuse('That application is no longer here.');
      if (!statuses.includes(draft.status)) refuse(`The application to ${draft.company || draft.to || 'that company'} ${draft.status === 'sent' ? 'was already sent' : draft.status === 'outbox' ? 'is already waiting to go out' : 'is not waiting any more'}.`);
    }
    return found;
  };
  if (LOOKUPS[action]) return { action, args: { question: text(args.question, 500) ? args.question : '', ...(args.company ? { company: String(args.company).slice(0, 120) } : {}) } };
  switch (action) {
    case 'applications': return { action, args: { which: ['waiting', 'going', 'sent'].includes(args.which) ? args.which : '', ...(args.drafts ? { drafts: draftsOf(args.drafts, ['review', 'outbox', 'sending', 'sent', 'uncertain'], 'to show') } : {}), ...(text(args.company, 120) ? { company: args.company } : {}) } };
    case 'profile': case 'scan': case 'pause_sending': return { action, args: {} };
    // Settings by command: each one is known, its value allowed, and one that lets InboxPilot do more waits for your yes.
    case 'change_setting': {
      const changes = checkChanges(args.changes, whole, controls);
      return { action, args: { changes: changes.map(({ key, value }) => ({ key, value })), ...(args.check === true ? { check: true } : {}) } };
    }
    case 'settings': return { action, args: { keys: (Array.isArray(args.keys) ? args.keys : []).filter(key => settingOf(key)).slice(0, 8) } };
    case 'fit_score': return { action, args: text(args.company, 120) ? { company: args.company } : {} };
    case 'ats_score': return { action, args: args.resume && state.attachments.some(file => file.id === args.resume) ? { resume: args.resume } : {} };
    case 'choose_account':
      if (args.account !== ALL && !whole.accounts.some(account => account.id === args.account)) refuse('That Gmail account is not connected.');
      return { action, args: { account: args.account } };
    case 'find_jobs': {
      const out = {};
      if (args.jobs) {
        out.jobs = ids(args.jobs) || refuse('Say which jobs you mean.');
        for (const key of out.jobs) {
          const at = key.indexOf('|'), alert = state.alerts.find(item => item.id === key.slice(0, at)), recruiter = key.slice(at + 1);
          if (!alert || (recruiter && !(alert.openings || []).some(opening => opening.recruiterEmail === recruiter))) refuse('That job is no longer in your mail.');
        }
      }
      for (const name of ['companies', 'about', 'notCompanies', 'notAbout', 'notJobs']) if (args[name]?.length) out[name] = ids(args[name]) || refuse('Say which jobs you mean.');
      if (args.minFit !== undefined) { if (!Number.isInteger(args.minFit) || args.minFit < 0 || args.minFit > 100) refuse('Give the lowest fit as a number from 0 to 100.'); out.minFit = args.minFit; }
      if (args.most !== undefined) { if (!Number.isInteger(args.most) || args.most < 1) refuse('Say how many jobs you mean.'); out.most = args.most; }
      if (args.kind) out.kind = ['internship', 'full-time'].includes(args.kind) ? args.kind : refuse('Say internships or full-time jobs.');
      for (const name of ['range', 'closing']) if (args[name]) { const { from, to, label } = args[name]; if (!Number.isFinite(from) || !Number.isFinite(to)) refuse('Say which days you mean.'); out[name] = { from, to, label: String(label || '').slice(0, 60) }; }
      // Set by a routine: only jobs that were read since its last run.
      if (args.since !== undefined) { if (!Number.isFinite(args.since)) refuse('Say which days you mean.'); out.since = args.since; }
      return { action, args: out };
    }
    case 'write_drafts': return { action, args: {} };
    case 'change_letter':
      if (!text(args.how, 500)) refuse('Say what to change in the letter.');
      return { action, args: { drafts: draftsOf(args.drafts, ['review'], 'to change').slice(0, 1), how: args.how.trim() } };
    case 'choose_resume': {
      const file = state.attachments.find(item => item.id === args.resume);
      if (!file) refuse('That resume is not in your library.');
      if (!file.approved) refuse(`${file.name} is not approved yet. Approve it under Profile & resumes first.`);
      return { action, args: { drafts: draftsOf(args.drafts, ['review'], 'it is for'), resume: file.id } };
    }
    case 'mark_reviewed': {
      const found = ids(args.emails, 1000) || refuse('Say which emails you mean.');
      if (found.some(id => !state.alerts.some(alert => alert.id === id))) refuse('That email is no longer here.');
      return { action, args: { emails: found } };
    }
    case 'open_page':
      if (!Object.hasOwn(PAGES, args.page)) refuse('InboxPilot does not have that page.');
      return { action, args: { page: args.page, ...(args.drafts ? { drafts: draftsOf(args.drafts, ['review', 'outbox', 'sending', 'sent', 'uncertain'], 'to open').slice(0, 1) } : {}) } };
    // Without a list of its own, it sends what the steps before it wrote.
    case 'send_applications': return { action, args: args.drafts ? { drafts: draftsOf(args.drafts, ['review'], 'to send') } : {} };
    case 'add_calendar': {
      const found = ids(args.emails, 20) || refuse('Say which event to add.');
      for (const id of found) {
        const alert = state.alerts.find(item => item.id === id);
        if (!alert?.event?.start) refuse('That email has no exact date and time to add.');
        if (!active(alert)) refuse('That event was moved or cancelled by a later email.');
      }
      return { action, args: { emails: found } };
    }
    case 'cancel_application': return { action, args: { drafts: draftsOf(args.drafts, ['outbox'], 'to cancel') } };
    case 'stop_command': return { action, args: {} };
    default: return refuse('InboxPilot does not have that action.');
  }
}

// A whole plan: known steps in an order that makes sense, at most one list to confirm.
export function checkPlan(steps, state, controls = null) {
  if (!Array.isArray(steps) || !steps.length || steps.length > 8) refuse('InboxPilot could not turn that into steps.');
  const checked = steps.map(step => checkStep(step, state, controls)), found = checked.findIndex(step => step.action === 'find_jobs');
  checked.forEach((step, index) => {
    if ((step.action === 'write_drafts' || (step.action === 'send_applications' && !step.args.drafts)) && (found < 0 || found > index)) refuse('Say which jobs you mean first.');
    if (step.action === 'send_applications' && !step.args.drafts && !checked.slice(found, index).some(item => item.action === 'write_drafts')) refuse('An application is written and checked before it is sent.');
  });
  if (checked.some(step => asksFirst(step, state, controls)) && checked.some(step => kindOf(step.action) === 'send')) refuse('Change that setting in a command of its own, so that you can see it and confirm it first.');
  if (checked.filter(step => kindOf(step.action) === 'send').length > 1) refuse('Send applications and add to your calendar in two commands, so that each has its own list to confirm.');
  return checked;
}
// A setting that lets InboxPilot do more without asking, or one the model only guessed, is shown before it is changed.
export const asksFirst = (step, state, controls = null) => step.action === 'change_setting' && (step.args.check === true || checkChanges(step.args.changes, state, controls).some(change => change.why && !change.same));
// Whether an account's mail may be used now, for something a command started earlier.
export const reachable = (state, alert) => inboxesOf(alert).some(id => mayFetch(state, id));
