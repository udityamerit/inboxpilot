// App health: what went wrong inside InboxPilot, in which part and why, and how long its work took. It is kept in one small
// file on this PC. "Save health report" puts it in a ZIP in the Downloads folder. InboxPilot sends it nowhere: the person
// shares it with the owner themselves.
//
// The rule of this file: nothing about you. No name, address, email, subject, company, resume, letter, question, key or
// password can get in, because nothing here is ever copied from a message or a text. Every value is a number, a time, or a
// word that has to match a list or a strict pattern below. The text of an error is never kept: its code, its kind and the
// place in InboxPilot's own code say what happened. test/health.test.mjs plants personal data everywhere and looks for it.
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { crc32, deflateRawSync } from 'node:zlib';
import { AppError } from './errors.mjs';
import { isNewer } from './updates.mjs';

const MAX_PROBLEMS = 300, MAX_TIMELINE = 400, MAX_TIMES = 200, KEEP_DAYS = 60, DAY = 86400000;

// The parts of InboxPilot a problem can belong to.
export const AREAS = {
  scan: 'Reading your mail', google: 'Google accounts', ask: 'Ask', commands: 'Commands', letters: 'Writing applications', sending: 'Sending applications', calendar: 'Calendar',
  profile: 'Profile and resumes', ats: 'ATS score', model: 'AI model', voice: 'Voice', settings: 'Settings', updates: 'Updates', data: 'Stored data', window: 'The window', service: 'Starting and closing', other: 'Other',
};
const ROUTES = [[/^\/api\/(?:scan|alerts|filtered)/, 'scan'], [/^\/api\/(?:oauth|accounts)/, 'google'], [/^\/api\/ask/, 'ask'], [/^\/api\/(?:commands|routines)/, 'commands'], [/^\/api\/(?:drafts\/(?:create|update|preview|unqueue)|style|overleaf)/, 'letters'], [/^\/api\/(?:drafts|sending)/, 'sending'], [/^\/api\/calendar/, 'calendar'], [/^\/api\/(?:profile|resumes)/, 'profile'], [/^\/api\/ats/, 'ats'], [/^\/api\/(?:status|run|download|model|runtime|cloud)/, 'model'], [/^\/api\/voice/, 'voice'], [/^\/api\/(?:settings|startup)/, 'settings'], [/^\/api\/update/, 'updates'], [/^\/api\/(?:lock|session)/, 'data'], [/^\/api\/health/, 'other']];
export const areaOf = path => ROUTES.find(([pattern]) => pattern.test(path))?.[1] || 'other';

// What each code means and where the developer should look first. A code without an entry is shown as it is.
const CODES = {
  OLLAMA_OFFLINE: ['Ollama was not running or stopped answering.', 'Start Ollama again by itself and wait for it before a scan.'],
  OLLAMA_ERROR: ['Ollama refused to run the model.', 'Compare the model and its size with the memory of this PC; offer a smaller model.'],
  TIMEOUT: ['The model took longer than the time allowed.', 'Suggest a smaller model on PCs like this one, or shorten what the model has to read.'],
  START_FAILED: ['Ollama could not be started.', 'Check how Ollama is found and started on this version of Windows.'],
  NOT_INSTALLED: ['Ollama is not installed.', 'Make setting up Ollama easier on the first start.'],
  MODEL_UNAVAILABLE: ['The chosen model is no longer installed.', 'Offer another installed model at once.'],
  GENERATION_FAILED: ['The model stopped with an error.', 'Often too little memory: compare with the memory figures.'],
  INCOMPLETE_RESPONSE: ['The model stopped before its answer was complete.', 'Give this step more room for its answer, or shorten what it reads.'],
  INVALID_RESPONSE: ['The model gave an empty answer.', 'Try again once before giving up.'],
  INVALID_OUTPUT: ['The answer of the model had the wrong form.', 'Check the answer form of this step with this model.'],
  ANALYSIS_INVALID: ['The model could not judge an email in the form asked for.', 'Check the reading step with this model.'],
  TRIAGE_INVALID: ['The model could not sort the emails in the form asked for.', 'Check the sorting step with this model.'],
  OPENINGS_INVALID: ['The model could not split a list of openings.', 'Check that step with this model.'],
  UNHELPFUL_OUTPUT: ['The model wrote text that could not be used.', 'Check the writing step with this model.'],
  UNSUPPORTED_EVIDENCE: ['The model claimed something it could not support, so the text was refused.', 'Check the writing step with this model.'],
  EMBED_FAILED: ['Comparing by meaning failed.', 'Check the small comparison model.'],
  NO_CONNECTION: ['This PC had no working internet connection at that time.', 'Nothing to repair: InboxPilot waits and goes on by itself. If the PC was online, its network blocks the address.'],
  GOOGLE_OFFLINE: ['Google could not be reached.', 'Google gave no answer in time, or the connection broke off. Check that InboxPilot tries again by itself.'],
  GOOGLE_API: ['Google refused a request.', 'Look at the answer number of this problem.'],
  MCP_API_DISABLED: ['The Gmail MCP API is not turned on for this Google app.', 'The account card shows the step. Check that it is clear enough.'],
  MCP_FORBIDDEN: ['This Google app is not set up as an AI assistant.', 'The account card shows the step. Check that it is clear enough.'],
  READ_CONFIRMATION: ['Google wants the person’s OK before it shows some emails of an account.', 'Nothing is broken: the account card has Answer Google. Check that it is seen.'],
  MAIL_CONFIRMATION: ['Google wants the person’s OK before InboxPilot may do this.', 'Up to version 0.11.8 this was mostly about reading, which InboxPilot then did the older way. Since 0.11.9 the account card has Answer Google.'],
  MAIL_DENIED: ['The person told Google not to allow it.', 'Nothing to do.'],
  MAIL_UNSUPPORTED: ['Google’s way for AI tools cannot do this step.', 'Say what the person can do in Gmail instead.'],
  MAIL_POLICY: ['The organisation behind a Google account does not allow this.', 'Say so before the person tries again.'],
  AUTH_REVOKED: ['The Google sign-in has ended.', 'Usual every 7 days while the Google app is in testing. Make connecting again one step.'],
  GOOGLE_AUTH: ['Google did not accept the sign-in details.', 'Check the steps for the Google app.'],
  RATE_LIMIT: ['Google asked InboxPilot to slow down.', 'Send fewer requests in a row.'],
  MISSING_SCOPE: ['A permission was not granted at sign-in.', 'Show more clearly which boxes to tick.'],
  SEND_UNCERTAIN: ['The connection broke while an application was sent.', 'Check how the result is looked up afterwards.'],
  SEND_REFUSED: ['Gmail refused to send an application.', 'Look at the answer number of this problem.'],
  DRAFT_STORE: ['An application could not be stored in Gmail’s Drafts.', 'Check that it is tried again by itself.'],
  DRAFT_DELETE: ['A draft could not be deleted in Gmail.', 'Say that the person can delete it in Gmail.'],
  DRAFT_MISSING: ['An application was no longer there.', 'Check that the page shows the state of now.'],
  DRAFT_CHANGED: ['A draft had been changed in Gmail in the meantime.', 'Expected: the new version has to be read first.'],
  DRAFT_INVALID: ['A letter was not good enough to be shown.', 'Check the writing step with this model.'],
  ATTACHMENT_MISSING: ['The resume of an application was no longer in InboxPilot.', 'Check that a waiting application gets the resume of now when its own is removed.'],
  ATTACHMENT_CHANGED: ['A resume had changed since the application was approved.', 'Expected: it has to be approved again.'],
  RESUME_REQUIRED: ['No resume was there to attach.', 'Show earlier where to add one.'],
  SENDING_PAUSED: ['Sending was paused.', 'Expected: the person is asked whether to resume it.'],
  GITHUB_LIMIT: ['GitHub’s reads for one internet connection were used up for this hour.', 'Nothing is broken: InboxPilot reads the projects by itself within the hour. One import takes two of the 60 reads; other programs on the same connection count too.'],
  GITHUB_ERROR: ['GitHub could not be read.', 'Look whether it works again later.'],
  PORTFOLIO_ERROR: ['The portfolio page could not be opened.', 'Check what kind of page it is.'],
  PORTFOLIO_EMPTY: ['The portfolio page had too little text to read.', 'Collect the kinds of pages that fail.'],
  DOCUMENT_ERROR: ['A document could not be read.', 'Collect the kinds of files that fail.'],
  DOCUMENT_TIMEOUT: ['Reading a document took too long.', 'Check large files with many pages.'],
  NO_TEXT: ['A document had no text, usually a scan.', 'Explain the way out more clearly.'],
  CLOUD_HTTP: ['The online model service refused a request.', 'Look at the answer number of this problem.'],
  CLOUD_NETWORK: ['The online model service could not be reached.', 'Check that InboxPilot goes on with another model.'],
  CLOUD_EXHAUSTED: ['Every free online model was used up for now.', 'Say earlier that the free limit is near.'],
  VOICE_START: ['The voice engine did not start.', 'Compare the graphics chip and processor of the PCs it fails on.'],
  VOICE_FAILED: ['Speech could not be turned into text.', 'Compare the graphics chip and processor of the PCs it fails on.'],
  VOICE_DOWNLOAD: ['The voice model could not be downloaded.', 'Check that the download goes on where it stopped.'],
  UPDATE_DOWNLOAD: ['An update could not be downloaded.', 'Check that the download goes on where it stopped.'],
  UPDATE_INSTALL: ['Windows did not start the update.', 'Check the installer on this version of Windows.'],
  UPDATE_CHECKSUM: ['A downloaded update was damaged.', 'Check the published files.'],
  WINDOWS_ERROR: ['Windows did not carry out a request.', 'Check this step on this version of Windows.'],
  WINDOWS_TIMEOUT: ['Windows took too long.', 'Check this step on slow PCs.'],
  VAULT_CORRUPT: ['The stored data could not be opened.', 'Urgent: check how the data was written last.'],
  DATA_OPEN: ['The stored data could not be opened.', 'Urgent: check how the data was written last.'],
  MIGRATION_FAILED: ['Older data could not be moved to the new form.', 'Urgent: check the move from the version before.'],
  EGRESS_BLOCKED: ['InboxPilot stopped a connection to a site it does not use.', 'Find the part that asked for it.'],
  BUSY: ['Something else was running, so this had to wait.', 'Let it wait in line instead of refusing it.'],
  STOPPED_UNEXPECTEDLY: ['InboxPilot did not close normally the last time.', 'Look at what happened just before it in the timeline. Switching the PC off counts too.'],
  INTERNAL_ERROR: ['A mistake in InboxPilot’s own code.', 'Open the place given for this problem.'],
  PAGE_ERROR: ['A mistake in the code of the window.', 'Open the place given for this problem.'],
  PAGE_LOST: ['The window lost its connection to InboxPilot.', 'Check whether InboxPilot had stopped.'],
};
const KINDS = new Set(['Error', 'TypeError', 'ReferenceError', 'RangeError', 'SyntaxError', 'URIError', 'EvalError', 'AggregateError', 'AbortError', 'TimeoutError', 'DOMException', 'AppError']);
const CODE = /^[A-Z][A-Z0-9_]{2,40}$/, ROUTE = /^\/api\/[a-z]+(?:[/-][a-z]+){0,5}$/, STEP = /^[a-z][a-z -]{1,40}$/, PLACE = /^(?:src|public)\/(?:[a-z][a-z0-9-]*\/){0,3}[a-z][a-z0-9-]*\.(?:mjs|js):\d{1,6}$/;
// Codes that only answer something you typed or chose. They count little, but many of them point to an unclear page.
const GUIDANCE = new Set(['SETTINGS', 'PROFILE', 'ROUTINE', 'ASK_QUESTION', 'FILE_TYPE', 'FILE_SIZE', 'FILE_DATA', 'NO_TEXT', 'JOB_TEXT', 'PASSPHRASE_WRONG', 'PASSPHRASE_WEAK', 'PASSPHRASE_WAIT', 'LOCKED', 'CANCELLED', 'UNAUTHORIZED', 'FORBIDDEN', 'LINK_EXPIRED', 'NOT_FOUND', 'COMMAND_LIST_CHANGED', 'COMMAND_DONE', 'BUSY', 'GITHUB_USER', 'PORTFOLIO_URL', 'OVERLEAF_URL', 'TIMEZONE', 'SCHEDULE', 'MODEL_REQUIRED', 'PROFILE_REQUIRED', 'NOT_INSTALLED', 'SENDING_PAUSED', 'READ_CONFIRMATION', 'MAIL_DENIED', 'GOOGLE_QUESTION', 'DRAFT_CHANGED', 'ATTACHMENT_CHANGED']);
// What lies outside InboxPilot and passes by itself. App health names it apart from what InboxPilot did wrong.
const OUTSIDE = new Set(['NO_CONNECTION', 'GITHUB_LIMIT']);
// A service that gave no answer, and the reasons that mean that this PC found no way out to it.
const NO_ANSWER = new Set(['GOOGLE_OFFLINE', 'CLOUD_NETWORK']), NO_WAY_OUT = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH', 'ENETDOWN', 'EADDRNOTAVAIL']);
// Problems whose cause was found and removed: the first version without it, and what is different since. One that comes
// back in that version or a later one counts as a problem again.
const SOLVED = {
  'google MAIL_CONFIRMATION': ['0.11.9', 'Google’s question about reading an account has its own button, Answer Google, on the account card. InboxPilot no longer asks again for each email.'],
  'scan GOOGLE_OFFLINE': ['0.11.10', 'While the PC is offline, InboxPilot waits and goes on about a minute after the connection is back. It no longer counts each try as a problem.'],
  'letters ATTACHMENT_MISSING': ['0.11.1', 'An application whose resume was removed gets your current resume by itself, and always opens.'],
  'profile PORTFOLIO_EMPTY': ['0.10.3', 'Portfolio pages that a browser builds first can be read too.'],
  'profile GITHUB_LIMIT': ['0.11.10', 'When GitHub allows no more requests for the hour, InboxPilot waits and reads your projects by itself.'],
};
const solvedIn = ({ area, code, version }) => { const [since, fix] = SOLVED[`${area} ${code}`] || []; return since && isNewer(since, version) ? { solved: since, fix } : { solved: '', fix: '' }; };
const NEVER = new Set(['CANCELLED', 'LOCKED', 'UNAUTHORIZED', 'FORBIDDEN', 'LINK_EXPIRED', 'PASSPHRASE_WRONG', 'PASSPHRASE_WAIT']);

// Places in InboxPilot's own files, and the name of a library, from an error's stack. Folders of the PC never pass.
function placesIn(stack) {
  const out = [];
  for (const line of String(stack || '').split('\n').slice(1)) {
    const own = line.replace(/\\/g, '/').match(/\/((?:src|public)\/[a-z0-9/-]+\.(?:mjs|js)):(\d+):\d+\)?\s*$/);
    if (own && !line.includes('node_modules')) { const place = `${own[1]}:${own[2]}`; if (PLACE.test(place) && !out.includes(place)) out.push(place); }
    if (out.length === 4) break;
  }
  return out;
}
const number = value => Number.isFinite(value) ? Math.round(value) : 0;
const plain = (value, pattern, fallback = '') => pattern.test(String(value || '')) ? String(value) : fallback;
const dayOf = at => new Date(at).toISOString().slice(0, 10);

export const TIMES = { answer: 'An answer of the model', email: 'Reading one email', scan: 'A whole scan', ask: 'A reply in Ask', letter: 'Writing one application', start: 'Starting InboxPilot' };
function spread(values) {
  const sorted = [...values].sort((a, b) => a - b), at = share => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] || 0;
  return { count: sorted.length, median: at(0.5), slow: at(0.95), longest: sorted.at(-1) || 0 };
}

export class HealthLog {
  // `file` holds the log; without it, the log lives in memory (tests).
  constructor({ file = '', version = '', now = Date.now, system = systemFacts } = {}) {
    Object.assign(this, { file, version: plain(version, /^\d+\.\d+\.\d+(?:-[a-z0-9.]+)?$/i, 'unknown'), now, system });
    this.data = { problems: [], timeline: [], times: {}, running: false, since: new Date(now()).toISOString() };
    this.timer = null;
    if (file && existsSync(file)) try { const kept = JSON.parse(readFileSync(file, 'utf8')); if (Array.isArray(kept.problems) && Array.isArray(kept.timeline)) this.data = { ...this.data, ...kept, times: kept.times || {} }; } catch { /* A damaged log starts afresh. */ }
  }
  write() {
    clearTimeout(this.timer); this.timer = null;
    if (!this.file) return;
    try { mkdirSync(dirname(this.file), { recursive: true }); writeFileSync(`${this.file}.new`, JSON.stringify(this.data)); renameSync(`${this.file}.new`, this.file); } catch { /* A full disk must not stop InboxPilot. */ }
  }
  soon() { if (!this.timer && this.file) { this.timer = setTimeout(() => this.write(), 3000); this.timer.unref?.(); } }
  event(kind, detail = {}) { this.data.timeline.push({ at: new Date(this.now()).toISOString(), kind, ...detail }); this.data.timeline = this.data.timeline.slice(-MAX_TIMELINE); this.soon(); }

  // Something failed. `area` is a key of AREAS, `action` a route or a few fixed words from the caller.
  problem(area, action, error, { place = '' } = {}) {
    try {
      const known = error instanceof AppError, given = plain(known || CODE.test(String(error?.code || '')) ? error?.code : '', CODE, 'INTERNAL_ERROR'), system = plain(error?.cause?.code, CODE), code = known && NO_ANSWER.has(given) && NO_WAY_OUT.has(system) ? 'NO_CONNECTION' : given;
      if (NEVER.has(code)) return null;
      const at = new Date(this.now()).toISOString(), kind = plain(KINDS.has(error?.name) ? error.name : known ? 'AppError' : 'Error', /^\w+$/), answer = Number.isInteger(error?.httpStatus) && error.httpStatus >= 100 && error.httpStatus < 600 ? error.httpStatus : 0;
      const places = [...(PLACE.test(place) ? [place] : []), ...placesIn(error?.stack)].slice(0, 4), entry = { area: Object.hasOwn(AREAS, area) ? area : 'other', action: ROUTE.test(action) || STEP.test(action) ? action : 'other', code, kind, system, answer, places, version: this.version };
      const weight = code === 'INTERNAL_ERROR' || code === 'PAGE_ERROR' || !known && code !== 'STOPPED_UNEXPECTEDLY' && code !== 'PAGE_LOST' ? 'bug' : OUTSIDE.has(code) ? 'outside' : GUIDANCE.has(code) ? 'guidance' : 'failure';
      const same = this.data.problems.find(item => item.version === this.version && ['area', 'action', 'code', 'kind', 'system', 'answer'].every(key => item[key] === entry[key]) && item.places[0] === entry.places[0]);
      if (same) { same.count++; same.last = at; same.days = [...new Set([...same.days, dayOf(at)])].slice(-KEEP_DAYS); }
      else this.data.problems.push({ id: randomUUID().slice(0, 8), ...entry, weight, count: 1, first: at, last: at, days: [dayOf(at)] });
      this.data.problems = this.data.problems.filter(item => this.now() - +new Date(item.last) < KEEP_DAYS * DAY).slice(-MAX_PROBLEMS);
      this.event('problem', { area: entry.area, code });
      return code;
    } catch { return null; }
  }
  // From the window: only where in InboxPilot's own page code, and what kind.
  page(input) {
    const file = plain(input?.file, /^[a-z][a-z-]{1,30}\.js$/), line = Number.isInteger(input?.line) && input.line > 0 && input.line < 1e6 ? input.line : 0;
    this.problem('window', plain(input?.view, /^(?:automation|applications|ask|profile|ats|accounts|workspace|setup|health)$/, 'page'), Object.assign(new Error(), { name: KINDS.has(input?.kind) ? input.kind : 'Error', code: 'PAGE_ERROR', stack: '' }), { place: file && line ? `public/${file}:${line}` : '' });
  }
  // Whether that version had this problem here: a request that failed, or a mistake of this kind in this file of the page.
  had(version, { action = '', file = '', kind = '' }) {
    return this.data.problems.some(item => item.version === version && (action ? item.action === action : item.code === 'PAGE_ERROR' && item.kind === kind && !!file && !!item.places[0]?.startsWith(`public/${file}:`)));
  }
  time(kind, ms) {
    if (!Object.hasOwn(TIMES, kind) || !(ms >= 0)) return;
    this.data.times[kind] = [...(this.data.times[kind] || []), number(ms)].slice(-MAX_TIMES); this.soon();
  }
  async timed(kind, work) { const from = this.now(); const result = await work(); this.time(kind, this.now() - from); return result; }

  started(ms = 0) {
    if (this.data.running) this.problem('service', 'last session', Object.assign(new Error(), { code: 'STOPPED_UNEXPECTEDLY', stack: '' }));
    this.data.running = true; if (ms) this.time('start', ms); this.event('start', { version: this.version }); this.write();
  }
  stopped() { this.data.running = false; this.event('stop'); this.write(); }
  // Called while the process is going down: written at once.
  crash(error) { this.problem('service', 'sudden end', error); this.write(); }
  clear() { this.data = { problems: [], timeline: [], times: {}, running: this.data.running, since: new Date(this.now()).toISOString() }; this.write(); return this.publicState(); }

  // What fails in the version of now comes first. An earlier version may have had problems that are long solved.
  ranked() {
    const worth = { bug: 5, failure: 3, guidance: 1, outside: 1 };
    return this.data.problems.map(item => OUTSIDE.has(item.code) ? { ...item, weight: 'outside' } : item).map(item => ({ ...item, ...solvedIn(item), current: item.version === this.version, areaName: AREAS[item.area], why: CODES[item.code]?.[0] || (item.weight === 'guidance' ? 'InboxPilot asked for something else than what was entered.' : 'InboxPilot could not finish this step.'), look: CODES[item.code]?.[1] || (item.weight === 'guidance' ? 'Check that the page says clearly what is needed.' : item.places.length ? 'Open the place given for this problem.' : 'Look up this code in the source.'), rank: worth[item.weight] * Math.log2(1 + item.count) * (1 + Math.min(item.days.length, 10) / 5) })).sort((a, b) => b.current - a.current || b.rank - a.rank);
  }
  times() { return Object.fromEntries(Object.entries(TIMES).filter(([kind]) => this.data.times[kind]?.length).map(([kind, label]) => [kind, { label, ...spread(this.data.times[kind]) }])); }
  publicState() {
    const { now, outside, earlier } = sorted(this.ranked()), shown = list => list.slice(0, 40).map(({ id, areaName, code, why, count, last, weight, solved, fix }) => ({ id, areaName, code, why, count, last, weight, solved, fix }));
    return { since: this.data.since, version: this.version, problems: shown(now), outside: shown(outside), earlier: shown(earlier), more: Math.max(0, now.length - 40), bugs: now.filter(item => item.weight === 'bug').length, failures: now.filter(item => item.weight === 'failure').length, times: this.times() };
  }

  // The report: the same facts as text to read, and as tables and one file to work with.
  report({ settings = {}, usage = {}, live = null } = {}) {
    const at = new Date(this.now()).toISOString(), problems = this.ranked(), times = this.times(), system = { ...this.system(), ...liveFacts(live) };
    const data = { report: 'InboxPilot health report', format: 1, id: randomUUID(), savedAt: at, since: this.data.since, version: this.version, system, settings: cleanSettings(settings), usage: cleanUsage(usage), lookFirst: advice(problems, times, system, this.version), problems: problems.map(({ rank, ...item }) => item), times, timeline: this.data.timeline };
    return data;
  }
  zip(facts) {
    const data = this.report(facts), seconds = ms => ms < 10000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms / 1000)} s`, day = iso => iso.slice(0, 16).replace('T', ' ');
    const text = [
      'InboxPilot health report', `Saved ${day(data.savedAt)} UTC, version ${data.version}. Kept since ${day(data.since)} UTC.`, '',
      'This report is about the app, not about you. It holds no email, name, address, company, resume, letter, question, key or password.', '',
      'WHERE TO LOOK FIRST', ...(data.lookFirst.length ? data.lookFirst.map((line, index) => `${index + 1}. ${line}`) : ['Nothing stands out.']), '',
      'PROBLEMS', ...(data.problems.length ? data.problems.flatMap(item => [`- ${item.areaName}: ${item.why} (${item.code}${item.answer ? `, answer ${item.answer}` : ''}${item.system ? `, ${item.system}` : ''})`, `  ${item.count} ${item.count === 1 ? 'time' : 'times'} on ${item.days.length} ${item.days.length === 1 ? 'day' : 'days'}, last ${day(item.last)}, during ${item.action}${item.places.length ? `, at ${item.places.join(' < ')}` : ''}, in version ${item.version}`, item.solved ? `  Solved in ${item.solved}: ${item.fix}` : `  Next: ${item.look}`]) : ['None were recorded.']), '',
      'HOW LONG THINGS TOOK', ...(Object.keys(data.times).length ? Object.values(data.times).map(item => `- ${item.label}: usually ${seconds(item.median)}, slow ones ${seconds(item.slow)}, longest ${seconds(item.longest)} (${item.count} measured)`) : ['Nothing was measured yet.']), '',
      'THE PC', ...Object.entries(data.system).map(([key, value]) => `- ${key}: ${value}`), '', 'SETTINGS AND AMOUNTS', ...Object.entries({ ...data.settings, ...data.usage }).map(([key, value]) => `- ${key}: ${value}`), '',
    ].join('\r\n');
    const csv = rows => rows.map(row => row.map(cell => /[",\r\n]/.test(String(cell)) ? `"${String(cell).replace(/"/g, '""')}"` : String(cell)).join(',')).join('\r\n') + '\r\n';
    return zipOf([
      ['summary.txt', text], ['report.json', JSON.stringify(data, null, 2)],
      ['problems.csv', csv([['part', 'code', 'why', 'weight', 'times', 'days', 'first', 'last', 'during', 'answer', 'system', 'place', 'version', 'solved in'], ...data.problems.map(item => [item.areaName, item.code, item.why, item.weight, item.count, item.days.length, item.first, item.last, item.action, item.answer || '', item.system, item.places.join(' < '), item.version, item.solved])])],
      ['performance.csv', csv([['what', 'measured', 'usual ms', 'slow ms', 'longest ms'], ...Object.values(data.times).map(item => [item.label, item.count, item.median, item.slow, item.longest])])],
      ['timeline.csv', csv([['at', 'what', 'part', 'code', 'version'], ...data.timeline.map(item => [item.at, item.kind, AREAS[item.area] || '', item.code || '', item.version || ''])])],
    ], this.now());
  }
}

// ---------- Facts, each checked against what it may be ----------
const GB = 1024 ** 3, gb = bytes => `${(bytes / GB).toFixed(1)} GB`;
export function systemFacts() {
  return { windows: plain(`${os.version()} ${os.release()}`, /^[\w .()-]{3,80}$/, 'unknown'), processor: plain(os.cpus()[0]?.model?.trim(), /^[\w .()@-]{3,80}$/, 'unknown'), cores: os.cpus().length, memory: gb(os.totalmem()), kind: plain(os.arch(), /^\w+$/), node: process.versions.node };
}
const FAMILIES = /^(?:qwen\d*|qwen[\d.]*moe|llama|gemma\d*|mistral\d*|phi\d*|deepseek\d*|gptoss|gpt-oss|granite\w*|command-r|cohere\d*|falcon\d*|stablelm|starcoder\d*|olmo\d*|glm\d*|smollm\d*|nomic-bert|bert)$/;
// Only the kind of model: a model of your own can carry any name.
export const modelFacts = model => model ? { model: `${plain(String(model.family || '').toLowerCase(), FAMILIES, 'other')} ${plain(model.parameterSize, /^[\d.]+[KMBT]$/i)} ${plain(model.quantization, /^(?:I?Q\d(?:_(?:\d|K|K_[SML]|K_XL|XX?S|XS|S|M|L))?|B?F\d{2}|U?INT\d|MXFP\d)$/i)}`.replace(/\s+/g, ' ').trim() } : {};
function liveFacts(live) {
  if (!live) return {};
  const out = {}, share = value => `${number(value)}%`;
  const both = (part, write) => `${write(part.app)}, its model ${write(part.model)}`;
  if (live.cpu) out['processor used by InboxPilot'] = both(live.cpu, share);
  if (live.memory) out['memory used by InboxPilot'] = both(live.memory, gb);
  if (live.gpu) Object.assign(out, { graphics: plain(live.gpu.name, /^[\w .()@/-]{3,80}$/, 'unknown'), 'graphics memory': live.gpu.size > 0 ? gb(live.gpu.size) : 'unknown', 'graphics chip used by InboxPilot': both(live.gpu, share) });
  if (live.video) out['graphics memory used by InboxPilot'] = both(live.video, gb);
  if (live.model) Object.assign(out, modelFacts(live.model), { 'model runs on': plain(live.model.runsOn, /^(?:graphics|processor|both)$/, 'not loaded') });
  if (live.ollama) out.ollama = plain(live.ollama, /^\d+\.\d+\.\d+(?:-[a-z0-9]+)?$/i, 'unknown');
  return out;
}
const CHOICES = { theme: /^(?:light|dark|system)$/, scanMode: /^(?:important|all)$/, applications: /^(?:manual|automatic)$/ }, SWITCHES = ['enabled', 'sync', 'calendar', 'notifications', 'autoDraft', 'automaticCloud'], NUMBERS = ['lookbackDays', 'keepDays', 'intervalMinutes', 'dailyCap', 'undoMinutes'];
export function cleanSettings(settings) {
  const out = {};
  for (const [key, pattern] of Object.entries(CHOICES)) if (pattern.test(String(settings[key]))) out[key] = settings[key];
  for (const key of SWITCHES) if (typeof settings[key] === 'boolean') out[key] = settings[key];
  for (const key of NUMBERS) if (Number.isFinite(settings[key])) out[key] = settings[key];
  const online = /^cloud:(openrouter|groq|gemini|auto)\b/.exec(String(settings.model || ''))?.[1];
  out.modelKind = !settings.model ? 'none' : online ? `online (${online})` : /^cloud:/.test(settings.model) ? 'online' : 'on this PC';
  return out;
}
const COUNTS = ['accounts', 'emails', 'cards', 'drafts', 'resumes', 'conversations', 'commands', 'routines', 'passages'];
const cleanUsage = usage => Object.fromEntries(COUNTS.filter(key => Number.isInteger(usage[key]) && usage[key] >= 0).map(key => [key, usage[key]]));
export const usageOf = state => ({ accounts: state.accounts.length, emails: Object.keys(state.processed || {}).length, cards: state.alerts.length, drafts: state.drafts.length, resumes: state.attachments.length, conversations: (state.conversations || []).length, commands: (state.commands || []).length, routines: (state.routines || []).length, passages: (state.knowledge || []).length });

// The same failure in the same part is one entry, whatever step or version it was seen in; the newest version is named.
function alike(problems) {
  const found = new Map();
  for (const item of problems) {
    const key = `${item.area} ${item.code}`, same = found.get(key);
    if (!same) found.set(key, { ...item });
    else Object.assign(same, { count: same.count + item.count, ...(item.last > same.last ? { last: item.last, version: item.version, solved: item.solved, fix: item.fix } : {}) });
  }
  return [...found.values()];
}
// Three lists: what goes wrong in the version of now, what lay outside InboxPilot, and what only earlier versions had.
function sorted(all) {
  const among = (list, item) => list.some(other => other.area === item.area && other.code === item.code);
  const now = alike(all.filter(item => item.current && item.weight !== 'outside')), outside = alike(all.filter(item => item.weight === 'outside' && !item.solved));
  return { now, outside, earlier: alike(all.filter(item => !item.current && item.weight !== 'guidance' && !among(now, item) && !among(outside, item))) };
}
// What would help most, from what failed in this version and how long things took.
function advice(all, times, system, version) {
  const out = [], { now: problems, earlier } = sorted(all), before = earlier.filter(item => !item.solved), solved = earlier.filter(item => item.solved), slow = times.answer?.median > 30000, own = system['model runs on'];
  for (const item of problems.filter(entry => entry.weight !== 'guidance').slice(0, 5)) out.push(`${item.areaName}: ${item.why} ${item.look}${item.places[0] ? ` (${item.places[0]})` : ''}`);
  if (before.length) out.push(`Only in earlier versions, not in ${version} so far: ${before.slice(0, 6).map(item => `${item.areaName}, ${item.code} (${item.count} ${item.count === 1 ? 'time' : 'times'}, last in ${item.version})`).join('; ')}.`);
  if (solved.length) out.push(`Solved, and not seen since: ${solved.slice(0, 6).map(item => `${item.areaName}, ${item.code} (${item.count} ${item.count === 1 ? 'time' : 'times'}, solved in ${item.solved})`).join('; ')}.`);
  if (slow) out.push(`The model usually takes ${Math.round(times.answer.median / 1000)} seconds for one answer${own === 'processor' ? ' and runs on the processor' : ''}. A smaller model or shorter texts would help most on this PC.`);
  if (times.start?.median > 15000) out.push(`Starting takes ${Math.round(times.start.median / 1000)} seconds.`);
  const unclear = problems.filter(entry => entry.weight === 'guidance' && entry.count >= 5)[0]; if (unclear) out.push(`${unclear.areaName}: the same message (${unclear.code}) came ${unclear.count} times. The page may not say clearly enough what to enter.`);
  return out;
}

// ---------- A small ZIP writer ----------
export function zipOf(files, at = Date.now()) {
  const date = new Date(at), time = date.getUTCHours() << 11 | date.getUTCMinutes() << 5 | date.getUTCSeconds() >> 1, day = Math.max(0, date.getUTCFullYear() - 1980) << 9 | date.getUTCMonth() + 1 << 5 | date.getUTCDate(), parts = [], list = []; let offset = 0;
  for (const [name, content] of files) {
    const title = Buffer.from(name, 'utf8'), body = Buffer.from(content), packed = deflateRawSync(body), head = Buffer.alloc(30), entry = Buffer.alloc(46);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6); head.writeUInt16LE(8, 8); head.writeUInt16LE(time, 10); head.writeUInt16LE(day, 12); head.writeUInt32LE(crc32(body), 14); head.writeUInt32LE(packed.length, 18); head.writeUInt32LE(body.length, 22); head.writeUInt16LE(title.length, 26);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(20, 4); head.copy(entry, 6, 4, 30); entry.writeUInt32LE(offset, 42);
    parts.push(head, title, packed); list.push(entry, title); offset += head.length + title.length + packed.length;
  }
  const directory = Buffer.concat(list), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}
