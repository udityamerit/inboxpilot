// Letters that still have to be written, or written again.
//
// An application is only as good as its letter, so the standard text never stands in for one. When the model fails (it was
// not running, or this PC was busy), the application stays in InboxPilot as `unwritten`: it is not put in Gmail, cannot be
// sent, and its letter is tried again, first after two minutes, then less and less often.
//
// Letters are also held to more as InboxPilot learns (LETTER_VERSION). Those that wait for you are then read once more. One
// that passes stays as it is. Small mistakes, such as a title in capitals, are put right in the letter as it stands. Anything
// else is written again, and replaced only by a letter with fewer points left. A letter leaning on the skills of another
// position in the same post is such a one. The one before is kept (`earlier`), so you can
// go back to it. A letter you changed yourself is never touched.
//
// This works in the background, one letter at a time and never during a scan. It sends nothing.
import { AppError } from '../errors.mjs';
import { note } from '../activity.mjs';
import { LETTER_VERSION, STRICT, letterFacts, writeApplication } from '../application-writer.mjs';
import { isCloudModel } from '../cloud.mjs';
import { greetedCompany, properSubject, readAI, titleIn } from '../letter-facts.mjs';
import { companyName, roleName } from '../pipeline/names.mjs';
import { PRIORITY } from '../pipeline/model-queue.mjs';
import { repeatsLinks } from '../signature.mjs';
import { OPEN as OPEN_COMMANDS, commandsOf } from './commands.mjs';
import { named, ruleHash } from './policy.mjs';
import { signatureKey } from './resumes.mjs';
import { askedSubject, canDraft, jobAddress } from './routing.mjs';
import { draftInboxes, inboxesOf, mayFetch } from './scope.mjs';

const MINUTE = 60000;
const AGAIN = [2, 10, 30, 120, 360];     // minutes until the next try, after the first, second… that failed
const PATIENT = 10 * MINUTE;             // the time a letter may take once a first try ran out of its five minutes
const GMAIL = new Set(['AUTH_REVOKED', 'GOOGLE_OFFLINE', 'GOOGLE_API', 'RATE_LIMIT', 'ACCOUNT_MISSING', 'MAIL_UNSUPPORTED']);
const GONE = 'This letter could not be written, because the email it answers was deleted from Gmail. Write it yourself, or discard this application.';
const NO_EMAIL = 'The email it answers is no longer in InboxPilot. Write the letter yourself, or discard this application.';
const NO_JOB = 'The email it answers lists several jobs, and InboxPilot cannot tell which one this is for. Write the letter yourself, or discard this application.';
// What an earlier version wrote on an application that holds the standard text.
const STANDARD = /^A tailored letter could not be written/;
const ABOUT_LETTER = /^(?:No letter could be written|The letter\b)/;

export const wordsOf = error => error instanceof AppError ? error.message : 'The AI model could not write this letter.';
// The state of an application whose letter failed for the `tries`-th time.
export function failedLetter(tries, why, now) {
  const wait = AGAIN[tries - 1];
  return { tries, why, next: wait ? new Date(now + wait * MINUTE).toISOString() : '' };
}

// Applications from before this version that hold the standard text get a real letter. It then waits for you, also in
// Automatic mode: an update never sends anything by itself. One whose tries ran out gets one more each time InboxPilot starts.
export function upgradeLetters(state, at) {
  for (const draft of state.drafts) {
    if (draft.unwritten) { if (!draft.unwritten.next) draft.unwritten.next = at; continue; }
    if (draft.status !== 'review' || draft.tailored !== false || draft.yours || draft.editedInGmail || draft.google || draft.misread || draft.strangeFiles?.length || !draft.reviewNotes?.some(text => STANDARD.test(text))) continue;
    draft.unwritten = { tries: 0, why: '', next: at, settle: false };
    draft.reviewNotes = draft.reviewNotes.filter(text => !STANDARD.test(text));
  }
}

// Version 0.11.4 wrote letters again from the whole email where an application did not say which of its jobs it answers. Such a
// letter may be for another job in that email, so the one before comes back.
const forAnotherJob = (draft, alert) => draft.letterVersion === 2 && draft.checkedTo === undefined && !!draft.earlier && !draft.earlier.newer && !!alert?.openings?.length;
// Where a post offers several positions and InboxPilot read no single role, versions before 0.11.6 could write a letter again
// for another of them. The application stays with the position it named first, so that letter comes back too.
function forAnotherPosition(draft, alert) {
  const { earlier } = draft, job = (alert?.openings || []).find(item => (item.recruiterEmail || '') === (jobAddress(draft, alert) ?? NaN)) || (alert?.openings?.length ? null : alert);
  if (![2, 3].includes(draft.letterVersion) || !earlier || earlier.newer || !job || roleName(job.role) || roleName(draft.role)) return false;
  const words = subject => [...new Set(readAI(titleIn(subject)).toLowerCase().match(/[\p{L}\p{N}+#]+/gu) || [])], before = words(earlier.subject), now = words(draft.subject);
  // "AI Intern" for "AI Interns" is the same position.
  const same = (one, two) => one.every(word => two.some(other => other === word || other === `${word}s` || word === `${other}s`));
  return before.length > 0 && now.length > 0 && !same(before, now) && !same(now, before);
}
// Version 0.11.7 cut a post down to one position, and with it could cut out the name of the company. A letter that greeted it was
// then written again to another company in the same text. The one before comes back.
const SINCE_0_11_7 = Date.parse('2026-12-29T18:57:00Z'), sameName = (one, two) => one.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '') === two.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const otherGreeting = (before, now) => { const [one, two] = [before, now].map(greetedCompany); return !!one && !!two && !sameName(one, two); };
const forAnotherCompany = ({ letterVersion, earlier, body }) => letterVersion === 5 && !!earlier && !earlier.newer && +new Date(earlier.at) >= SINCE_0_11_7 && otherGreeting(earlier.body, body);
const forAnother = text => /^The letter is (?:written to|for the position) /.test(text);
// How far a letter is from right: a wrong company or position weighs more than anything else.
const faults = notes => notes.length + (notes.some(forAnother) ? 100 : 0);
// Says so when a letter names the company of another job in the same email and not its own.
export function wrongCompany(letter, alert, address) {
  const openings = alert?.openings || [], own = openings.find(item => (item.recruiterEmail || '') === address);
  if (!own?.company) return [];
  const plain = text => ` ${String(text || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `, text = plain(`${letter.subject}\n${letter.body}`), names = company => plain(company).trim() && text.includes(plain(company));
  const other = names(own.company) ? null : openings.find(item => item.company && plain(item.company) !== plain(own.company) && names(item.company));
  return other ? [`The letter is written to ${other.company}, but this job is at ${own.company}.`] : [];
}

// What an application needs now: 'back' for the letter before, 'write' a letter that is missing, 'check' one from before, or ''.
export function letterWork(draft, now, alert = null) {
  if (draft.status !== 'review' || draft.google || draft.misread || draft.strangeFiles?.length) return '';
  if (draft.unwritten) return draft.unwritten.next && +new Date(draft.unwritten.next) <= now ? 'write' : '';
  if (!draft.tailored || draft.yours || draft.editedInGmail || (draft.letterVersion || 1) >= LETTER_VERSION) return '';
  if (draft.again && +new Date(draft.again.next) > now) return '';
  return forAnotherJob(draft, alert) || forAnotherPosition(draft, alert) || forAnotherCompany(draft) ? 'back' : 'check';
}

export class Letters {
  // `engine` is the Automation it writes for: its store, mail, outbox, model queue and what a letter is written from.
  constructor(engine) { this.engine = engine; this.active = new Map(); this.working = null; this.stopped = false; this.control = new AbortController(); }
  get outbox() { return this.engine.outbox; }
  get now() { return this.engine.now(); }
  find(id) { return this.engine.store.read().drafts.find(item => item.id === id); }
  // The application whose letter is being written at this moment, for the page.
  get writing() { return [...this.active.keys()]; }

  // ---------- In the background ----------
  // The next application to work on. Its email must belong to an account you chose that is connected; one that stands on a
  // list you are asked to confirm stays exactly as you see it there.
  due() {
    const now = this.now;
    return this.engine.store.peek(state => {
      const alerts = new Map(state.alerts.map(alert => [alert.id, alert])), work = state.drafts.map(draft => ({ draft, kind: letterWork(draft, now, alerts.get(draft.alertId)) })).filter(item => item.kind);
      if (!work.length) return null;
      const listed = new Set(commandsOf(state).filter(item => OPEN_COMMANDS.has(item.status)).flatMap(item => [...(item.list || []).map(entry => entry.id), ...(item.jobs || []).map(job => job.draftId)]));
      const free = ({ draft, kind }) => {
        // A letter for the wrong job never waits for a list: one that changed is not sent before you have seen it again.
        if (listed.has(draft.id) && kind !== 'back') return false;
        const alert = alerts.get(draft.alertId), sender = state.accounts.find(item => item.id === draft.accountId);
        // Without its email, or before its draft in Gmail can be reached, there is nothing to do but say so once.
        if (!alert) return true;
        const inbox = state.accounts.find(item => item.id === alert.accountId);
        return !!inbox && inbox.enabled !== false && !this.engine.mail.spent?.(inbox.id) && inboxesOf(alert).some(id => mayFetch(state, id))
          && (!draft.gmail?.id || (canDraft(sender) && sender.enabled !== false && !this.engine.mail.spent?.(sender.id)));
      };
      const order = item => (item.kind === 'back' ? -1 : item.draft.unwritten?.asked ? 0 : item.kind === 'write' ? 1 : 2);
      const next = work.filter(free).sort((a, b) => order(a) - order(b) || String(b.draft.createdAt).localeCompare(String(a.draft.createdAt)))[0];
      return next ? { id: next.draft.id, kind: next.kind } : null;
    });
  }
  // Called every few seconds. Nothing waits for it.
  tend() {
    if (this.working || this.stopped || this.engine.running || this.engine.modelBusy || this.control.signal.aborted || !this.engine.store.peek(state => state.profile.confirmed && !!state.settings.model)) return this.working;
    if (!this.due()) return null;
    this.working = (async () => {
      const done = { written: 0, again: 0, tidied: 0, back: 0 };
      for (let next = this.due(); next && !this.stopped && !this.engine.running && !this.control.signal.aborted; next = this.due()) {
        const result = await this.work(next.id, next.kind);
        if (result === 'written') done.written++; else if (result === 'again') done.again++; else if (result === 'tidied') done.tidied++; else if (result === 'back') done.back++; else if (result === 'later') break;
      }
      const count = n => `${n} waiting application${n === 1 ? '' : 's'}`;
      if (done.back) await this.engine.audit('draft', `${count(done.back)} got the earlier letter back. An earlier version had written the letter again for another job or company in the same email.`);
      if (done.tidied) await this.engine.audit('draft', `Small mistakes were put right in the letter of ${count(done.tidied)}. The letter as it was is kept with it.`);
      if (done.again) await this.engine.audit('draft', `The letter of ${count(done.again)} was written again, because it did not pass the checks InboxPilot now makes. The earlier letter is kept with it.`);
    })().catch(error => { this.engine.health?.problem('letters', 'write waiting letters', error); }).finally(() => { this.working = null; });
    return this.working;
  }
  // One letter at a time for each application: a click while it is being written waits for the same letter.
  work(id, kind, options = {}) {
    if (this.active.has(id)) return this.active.get(id);
    const job = (kind === 'write' ? this.write(id, options) : kind === 'back' ? this.back(id) : this.check(id)).finally(() => { this.active.delete(id); });
    this.active.set(id, job);
    return job;
  }
  // Ends the letter being written now; its application keeps its place. `stop` is for good.
  async halt() { const { working, control } = this; control.abort(); await working; await Promise.allSettled([...this.active.values()]); if (!this.stopped) this.control = new AbortController(); }
  stop() { this.stopped = true; return this.halt(); }

  // ---------- What a letter is written from ----------
  // `must` has a failed reading of the post's positions tried again later; a missing letter is then written from the whole post.
  async source(draft, all, { must = false, priority = PRIORITY.letter } = {}) {
    const { engine } = this, state = engine.store.read(), alert = state.alerts.find(item => item.id === draft.alertId);
    if (!alert) throw new AppError('ALERT_MISSING', NO_EMAIL);
    const address = jobAddress(draft, alert);
    if (address === null) throw new AppError('ALERT_MISSING', NO_JOB);
    const found = await engine.jobOf(alert, address), resume = state.attachments.find(file => file.id === draft.attachmentIds[0]);
    // The names as they are read now. An application may still carry those of an earlier version.
    const view = { ...found.view, company: found.view.company || companyName(draft.company), role: found.view.role || roleName(draft.role) };
    const { signal } = this.control;
    const reader = { generate: async request => { await this.model(state.settings); return engine.modelFor(priority).generate(request); } };
    return { state, found, view, input: await engine.letterInput({ alert: view, job: found.job, resume, state, all, letter: draft, reader, signal, must }) };
  }
  async model(settings) { if (isCloudModel(settings.model)) return; const { provider } = this.engine, runtime = await provider.inspect(settings.model); if (!runtime.running) await provider.start(); }
  // The subject stays where it is not the letter's own: the post asked for it, or the letter answers in a conversation.
  subject(draft, found, letter) { return this.asked(draft, found) ? draft.subject : letter.subject; }
  asked(draft, found) { return !!draft.threadId || /^re:/i.test(draft.subject) || !!askedSubject(found.job.text); }

  // ---------- A letter that is missing ----------
  // Returns 'written', 'failed' (tried again later), 'later' (Gmail or this program is not ready) or 'left' (nothing to do).
  async write(id, { priority = PRIORITY.letter } = {}) {
    const { engine } = this, before = this.find(id);
    if (!before?.unwritten || before.status !== 'review') return 'left';
    const { signal } = this.control, tries = before.unwritten.tries;
    let letter, source;
    try {
      source = await this.source(before, false, { priority });
      await this.model(source.state.settings);
      letter = await writeApplication({ provider: engine.modelFor(priority), model: source.state.settings.model, ...source.input, signal, ...(tries ? { timeoutMs: PATIENT } : {}) });
    } catch (error) {
      if (signal.aborted) return 'later';
      const lost = error?.httpStatus === 404, gmail = !lost && GMAIL.has(error?.code), gone = lost || error?.code === 'ALERT_MISSING';
      if (!gmail && !gone) engine.health?.problem('letters', 'write an application', error);
      await this.outbox.change(id, draft => {
        if (!draft.unwritten) return;
        const { asked, ...rest } = draft.unwritten;
        // Gmail out of reach says nothing about the letter, so it does not count as a try.
        draft.unwritten = gone ? { ...rest, why: lost ? GONE : wordsOf(error), next: '' } : gmail ? { ...rest, why: wordsOf(error), next: new Date(this.now + 10 * MINUTE).toISOString() } : { ...rest, ...failedLetter(tries + 1, wordsOf(error), this.now) };
      });
      return gmail ? 'later' : 'failed';
    }
    const stored = await this.replace(id, before, letter, source, { keep: false });
    if (stored !== 'stored') return stored;
    await engine.store.update(state => { const draft = state.drafts.find(item => item.id === id); if (draft) note(state, 'draft', `The letter for ${named(draft.role, draft.company)} is written.`, new Date(this.now).toISOString(), draftInboxes(state, draft)); });
    // One a scan prepared in Automatic mode now goes through its checks, as it would have at the end of that scan.
    if (before.unwritten.settle) await this.outbox.exclusive(id, () => this.outbox.settle(id));
    return 'written';
  }

  // ---------- A letter written for another job ----------
  // Puts the letter before back, here and in Gmail. What you changed in Gmail meanwhile wins. The letter is then read once
  // more, for the job it answers. Returns 'back', 'later' or 'left'.
  back(id) {
    return this.outbox.exclusive(id, async () => {
      const wanted = () => { const draft = this.find(id); return !!draft && letterWork(draft, this.now, this.engine.store.read().alerts.find(item => item.id === draft.alertId)) === 'back'; };
      if (!wanted()) return 'left';
      if (this.find(id).gmail?.id) {
        let seen;
        try { seen = await this.outbox.pull(id); }
        catch { await this.outbox.change(id, draft => { draft.again = { tries: 0, next: new Date(this.now + 10 * MINUTE).toISOString() }; }); return 'later'; }
        if (seen !== 'same' || !wanted()) return 'left';
      }
      await this.outbox.change(id, draft => {
        const { earlier } = draft, others = (draft.reviewNotes || []).filter(text => !(draft.letterNotes || []).includes(text));
        Object.assign(draft, { subject: earlier.subject, body: earlier.body, letterNotes: earlier.notes, reviewNotes: [...earlier.notes, ...others], writer: earlier.writer, signedWith: earlier.signedWith, letterVersion: 1, approval: null });
        delete draft.earlier; delete draft.again; delete draft.gates;
        if (draft.gmail?.id) draft.gmail = { ...draft.gmail, unfinished: true };
      });
      await this.outbox.place(id);
      return 'back';
    });
  }

  // ---------- A letter from before ----------
  // Returns 'again' (written again), 'tidied' (small mistakes put right), 'kept', 'later' or 'left'.
  async check(id) {
    const { engine } = this, before = this.find(id);
    const alert = before && engine.store.read().alerts.find(item => item.id === before.alertId);
    if (!before || letterWork(before, this.now, alert) !== 'check') return 'left';
    const { signal } = this.control, seen = (notes = null) => this.outbox.change(id, draft => {
      if (draft.body !== before.body || draft.subject !== before.subject) return;
      draft.letterVersion = LETTER_VERSION; delete draft.again;
      if (notes) { const others = (draft.reviewNotes || []).filter(text => !(draft.letterNotes || []).includes(text)); draft.letterNotes = notes; draft.reviewNotes = [...notes, ...others]; }
    });
    let small = null;
    try {
      // Without its email, or where the email lists several jobs and none is surely this one, the letter stays as it is.
      const address = alert && jobAddress(before, alert);
      if (!alert || address === null || (!address && alert.openings?.length)) { await seen(); return 'kept'; }
      const { settings, style, profile: person } = engine.store.read(), ends = { signature: settings.signature || style?.signature || '', name: person.name }, twice = repeatsLinks(before.body, ends);
      const jobNow = () => { const mail = engine.store.read().alerts.find(item => item.id === alert.id) || alert; return mail.openings?.length ? mail.openings.find(item => item.recruiterEmail === address) || {} : mail; }, read = jobNow();
      // 0.11.8 held it to all the rest already. What is new is that each link stands once, and which company a job is at where
      // one text holds several posts.
      if (before.letterVersion === 6 && !twice && !(read.positions?.length > 1)) { await seen(); return 'kept'; }
      const whole = await this.source(before, true, { must: true }), named = jobNow().company;
      if (named && named !== read.company) await this.judged(id, whole, named);
      const only = before.letterVersion === 6 || ([4, 5].includes(before.letterVersion) && !whole.input.position);
      if (only && !twice) { await seen(); return 'kept'; }
      const facts = letterFacts(whole.input), { alert: job, profile } = whole.input, own = !this.asked(before, whole.found);
      const proper = letter => own ? properSubject(letter, { role: job.role, company: job.company, name: profile.name }) : letter.subject;
      const mail = engine.store.read().alerts.find(item => item.id === alert.id) || alert, judge = letter => [...new Set([...wrongCompany(letter, mail, address), ...facts.check(letter, STRICT), ...(proper(letter) === letter.subject ? [] : ['The subject does not write the job as a title.'])])], notes = judge(before);
      if (!notes.length) { await seen([]); return 'kept'; }
      // The letter as it is, with its small mistakes put right. Where that is enough, the model is not asked.
      const tidy = { body: facts.tidied(before.body) }; tidy.subject = proper({ subject: before.subject, body: tidy.body });
      const rest = judge(tidy), better = faults(rest) < faults(notes), least = better ? rest : notes;
      if (better) small = async () => { const stored = await this.replace(id, before, { ...tidy, notes: rest, firstNotes: before.firstTry === false ? [''] : [], model: before.writer }, whole, { keep: true, first: true }); return stored === 'stored' ? 'tidied' : stored; };
      if (!rest.length || (only && better && !repeatsLinks(tidy.body, ends))) return await small();
      await this.model(whole.state.settings);
      const source = await this.source(before, false);
      const letter = await writeApplication({ provider: engine.modelFor(PRIORITY.letter), model: whole.state.settings.model, ...source.input, signal, ...(before.again ? { timeoutMs: PATIENT } : {}) });
      const left = judge({ subject: this.subject(before, source.found, letter), body: letter.body });
      // One that greets the right company is never replaced by one that greets another.
      const moved = !notes.some(forAnother) && otherGreeting(before.body, letter.body);
      if (moved || faults(left) >= faults(least) || left.some(forAnother)) { if (small) return await small(); await seen(notes); return 'kept'; }
      const stored = await this.replace(id, before, { ...letter, notes: left }, source, { keep: true });
      return stored === 'stored' ? 'again' : stored;
    } catch (error) {
      if (signal.aborted) return 'later';
      if (error?.httpStatus === 404) { await seen(); return 'kept'; }
      const gmail = GMAIL.has(error?.code), tries = (before.again?.tries || 0) + (gmail ? 0 : 1), wait = gmail ? 10 : AGAIN[tries - 1];
      if (!gmail) engine.health?.problem('letters', 'write an application again', error);
      // The letter it has is a real one: after a few tries it simply stays.
      if (tries > 3 && small) return small();
      if (tries > 3) await seen(); else await this.outbox.change(id, draft => { draft.again = { tries, next: new Date(this.now + wait * MINUTE).toISOString() }; });
      return 'later';
    }
  }

  // The checks of an application whose company was read wrong, made again with the right name. Nothing in the letter changes.
  judged(id, { state, found, view }, company) {
    return this.outbox.change(id, draft => {
      if (!draft.checks?.length) return;
      const before = new Set(draft.checks.map(check => check.why)), checks = this.engine.judge({ ...found, view: { ...view, company } }, { recipient: draft.checkedTo, company, role: draft.role || view.role }, state);
      draft.checks = checks;
      if (draft.mode !== 'automatic') draft.held = [...new Set([...(draft.held || []).filter(text => !before.has(text)), ...checks.filter(check => !check.ok && ['asks', 'recipient', 'scam', 'eligible'].includes(check.id)).map(check => check.why)])];
    });
  }

  // Puts a new letter in place of the text the application had when it was begun. What you changed meanwhile, here or in
  // Gmail, wins: the new letter is then thrown away.
  // `first` keeps the letter from before the last change, where there is one: this change is only a small one.
  replace(id, before, letter, { state, found, view }, { keep, first = false }) {
    return this.outbox.exclusive(id, async () => {
      const { engine } = this;
      if (this.find(id)?.gmail?.id) {
        let seen;
        try { seen = await this.outbox.pull(id); }
        catch {
          const next = new Date(this.now + 10 * MINUTE).toISOString();
          await this.outbox.change(id, draft => { if (draft.unwritten) draft.unwritten = { ...draft.unwritten, next }; else draft.again = { tries: draft.again?.tries || 0, next }; });
          return 'later';
        }
        if (seen !== 'same') return 'left';
      }
      const now = this.find(id);
      if (!now || now.status !== 'review' || now.google || now.body !== before.body || now.subject !== before.subject || !!now.unwritten !== !!before.unwritten) return 'left';
      const subject = this.subject(now, found, letter), checks = now.checks?.length ? engine.judge({ ...found, view }, { recipient: now.checkedTo, company: now.company, role: now.role }, state) : null;
      await this.outbox.change(id, draft => {
        const others = (draft.reviewNotes || []).filter(text => !(draft.letterNotes || []).includes(text) && !STANDARD.test(text));
        if (keep && !(first && draft.earlier && !draft.earlier.newer)) draft.earlier = { subject: draft.subject, body: draft.body, notes: draft.letterNotes || [], writer: draft.writer || '', signedWith: draft.signedWith || '', at: new Date(this.now).toISOString() };
        Object.assign(draft, { subject, body: letter.body, letterNotes: letter.notes, reviewNotes: [...letter.notes, ...others], firstTry: !letter.firstNotes?.length, tailored: true, writer: letter.model || '', letterVersion: LETTER_VERSION, signedWith: signatureKey(state), ruleHash: ruleHash(state.settings, state.profile), ...(checks ? { checks } : {}), approval: null, held: (draft.held || []).filter(text => !ABOUT_LETTER.test(text)) });
        delete draft.unwritten; delete draft.again; delete draft.gates;
        // Until Gmail has it too, the version there counts as unfinished: it is written again before it is shown or sent.
        if (draft.gmail?.id) draft.gmail = { ...draft.gmail, unfinished: true };
      });
      await this.outbox.place(id);
      return 'stored';
    });
  }

  // ---------- Your own choices ----------
  // Write it now: next in line, ahead of everything else that waits.
  async ask(id) {
    await this.outbox.change(id, draft => {
      if (draft.status !== 'review' || !draft.unwritten) throw new AppError('DRAFT_STATE', 'This letter is already written.');
      draft.unwritten = { ...draft.unwritten, tries: 0, asked: true, next: new Date(this.now).toISOString() };
    });
    this.tend();
    return { queued: true };
  }
  // Goes back to the letter this application had before, or forward again to the new one.
  swap(id) {
    return this.outbox.exclusive(id, async () => {
      if (this.find(id)?.gmail?.id) {
        const seen = await this.outbox.pull(id);
        if (seen === 'gone') throw new AppError('DRAFT_MISSING', 'This draft was deleted in Gmail, so it is gone here too.');
        if (seen === 'changed') throw new AppError('DRAFT_CHANGED', 'This draft was changed in Gmail. Read that version first.');
      }
      await this.outbox.change(id, draft => {
        if (draft.status !== 'review' || !draft.earlier) throw new AppError('DRAFT_STATE', 'There is no earlier letter for this application.');
        const { earlier } = draft, others = (draft.reviewNotes || []).filter(text => !(draft.letterNotes || []).includes(text));
        const now = { subject: draft.subject, body: draft.body, notes: draft.letterNotes || [], writer: draft.writer || '', signedWith: draft.signedWith || '', at: new Date(this.now).toISOString(), newer: !earlier.newer };
        Object.assign(draft, { subject: earlier.subject, body: earlier.body, letterNotes: earlier.notes, reviewNotes: [...earlier.notes, ...others], writer: earlier.writer, signedWith: earlier.signedWith, earlier: now, approval: null, google: null, resumeBy: draft.resumeBy || (draft.yours ? 'you' : 'app'), yours: true });
        if (draft.gmail?.id) draft.gmail = { ...draft.gmail, unfinished: true };
      });
      await this.outbox.place(id);
      return { saved: true };
    });
  }
}
