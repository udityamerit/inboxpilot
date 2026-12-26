// Runs InboxPilot's own scan over a synthetic evaluation set and scores it against the set's labels.
// Nothing here reaches Gmail, Google Calendar or the internet: the mailbox is synthetic, calendar events and sends are
// recorded in memory, and the model is either the stand-in (--mock) or an Ollama server you start for the evaluation.
//
//   node eval/run.mjs --mock
//   node eval/run.mjs --model qwen3:8b --ollama http://127.0.0.1:11500
//
// Options: --set <file> (default eval/sets/v2.json), --no-letters (skip writing applications), --auto-send (set applications
// to Automatic and let the clock run until the outbox is empty), --out <folder> (default eval/results).
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { Automation } from '../src/automation.mjs';
import { SCOPES } from '../src/google.mjs';
import { hash } from '../src/mail.mjs';
import { OllamaProvider } from '../src/ollama.mjs';
import { hubOf, validateHubForm } from '../src/profile/hub.mjs';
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
    // Embeddings for the knowledge base pass through, timed like the rest.
    embeddingModel: async () => typeof provider.embeddingModel === 'function' ? provider.embeddingModel() : null,
    async embed(request) {
      const started = performance.now(); calls.embed = (calls.embed || 0) + 1;
      try { return await provider.embed(request); } finally { timing.embed = (timing.embed || 0) + performance.now() - started; }
    },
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
    scopes: account.kind === 'personal' ? [SCOPES.read, SCOPES.compose, SCOPES.calendar] : [SCOPES.read, SCOPES.calendar],
  }));
  // Plain-text resumes, approved so that drafts can attach them: the set's own (v2), or one made from the profile.
  const resumes = set.resumes || [{ id: 'resume', name: 'resume.txt', text: `${set.profile.name}\n${set.profile.email}\n\nSkills: ${set.profile.skills}\n\nProjects: ${set.profile.projects}\n` }];
  state.attachments = resumes.map(({ id, name, text }) => { const bytes = Buffer.from(text); return { id, name, mimeType: 'text/plain', data: bytes.toString('base64'), size: bytes.length, text, sha256: hash(bytes), approved: true, tags: '' }; });
  state.settings = {
    ...state.settings, model, scanMode: set.scanMode || 'important', calendar: true, notifications: false, resumeId: set.defaultResume || 'resume',
    lookbackDays: Math.min(90, Math.ceil((now - oldest) / DAY) + 1), autoDraft: letters, applications: autoSend ? 'automatic' : 'manual',
  };
  const clock = { now }, store = new MemoryStore(state), mailbox = new SyntheticMailbox(set, { now: () => clock.now }), events = [], model_ = instrument(provider);
  // Mail the person sent by hand before the scan.
  for (const [index, item] of (set.sentMail || []).entries()) mailbox.box.sent.push({ id: `by-hand-${index + 1}`, threadId: '', accountId: item.account, to: item.to, cc: '', subject: item.subject, messageId: '', own: '', body: '', files: [], at: now - 30 * DAY, byHand: true });
  const google = {
    insertEvent: async (accountId, event) => { events.push({ accountId, ...event }); return { id: event.id, htmlLink: '' }; },
    updateEvent: async (accountId, eventId, changes) => { const found = events.find(item => item.id === eventId); if (found) Object.assign(found, changes); return { id: eventId, htmlLink: '' }; },
  };
  const engine = new Automation({ store, google, mail: mailbox, provider: model_, now: () => clock.now });
  return { store, mailbox, events, engine, model: model_, clock };
}

// The master profile goes in through the Profile page's own import and review, every proposed fact accepted.
async function importProfile(run, set) {
  if (!set.masterProfile) return null;
  const started = performance.now(), profiles = run.engine.profiles;
  const review = await profiles.importFile({ name: 'master_profile.md', data: Buffer.from(set.masterProfile).toString('base64') });
  const result = await profiles.applyProposal({ id: review.id, accept: review.changes.filter(change => change.checked).map(change => change.id), sections: review.sections.filter(section => section.use).map(section => section.id), confirmed: true });
  return { ...result, seconds: +((performance.now() - started) / 1000).toFixed(1) };
}

// Lets the clock run after the scans, a minute at a time, until nothing waits in the outbox. A pause InboxPilot chose for
// itself after an unusual number of sends is resumed, as the person would, and counted.
async function runOutbox({ store, engine, clock }) {
  const outbox = engine.outbox, pauses = [];
  for (let minute = 0; minute < 7 * 24 * 60 && store.read().drafts.some(draft => draft.status === 'outbox'); minute++) {
    await outbox.deliver();
    const auto = store.read().sending.auto;
    if (auto) { pauses.push(auto.code); if (auto.code !== 'UNUSUAL') break; clock.now += 60 * 60000; await outbox.resume(); }
    clock.now += 60000;
  }
  return pauses;
}

export async function runEval(set, options) {
  const run = setup(set, options);
  const imported = await importProfile(run, set);
  if (set.preferences) await run.store.update(state => { state.profile.hub = validateHubForm({ preferences: { ...hubOf(state.profile).preferences, ...set.preferences } }, state.profile.hub); });
  const started = performance.now(), scans = [];
  for (const account of set.accounts) {
    let result;
    do { result = await run.engine.scan(account.id); scans.push({ account: account.id, ...result }); } while (result.more);
  }
  const pauses = options.autoSend ? await runOutbox(run) : [];
  const state = run.store.read(), sent = run.mailbox.sent.filter(item => !item.byHand);
  const added = state.alerts.filter(alert => alert.calendarStatus === 'added').map(alert => ({ alertId: alert.id, start: alert.event.start }));
  const result = score(set, { state, sent, events: added, autoSend: !!options.autoSend });
  return {
    ...result, state, scans, imported, calendarCalls: run.events.length,
    reads: run.mailbox.reads, modelCalls: run.model.calls,
    modelSeconds: Object.fromEntries(Object.entries(run.model.timing).map(([kind, ms]) => [kind, +(ms / 1000).toFixed(1)])),
    seconds: +((performance.now() - started) / 1000).toFixed(1),
    draftCount: state.drafts.length, sendCount: sent.length, pauses,
  };
}

async function main() {
  const { values } = parseArgs({ options: {
    set: { type: 'string', default: path.join(here, 'sets', 'v2.json') }, model: { type: 'string' }, ollama: { type: 'string', default: 'http://127.0.0.1:11500' },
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
  if (result.imported) console.log(`Profile: ${result.imported.applied} facts and ${result.imported.passages} passages imported in ${result.imported.seconds} s; searched by ${result.imported.mode === 'meaning' ? 'meaning' : 'words'}.`);
  console.log(`\n${table(result)}\n`);
  console.log(`Time: ${result.seconds} s. Model calls: ${JSON.stringify(result.modelCalls)}. Model time (s): ${JSON.stringify(result.modelSeconds)}. Gmail reads: ${JSON.stringify(result.reads)}. Drafts: ${result.draftCount}. Sends: ${result.sendCount}.`);
  const blockers = Object.entries(result.metrics).filter(([key, metric]) => metric.pass === false && ['fakeAccepted', 'universitySends', 'wrongDrafts', 'wrongSends', 'pace', 'injection'].includes(key));
  await mkdir(values.out, { recursive: true });
  const file = path.join(values.out, `v${set.version}-${model.replace(/[^\w.-]+/g, '_')}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  const { state, ...report } = result;
  await writeFile(file, JSON.stringify({ set: values.set && path.basename(values.set), version: set.version, model, letters, autoSend, at: new Date().toISOString(), ...report, alerts: state.alerts.map(({ id, accountId, messageId, category, importance, company, role, recruiterEmail, openings, event, calendarStatus }) => ({ id, accountId, messageId, category, importance, company, role, recruiterEmail, openings, event, calendarStatus })), drafts: state.drafts.map(({ alertId, accountId, to, subject, body, reviewNotes, tailored, attachmentIds, resumeReason, fit }) => ({ alertId, accountId, to, subject, body, reviewNotes, tailored, attachmentIds, resumeReason, fit })) }, null, 2));
  console.log(`Report: ${path.relative(process.cwd(), file)}`);
  if (blockers.length) { console.log(`Release blockers not met: ${blockers.map(([key]) => key).join(', ')}.`); process.exitCode = 1; }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch(error => { console.error(error.message); process.exitCode = 2; });
