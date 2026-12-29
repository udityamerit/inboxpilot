// Runs commands. Your words become steps (understand.mjs), code checks them (actions.mjs), and they run here: short ones at
// once, long ones in the background, one command after another, each step with its own state. You can leave the page; a
// command that was half done when InboxPilot closed carries on where it was.
//
// Nothing leaves your PC without a list you confirmed: the applications a command wrote, each with its address and a
// fingerprint of exactly what would be sent. A change after your yes brings that one back to you (outbox.mjs).
import { randomUUID } from 'node:crypto';
import { AppError } from '../errors.mjs';
import { hash } from '../mail.mjs';
import { answerQuestion, modelSentence, readQuestion } from '../ask.mjs';
import { note } from '../activity.mjs';
import { reviseLetter } from '../application-writer.mjs';
import { active, sameCompany } from '../pipeline/link.mjs';
import { PRIORITY } from '../pipeline/model-queue.mjs';
import { hubOf } from '../profile/hub.mjs';
import { preferenceConflict, sameRole } from '../profile/match.mjs';
import { PAGES, asksFirst, checkPlan, checkStep, jobKey, kindOf, lookupOf } from './actions.mjs';
import { applyLink, commandContext, findJobs } from './jobs.mjs';
import { APPLIED_DAYS, SEND_GAP, named, sentToday } from './policy.mjs';
import { mainResume } from './resumes.mjs';
import { listHash, sendingState } from './outbox.mjs';
import { ALL, chosenAccount, scoped } from './scope.mjs';
import { SETTINGS, checkChanges, patchOf, settingOf, showSetting, undoOf } from './settings.mjs';
import { pickActions, readCommand } from './understand.mjs';
import { jobAddress } from './routing.mjs';

export const MOST = 10;                       // applications in one command
const COMPARE = 60, MINUTE = 60000, DAY = 86400000;
const KEEP_DAYS = 30, LIST_HOURS = 24;        // how long a command is kept, and how long its list waits for you
const ACTIVE = new Set(['waiting', 'working']);
export const OPEN = new Set(['waiting', 'working', 'confirm', 'sending']);
export const commandsOf = state => state.commands || [];
const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const words = error => error instanceof AppError ? error.message : 'Something went wrong. Try again.';
const and = list => list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`;
// The applications kept for you: one with its reason, several by name (the list shows each reason).
const kept = items => {
  if (items.length === 1) return `1 waits for you${items[0].company ? `, ${items[0].company}` : ''}: ${lower(items[0].why)}`;
  const names = [...new Set(items.map(item => item.company).filter(Boolean))], shown = names.length > 4 ? [...names.slice(0, 3), `${names.length - 3} more`] : names;
  return `${items.length} wait for you${shown.length ? `: ${and(shown)}` : ''}. The list says why.`;
};

// The steps shown for a plan, each with the function that does it.
const LABELS = {
  look: 'Look it up', scan: 'Read new mail', find: 'Find open jobs', compare: 'Compare them with your profile and resume', write: 'Write the letters',
  check: 'Check each one', confirm: 'You confirm the list', send: 'Send them, each with its time to cancel', add: 'Add to your calendar', letter: 'Change the letter', set: 'Change the settings',
};
const stage = (id, label = LABELS[id], data = {}) => ({ id, label, state: 'waiting', result: '', ...data });
// What a list of each kind is for, in words.
const LISTS = {
  send: { item: 'application', yes: 'To send them, say “yes, send them”', none: 'Nothing was sent. The drafts stay in your Gmail and under Applications.', closed: 'You did not confirm the list. Nothing was sent; the drafts wait under Applications.', lapsed: 'You did not confirm the list within a day. Nothing was sent; the drafts wait under Applications.' },
  calendar: { item: 'event', yes: 'To add them, say “yes, add them”', none: 'Nothing was added to your calendar.', closed: 'You did not confirm the list. Nothing was added to your calendar.', lapsed: 'You did not confirm the list within a day. Nothing was added.' },
  settings: { item: 'change', yes: 'To change it, say “yes, change it”', none: 'Nothing was changed.', closed: 'You did not confirm the change. Nothing was changed.', lapsed: 'You did not confirm the change within a day. Nothing was changed.' },
};
const listOf = command => LISTS[command?.what] || LISTS.send;
function stagesOf(plan, first = () => false) {
  const out = [];
  for (const { action, args } of plan) {
    if (kindOf(action) === 'look') out.push(stage('look', LABELS.look, { action, args }));
    else if (action === 'find_jobs') out.push(stage('find', LABELS.find, { args }), stage('compare'));
    else if (action === 'write_drafts') out.push(stage('write'), ...(plan.some(item => item.action === 'send_applications') ? [] : [stage('check')]));
    else if (action === 'send_applications') out.push(stage('check', LABELS.check, args.drafts ? { args } : {}), stage('confirm', LABELS.confirm, { what: 'send' }), stage('send'));
    else if (action === 'add_calendar') out.push(stage('confirm', LABELS.confirm, { what: 'calendar', args }), stage('add'));
    else if (action === 'change_setting') out.push(...(first({ action, args }) ? [stage('confirm', 'You confirm the change', { what: 'settings', args })] : []), stage('set', args.changes.length === 1 ? 'Change the setting' : LABELS.set, { args }));
    else if (action === 'change_letter') out.push(stage('letter', LABELS.letter, { args }));
    else if (action === 'scan') out.push(stage('scan'));
    else out.push(stage('do', { choose_account: 'Switch account', choose_resume: 'Attach the resume', mark_reviewed: 'Mark as reviewed', open_page: 'Open the page', pause_sending: 'Pause sending', cancel_application: 'Hold it back', stop_command: 'Stop' }[action], { action, args }));
  }
  return out;
}
const SLOW = new Set(['scan', 'find', 'compare', 'write', 'check', 'letter']);

// A command that can run again by itself: it finds jobs by what you said about them, not by their place in a list.
export function repeatable(command) {
  const find = command?.plan?.find(step => step.action === 'find_jobs');
  return !!find && !command.routine && command.status === 'done' && !find.args.jobs && command.plan.every(step => ['scan', 'find_jobs', 'write_drafts', 'send_applications'].includes(step.action)) && command.plan.some(step => step.action === 'write_drafts');
}

export class Commands {
  constructor(engine) { this.engine = engine; this.store = engine.store; this.stopped = false; this.working = null; this.reads = new Map(); this.runs = new Map(); }
  get outbox() { return this.engine.outbox; }
  now() { return this.engine.now(); }
  stamp() { return new Date(this.now()).toISOString(); }
  get(id) { return commandsOf(this.store.read()).find(item => item.id === id); }
  // Changes one command. `fn` may return a value; a command that is gone is left alone.
  change(id, fn) { return this.store.update(state => { const command = commandsOf(state).find(item => item.id === id); if (!command) return null; command.updatedAt = this.stamp(); return fn(command, state) ?? null; }); }
  setStage(id, index, state, result) { return this.change(id, command => { const found = command.steps[index]; if (found) { found.state = state; if (result !== undefined) found.result = result; } }); }
  // Still wanted? A command you stopped ends at its next step.
  alive(id) { return !this.stopped && this.store.peek(state => ACTIVE.has(commandsOf(state).find(item => item.id === id)?.status)); }
  may(state, command) { return chosenAccount(state) === command.account; }

  // ---------- What is on the screen ----------
  view(command, state) {
    const drafts = new Map(state.drafts.map(draft => [draft.id, draft]));
    const list = (command.list || []).map(item => ({ ...item, ...(drafts.get(item.id) ? { status: drafts.get(item.id).status, sendAt: drafts.get(item.id).sendAt, held: drafts.get(item.id).held?.[0] || '' } : {}) }));
    const { undo, args, ...rest } = command;
    return { ...rest, list, undo: this.canUndo(command) ? undo.label : '', repeatable: repeatable(command), steps: command.steps.map(({ id, label, state: at, result }) => ({ id, label, state: at, result })) };
  }
  // The commands of the account you chose, for the page. `active` is what is still going on.
  list(state = scoped(this.store.read())) {
    const chosen = chosenAccount(state), own = commandsOf(state).filter(item => item.account === chosen);
    return { commands: own.map(item => this.view(item, state)), busy: own.some(item => OPEN.has(item.status) && item.status !== 'confirm') };
  }
  canUndo(command) { return !!command.undo && !command.undone && command.status === 'done' && this.now() - +new Date(command.updatedAt) < DAY; }

  // ---------- A command ----------
  // Reads your words and answers: { reply, commandId?, account? }. `reply` is what the conversation shows; a long command
  // goes on by itself. `messages` is the conversation so far, `seen` the seal of the list on your screen.
  async say(text, { conversationId = '', messages = [], spoken = false, seen = '' } = {}) {
    const read = () => scoped(this.store.read());
    let state = read();
    const contextOf = now => this.context(now, { conversationId, messages, spoken });
    const model = state.settings.model, ask = model ? words => pickActions(this.engine.modelFor(PRIORITY.ask), model, words) : null;
    const context = contextOf(state), found = await readCommand(text, context, ask);
    const waiting = context.pending ? this.get(context.pending.id) : null;
    switch (found.kind) {
      case 'steps': break;
      case 'question': return { reply: { topic: 'question', text: found.text, options: found.options || [], ...(waiting && found.list ? { commandId: waiting.id } : {}) } };
      case 'refused': return { reply: { topic: 'refused', text: found.text, ...(found.page ? { page: found.page, pageName: PAGES[found.page] } : {}) } };
      case 'say': return { reply: { topic: 'said', text: found.text, ...(found.page ? { page: found.page, pageName: PAGES[found.page] } : {}) } };
      case 'undo': { const { moved, settings, ...reply } = await this.undoLast(conversationId, messages); return { ...(moved ? { moved } : {}), ...(settings ? { settings } : {}), reply }; }
      case 'again': return { reply: this.listReply(waiting, `${found.why ? `${found.why} ` : ''}${listOf(waiting).yes} or press the button.`) };
      case 'decline': await this.decline(waiting.id); return { reply: { topic: 'said', text: listOf(waiting).none } };
      case 'narrow': { const left = await this.narrow(waiting.id, found.keep); return { reply: this.listReply(left, `${plural(left.list.length, 'item')} on the list now. ${listOf(left).yes} or press the button.`) }; }
      case 'confirm':
        // The list on your screen must be the one that stands here.
        if (seen && seen !== waiting.seal) return { reply: this.listReply(waiting, 'The list changed. Read it again, then confirm it.') };
        return { reply: { topic: 'command', commandId: waiting.id, text: await this.confirm(waiting.id, waiting.seal, spoken ? 'by voice' : 'in Ask') } };
    }
    let steps = found.steps, undo = null, prefix = '';
    // Another account is chosen first: what the rest of the command means is then read from that account's mail.
    const change = steps.find(item => item.action === 'choose_account');
    if (change) {
      const { args: { account } } = checkStep(change, this.store.read()), before = chosenAccount(this.store.read());
      await this.engine.chooseAccount(account);
      state = read(); undo = { what: 'account', account: before, label: 'Switch back' };
      prefix = account === ALL ? 'All accounts are chosen now.' : `${state.accounts[0]?.email || 'That account'} is chosen now.`;
      const rest = steps.filter(item => item !== change);
      if (rest.length) { const again = await readCommand(text, { ...contextOf(state), pending: null, shown: null }, ask); steps = again.kind === 'steps' ? again.steps.filter(item => item.action !== 'choose_account') : []; if (again.kind === 'question') return { moved: true, reply: { topic: 'question', text: `${prefix} ${again.text}`, options: again.options || [] } }; }
      else steps = [];
      if (!steps.length) { const id = await this.record({ text, spoken, conversationId: '', account, plan: [], steps: [{ ...stage('do', 'Switch account'), state: 'done', result: prefix }], status: 'done', undo, report: prefix }); return { moved: true, commandId: id, reply: { topic: 'command', commandId: id, text: prefix } }; }
    }
    let plan; try { await this.settle(steps); plan = checkPlan(steps, this.store.read(), this.controls); } catch (error) { return { moved: !!change, reply: { topic: 'said', text: `${prefix} ${words(error)}`.trim() } }; }
    // Questions are answered in the conversation, as Ask always did.
    if (plan.every(item => kindOf(item.action) === 'look')) return { moved: !!change, looks: plan, by: found.by, previous: context.previous, prefix };
    if (plan.some(item => item.action === 'stop_command')) return { moved: !!change, reply: { topic: 'said', text: await this.stopAll() } };
    // Nothing to change: said at once, without a command in your history.
    const only = plan.length === 1 && plan[0].action === 'change_setting' ? checkChanges(plan[0].args.changes, this.store.read(), this.controls) : [];
    if (only.length && only.every(change => change.same)) return { moved: !!change, reply: { topic: 'said', text: `${prefix} ${only.map(item => `${item.label} is ${item.to} already.`).join(' ')}`.trim(), ...(only[0].page ? { page: only[0].page, pageName: PAGES[only[0].page], setting: only[0].key } : {}) } };
    const missing = this.missing(this.store.read(), plan);
    if (missing) return { moved: !!change, reply: { topic: 'refused', text: `${prefix} ${missing.text}`.trim(), page: missing.page, pageName: PAGES[missing.page] } };
    // A short command is done before the answer appears; a long one goes on in the background.
    const stages = stagesOf(plan, item => asksFirst(item, this.store.read(), this.controls)), quick = !stages.some(item => SLOW.has(item.id));
    const id = await this.record({ text, spoken, conversationId: change ? '' : conversationId, account: chosenAccount(this.store.read()), plan, steps: stages, status: quick ? 'working' : 'waiting', undo, what: stages.find(item => item.what)?.what || '' });
    if (quick) await this.run(id); else this.pump();
    return { moved: !!change, commandId: id, reply: { topic: 'command', commandId: id, text: this.get(id)?.report || '' } };
  }
  get controls() { return this.engine.controls || {}; }
  // A model is one that is on this PC, by the name Ollama gives it: "qwen 3" is asked about, "qwen3:8b" is found.
  async settle(steps) {
    for (const item of steps) for (const change of item.action === 'change_setting' ? item.args.changes : []) if (change.key === 'model') change.value = await this.engine.modelNamed(change.value);
  }
  context(state, { conversationId = '', messages = [], spoken = false } = {}) {
    const last = messages.at(-1), answers = messages.filter(item => item.role === 'assistant'), command = last?.commandId ? this.get(last.commandId) : null;
    // The list that waits for your yes in this conversation, and whether it is what you see last.
    const waiting = commandsOf(state).filter(item => item.status === 'confirm' && item.account === chosenAccount(state) && (item.conversationId === conversationId || answers.some(answer => answer.commandId === item.id))).at(-1);
    const shownBy = [...answers].reverse().map(answer => answer.commandId ? this.get(answer.commandId)?.shown : answer.shown).find(Boolean) || null;
    const previous = last?.topic && !NOT_LOOKED.has(last.topic) ? { topic: last.topic, company: last.company || '', text: messages.at(-2)?.text || '' } : null;
    return { ...commandContext(state, {
      now: this.now(), spoken, shown: shownBy, previous, asked: last?.topic === 'question' ? { options: last.options || [] } : null,
      running: commandsOf(state).some(item => item.account === chosenAccount(state) && (ACTIVE.has(item.status) || item.status === 'sending')),
      pending: waiting ? { id: waiting.id, what: waiting.what, last: command?.id === waiting.id, items: waiting.list.map(item => ({ ...item, skills: [] })) } : null,
    }), state, controls: this.controls };
  }
  // What has to be in place first, or null.
  missing(state, plan) {
    const needs = (...names) => plan.some(item => names.includes(item.action));
    if (needs('find_jobs', 'write_drafts', 'send_applications', 'change_letter') && !state.profile.confirmed) return { text: 'Confirm your profile first.', page: 'profile' };
    if (needs('write_drafts', 'change_letter') && !state.settings.model) return { text: 'Choose a model for InboxPilot first.', page: 'accounts' };
    if (needs('write_drafts', 'send_applications') && !state.attachments.some(file => file.approved)) return { text: 'Approve a resume first.', page: 'profile' };
    return null;
  }
  async record(data) {
    const id = randomUUID(), at = this.stamp();
    await this.store.update(state => {
      const old = this.now() - KEEP_DAYS * DAY;
      state.commands = commandsOf(state).filter(item => OPEN.has(item.status) || +new Date(item.updatedAt) > old).slice(-200);
      state.commands.push({ id, at, updatedAt: at, jobs: [], list: [], report: '', shown: null, undo: null, what: '', ...data, text: String(data.text).slice(0, 500) });
      if (data.status !== 'done' || data.undo) note(state, 'command', data.routine ? `Your routine “${data.routine.name}” started.` : `You asked${data.spoken ? ' by voice' : ''}: “${String(data.text).slice(0, 300)}”`, at, data.account === ALL ? null : [data.account]);
    });
    return id;
  }

  // Starts a plan that was made earlier: a routine.
  async start({ text, plan, account, routine }) {
    const checked = checkPlan(plan, this.store.read()), stages = stagesOf(checked);
    const id = await this.record({ text, spoken: false, conversationId: '', account, plan: checked, steps: stages, status: 'waiting', what: stages.find(item => item.what)?.what || '', routine });
    this.pump();
    return id;
  }

  // ---------- In the background ----------
  // After a restart, a step that was half done starts again; what it finished is kept.
  async begin() {
    if (this.store.peek(state => commandsOf(state).some(item => item.status === 'working'))) await this.store.update(state => { for (const command of commandsOf(state)) if (command.status === 'working') { command.status = 'waiting'; for (const item of command.steps) if (item.state === 'working') item.state = 'waiting'; } });
    this.pump();
  }
  pump() {
    if (this.stopped || this.working) return this.working;
    const waits = () => this.store.peek(state => commandsOf(state).some(item => item.status === 'waiting' && this.may(state, item)));
    const next = () => this.store.update(state => { const found = commandsOf(state).find(item => item.status === 'waiting' && this.may(state, item)); if (found) found.status = 'working'; return found?.id || ''; });
    if (!waits()) return null;
    this.working = (async () => { for (let id = await next(); id && !this.stopped; id = await next()) await this.run(id); })().catch(() => {}).finally(() => { this.working = null; if (!this.stopped && waits()) this.pump(); });
    return this.working;
  }
  async stop() { this.stopped = true; await this.working; await Promise.allSettled([...this.runs.values()]); }
  get busy() { return this.runs.size > 0; }
  // Runs the steps of a command that was marked as working, from the first one that is not done.
  run(id) {
    const running = this.steps(id).finally(() => { this.runs.delete(id); this.reads.delete(id); });
    this.reads.set(id, new Map()); this.runs.set(id, running);
    return running;
  }
  async steps(id) {
    try {
      for (let index = 0; ; index++) {
        const command = this.get(id);
        if (!command || command.status !== 'working' || this.stopped) return;
        if (index >= command.steps.length) break;
        if (command.steps[index].state === 'done') continue;
        // Its mail is not the mail you chose any more: it waits until you choose that account again.
        if (!this.may(this.store.read(), command)) { await this.change(id, item => { item.status = 'waiting'; }); return; }
        await this.setStage(id, index, 'working');
        const outcome = await this[`do_${command.steps[index].id}`](command, index);
        if (!this.alive(id)) return;
        if (outcome?.waits) { await this.setStage(id, index, 'needs-you', outcome.text); await this.change(id, item => { item.status = 'confirm'; }); await this.tellReady(id); return; }
        if (outcome?.sending) { await this.setStage(id, index, 'working', outcome.text); await this.change(id, item => { item.status = 'sending'; }); await this.tend(); return; }
        await this.setStage(id, index, 'done', outcome?.text || '');
        if (outcome?.end !== undefined) { await this.finish(id, 'done', outcome.end); return; }
      }
      await this.finish(id, 'done');
    } catch (error) {
      if (!this.alive(id)) return;
      this.engine.health?.problem('commands', 'run a command', error);
      await this.change(id, command => { const step = command.steps.find(item => item.state === 'working'); if (step) { step.state = 'failed'; step.result = words(error); } });
      await this.finish(id, 'failed', words(error));
    }
  }
  async finish(id, status, report) {
    await this.change(id, (command, state) => {
      command.status = status; if (report !== undefined) command.report = report;
      if (!command.report) command.report = [...command.steps].reverse().find(item => item.result)?.result || 'Done.';
      for (const item of command.steps) if (['waiting', 'working', 'needs-you'].includes(item.state)) item.state = 'left';
      if (command.steps.some(item => item.id !== 'look')) note(state, 'command', `${status === 'failed' ? 'A command did not finish' : status === 'stopped' ? 'A command was stopped' : 'Command done'}: ${command.report}`, this.stamp(), command.account === ALL ? null : [command.account]);
    });
    await this.told(id);
  }
  // You may have left the page: a notice says when a list waits for you and when a long command is done.
  long(command) { return this.now() - +new Date(command.at) > 20000; }
  async tellReady(id) { const command = this.get(id); if (command && this.long(command)) await this.engine.tell(command.what !== 'send' ? 'A list waits for your OK' : `${plural(command.list.length, 'application is', 'applications are')} ready to send`, 'Open InboxPilot and choose Ask to see the list. Nothing is sent until you confirm it.', this.placeOf(command)); }
  async told(id) { const command = this.get(id); if (command?.status === 'done' && this.long(command) && !command.undo?.quiet) await this.engine.tell(command.routine ? `Your routine “${command.routine.name}” is done` : 'Your command is done', command.report, this.placeOf(command)); }
  // What such a notice opens: the conversation the command belongs to.
  placeOf(command) { return { place: command.conversationId ? `ask-${command.conversationId}` : 'ask' }; }

  // ---------- The steps ----------
  async do_look(command, index) {
    const { action, args } = command.steps[index], answer = await this.look(action, args, command);
    await this.change(command.id, item => { item.answers = [...(item.answers || []), answer].slice(-4); if (answer.shown) item.shown = answer.shown; });
    return { text: answer.text };
  }
  async do_scan(command) {
    await this.idle(command.id);
    if (!this.alive(command.id)) return null;
    const before = new Set(this.store.read().alerts.map(alert => alert.id));
    await this.engine.scan(command.account);
    const fresh = scoped(this.store.read()).alerts.filter(alert => !before.has(alert.id)).length;
    return { text: fresh ? `${plural(fresh, 'new email')} on your brief` : 'No new email for your brief' };
  }
  // A scan that is running already is waited for.
  async idle(id) { while (this.engine.running && this.alive(id)) await new Promise(resolve => setTimeout(resolve, 400)); }
  async do_find(command, index) {
    const state = scoped(this.store.read()), { args } = command.steps[index], { jobs, closed, label } = findJobs(state, args, this.now()), kept = jobs.slice(0, COMPARE);
    const past = closed ? ` The last date of ${plural(closed, 'other')} has passed.` : '';
    if (!kept.length && command.routine) return { text: 'No new job found', end: 'No new job arrived since the last run.' };
    if (!kept.length) return { text: 'No open job found', end: `${args.companies ? `Your mail has no open job from ${and(args.companies)}${args.about ? ` for ${args.about.join(' ')}` : ''}.` : `InboxPilot found no open job${args.about ? ` for ${args.about.join(' ')}` : ''}${label ? ` ${label}` : ''}.`}${past}` };
    await this.change(command.id, item => { item.jobs = kept.map(({ key, alertId, recruiterEmail, company, role, score, subject, deadline }) => ({ key, alertId, recruiterEmail, company, role, score, subject, deadline: deadline?.at || '', verdict: '', why: '', link: '' })); });
    return { text: `${plural(jobs.length, 'job')} found${label ? ` ${label}` : ''}${jobs.length > COMPARE ? `, the best ${COMPARE} are compared` : ''}` };
  }
  // Does each job fit, and can it be applied to by email? What speaks against it is kept with it.
  async do_compare(command) {
    const find = command.steps.find(item => item.id === 'find').args, writes = command.steps.some(item => item.id === 'write'), sends = command.steps.some(item => item.id === 'send'), kept = [];
    // A job you named yourself is written for whatever its fit; the checks before sending still hold it back.
    const picked = writes && !!(find.companies || find.jobs);
    const { jobs } = this.get(command.id);
    for (const job of jobs) {
      if (!this.alive(command.id)) return null;
      const verdict = job.verdict ? job : { ...job, ...await this.compare(command, job, { picked, find, sends }) };
      // The same job in two emails is one application.
      const twin = verdict.verdict === 'fits' && kept.find(item => item.verdict === 'fits' && sameCompany(item.company, job.company) && job.role && sameRole(item.role, job.role));
      kept.push(twin ? { ...verdict, verdict: 'no', why: 'It is in another email as well.' } : verdict);
      await this.change(command.id, item => { item.jobs = [...kept, ...item.jobs.slice(kept.length)]; });
    }
    const count = verdict => kept.filter(item => item.verdict === verdict).length, fits = kept.filter(item => item.verdict === 'fits'), forms = kept.filter(item => item.verdict === 'yours');
    const parts = [picked ? `${fits.length} of ${kept.length} can be applied to by email` : plural(fits.length, 'fits', 'fit'), ...(!picked && count('no') ? [`${plural(count('no'), 'does', 'do')} not`] : []), ...(forms.length ? [forms.every(item => item.link) ? `${plural(forms.length, 'asks', 'ask')} for a form or a website` : `${plural(forms.length, 'is', 'are')} for you to do yourself`] : []), ...(count('applied') ? [`you applied to ${count('applied')} already`] : [])], text = and(parts);
    await this.change(command.id, item => { item.shown = { kind: 'jobs', ids: fits.map(job => job.key) }; });
    if (!writes) return { text, end: `${fits.length ? `${plural(fits.length, 'job fits', 'jobs fit')} you.` : 'None of these jobs fits you well enough.'}${this.others(kept)}` };
    if (!fits.length) return { text, end: `${picked && kept.length === 1 ? `Nothing was written for ${kept[0].company || 'this job'}: ${lower(kept[0].why)}` : 'None of these jobs is one InboxPilot can apply to for you.'}${kept.length > 1 || !picked ? this.others(kept) : ''}` };
    return { text };
  }
  others(jobs) { const forms = jobs.filter(job => job.verdict === 'yours' && job.link).length; return forms ? ` ${plural(forms, 'other wants', 'others want')} a form or a website: ${forms === 1 ? 'its link is' : 'their links are'} in the list.` : ''; }
  async compare(command, job, { picked, find, sends }) {
    const state = this.store.read(), { profile } = state, alert = state.alerts.find(item => item.id === job.alertId), full = findJobs(scoped(state), { jobs: [job.key] }, this.now()).jobs[0];
    const no = why => ({ verdict: 'no', why });
    if (!alert || !full) return no('Its email is no longer here.');
    const since = this.now() - APPLIED_DAYS * DAY, earlier = state.drafts.find(draft => ['sent', 'uncertain', 'sending', 'outbox'].includes(draft.status) && !draft.bounced && (+new Date(draft.sentAt || draft.createdAt) || 0) >= since
      && ((draft.alertId === job.alertId && draft.checkedTo === job.recruiterEmail) || (sameCompany(draft.company, job.company) && job.role && sameRole(draft.role, job.role))));
    if (earlier) return { verdict: 'applied', why: earlier.status === 'outbox' ? 'It is waiting to go out.' : 'You applied already.' };
    // A routine leaves alone what you worked on yourself, and what it has shown you before.
    if (command.routine) { const own = state.drafts.find(draft => draft.alertId === job.alertId && draft.checkedTo === job.recruiterEmail); if (own && (own.yours || own.considered === command.routine.id)) return { verdict: 'applied', why: 'Its draft waits for you already.' }; }
    if (full.toDo) return { verdict: 'yours', why: full.toDo };
    if (!picked) {
      const profileMin = hubOf(profile).preferences.minFit, least = Math.max(find.minFit ?? profileMin, sends ? profileMin : 0);
      if (full.score === null) return no('InboxPilot could not judge how well it fits you.');
      if (full.eligibility?.status === 'not-eligible') return no(full.eligibility.summary);
      if (full.score < least) return no(`Its fit is ${full.score}, below ${find.minFit === undefined || profileMin >= find.minFit ? 'your minimum of ' : ''}${least}.`);
      const conflict = preferenceConflict({ company: full.company, kind: full.kind }, profile);
      if (conflict) return no(`Your preferences speak against it: ${conflict}.`);
      if (this.engine.turnedDown(alert, job, state)) return no('You turned this one down before.');
    }
    const found = await this.read(command.id, alert, job.key.slice(job.key.indexOf('|') + 1)), checks = this.engine.judge(found, {}, state), asks = checks.find(check => check.id === 'asks'), scam = checks.find(check => check.id === 'scam');
    if (!asks.ok) {
      const link = applyLink(found.job.text);
      if (/\b(?:website|form)\b/.test(asks.why) || (link && /no address/.test(asks.why))) return { verdict: 'yours', why: 'It asks you to apply on a website or in a form.', link };
      return no(asks.why);
    }
    if (!scam.ok && /assistant|signs of a scam/.test(scam.why)) return no(scam.why);
    return { verdict: 'fits', why: full.fitText || '' };
  }
  // An email is read from Gmail once for each command.
  async read(id, alert, recruiterEmail) { const own = this.reads.get(id) || new Map(), found = await this.engine.jobOf(alert, recruiterEmail, own.get(alert.id) || null); own.set(alert.id, found.raw); return found; }

  // How many more applications may go on one list: ten, inside what is left of your daily limit.
  room(state) { const waiting = state.drafts.filter(draft => draft.status === 'outbox').length; return Math.max(0, Math.min(MOST, state.settings.dailyCap - sentToday(state.drafts, this.now(), state.settings.timezone) - waiting)); }
  async do_write(command) {
    const find = command.steps.find(item => item.id === 'find').args, state = this.store.read(), sends = command.steps.some(item => item.id === 'send'), room = sends ? this.room(state) : MOST;
    if (!room) throw new AppError('COMMAND_LIMIT', 'Your daily limit of applications is reached, so nothing was written. Ask again tomorrow.');
    const { jobs } = this.get(command.id), fits = jobs.filter(job => job.verdict === 'fits'), wanted = Math.min(find.most ?? MOST, command.routine?.most ?? MOST, room, MOST), chosen = fits.slice(0, wanted);
    let made = 0; const failed = [];
    for (const job of chosen) {
      if (!this.alive(command.id)) return null;
      const own = this.get(command.id).jobs.find(item => item.key === job.key);
      if (own.draftId && this.store.read().drafts.some(draft => draft.id === own.draftId)) { made++; continue; }
      await this.setStage(command.id, command.steps.findIndex(item => item.id === 'write'), 'working', `${made + 1} of ${chosen.length}: ${named(job.role, job.company)}`);
      try {
        const now = this.store.read(), alert = now.alerts.find(item => item.id === job.alertId), found = await this.read(command.id, alert, job.key.slice(job.key.indexOf('|') + 1)), before = new Set(now.drafts.map(draft => draft.id));
        const draft = await this.engine.prepareDraft(found.view, found.job, { manual: true, source: found.source, settle: false, priority: PRIORITY.reply });
        // Its letter is still missing: the application waits under Applications and is tried again there.
        if (draft.unwritten) { failed.push(job); await this.change(command.id, item => { const current = item.jobs.find(entry => entry.key === job.key); current.verdict = 'failed'; current.why = `${draft.unwritten.why} InboxPilot tries again by itself.`; }); continue; }
        await this.change(command.id, item => { const current = item.jobs.find(entry => entry.key === job.key); current.draftId = draft.id; current.fresh = current.fresh || !before.has(draft.id); });
        made++;
      } catch (error) {
        // Stopped or closed while it was written: this job is not a failed one, and a restart takes it up again.
        if (!this.alive(command.id)) return null;
        if (['AUTH_REVOKED', 'GOOGLE_OFFLINE'].includes(error.code)) throw error;
        failed.push(job); await this.change(command.id, item => { const current = item.jobs.find(entry => entry.key === job.key); current.verdict = 'failed'; current.why = words(error); });
      }
    }
    const left = fits.length - chosen.length, last = this.get(command.id);
    const shownDrafts = last.jobs.map(job => job.draftId).filter(Boolean), fresh = last.jobs.filter(job => job.fresh && job.draftId).map(job => job.draftId);
    await this.change(command.id, item => { item.shown = { kind: 'drafts', ids: shownDrafts }; if (fresh.length && !sends) item.undo = { what: 'drafts', drafts: fresh, label: 'Remove these drafts' }; item.left = left; });
    if (!made) return { text: 'No letter could be written', end: `No letter could be written. ${failed.length ? last.jobs.find(job => job.verdict === 'failed')?.why || '' : ''}`.trim() };
    return { text: `${plural(made, 'draft')} in your personal Gmail${failed.length ? `, ${failed.length} could not be written` : ''}${left ? `. ${plural(left, 'more job fits', 'more jobs fit')}${wanted === room && room < MOST && sends ? '; your daily limit allows no more today' : ''}` : ''}` };
  }
  // The eleven checks, on what stands in Gmail now. Each one that passes goes on the list, with its fingerprint.
  async do_check(command, index) {
    const sends = command.steps.some(item => item.id === 'send'), args = command.steps[index].args, current = this.get(command.id), ids = args?.drafts || current.jobs.map(job => job.draftId).filter(Boolean), room = sends ? this.room(this.store.read()) : MOST, list = [], waits = [];
    for (const id of ids) {
      if (!this.alive(command.id)) return null;
      const before = this.store.read().drafts.find(draft => draft.id === id);
      let judged = null, why = 'It no longer waits for you.';
      try { judged = await this.engine.judgeDraft(id); } catch (error) { if (error.code === 'AUTH_REVOKED') throw error; why = words(error); }
      const entry = judged ? this.entry(judged.draft) : { id, company: before?.company || '', role: before?.role || '', to: before?.to || '', resume: '', score: before?.fit?.score ?? null };
      if (command.routine && judged && !judged.passed) await this.outbox.change(id, draft => { draft.considered = command.routine.id; draft.held = judged.held; });
      if (!judged || !judged.passed) waits.push({ ...entry, why: judged ? judged.held[0] : why, gone: !judged });
      else if (list.length >= room) waits.push({ ...entry, why: room < MOST ? 'Your daily limit allows no more today.' : `One command sends at most ${MOST}.` });
      else list.push(entry);
    }
    await this.change(command.id, item => { item.waits = waits; item.list = sends ? list : []; item.seal = sealOf(list); item.shown = { kind: 'drafts', ids: [...list, ...waits].filter(entry => !entry.gone).map(entry => entry.id) }; });
    const text = `${plural(list.length, 'passes', 'pass')}${waits.length ? `. ${kept(waits)}` : ''}`;
    if (!sends) return { text, end: `${plural(ids.length, 'draft is', 'drafts are')} ready for you to read under Applications. Nothing was sent.${this.others(current.jobs)}` };
    if (!list.length) return { text, end: `Nothing can be sent for you now. ${waits.length ? `${waits[0].company ? `${waits[0].company}: ` : ''}${waits[0].why}` : ''} You can read and send ${waits.length === 1 ? 'it' : 'them'} yourself under Applications.` };
    return { text };
  }
  entry(draft) {
    const state = this.store.read(), file = state.attachments.find(item => item.id === draft.attachmentIds?.[0]);
    return { id: draft.id, alertId: draft.alertId, company: draft.company, role: draft.role, to: draft.to, resume: file?.name || '', score: draft.fit?.score ?? null, hash: listHash(draft, state.attachments) };
  }
  async do_confirm(command, index) {
    const { what, args } = command.steps[index];
    if (what === 'settings') {
      const list = checkChanges(args.changes, this.store.read(), this.controls).filter(change => !change.same).map(({ key, label, from, to, why, value, before }) => ({ id: key, title: label, from, to, why, hash: hash({ key, value, before: before ?? null }) }));
      if (!list.length) return { text: 'Nothing to change', end: 'Those settings are that way already.' };
      await this.change(command.id, item => { item.list = list; item.seal = sealOf(list); });
      return { waits: true, text: `${and(list.map(item => `${item.title}: ${item.from ? `${item.from} to ` : ''}${item.to}`))}. Nothing is changed until you say so.` };
    }
    if (what === 'calendar') {
      const state = scoped(this.store.read()), list = args.emails.map(id => state.alerts.find(alert => alert.id === id)).filter(alert => alert?.event?.start && active(alert) && alert.calendarStatus !== 'added').map(alert => ({ id: alert.id, alertId: alert.id, company: alert.company || '', role: '', title: alert.event.title || alert.subject, start: alert.event.start, hash: eventHash(alert) }));
      if (!list.length) return { text: 'Nothing to add', end: 'Those events are on your calendar already.' };
      await this.change(command.id, item => { item.list = list; item.seal = sealOf(list); });
      return { waits: true, text: plural(list.length, 'event') };
    }
    const now = this.get(command.id);
    // A routine you set up yourself is the yes for what stays inside its limits.
    if (now.routine) { await this.change(command.id, item => { item.confirmed = { at: this.stamp(), by: 'routine' }; }); return { text: 'Agreed when you set up this routine' }; }
    return { waits: true, text: `${plural(now.list.length, 'application')}. Nothing is sent until you say so.` };
  }
  async do_send(command) {
    const now = this.get(command.id), held = [];
    if (!now.confirmed) throw new AppError('COMMAND_CONFIRM', 'The list was not confirmed, so nothing was sent.');
    for (const item of now.list) {
      if (!this.alive(command.id)) return null;
      if (item.outcome) continue;
      let result; try { result = await this.outbox.agree(item.id, { hash: item.hash, command: command.id, routine: now.routine?.id || '' }); } catch (error) { result = { held: [words(error)] }; }
      await this.change(command.id, current => { const own = current.list.find(entry => entry.id === item.id); if (result.held.length) { own.outcome = 'held'; own.why = result.held[0]; } else own.outcome = 'going'; });
      if (result.held.length) held.push(item);
    }
    const going = now.list.length - held.length, minutes = this.store.read().settings.undoMinutes;
    if (!going) return { text: 'None could go out', end: `Nothing was sent. ${this.get(command.id).list[0].why || ''}`.trim() };
    return { sending: true, text: `${plural(going, 'goes', 'go')} out${minutes ? `, the first in ${plural(minutes, 'minute')}` : ''}, at least ${SEND_GAP / MINUTE} minutes apart` };
  }
  async do_add(command) {
    const now = this.get(command.id), failed = [];
    if (!now.confirmed) throw new AppError('COMMAND_CONFIRM', 'The list was not confirmed, so nothing was added.');
    for (const item of now.list) {
      if (!this.alive(command.id)) return null;
      const alert = this.store.read().alerts.find(entry => entry.id === item.id);
      try { if (!alert || eventHash(alert) !== item.hash) throw new AppError('EVENT_CHANGED', 'The event changed after you agreed to add it.'); await this.engine.addCalendar(item.id); await this.change(command.id, current => { current.list.find(entry => entry.id === item.id).outcome = 'added'; }); }
      catch (error) { failed.push(words(error)); await this.change(command.id, current => { Object.assign(current.list.find(entry => entry.id === item.id), { outcome: 'held', why: words(error) }); }); }
    }
    const added = now.list.length - failed.length;
    return { text: `${plural(added, 'event')} added`, end: `${added ? `${plural(added, 'event is', 'events are')} on your calendar.` : 'Nothing was added to your calendar.'}${failed.length ? ` ${failed[0]}` : ''}` };
  }
  // Settings, as you said them. What the list showed is changed only if nothing else changed it in between.
  async do_set(command, index) {
    const { args } = command.steps[index], now = this.get(command.id), asked = now.steps.some(item => item.id === 'confirm' && item.what === 'settings'), state = this.store.read();
    if (asked && !now.confirmed) throw new AppError('COMMAND_CONFIRM', 'The change was not confirmed, so nothing was changed.');
    let changes = checkChanges(args.changes, state, this.controls).filter(change => !change.same);
    if (asked) {
      const agreed = new Map(now.list.map(item => [item.id, item.hash])); changes = changes.filter(change => agreed.has(change.key));
      if (changes.some(({ key, value, before }) => agreed.get(key) !== hash({ key, value, before: before ?? null }))) throw new AppError('SETTINGS_CHANGED', 'That setting was changed in the meantime, so InboxPilot left it as it is. Ask again.');
    }
    if (!changes.length) return { text: 'Nothing to change', end: 'Those settings are that way already.' };
    const undo = undoOf(changes, state);
    await this.engine.changeSettings(patchOf(changes, state));
    await this.change(command.id, item => { item.undo = undo; item.set = changes.map(({ key, label, from, to, page }) => ({ key, label, from, to, page, pageName: PAGES[page] || '' })); for (const entry of item.list) entry.outcome = 'changed'; });
    const text = changes.map(({ label, from, to }) => from ? `${label} is now ${to}. Before: ${from}.` : `${label} is now ${to}.`).join(' ');
    return { text };
  }
  async do_letter(command, index) {
    const { drafts: [id], how } = command.steps[index].args, preview = await this.engine.previewDraft(id), { draft } = preview, state = this.store.read(), alert = state.alerts.find(item => item.id === draft.alertId);
    if (draft.status !== 'review') throw new AppError('DRAFT_STATE', 'This application does not wait for you any more.');
    if (draft.unwritten) throw new AppError('DRAFT_STATE', 'The letter for this job is not written yet, so there is nothing to change. InboxPilot writes it as soon as it can.');
    if (!alert) throw new AppError('ALERT_MISSING', 'The email this letter answers is no longer here, so InboxPilot cannot change it safely.');
    const found = await this.read(command.id, alert, jobAddress(draft, alert) ?? draft.checkedTo), resume = state.attachments.find(file => file.id === draft.attachmentIds[0]);
    const input = await this.engine.letterInput({ alert: found.view, job: found.job, resume, state, all: true, letter: draft });
    const revised = await reviseLetter({ provider: this.engine.modelFor(PRIORITY.ask), model: state.settings.model, ...input, letter: { subject: draft.subject, body: draft.body }, how });
    if (!this.alive(command.id)) return null;
    // A version that breaks a rule the old one kept is not used.
    if (revised.notes.length > (draft.letterNotes || []).length) return { text: 'The letter stays as it was', end: `The letter for ${named(draft.role, draft.company)} stays as it was. The new version did not pass the letter checks: ${revised.notes[0]}` };
    const plain = text => text.replace(/\s+/g, ' ').trim();
    if (plain(revised.body) === plain(draft.body)) return { text: 'Nothing changed', end: 'The letter already reads that way, so nothing was changed.' };
    await this.engine.updateDraft({ id, to: draft.to, subject: draft.subject, body: revised.body, attachmentIds: draft.attachmentIds });
    await this.change(command.id, item => { item.undo = { what: 'letter', draft: id, subject: draft.subject, body: draft.body, label: 'Bring back the old letter' }; item.letter = { id, company: draft.company, role: draft.role, subject: draft.subject, body: revised.body }; item.shown = { kind: 'drafts', ids: [id] }; });
    await this.refreshLists(id);
    const count = text => (text.match(/\S+/g) || []).length;
    return { text: 'The letter is changed', end: `The letter for ${named(draft.role, draft.company)} is changed (${count(revised.body)} words, before ${count(draft.body)}). Nothing was sent.` };
  }
  async do_do(command, index) {
    const { action, args } = command.steps[index], set = undo => this.change(command.id, item => { item.undo = undo; });
    // What it names may have changed since it was planned.
    checkStep({ action, args }, this.store.read(), this.controls);
    if (action === 'mark_reviewed') {
      const before = await this.store.update(state => { const ids = []; for (const alert of state.alerts) if (args.emails.includes(alert.id) && !alert.read) { alert.read = true; ids.push(alert.id); } return ids; });
      if (before.length) await set({ what: 'read', emails: before, label: 'Mark as new again' });
      return { text: before.length ? `${plural(before.length, 'email')} marked as reviewed.` : 'They were reviewed already.' };
    }
    if (action === 'choose_resume') {
      const [id] = args.drafts, { draft } = await this.engine.previewDraft(id), file = this.store.read().attachments.find(item => item.id === args.resume);
      if (draft.attachmentIds.join() === file.id) return { text: `${file.name} is attached already.` };
      await this.engine.updateDraft({ id, to: draft.to, subject: draft.subject, body: draft.body, attachmentIds: [file.id] });
      await set({ what: 'resume', draft: id, attachmentIds: draft.attachmentIds, label: 'Attach the old resume' }); await this.change(command.id, item => { item.shown = { kind: 'drafts', ids: [id] }; }); await this.refreshLists(id);
      return { text: `${file.name} is attached to the application for ${named(draft.role, draft.company)}. Nothing was sent.` };
    }
    if (action === 'open_page') { await this.change(command.id, item => { item.go = { page: args.page, draftId: args.drafts?.[0] || '' }; }); return { text: `${PAGES[args.page]} is open.` }; }
    if (action === 'pause_sending') { await this.outbox.pause(); return { text: 'All sending is paused. Choose Resume sending when you want it to go on.' }; }
    if (action === 'cancel_application') {
      const done = [], gone = [];
      for (const id of args.drafts) { const draft = this.store.read().drafts.find(item => item.id === id); try { await this.outbox.keep(id); done.push(draft); } catch { gone.push(draft); } }
      return { text: `${done.length ? `${done.length === 1 ? `The application to ${done[0].company || done[0].to} was` : `${done.length} applications were`} held back and not sent. ${done.length === 1 ? 'It waits' : 'They wait'} for you under Applications.` : ''}${gone.length ? ` ${plural(gone.length, 'was', 'were')} on ${gone.length === 1 ? 'its' : 'their'} way already.` : ''}`.trim() };
    }
    throw new AppError('COMMAND_STEP', 'InboxPilot does not have that action.');
  }

  // ---------- Answers that only look ----------
  async look(action, args, { text, previous = null, by = 'code' } = {}) {
    const state = scoped(this.store.read()), context = { now: this.now(), timeZone: state.settings.timezone };
    if (action === 'applications') return this.applications(state, args);
    if (action === 'profile') return this.profile(state);
    if (action === 'settings') return this.settings(state, args);
    if (action === 'fit_score') return this.engine.explainFit(state, args.company || '');
    if (action === 'ats_score') return this.engine.explainResume(state, args.resume || '');
    // A follow-up ("and for Contoso?") takes its day or company from the question before it.
    const question = args.question || text || '', topic = lookupOf(action), own = readQuestion(question, { ...context, previous }, state.alerts).topic === topic;
    let answer = answerQuestion(state, question, own ? { ...context, previous } : { ...context, topic });
    // A lookup the model picked that finds nothing does not hide emails the search finds.
    if (by === 'model' && topic !== 'search' && !answer.table?.rows.length && !answer.cards?.length) { const found = answerQuestion(state, question, { ...context, topic: 'search' }); if (found.cards?.length) answer = found; }
    if (answer.found?.length && state.settings.model) { try { const sentence = await modelSentence(this.engine.modelFor(PRIORITY.ask), state.settings.model, question, answer.found, context.timeZone); if (sentence) answer.text = sentence; } catch { /* The code-written sentence stands. */ } }
    delete answer.found;
    return { ...answer, shown: shownOf(answer) };
  }
  applications(state, { which = '', drafts = null, company = '' }) {
    const format = at => at ? new Intl.DateTimeFormat('en-GB', { timeZone: state.settings.timezone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(at)) : '';
    if (drafts?.length === 1) {
      const draft = state.drafts.find(item => item.id === drafts[0]);
      return { topic: 'applications', text: `Your application for ${named(draft.role, draft.company)}, to ${draft.to || 'nobody yet'}.`, letter: { id: draft.id, company: draft.company, role: draft.role, subject: draft.subject, body: draft.body }, shown: { kind: 'drafts', ids: drafts } };
    }
    const groups = { waiting: ['review', 'uncertain'], going: ['outbox', 'sending'], sent: ['sent'] }, status = { review: draft => draft.unwritten ? 'Its letter is still to be written' : draft.held?.[0] || 'Waits for you', outbox: draft => `Goes out ${format(draft.sendAt)}`, sending: () => 'Going out now', sent: draft => draft.bounced ? `Not delivered: ${draft.bounced.why}` : `Sent ${format(draft.sentAt)}`, uncertain: () => 'Gmail did not confirm it' };
    const found = state.drafts.filter(draft => (!drafts || drafts.includes(draft.id)) && (!which || groups[which].includes(draft.status)) && (!company || sameCompany(draft.company, company))).sort((a, b) => String(b.sentAt || b.createdAt).localeCompare(String(a.sentAt || a.createdAt))).slice(0, 30);
    const count = statuses => found.filter(draft => statuses.includes(draft.status)).length, parts = [[groups.waiting, count(groups.waiting) === 1 ? 'waits for you' : 'wait for you'], [groups.going, count(groups.going) === 1 ? 'is about to go out' : 'are about to go out'], [groups.sent, count(groups.sent) === 1 ? 'was sent' : 'were sent']].map(([group, says]) => [count(group), says]).filter(([n]) => n).map(([n, says]) => `${n} ${says}`);
    return { topic: 'applications', text: found.length ? `${plural(found.length, 'application')}${company ? ` to ${company}` : ''}: ${and(parts)}.` : `No application ${{ waiting: 'waits for you', going: 'is about to go out', sent: 'was sent yet' }[which] || 'yet'}${company ? ` to ${company}` : ''}.`, table: { columns: ['Company', 'Role', 'To', 'Status'], rows: found.map(draft => ({ cells: [draft.company || '', draft.role || '', draft.to || '', status[draft.status]?.(draft) || draft.status], alertId: draft.alertId, subject: draft.subject })) }, shown: { kind: 'drafts', ids: found.map(draft => draft.id) } };
  }
  profile(state) {
    const { profile } = state, hub = hubOf(profile), approved = state.attachments.filter(file => file.approved), line = (name, value) => value ? `${name}: ${String(value).replace(/\s*\n\s*/g, ', ').slice(0, 300)}` : '';
    if (!profile.confirmed) return { topic: 'profile', text: 'Your profile is not confirmed yet. Upload your resume under Profile & resumes and check the facts.', page: 'profile', pageName: PAGES.profile };
    return { topic: 'profile', text: `This is what InboxPilot uses for you. You change it under Profile & resumes.`, page: 'profile', pageName: PAGES.profile, cards: [{ title: profile.name, lines: [line('Target roles', profile.interests), line('Skills', profile.skills), `Lowest fit for an application: ${hub.preferences.minFit}`].filter(Boolean) }, { title: plural(approved.length, 'approved resume'), lines: approved.slice(0, 8).map(file => `${file.name}${file.id === mainResume(state)?.id ? ' (default)' : ''}`) }] };
  }

  // One setting, or all of them by the page they stand on.
  settings(state, { keys = [] } = {}) {
    const known = entry => (!entry.needs || entry.needs(this.controls)) && entry.get(state, this.controls) !== undefined, shown = entry => `${entry.label}: ${showSetting(entry.key, entry.get(state, this.controls), state)}`;
    if (keys.length) {
      const entries = keys.map(settingOf).filter(known), first = entries.find(entry => entry.page);
      if (entries.length) return { topic: 'settings', text: `${entries.map(shown).join('. ')}.`, ...(first ? { page: first.page, pageName: PAGES[first.page], setting: first.key } : {}) };
    }
    const groups = [['Scanning and notices', ['enabled', 'sync', 'lookbackDays', 'keepDays', 'scanMode', 'timezone', 'model', 'notifications', 'reminderMinutes', 'calendar']], ['Applications', ['applications', 'recruiter', 'placement', 'minFit', 'dailyCap', 'undoMinutes', 'quietHours', 'autoDraft', 'resumeId']], ['Ask and appearance', ['askMinFit', 'theme', 'readAloud', 'autoUpdate']]];
    return { topic: 'settings', text: 'These are your settings now. Change one by saying it, for example “set the daily limit to 20”.', page: 'accounts', pageName: PAGES.accounts, cards: groups.map(([title, own]) => ({ title, lines: own.map(settingOf).filter(entry => entry && known(entry)).map(shown) })) };
  }

  // ---------- Your list ----------
  listReply(command, text) { return { topic: 'command', commandId: command.id, text }; }
  waiting(id) {
    const command = this.get(id);
    if (!command || command.status !== 'confirm') throw new AppError('COMMAND_LIST', 'That list no longer waits for you. Ask again.');
    if (!this.may(this.store.read(), command)) throw new AppError('COMMAND_ACCOUNT', 'That list belongs to another account. Choose that account first.');
    return command;
  }
  // Your yes to one exact list. `seal` is the list you saw. Returns what happens now, in words.
  async confirm(id, seal, by = 'on the screen') {
    const command = this.waiting(id), state = this.store.read(), sending = sendingState(state);
    if (!seal || seal !== command.seal) throw new AppError('COMMAND_LIST_CHANGED', 'The list changed. Read it again, then confirm it.');
    if (command.what === 'send' && (sending.paused || sending.auto)) throw new AppError('SENDING_PAUSED', sending.paused ? 'All sending is paused, so nothing was sent. Choose Sending is paused at the top of InboxPilot, then Resume sending, and confirm the list again.' : 'Automatic sending is paused, so nothing was sent. Choose Resume sending under Daily assistant, then confirm the list again.');
    await this.change(id, (item, data) => {
      item.status = 'working'; item.confirmed = { at: this.stamp(), by, seal };
      const step = item.steps.find(entry => entry.id === 'confirm'); step.state = 'done'; step.result = `You confirmed ${plural(item.list.length, listOf(item).item)}`;
      note(data, 'command', `You confirmed a list ${by}: ${item.list.map(entry => item.what === 'settings' ? `${entry.title} to ${entry.to}` : entry.title || `${named(entry.role, entry.company)} (${entry.to})`).join('; ')}`.slice(0, 1500), this.stamp(), item.account === ALL ? null : [item.account]);
    });
    // Putting them in the outbox takes a few Gmail calls: done now, so that the answer says what is true.
    await this.run(id);
    const done = this.get(id), going = done.list.filter(item => item.outcome === 'going'), held = done.list.filter(item => item.outcome === 'held');
    if (done.what !== 'send') return done.report;
    const minutes = state.settings.undoMinutes;
    return going.length ? `${plural(going.length, 'application goes', 'applications go')} out${minutes ? `, the first in ${plural(minutes, 'minute')}` : ' now'}. You can stop ${going.length === 1 ? 'it' : 'them'} until then.${held.length ? ` ${kept(held)}` : ''}` : done.report;
  }
  // Takes items off the list. What stays is what `keep` names; the drafts taken off stay with you.
  async narrow(id, keep) {
    const command = this.waiting(id);
    if (!Array.isArray(keep) || !keep.length || keep.some(item => !command.list.some(entry => entry.id === item))) throw new AppError('COMMAND_LIST', 'Choose at least one item of the list.');
    await this.change(id, item => { const out = item.list.filter(entry => !keep.includes(entry.id)); item.list = item.list.filter(entry => keep.includes(entry.id)); item.seal = sealOf(item.list); item.out = [...(item.out || []), ...out]; const step = item.steps.find(entry => entry.id === 'confirm'); step.result = plural(item.list.length, listOf(item).item); });
    return this.get(id);
  }
  async decline(id) { const command = this.waiting(id); await this.finish(id, 'stopped', listOf(command).closed); return { stopped: true }; }
  // A letter or a resume on a waiting list was changed: the list shows it as it is now, judged again.
  async refreshLists(draftId) {
    for (const command of commandsOf(this.store.read()).filter(item => item.status === 'confirm' && item.what === 'send' && item.list.some(entry => entry.id === draftId))) {
      const judged = await this.engine.judgeDraft(draftId).catch(() => null);
      await this.change(command.id, item => {
        const at = item.list.findIndex(entry => entry.id === draftId); if (at < 0) return;
        if (judged?.passed) item.list[at] = this.entry(judged.draft); else { const [out] = item.list.splice(at, 1); item.waits = [...(item.waits || []), { ...out, why: judged?.held[0] || 'It could not be checked again.' }]; }
        item.seal = sealOf(item.list);
      });
      if (!this.get(command.id).list.length) await this.finish(command.id, 'done', 'Nothing is left on the list, so nothing was sent.');
    }
  }

  // ---------- Stop, undo and the end ----------
  async halt(id, why = 'You stopped the command before it was sent.') {
    const command = this.get(id);
    if (!command || !OPEN.has(command.status)) throw new AppError('COMMAND_DONE', 'That command is finished already.');
    // First nothing more is started, then what waits to go out comes back.
    await this.change(id, item => { item.status = 'stopped'; });
    if (command.steps.some(item => item.id === 'send' && item.state === 'working')) await this.runs.get(id)?.catch(() => {});
    const back = await this.outbox.release(agreed => agreed.command === id, why), after = this.get(id), sent = after.list.filter(item => this.store.read().drafts.some(draft => draft.id === item.id && ['sent', 'sending'].includes(draft.status))).length, drafts = after.jobs.filter(job => job.draftId).length;
    // Each item says what became of it: sent before the stop, or back with you.
    if (after.what === 'send' && after.list.some(item => item.outcome)) await this.change(id, (item, state) => { item.list = followed(item.list, new Map(state.drafts.map(draft => [draft.id, draft]))); });
    await this.finish(id, 'stopped', `Stopped.${sent ? ` ${plural(sent, 'application')} went out before.` : ' Nothing was sent.'}${back ? ` ${plural(back, 'application')} came back to you.` : drafts && !sent ? ` ${plural(drafts, 'draft')} ${drafts === 1 ? 'waits' : 'wait'} for you under Applications.` : ''}`);
    return this.get(id);
  }
  // Stop on the page: a list that waits is closed, anything else ends at its next step.
  async stopOne(id) { const command = this.get(id); if (command && !this.may(this.store.read(), command)) throw new AppError('COMMAND_ACCOUNT', 'That command belongs to another account. Choose that account first.'); return command?.status === 'confirm' ? this.decline(id) : this.halt(id); }
  // An account is disconnected: its commands stop, and they and its routines are removed.
  async forget(account) {
    for (const command of commandsOf(this.store.read()).filter(item => item.account === account && OPEN.has(item.status))) await this.halt(command.id, 'The account was disconnected before it was sent.').catch(() => {});
    await this.outbox.release(agreed => (this.store.read().routines || []).some(item => item.id === agreed.routine && item.account === account), 'The account was disconnected before it was sent.');
    await this.store.update(state => { state.commands = commandsOf(state).filter(item => item.account !== account); state.routines = (state.routines || []).filter(item => item.account !== account); });
  }
  async stopAll() {
    const chosen = chosenAccount(this.store.read()), going = commandsOf(this.store.read()).filter(item => item.account === chosen && (ACTIVE.has(item.status) || item.status === 'sending'));
    let text = 'Nothing is running.';
    for (const command of going) text = (await this.halt(command.id)).report;
    return text;
  }
  async undo(id) {
    const command = this.get(id);
    if (!command || !this.canUndo(command)) throw new AppError('COMMAND_UNDO', 'There is nothing to undo.');
    const { undo } = command; let text = '', moved = false;
    if (undo.what === 'account') { await this.engine.chooseAccount(this.store.read().accounts.some(account => account.id === undo.account) ? undo.account : ALL); text = 'Your earlier account is chosen again.'; moved = true; }
    else if (undo.what === 'read') { await this.store.update(state => { for (const alert of state.alerts) if (undo.emails.includes(alert.id)) alert.read = false; }); text = `${plural(undo.emails.length, 'email')} marked as new again.`; }
    else if (undo.what === 'settings') {
      const state = this.store.read(), now = undo.changes.filter(change => { const entry = settingOf(change.key), current = entry?.get(state, this.controls); return entry && (current === undefined || JSON.stringify(current) === JSON.stringify(change.set)); });
      if (!now.length) throw new AppError('COMMAND_UNDO', 'That setting was changed again since, so InboxPilot left it as it is.');
      const patch = patchOf(now, state); for (const [key, value] of Object.entries(undo.extra || {})) (key in state.settings ? patch.settings : patch.profile)[key] = value;
      await this.engine.changeSettings(patch); text = `${and(now.map(change => `${settingOf(change.key).label} is ${showSetting(change.key, change.value, this.store.read())}`))} again.`;
    }
    else if (undo.what === 'letter' || undo.what === 'resume') {
      const { draft } = await this.engine.previewDraft(undo.draft);
      if (draft.status !== 'review') throw new AppError('COMMAND_UNDO', 'This application does not wait for you any more, so it cannot be changed.');
      if (undo.what === 'letter' && draft.body !== command.letter?.body) throw new AppError('COMMAND_UNDO', 'The letter was changed again since, so InboxPilot left it as it is.');
      await this.engine.updateDraft({ id: draft.id, to: draft.to, subject: undo.subject ?? draft.subject, body: undo.body ?? draft.body, attachmentIds: undo.attachmentIds ?? draft.attachmentIds });
      await this.refreshLists(draft.id); text = undo.what === 'letter' ? 'The old letter is back.' : 'The old resume is attached again.';
    } else if (undo.what === 'drafts') {
      // Only drafts this command wrote and nobody has touched since.
      let gone = 0, kept = 0;
      for (const draftId of undo.drafts) {
        const draft = this.store.read().drafts.find(item => item.id === draftId); if (!draft) continue;
        if (draft.status !== 'review' || draft.yours) { kept++; continue; }
        if (draft.gmail?.id && await this.outbox.exclusive(draftId, () => this.outbox.pull(draftId)) !== 'same') { kept++; continue; }
        await this.outbox.discard(draftId); gone++;
        await this.store.update(state => { if (state.declined) delete state.declined[draft.jobKey]; });
      }
      text = `${plural(gone, 'draft')} removed.${kept ? ` ${plural(kept, 'was', 'were')} kept, because you changed ${kept === 1 ? 'it' : 'them'}.` : ''}`;
    }
    await this.change(id, (item, state) => { item.undone = true; note(state, 'command', `Undone: ${text}`, this.stamp(), item.account === ALL ? null : [item.account]); });
    return { text, moved, ...(undo.what === 'settings' ? { settings: true } : {}) };
  }
  async undoLast(conversationId, messages) {
    const state = this.store.read(), ids = new Set(messages.map(item => item.commandId).filter(Boolean)), found = commandsOf(state).filter(item => item.account === chosenAccount(state) && (item.conversationId === conversationId || ids.has(item.id)) && this.canUndo(item)).sort((a, b) => a.at.localeCompare(b.at)).at(-1);
    if (!found) {
      const added = commandsOf(state).some(item => item.what === 'calendar' && item.status === 'done' && ids.has(item.id) && item.list.some(event => event.outcome === 'added'));
      return { topic: 'said', text: added ? 'Events on your calendar are removed in Google Calendar, not here.' : 'There is nothing to undo here. What was sent cannot be taken back.' };
    }
    return { topic: 'said', ...await this.undo(found.id) };
  }
  // Every few seconds: reports the applications of confirmed lists as they go out, and closes lists nobody confirmed.
  async tend() {
    if (!this.store.peek(state => commandsOf(state).some(item => ['confirm', 'sending'].includes(item.status)))) return;
    const state = this.store.read(), drafts = new Map(state.drafts.map(draft => [draft.id, draft]));
    for (const command of commandsOf(state)) {
      if (command.status === 'confirm' && this.now() - +new Date(command.updatedAt) > LIST_HOURS * 60 * MINUTE) await this.finish(command.id, 'lapsed', listOf(command).lapsed);
      if (command.status !== 'sending') continue;
      const list = followed(command.list, drafts);
      const count = outcome => list.filter(item => item.outcome === outcome).length, index = command.steps.findIndex(item => item.id === 'send'), left = count('going');
      const result = `${count('sent')} of ${list.length} sent${left ? `, ${left} on ${left === 1 ? 'its' : 'their'} way` : ''}`;
      if (command.steps[index].result !== result && (count('sent') || !left) || list.some((item, at) => item.outcome !== command.list[at].outcome)) await this.change(command.id, item => { item.list = list; item.steps[index].result = count('sent') || !left ? result : item.steps[index].result; item.steps[index].state = left ? 'working' : 'done'; });
      if (!left) await this.finish(command.id, 'done', this.report({ ...command, list }));
    }
  }
  report(command) {
    const sent = command.list.filter(item => item.outcome === 'sent').length, waits = [...command.list.filter(item => !['sent', 'gone'].includes(item.outcome)), ...(command.waits || [])], forms = command.jobs.filter(job => job.verdict === 'yours').length;
    return [`${sent} sent.`, ...(waits.length ? [kept(waits)] : []), ...(forms ? [`${plural(forms, 'needs', 'need')} a form or a website: ${forms === 1 ? 'its link is' : 'the links are'} in the list.`] : [])].join(' ');
  }
}
const NOT_LOOKED = new Set(['command', 'question', 'refused', 'said']);
const lower = text => { const value = String(text || ''); return /^[A-Z][a-z]/.test(value) && !/^(?:InboxPilot|Gmail|[A-Z]\w+ (?:has|is|was) a)/.test(value) ? value[0].toLowerCase() + value.slice(1) : value; };
// What became of the applications on a confirmed list, from the drafts as they stand now.
export const followed = (list, drafts) => list.map(item => {
  const draft = drafts.get(item.id);
  if (!draft) return { ...item, outcome: 'gone', why: 'You removed it.' };
  if (draft.status === 'sent') return { ...item, outcome: 'sent', why: '' };
  if (draft.status === 'uncertain') return { ...item, outcome: 'uncertain', why: 'Gmail did not confirm it. Check your Sent mail.' };
  if (['outbox', 'sending'].includes(draft.status)) return { ...item, outcome: 'going', why: '' };
  return { ...item, outcome: 'held', why: draft.status === 'review' ? draft.held?.[0] || item.why || 'You kept it back.' : '' };
});
const eventHash = alert => hash({ title: alert.event?.title || alert.subject, start: alert.event?.start, end: alert.event?.end });
export const sealOf = list => hash(list.map(item => [item.id, item.hash])).slice(0, 32);
// Which items an answer shows, so that "the second one" can mean one of them.
function shownOf(answer) {
  const rows = answer.table?.rows || [], cards = answer.cards || [];
  if (answer.topic === 'drives' && rows.length) return { kind: 'jobs', ids: rows.map(row => jobKey(row.alertId, row.recruiter)) };
  if (answer.topic === 'events' && rows.length) return { kind: 'events', ids: rows.map(row => row.alertId) };
  if (['latest', 'search', 'placement', 'shortlists'].includes(answer.topic) && cards.length) return { kind: 'emails', ids: cards.map(card => card.alertId) };
  if (answer.topic === 'replies' && rows.length) return { kind: 'emails', ids: rows.map(row => row.alertId) };
  return null;
}
