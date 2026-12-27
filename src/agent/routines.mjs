// Routines: a command you ran before and saved, such as "every evening, apply to new jobs that fit at 80 or more". It runs
// without asking, inside limits of its own: the lowest fit, how many a day, which account, which days and what time. You
// save one on the screen, never by voice or by a typed command, and one switch turns it off.
//
// A routine is a command like any other (commands.mjs): the same eleven checks, daily limit, quiet hours and time to cancel.
// It looks only at jobs that arrived since its last run, and leaves alone every draft you have worked on.
import { randomUUID } from 'node:crypto';
import { AppError } from '../errors.mjs';
import { note } from '../activity.mjs';
import { hubOf } from '../profile/hub.mjs';
import { MOST, OPEN, commandsOf, repeatable } from './commands.mjs';
import { clockIn, sameDay } from './hours.mjs';
import { sendingState } from './outbox.mjs';
import { ALL, chosenAccount } from './scope.mjs';

const RETRY = 15 * 60000, TRIES = 3, LIMIT = 10, SHOWN_RUNS = 10;
export const routinesOf = state => state.routines || [];
const accountsOf = routine => routine.account === ALL ? null : [routine.account];
const weekday = (now, timeZone) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short' }).format(new Date(now)));

export class Routines {
  // ready(state) throws what must be put right before anything may be sent without asking.
  constructor({ store, commands, outbox, now = Date.now, ready = () => {} }) { Object.assign(this, { store, commands, outbox, now, ready }); }
  stamp() { return new Date(this.now()).toISOString(); }
  get(id) { const routine = routinesOf(this.store.read()).find(item => item.id === id); if (!routine) throw new AppError('ROUTINE_MISSING', 'That routine is no longer here.'); return routine; }

  limits(input, state) {
    const least = hubOf(state.profile).preferences.minFit, minFit = Number(input.minFit), perDay = Number(input.perDay), name = String(input.name || '').replace(/\s+/g, ' ').trim();
    if (!name || name.length > 80) throw new AppError('ROUTINE', 'Give the routine a name of up to 80 characters.');
    if (!Number.isInteger(minFit) || minFit < least || minFit > 100) throw new AppError('ROUTINE', `Choose a lowest fit from ${least} to 100. ${least} is your own minimum under Profile & resumes.`);
    if (!Number.isInteger(perDay) || perDay < 1 || perDay > Math.min(MOST, state.settings.dailyCap)) throw new AppError('ROUTINE', `Choose 1 to ${Math.min(MOST, state.settings.dailyCap)} applications a day.`);
    if (typeof input.time !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(input.time)) throw new AppError('ROUTINE', 'Choose a time of day.');
    const days = [...new Set(Array.isArray(input.days) ? input.days.map(Number) : [])].filter(day => Number.isInteger(day) && day >= 0 && day <= 6).sort();
    if (!days.length) throw new AppError('ROUTINE', 'Choose at least one day of the week.');
    return { name, minFit, perDay, time: input.time, days };
  }
  // Saves a finished command as a routine, with your limits. `agreed` is your tick that it sends without asking.
  async save(input) {
    const state = this.store.read(), command = commandsOf(state).find(item => item.id === input.commandId);
    if (!repeatable(command)) throw new AppError('ROUTINE_COMMAND', 'Only a finished command that finds jobs and writes applications can be saved as a routine.');
    if (command.account !== chosenAccount(state)) throw new AppError('ROUTINE_COMMAND', 'That command belongs to another account. Choose that account first.');
    if (routinesOf(state).length >= LIMIT) throw new AppError('ROUTINE', `You can keep up to ${LIMIT} routines. Remove one first.`);
    const sends = command.plan.some(step => step.action === 'send_applications'), limits = this.limits(input, state);
    if (sends && input.agreed !== true) throw new AppError('ROUTINE_AGREE', 'Tick that this routine may send applications without asking you.');
    if (sends) this.ready(state);
    // Days and numbers in the command were for that one time.
    const { companies, about, notCompanies, notAbout, kind } = command.plan.find(step => step.action === 'find_jobs').args;
    const find = Object.fromEntries(Object.entries({ companies, about, notCompanies, notAbout, kind }).filter(([, value]) => value)), at = this.stamp();
    const routine = { id: randomUUID(), ...limits, text: command.text, find, scan: command.plan.some(step => step.action === 'scan'), sends, account: command.account, on: true, createdAt: at, since: at, lastDay: '', tries: 0, lastStart: '' };
    // Saved after today's time, it starts tomorrow.
    const clock = clockIn(this.now(), state.settings.timezone); if (clock.time >= routine.time) routine.lastDay = clock.date;
    await this.store.update(data => { data.routines = [...routinesOf(data), routine]; note(data, 'command', `You saved the routine “${routine.name}”: fit ${routine.minFit} or more, at most ${routine.perDay} a day, at ${routine.time}${sends ? ', sent without asking' : ', drafts only'}.`, at, accountsOf(routine)); });
    return { saved: true, id: routine.id };
  }
  async change(input) {
    const routine = this.get(input.id), state = this.store.read(), limits = this.limits(input, state);
    if (routine.sends) this.ready(state);
    await this.store.update(data => { Object.assign(routinesOf(data).find(item => item.id === routine.id), limits); note(data, 'command', `You changed the routine “${limits.name}”: fit ${limits.minFit} or more, at most ${limits.perDay} a day, at ${limits.time}.`, this.stamp(), accountsOf(routine)); });
    return { saved: true };
  }
  // The off switch: it does not start again, what it is doing stops, and what it has not sent yet comes back to you.
  async turn(id, on) {
    const routine = this.get(id), state = this.store.read();
    if (on && routine.sends) this.ready(state);
    const clock = clockIn(this.now(), state.settings.timezone);
    await this.store.update(data => { const own = routinesOf(data).find(item => item.id === id); own.on = !!on; if (on) { own.since = this.stamp(); own.tries = 0; own.lastDay = clock.time >= own.time ? clock.date : ''; } note(data, 'command', `You turned the routine “${own.name}” ${on ? 'on' : 'off'}.`, this.stamp(), accountsOf(own)); });
    return { on: !!on, back: on ? 0 : await this.recall(id) };
  }
  async remove(id) {
    const routine = this.get(id), back = await this.recall(id);
    await this.store.update(data => { data.routines = routinesOf(data).filter(item => item.id !== id); note(data, 'command', `You removed the routine “${routine.name}”.`, this.stamp(), accountsOf(routine)); });
    return { removed: true, back };
  }
  async recall(id) {
    const before = this.store.read().drafts.filter(draft => draft.status === 'outbox' && draft.agreed?.routine === id).length;
    for (const command of commandsOf(this.store.read()).filter(item => item.routine?.id === id && OPEN.has(item.status))) await this.commands.halt(command.id, 'You turned the routine off before it was sent.').catch(() => {});
    await this.outbox.release(agreed => agreed.routine === id, 'You turned the routine off before it was sent.');
    return before;
  }

  // How many applications it has put on their way today.
  today(state, id) { const now = this.now(), { timezone } = state.settings; return state.drafts.filter(draft => draft.agreed?.routine === id && ['outbox', 'sending', 'sent', 'uncertain'].includes(draft.status) && sameDay(+new Date(draft.agreed.at), now, timezone)).length; }
  // Called with every beat of the clock: starts what is due. One that was missed while the PC slept runs later the same day.
  async tick() {
    // Looked at every few seconds, so the usual answer, that nothing is due, costs next to nothing.
    const due = this.store.peek(state => { const clock = clockIn(this.now(), state.settings.timezone); return routinesOf(state).some(item => item.on && clock.time >= item.time && (item.lastDay !== clock.date || (item.tries < TRIES && commandsOf(state).some(run => run.routine?.id === item.id && run.status === 'failed')))); });
    if (!due) return;
    const state = this.store.read(), clock = clockIn(this.now(), state.settings.timezone), day = weekday(this.now(), state.settings.timezone), sending = sendingState(state);
    for (const routine of routinesOf(state)) {
      if (!routine.on || routine.account !== chosenAccount(state) || !routine.days.includes(day) || clock.time < routine.time) continue;
      if (routine.sends && (sending.paused || sending.auto)) continue;
      const runs = commandsOf(state).filter(item => item.routine?.id === routine.id), last = runs.at(-1);
      if (last && OPEN.has(last.status)) continue;
      if (routine.lastDay === clock.date && !(last?.status === 'failed' && sameDay(+new Date(last.at), this.now(), state.settings.timezone) && routine.tries < TRIES && this.now() - +new Date(routine.lastStart) >= RETRY)) continue;
      if (routine.sends) { try { this.ready(state); } catch (error) { await this.fail(routine, clock, error.message); continue; } }
      const most = routine.perDay - this.today(state, routine.id);
      if (most > 0) await this.start(routine, clock, most);
      else await this.store.update(data => { const own = routinesOf(data).find(item => item.id === routine.id); if (own) own.lastDay = clock.date; });
    }
  }
  async start(routine, clock, most) {
    // Jobs its last run could not take because of the limit are looked at again.
    const previous = commandsOf(this.store.read()).filter(item => item.routine?.id === routine.id).at(-1), done = previous?.status === 'done' && !previous.left, since = done ? previous.at : routine.since;
    const plan = [...(routine.scan ? [{ action: 'scan', args: {} }] : []), { action: 'find_jobs', args: { ...routine.find, minFit: routine.minFit, since: +new Date(since) } }, { action: 'write_drafts', args: {} }, ...(routine.sends ? [{ action: 'send_applications', args: {} }] : [])];
    await this.store.update(data => { const own = routinesOf(data).find(item => item.id === routine.id); if (own) { own.tries = own.lastDay === clock.date ? own.tries + 1 : 1; own.lastDay = clock.date; own.lastStart = this.stamp(); own.since = since; own.problem = ''; } });
    return this.commands.start({ text: routine.name, plan, account: routine.account, routine: { id: routine.id, name: routine.name, most } });
  }
  // It could not start: said once, and it waits for the next day it is set to run.
  async fail(routine, clock, why) { await this.store.update(data => { const own = routinesOf(data).find(item => item.id === routine.id); if (own) { own.lastDay = clock.date; own.problem = why; } note(data, 'command', `The routine “${routine.name}” did not run. ${why}`, this.stamp(), accountsOf(routine)); }); }

  // For the page: the routines of the account you chose, with their last runs.
  list(state) {
    const chosen = chosenAccount(state), format = at => new Intl.DateTimeFormat('en-GB', { timeZone: state.settings.timezone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(at));
    return routinesOf(state).filter(item => item.account === chosen).map(({ id, name, text, sends, on, minFit, perDay, days, time, problem = '' }) => ({
      id, name, text, sends, on, minFit, perDay, days, time, problem,
      runs: commandsOf(state).filter(item => item.routine?.id === id).slice(-SHOWN_RUNS).reverse().map(run => ({ at: format(run.at), status: run.status, report: run.report || 'It is running now.' })),
    }));
  }
}
