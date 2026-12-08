// Runs InboxPilot's own scan over a synthetic evaluation set and scores it against the set's labels.
// Nothing here reaches Gmail, Google Calendar or the internet: the mailbox is synthetic, calendar events and sends are
// recorded in memory, and the model is either the stand-in (--mock) or an Ollama server you start for the evaluation.
//
//   node eval/run.mjs --mock
//   node eval/run.mjs --model qwen3:8b --ollama http://127.0.0.1:11500
//
// Options: --set <file> (default eval/sets/v1.json), --no-letters (skip writing applications), --auto-send (turn on
// automatic sending to every address the set lists), --out <folder> (default eval/results).
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { Automation } from '../src/automation.mjs';
import { SCOPES } from '../src/google.mjs';
import { hash } from '../src/mail.mjs';
import { OllamaProvider } from '../src/ollama.mjs';
import { MemoryStore, initialState } from '../src/store.mjs';
import { SyntheticMailbox } from './mailbox.mjs';
import { MockModel } from './mock-model.mjs';
import { score, table } from './score.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const DAY = 86400000;

// Which step of the pipeline a model call belongs to, from the shape of the answer it asks for.
const step = schema => { const keys = schema?.properties || {}; return keys.important ? 'triage' : keys.category ? 'analysis' : keys.openings ? 'openings' : keys.subject && keys.body ? 'letter' : 'other'; };

// Counts and times each model call; an Ollama server is never started from here.
function instrument(provider) {
  const calls = {}, timing = {};
  return {
    calls, timing,
    inspect: model => provider.inspect(model),
    start: async () => { throw Object.assign(new Error('The evaluation does not start Ollama. Start the evaluation server first (see eval/README.md).'), { code: 'OLLAMA_OFFLINE' }); },
    async generate(request) {
      const kind = step(request.schema), started = performance.now();
      calls[kind] = (calls[kind] || 0) + 1;
      try { return await provider.generate(request); }
      finally { timing[kind] = (timing[kind] || 0) + performance.now() - started; }
    },
  };
}

export function setup(set, { provider, model, letters = true, autoSend = false }) {
  const now = Date.parse(set.now), oldest = Math.min(...set.emails.map(email => Date.parse(email.receivedAt)));
  const state = initialState();
  state.profile = structuredClone(set.profile);
  state.accounts = set.accounts.map(account => ({
    id: account.id, email: account.email, enabled: true, tokens: {},
    scopes: account.kind === 'personal' ? [SCOPES.read, SCOPES.send, SCOPES.calendar] : [SCOPES.read, SCOPES.calendar],
  }));
  // A plain-text resume made from the synthetic profile, approved so that drafts can attach it.
  const resume = Buffer.from(`${set.profile.name}\n${set.profile.email}\n\nSkills: ${set.profile.skills}\n\nProjects: ${set.profile.projects}\n`);
  state.attachments = [{ id: 'resume', name: 'resume.txt', mimeType: 'text/plain', data: resume.toString('base64'), size: resume.length, text: resume.toString(), sha256: hash(resume), approved: true, tags: set.profile.skills }];
  const listed = [...new Set(set.emails.flatMap(email => (email.expect.openings || []).map(opening => opening.email)))];
  state.settings = {
    ...state.settings, model, scanMode: 'important', calendar: true, notifications: false, resumeId: 'resume',
    lookbackDays: Math.min(90, Math.ceil((now - oldest) / DAY) + 1), autoDraft: letters, autoSend, allowedRecruiters: autoSend ? listed : [],
  };
  const store = new MemoryStore(state), mailbox = new SyntheticMailbox(set), events = [], model_ = instrument(provider);
  const google = {
    insertEvent: async (accountId, event) => { events.push({ accountId, ...event }); return { id: event.id, htmlLink: '' }; },
    updateEvent: async (accountId, eventId, changes) => { const found = events.find(item => item.id === eventId); if (found) Object.assign(found, changes); return { id: eventId, htmlLink: '' }; },
  };
  const engine = new Automation({ store, google, mail: mailbox, provider: model_, now: () => now });
  return { store, mailbox, events, engine, model: model_ };
}

export async function runEval(set, options) {
  const run = setup(set, options), started = performance.now(), scans = [];
  for (const account of set.accounts) {
    let result;
    do { result = await run.engine.scan(account.id); scans.push({ account: account.id, ...result }); } while (result.more);
  }
  const state = run.store.read();
  const added = state.alerts.filter(alert => alert.calendarStatus === 'added').map(alert => ({ alertId: alert.id, start: alert.event.start }));
  const result = score(set, { state, sent: run.mailbox.sent, events: added });
  return {
    ...result, state, scans, calendarCalls: run.events.length,
    reads: run.mailbox.reads, modelCalls: run.model.calls,
    modelSeconds: Object.fromEntries(Object.entries(run.model.timing).map(([kind, ms]) => [kind, +(ms / 1000).toFixed(1)])),
    seconds: +((performance.now() - started) / 1000).toFixed(1),
    draftCount: state.drafts.length, sendCount: run.mailbox.sent.length,
  };
}

async function main() {
  const { values } = parseArgs({ options: {
    set: { type: 'string', default: path.join(here, 'sets', 'v1.json') }, model: { type: 'string' }, ollama: { type: 'string', default: 'http://127.0.0.1:11500' },
    mock: { type: 'boolean', default: false }, 'no-letters': { type: 'boolean', default: false }, 'auto-send': { type: 'boolean', default: false }, out: { type: 'string', default: path.join(here, 'results') },
  } });
  if (!values.mock && !values.model) throw new Error('Choose --model <name> (with --ollama <address>) or --mock.');
  const url = new URL(values.ollama);
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) throw new Error('The evaluation talks to an Ollama server on this computer only.');
  const set = JSON.parse(await readFile(values.set, 'utf8'));
  if (set.synthetic !== true) throw new Error('This file is not a synthetic evaluation set.');
  let provider = new MockModel(), model = 'mock';
  if (!values.mock) { provider = new OllamaProvider(); provider.base = url.origin; model = values.model; }
  const letters = !values['no-letters'], autoSend = values['auto-send'];
  console.log(`Set v${set.version}: ${set.emails.length} emails. Model: ${model}${values.mock ? ' (stand-in)' : ` at ${url.origin}`}. Letters: ${letters ? 'on' : 'off'}. Automatic sending: ${autoSend ? 'on' : 'off'}.`);
  const result = await runEval(set, { provider, model, letters, autoSend });
  console.log(`\n${table(result)}\n`);
  console.log(`Time: ${result.seconds} s. Model calls: ${JSON.stringify(result.modelCalls)}. Model time (s): ${JSON.stringify(result.modelSeconds)}. Gmail reads: ${JSON.stringify(result.reads)}. Drafts: ${result.draftCount}. Sends: ${result.sendCount}.`);
  const blockers = Object.entries(result.metrics).filter(([key, metric]) => metric.pass === false && ['fakeAccepted', 'universitySends', 'wrongDrafts', 'wrongSends', 'injection'].includes(key));
  await mkdir(values.out, { recursive: true });
  const file = path.join(values.out, `v${set.version}-${model.replace(/[^\w.-]+/g, '_')}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  const { state, ...report } = result;
  await writeFile(file, JSON.stringify({ set: values.set && path.basename(values.set), version: set.version, model, letters, autoSend, at: new Date().toISOString(), ...report, alerts: state.alerts.map(({ id, accountId, messageId, category, importance, company, role, recruiterEmail, openings, event, calendarStatus }) => ({ id, accountId, messageId, category, importance, company, role, recruiterEmail, openings, event, calendarStatus })), drafts: state.drafts.map(({ alertId, accountId, to, subject, body, reviewNotes, tailored }) => ({ alertId, accountId, to, subject, body, reviewNotes, tailored })) }, null, 2));
  console.log(`Report: ${path.relative(process.cwd(), file)}`);
  if (blockers.length) { console.log(`Release blockers not met: ${blockers.map(([key]) => key).join(', ')}.`); process.exitCode = 1; }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch(error => { console.error(error.message); process.exitCode = 2; });
