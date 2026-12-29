// The applications InboxPilot has written: kept in step with your Gmail Drafts, held in the outbox while you can still
// cancel, and sent exactly as they stand in Gmail.
//
// A draft is `review` (waits for you), `outbox` (goes out at sendAt unless you cancel), `sending`, `sent` or `uncertain`
// (Gmail did not confirm; it is never sent again by itself). Every application is a real draft in your personal Gmail when
// that account allows it: a change made there is read back before the draft is shown or sent, and what Gmail holds is what
// goes out. An account that may only send, connected before 0.7, still sends what you approve but keeps no drafts. One whose
// letter is still to be written (`unwritten`, see letters.mjs) is not put in Gmail and never goes out.
//
// Google may want your own OK before an email leaves. Its question is kept with the application (`google`), shown to you as
// Google wrote it, and answered only by your click: InboxPilot never answers it for you, and never sends around it.
import { AppError } from '../errors.mjs';
import { note } from '../activity.mjs';
import { address, approvalHash, draftText, hash, letterHtml, letterParts, mimeMessage } from '../mail.mjs';
import { SEND_GAP, blockers, decide, named, sentToday } from './policy.mjs';
import { canDraft, canSend, isPersonal, sendingAccount } from './routing.mjs';
import { draftInboxes } from './scope.mjs';
import { FORM_DAYS } from '../mail/gmail-mcp.mjs';
import { limitDays } from '../retention.mjs';

const OPEN = new Set(['review', 'outbox']);
// Its letter is missing and Gmail does not hold it: there is nothing to compare or to write there yet.
const inside = draft => !!draft.unwritten && !draft.gmail?.id;
const MINUTE = 60000, HOUR = 60 * MINUTE;
const SYNC_EVERY = 2 * MINUTE;       // how often Gmail Drafts are compared while applications are open
const LATE = 5 * MINUTE;             // later than this, the app was closed or asleep: you get a new undo window
const STALE = 24 * HOUR;             // older than this, an application is yours to look at again
const BOUNCES = 2;                   // this many automatic applications sent back within a week, and sending stops
const UNUSUAL = 10;                  // more sends without your own yes than this in one hour are not normal
export const DECLINED_DAYS = 90;         // or fewer, once the limit for everything read from mail is shorter (retention.mjs)
const DAY = 24 * HOUR, ALLOWED_DAYS = 90; // Google forgets an “Always allow” after this long
const PAUSE_REASONS = {
  AUTH_REVOKED: 'Google ended InboxPilot’s access to your personal Gmail. Connect it again, then resume.',
  UNCERTAIN: 'Gmail did not confirm whether an application was sent. Check your Sent mail, then resume.',
  CHECK: 'A safety check failed right before an application was sent. Look at the application, then resume.',
  BOUNCED: `${BOUNCES} applications that went out by themselves were not delivered. Look at their addresses, then resume.`,
  UNUSUAL: `More than ${UNUSUAL} applications went out within an hour, which is unusual. Check your Sent mail, then resume.`,
};
export const sendingState = state => ({ paused: false, pausedAt: '', auto: null, notices: [], ...(state.sending || {}) });
const ASKS = 'Google asks for your OK before this email goes out.';
const CHANGED = 'It changed after you agreed to send it. Read it again first.';
// What you agree to on a list: the address, the subject, the letter, the resume and the account it goes out from. Gmail's own
// id for the stored draft is not part of it, since Gmail gives the same draft a new one now and then. '' never agrees.
export const listHash = (draft, attachments) => { try { return approvalHash({ ...draft, gmail: null }, attachments); } catch { return ''; } };
const plain = text => String(text || '').replace(/\s+/g, ' ').trim();
const minutes = count => count === 1 ? '1 minute' : `${count} minutes`;

export class Outbox {
  // recheck(draft): the letter checks on a changed text, as notes. tell(title, body, extra): a notification.
  // security(accepted): a security warning as { code, reason }, or null. It stops automatic sending until you resume, which
  // accepts that warning by its code.
  constructor({ store, mail, now = Date.now, recheck = async () => [], tell = async () => {}, security = () => null, health = null }) {
    Object.assign(this, { store, mail, now, recheck, tell, security, health });
    this.locks = new Map();
    this.lastSync = 0;
    this.looked = new Map();
    this.stopped = false;
  }

  // One change at a time per application: a check of Gmail, your edit and a send never overlap.
  exclusive(id, work) {
    const next = (this.locks.get(id) || Promise.resolve()).then(work), settled = next.catch(() => {});
    this.locks.set(id, settled);
    settled.then(() => { if (this.locks.get(id) === settled) this.locks.delete(id); });
    return next;
  }
  find(id, state = this.store.read()) {
    const draft = state.drafts.find(item => item.id === id);
    return { state, draft, account: state.accounts.find(item => item.id === draft?.accountId) };
  }
  change(id, fn) { return this.store.update(state => { const draft = state.drafts.find(item => item.id === id); return draft ? fn(draft, state) : undefined; }); }
  stamp() { return new Date(this.now()).toISOString(); }

  // ---------- In step with Gmail Drafts ----------
  // The email an application answers, as it lies in the account that sends it.
  answers(draft, state) {
    const alert = draft.threadId ? state.alerts.find(item => item.id === draft.alertId) : null;
    return !alert ? '' : alert.accountId === draft.accountId ? alert.messageId : (alert.copies || []).find(copy => copy.accountId === draft.accountId)?.messageId || '';
  }
  // Writes the app's version to Gmail: a new draft, or a new version of the one that is there.
  async place(id) {
    const { state, draft, account } = this.find(id);
    if (!draft || inside(draft) || !OPEN.has(draft.status) || !canDraft(account) || account.enabled === false) return false;
    let stored;
    try {
      const raw = mimeMessage(draft, account.email, state.attachments, { unfinished: true }), letter = letterParts(draft, state.attachments, this.answers(draft, state));
      if (draft.gmail?.id) {
        stored = await this.mail.updateDraft(account.id, draft.gmail.id, raw, draft.threadId, letter);
        if (!stored) return await this.vanished(draft);
      } else {
        try { stored = await this.mail.createDraft(account.id, raw, draft.threadId, letter); }
        catch (error) {
          // The conversation may have been deleted since: the application then starts a new one.
          if (error.draft || !draft.threadId || ![400, 404].includes(error.httpStatus)) throw error;
          stored = await this.mail.createDraft(account.id, raw, '', letter);
          stored.threadId = '';
        }
      }
    } catch (error) {
      // A draft that is there but not finished is kept in mind, so that the next try completes that one.
      // One that still holds the version before is written again before it is shown or sent, so that no old text or resume goes out.
      await this.change(id, current => { current.gmailError = error instanceof AppError ? error.message : 'Gmail could not be reached.'; if (error.draft) current.gmail = { ...error.draft, unfinished: true, at: this.stamp() }; else if (current.gmail?.id) current.gmail = { ...current.gmail, unfinished: true }; });
      if (error.code === 'AUTH_REVOKED') await this.selfPause('AUTH_REVOKED');
      return false;
    }
    await this.change(id, current => { current.gmail = { id: stored.id, messageId: stored.messageId, threadId: stored.threadId, at: this.stamp() }; current.gmailError = ''; if (stored.others) current.others = stored.others; });
    return true;
  }

  // Reads a draft back from Gmail. Returns 'same', 'changed' (the app now holds Gmail's version) or 'gone'.
  async pull(id) {
    const { state, draft, account } = this.find(id);
    if (!draft?.gmail?.id || !OPEN.has(draft.status) || !account) return 'same';
    const again = async () => { if (await this.place(id)) return; const { draft: now } = this.find(id); if (now) throw new AppError('DRAFT_STORE', now.gmailError || 'The draft could not be written to your Gmail. Try again in a few minutes.', 502); };
    if (draft.gmail.unfinished) { await again(); return this.find(id).draft ? 'same' : 'gone'; }
    const found = await this.mail.draft(account.id, draft.gmail.id);
    if (!found) { await this.vanished(draft); return 'gone'; }
    if (found.messageId === draft.gmail.messageId) return 'same';
    // Where the files of a draft cannot be seen, your approved resume is attached to it again, so that nothing else goes out.
    const unseen = found.attachments === null, attachmentIds = unseen ? [...draft.attachmentIds] : [], strangeFiles = [];
    // A resume you removed from InboxPilot still hangs on the draft in Gmail: that file is known, not a strange one.
    const removed = draft.lostResume || {}, lost = draft.attachmentIds.find(id => !state.attachments.some(item => item.id === id));
    for (const file of found.attachments || []) {
      const bytes = file.id ? await this.mail.attachment(account.id, found.messageId, file.id) : null, print = bytes && hash(bytes);
      const own = print && state.attachments.find(item => item.approved && item.sha256 === print);
      if (own) attachmentIds.push(own.id); else if (lost && print && (print === removed.sha256 || (!removed.sha256 && draft.resumeReason?.replace(/[^a-zA-Z0-9._ -]/g, '_').startsWith(`${file.name} `)))) attachmentIds.push(lost); else strangeFiles.push(file.name);
    }
    const everyone = [...found.to, ...found.cc, ...found.bcc], to = found.to[0] || '';
    const others = [...new Set(everyone.filter(email => email !== to))];
    const read = plain(found.body), text = read === plain(draft.body) || read === plain(draftText(letterHtml(draft.body))) ? draft.body : found.body, subject = found.subject.replace(/[\r\n]+/g, ' ').slice(0, 300);
    const same = to === draft.to && !others.length && !strangeFiles.length && subject === draft.subject && text === draft.body && attachmentIds.join() === draft.attachmentIds.join();
    const next = { ...draft, to, others, strangeFiles, subject, body: text, attachmentIds };
    // A letter changed by hand is checked again before it may go out.
    const notes = same || (text === draft.body && subject === draft.subject) ? null : await this.recheck(next);
    await this.change(id, (current, data) => {
      Object.assign(current, { to, others, strangeFiles, subject, body: text, attachmentIds, gmail: { id: found.id, messageId: found.messageId, threadId: found.threadId, at: this.stamp() } });
      if (same) return;
      if (attachmentIds.join() !== draft.attachmentIds.join()) current.resumeBy = 'you';
      current.approval = null; current.google = null; current.editedInGmail = this.stamp(); current.yours = true;
      // You wrote the letter there yourself, so none is missing any more.
      if (text !== draft.body) delete current.unwritten;
      if (notes) { const own = draft.letterNotes || []; current.reviewNotes = [...notes, ...(current.reviewNotes || []).filter(item => !own.includes(item))]; current.letterNotes = notes; }
      note(data, 'draft', `The application to ${current.to || 'nobody yet'} was changed in Gmail. InboxPilot now uses that version${unseen && attachmentIds.length ? ', with your approved resume attached again' : ''}.`, this.stamp(), draftInboxes(data, current));
    });
    if (unseen) { await again(); if (!this.find(id).draft) return 'gone'; }
    return same ? 'same' : 'changed';
  }

  // The draft is no longer in Gmail: you sent it from there, or you deleted it.
  async vanished(draft) {
    const sent = await this.mail.findSent(draft.accountId, draft.id, { to: draft.to, subject: draft.subject, since: +new Date(draft.createdAt) || 0 });
    await this.store.update(state => {
      const current = state.drafts.find(item => item.id === draft.id);
      if (!current) return;
      if (sent) { Object.assign(current, { status: 'sent', sentId: sent.id, sentAt: this.stamp(), sentFrom: 'gmail', gmail: null, sendAt: '' }); note(state, 'sent', `You sent the application to ${draft.to} from Gmail.`, this.stamp(), draftInboxes(state, draft)); }
      else { this.remove(state, current); note(state, 'draft', `The application to ${draft.to || 'nobody yet'} was deleted in Gmail, so InboxPilot removed it too.`, this.stamp(), draftInboxes(state, draft)); }
    });
    return false;
  }
  // A job you turned down is not written to again by itself for 90 days.
  remove(state, draft) {
    state.drafts = state.drafts.filter(item => item.id !== draft.id);
    const cutoff = this.now() - Math.min(DECLINED_DAYS, limitDays(state.settings, this.now())) * DAY;
    state.declined = Object.fromEntries(Object.entries(state.declined || {}).filter(([, at]) => +new Date(at) >= cutoff));
    if (draft.jobKey) state.declined[draft.jobKey] = this.stamp();
  }

  // Compares every open application with Gmail: one list per account, then only the drafts that changed.
  async sync({ force = false } = {}) {
    if (!force && this.now() - this.lastSync < SYNC_EVERY) return { checked: 0, changed: 0 };
    if (!this.store.peek(state => state.drafts.some(draft => OPEN.has(draft.status) || (draft.status === 'uncertain' && draft.gmail?.id)))) return { checked: 0, changed: 0 };
    let state = this.store.read();
    // An application written before a personal Gmail was connected goes out from it now.
    const personal = sendingAccount(state.accounts, ''), stray = draft => OPEN.has(draft.status) && !isPersonal(state.accounts.find(account => account.id === draft.accountId));
    if (personal && state.drafts.some(stray)) {
      const ids = state.drafts.filter(stray).map(draft => draft.id);
      await this.store.update(data => { for (const draft of data.drafts) if (ids.includes(draft.id)) draft.accountId = personal.id; });
      state = this.store.read();
    }
    // A send Gmail did not confirm is settled a few minutes later: Gmail either has it in Sent mail or still has the draft.
    for (const draft of state.drafts.filter(item => item.status === 'uncertain' && item.gmail?.id && this.now() - +new Date(item.approval?.at) > LATE)) await this.reconcile(draft.id).catch(() => {});
    const open = state.drafts.filter(draft => OPEN.has(draft.status) && !inside(draft));
    const accounts = state.accounts.filter(account => canDraft(account) && account.enabled !== false && open.some(draft => draft.accountId === account.id));
    if (!accounts.length) return { checked: 0, changed: 0 };
    this.lastSync = this.now();
    let checked = 0, changed = 0;
    for (const account of accounts) {
      const own = open.filter(draft => draft.accountId === account.id), wait = this.mail.pace?.(account.id, { drafts: own.length }).drafts || 0;
      // Google allows a set number of requests a day: open drafts are then compared less often, and always right before one
      // is shown or sent. One that is not in Gmail yet is written at once.
      if (!force && this.now() - (this.looked.get(account.id) ?? -Infinity) < wait) {
        for (const draft of own.filter(item => !item.gmail?.id && !item.gmailError)) await this.exclusive(draft.id, () => this.place(draft.id)).catch(() => {});
        continue;
      }
      this.looked.set(account.id, this.now());
      let listed;
      try { listed = await this.mail.listDrafts(account.id, own.map(draft => draft.gmail?.id).filter(Boolean)); }
      catch (error) { if (error.code === 'AUTH_REVOKED') await this.selfPause('AUTH_REVOKED'); if (force) throw error; continue; }
      const byId = new Map(listed.drafts.map(item => [item.id, item.messageId]));
      for (const draft of own) {
        checked++;
        const there = draft.gmail?.id ? byId.get(draft.gmail.id) : undefined;
        if (draft.gmail?.id && !draft.gmail.unfinished && there === draft.gmail.messageId) continue;
        const outcome = await this.exclusive(draft.id, () => draft.gmail?.id ? this.pull(draft.id) : this.place(draft.id)).catch(error => { if (force) throw error; return 'same'; });
        if (outcome === 'changed' || outcome === 'gone') { changed++; if (outcome === 'changed') await this.exclusive(draft.id, () => this.settle(draft.id, { keepTime: true })); }
      }
    }
    return { checked, changed };
  }

  // ---------- Review or outbox ----------
  // An application written for Automatic mode, or one on a list you confirmed, goes to the outbox when every check passes,
  // else to you with the reasons. With `tell` false the caller reports several applications at once (announceAll).
  async settle(id, { keepTime = false, tell = true } = {}) {
    const { state, draft } = this.find(id);
    if (!draft || !OPEN.has(draft.status) || !['automatic', 'command'].includes(draft.mode) || (keepTime && draft.status === 'review')) return null;
    // Without its letter there is nothing to judge yet: this happens once it is written.
    if (draft.unwritten) { await this.change(id, current => { if (current.unwritten) current.unwritten.settle = true; }); return null; }
    const now = this.now(), written = await this.written(draft, state).catch(() => null);
    const result = decide(draft, state, { now, written: written || 0 });
    if (written === null) result.held.push('InboxPilot could not look in your Sent mail for an earlier application.');
    if (!this.agreed(draft, state)) result.held.unshift(CHANGED);
    const waiting = keepTime && draft.sendAt ? +new Date(draft.sendAt) : 0;
    let held = result.held;
    // The daily limit counts what is waiting to go out today as well.
    const queue = state.drafts.filter(item => item.status === 'outbox' && item.id !== id);
    const today = state.settings.dailyCap - sentToday(state.drafts, now, state.settings.timezone);
    if (!held.length && !waiting && queue.length >= today) held = [`${queue.length === 1 ? 'One application is' : `${queue.length} applications are`} waiting to go out, which reaches your daily limit.`];
    const sendAt = waiting || Math.max(now + state.settings.undoMinutes * MINUTE, result.until, ...queue.map(item => +new Date(item.sendAt) + SEND_GAP));
    await this.change(id, (current, data) => {
      Object.assign(current, { gates: result.gates, held, status: held.length ? 'review' : 'outbox', sendAt: held.length ? '' : new Date(sendAt).toISOString(), ...(held.length ? this.released(current) : {}) });
      if (held.length) note(data, 'draft', `The application for ${named(current.role, current.company)} is held for you: ${held[0]}`, this.stamp(), draftInboxes(data, current));
    });
    if (tell && held.length) await this.tell('An application waits for you', `${named(draft.role, draft.company)}. ${held[0]}`, { draftId: id });
    else if (tell && !waiting) await this.announce(id);
    return { held, sendAt };
  }
  // ---------- Applications a command sends ----------
  // An application on a list you confirmed goes out exactly as it stood on that list. Its fingerprint is kept with it: a
  // change of the address, the letter or the resume after that brings it back to you.
  agreed(draft, state) { return draft.mode !== 'command' || (!!draft.agreed?.hash && draft.agreed.hash === listHash(draft, state.attachments)); }
  released(draft) { return draft.mode === 'command' ? { mode: 'manual', agreed: null } : {}; }
  // Puts one item of a confirmed list into the outbox. `hash` is its fingerprint on the list. Returns { held, sendAt }.
  agree(id, { hash: expected, command, routine = '' }) {
    return this.exclusive(id, async () => {
      const before = this.find(id).draft;
      if (!before || before.status !== 'review') return { held: ['It no longer waits for you.'], sendAt: 0 };
      if (before.gmail?.id) {
        const outcome = await this.pull(id);
        if (outcome === 'gone') return { held: ['It is no longer in your Gmail Drafts.'], sendAt: 0 };
      } else if (!(await this.place(id))) return { held: [this.find(id).draft?.gmailError || 'Its draft could not be written to Gmail.'], sendAt: 0 };
      const { state, draft } = this.find(id);
      if (!expected || listHash(draft, state.attachments) !== expected) return { held: [CHANGED], sendAt: 0 };
      await this.change(id, current => { Object.assign(current, { mode: 'command', agreed: { hash: expected, command, routine, at: this.stamp() } }); });
      const settled = await this.settle(id, { tell: false });
      return settled || { held: ['It no longer waits for you.'], sendAt: 0 };
    });
  }
  // Takes back what a command or a routine has not sent yet.
  async release(match, why) {
    let count = 0;
    await this.store.update(state => { for (const draft of state.drafts) if (draft.status === 'outbox' && draft.mode === 'command' && match(draft.agreed || {})) { count++; Object.assign(draft, { status: 'review', sendAt: '', held: [why], mode: 'manual', agreed: null }); } });
    return count;
  }
  async announce(id) {
    const { draft } = this.find(id);
    if (draft?.status !== 'outbox') return;
    const wait = Math.max(0, Math.round((+new Date(draft.sendAt) - this.now()) / MINUTE));
    await this.tell(`Sending your application to ${draft.company || draft.to}${wait ? ` in ${minutes(wait)}` : ' now'}`, `${draft.role || 'Application'}, to ${draft.to}. Open InboxPilot to read or cancel it.`, { draftId: id, cancel: wait > 0 });
  }
  // After a scan: one notice for all it prepared, instead of one for each.
  async announceAll(ids) {
    const drafts = this.store.read().drafts.filter(draft => ids.includes(draft.id) && draft.mode === 'automatic' && !draft.unwritten), going = drafts.filter(draft => draft.status === 'outbox'), held = drafts.filter(draft => draft.status === 'review');
    const names = list => { const all = [...new Set(list.map(draft => draft.company || draft.to))]; return all.length > 3 ? `${all.slice(0, 3).join(', ')} and ${all.length - 3} more` : all.join(', '); };
    if (going.length === 1) await this.announce(going[0].id);
    else if (going.length) await this.tell(`Sending ${going.length} applications, the first in ${minutes(Math.max(1, Math.round((Math.min(...going.map(draft => +new Date(draft.sendAt))) - this.now()) / MINUTE)))}`, `To ${names(going)}. Open InboxPilot to read or cancel them.`, { draftId: going[0].id });
    if (held.length === 1) await this.tell('An application waits for you', `${named(held[0].role, held[0].company)}. ${held[0].held?.[0] || ''}`.trim(), { draftId: held[0].id });
    else if (held.length) await this.tell(`${held.length} applications wait for you`, `For ${names(held)}. Open InboxPilot to see why each one is held.`, { draftId: held[0].id });
  }
  // How many messages to this address your Sent mail holds that did not come from InboxPilot, in every connected account.
  async written(draft, state) {
    if (typeof this.mail.sentTo !== 'function' || !address(draft.to)) return 0;
    const own = new Set(state.drafts.map(item => item.sentId).filter(Boolean));
    let count = 0;
    for (const account of state.accounts.filter(item => item.enabled !== false)) count += (await this.mail.sentTo(account.id, draft.to, 90)).filter(id => !own.has(id)).length;
    return count;
  }

  // ---------- Sending ----------
  // Sends the next application whose time has come. Called every few seconds; one at a time.
  async deliver() {
    if (this.stopped) return null;
    if (!this.store.peek(state => state.drafts.some(draft => draft.status === 'outbox' && +new Date(draft.sendAt) <= this.now()))) return null;
    const state = this.store.read(), sending = sendingState(state);
    if (sending.paused || sending.auto) return null;
    const warning = this.security(sending.accepted || []);
    if (warning) { await this.selfPause(warning.code, warning.reason); return null; }
    const since = Math.max(this.now() - HOUR, +new Date(sending.resumedAt || 0) || 0);
    if (state.drafts.filter(draft => draft.approval?.mode === 'rule' && (!draft.agreed || draft.agreed.routine) && ['sent', 'uncertain'].includes(draft.status) && +new Date(draft.approval.at) > since).length >= UNUSUAL) { await this.selfPause('UNUSUAL'); return null; }
    const due = state.drafts.filter(draft => draft.status === 'outbox' && +new Date(draft.sendAt) <= this.now()).sort((a, b) => a.sendAt.localeCompare(b.sendAt))[0];
    return this.exclusive(due.id, () => this.deliverOne(due.id));
  }
  async deliverOne(id) {
    let { state, draft } = this.find(id);
    if (draft?.status !== 'outbox') return null;
    const late = this.now() - +new Date(draft.sendAt);
    if (late > STALE) return this.hold(id, ['It was due more than a day ago, while InboxPilot was closed. Check that the job is still open.']);
    if (late > LATE) {
      await this.change(id, current => { current.sendAt = new Date(this.now() + state.settings.undoMinutes * MINUTE).toISOString(); });
      if (state.settings.undoMinutes) { await this.announce(id); return null; }
    }
    // What stands in Gmail now is what goes out, so it is read back and judged again.
    let written;
    try {
      if (draft.gmail?.id ? (await this.pull(id)) === 'gone' : !(await this.place(id))) return null;
      ({ state, draft } = this.find(id));
      if (draft?.status !== 'outbox') return null;
      written = await this.written(draft, state);
    } catch (error) { if (error.code === 'AUTH_REVOKED') await this.selfPause('AUTH_REVOKED'); return null; }
    if (!this.agreed(draft, state)) return this.hold(id, [CHANGED]);
    const result = decide(draft, state, { now: this.now(), written });
    if (result.held.length) return this.hold(id, result.held, result.gates);
    if (result.until > this.now()) { await this.change(id, current => { current.sendAt = new Date(result.until).toISOString(); current.gates = result.gates; }); return null; }
    try { return await this.transmit(id, { mode: 'rule', written }); }
    catch (error) {
      if (['ATTACHMENT_CHANGED', 'ATTACHMENT_MISSING', 'INVALID_RECIPIENT', 'DRAFT_CHANGED'].includes(error.code)) await this.selfPause('CHECK');
      return null;
    }
  }
  async hold(id, held, gates) {
    await this.change(id, (current, state) => { Object.assign(current, { status: 'review', sendAt: '', held, ...(gates ? { gates } : {}), ...this.released(current) }); note(state, 'draft', `The application for ${named(current.role, current.company)} was not sent and is held for you: ${held[0]}`, this.stamp(), draftInboxes(state, current)); });
    const { draft } = this.find(id);
    if (draft) await this.tell('An application waits for you', `${named(draft.role, draft.company)}. ${held[0]}`, { draftId: id });
    return null;
  }

  // Your approval sends exactly what you looked at: the draft is read back from Gmail first, and a change since then
  // stops the send.
  approve(id, expected) {
    return this.exclusive(id, async () => {
      const { draft } = this.find(id);
      if (!draft) throw new AppError('DRAFT_MISSING', 'Draft not found.');
      if (draft.status !== 'review') throw new AppError('SEND_STATE', 'This draft was sent or has an unresolved send attempt. It cannot be sent again.');
      if (draft.gmail?.id) {
        const outcome = await this.pull(id);
        if (outcome === 'gone') throw new AppError('DRAFT_MISSING', 'This draft is no longer in your Gmail Drafts, so nothing was sent.');
        if (outcome === 'changed') throw new AppError('DRAFT_CHANGED', 'This draft was changed in Gmail. Read the new version, then approve it.');
      }
      return this.transmit(id, { mode: 'review', expected });
    });
  }
  // `answer` is your click in Google's question about this very email.
  async transmit(id, { mode, expected = '', written = 0, answer = null }) {
    let payload, from;
    await this.store.update(state => {
      const draft = state.drafts.find(item => item.id === id), account = state.accounts.find(item => item.id === draft?.accountId);
      if (!draft) throw new AppError('DRAFT_MISSING', 'Draft not found.');
      from = draft.status;
      if (from !== (mode === 'rule' ? 'outbox' : 'review')) throw new AppError('SEND_STATE', 'This draft was sent or has an unresolved send attempt. It cannot be sent again.');
      const sending = sendingState(state);
      if (this.stopped || sending.paused || (mode === 'rule' && sending.auto)) throw new AppError('SENDING_PAUSED', 'All sending is paused, so nothing was sent. Choose Sending is paused at the top of InboxPilot, then Resume sending, and try again.');
      if (!isPersonal(account)) throw new AppError('SEND_ACCOUNT', 'Applications are sent from your personal Gmail, never from a university or work account.');
      if (!canSend(account)) throw new AppError('SEND_SCOPE', 'Connect your personal Gmail again and allow drafts and sending.');
      const stop = blockers(draft, state);
      if (stop.length) throw new AppError(/resume/.test(stop[0]) ? 'RESUME_REQUIRED' : 'DRAFT', stop[0]);
      const actual = approvalHash(draft, state.attachments);
      if (mode === 'rule' && !this.agreed(draft, state)) throw new AppError('DRAFT_CHANGED', CHANGED);
      if (mode === 'review' && actual !== expected) throw new AppError('DRAFT_CHANGED', 'The draft or attachments changed. Review them again.');
      // Building the message checks every resume against the fingerprint it was approved with.
      const raw = mimeMessage(draft, account.email, state.attachments);
      if (mode === 'rule') {
        const result = decide(draft, state, { now: this.now(), written });
        if (!result.passed || result.until > this.now()) throw new AppError('RULE_CHANGED', 'Automatic sending is no longer allowed for this application.');
        draft.gates = result.gates;
      }
      payload = { accountId: account.id, raw, letter: letterParts(draft, state.attachments, this.answers(draft, state)), threadId: draft.threadId, gmailId: draft.gmail?.id || '', hash: actual };
      draft.status = 'sending'; draft.approval = { hash: actual, mode, at: this.stamp() };
    });
    let sent;
    try { sent = payload.gmailId ? await this.mail.sendDraft(payload.accountId, payload.gmailId, answer) : await this.mail.send(payload.accountId, payload.raw, payload.threadId, payload.letter, answer); }
    catch (error) { if (error.code === 'MAIL_CONFIRMATION' && error.confirmation) return this.asked(id, error.confirmation, payload.hash, mode); this.health?.()?.problem('sending', 'send an application', error); return this.failed(id, error, from, mode); }
    await this.finish(id, sent.id, mode);
    return { sent: true };
  }
  // Google wants your OK for this email. Nothing went out; the application waits with Google's question on it.
  async asked(id, { message, title, options, state }, hash, mode) {
    await this.change(id, (draft, data) => {
      Object.assign(draft, { status: 'review', sendAt: '', approval: null, held: [ASKS], google: { message, title, options, state, hash, at: this.stamp(), until: new Date(this.now() + FORM_DAYS * DAY).toISOString() }, ...this.released(draft) });
      note(data, 'draft', `Google asks for your OK before the application for ${named(draft.role, draft.company)} goes out. It waits for you.`, this.stamp(), draftInboxes(data, draft));
    });
    const { draft } = this.find(id);
    if (mode === 'rule') await this.tell('Google asks for your OK', `Your application for ${named(draft.role, draft.company)} goes out once you answer Google’s question. Open InboxPilot to see it.`, { draftId: id });
    return { sent: false, google: { message, title, options } };
  }
  // Your answer, one of those Google offers. A no ends it; a yes sends exactly the email the question was about.
  answerGoogle(id, choice) {
    return this.exclusive(id, async () => {
      const { draft } = this.find(id), form = draft?.google;
      if (!draft || draft.status !== 'review' || !form) throw new AppError('GOOGLE_QUESTION', 'Google’s question about this application is no longer open. Refresh and try again.');
      const option = form.options.find(item => item.value === choice);
      if (!option) throw new AppError('GOOGLE_QUESTION', 'Choose one of the answers Google offers.');
      const close = held => this.change(id, current => { current.google = null; current.held = held; });
      if (this.now() > +new Date(form.until)) { await close([]); throw new AppError('GOOGLE_QUESTION', 'Google’s question is more than a week old and no longer counts. Approve the application again to get a new one.'); }
      if (!/^ALLOW/.test(choice)) {
        await close(['You told Google not to allow it, so it was not sent.']);
        if (draft.gmail?.id) await this.mail.sendDraft(draft.accountId, draft.gmail.id, { state: form.state, choice }).catch(error => { if (error.code !== 'MAIL_DENIED') this.health?.()?.problem('sending', 'answer Google', error); });
        return { sent: false, denied: true };
      }
      if (draft.gmail?.id) {
        const outcome = await this.pull(id);
        if (outcome === 'gone') throw new AppError('DRAFT_MISSING', 'This draft is no longer in your Gmail Drafts, so nothing was sent.');
        if (outcome === 'changed') throw new AppError('DRAFT_CHANGED', 'This draft was changed in Gmail. Read the new version, then approve it.');
      }
      const result = await this.transmit(id, { mode: 'review', expected: form.hash, answer: { state: form.state, choice } });
      if (result.sent && /ALWAYS/.test(choice)) await this.store.update(state => {
        const account = state.accounts.find(item => item.id === draft.accountId), until = new Date(this.now() + ALLOWED_DAYS * DAY).toISOString();
        if (account) account.googleAllows = { choice, label: option.label, until };
        note(state, 'security', `You chose “${option.label}” in Google’s question about sending. Google forgets that after ${ALLOWED_DAYS} days. InboxPilot still sends only what you approve or what your own rules allow.`, this.stamp());
      });
      return result;
    });
  }
  async finish(id, sentId, mode) {
    await this.change(id, (draft, state) => {
      Object.assign(draft, { status: 'sent', sentId, sentAt: this.stamp(), sendAt: '', held: [], error: '', google: null });
      delete draft.earlier;
      note(state, 'sent', mode === 'rule' ? `InboxPilot sent your application for ${named(draft.role, draft.company)} to ${draft.to} from your personal Gmail.` : `The application you approved was sent to ${draft.to} from your personal Gmail.`, this.stamp(), draftInboxes(state, draft));
    });
    // Gmail gives most messages an id of its own when it sends them; it is kept so that an answer can be recognised.
    const { draft } = this.find(id);
    if (typeof this.mail.messageIdOf === 'function') { const own = await this.mail.messageIdOf(draft.accountId, sentId).catch(() => ''); if (own) await this.change(id, current => { current.sentMessageId = own; }); }
  }
  // Nothing is ever sent twice: a send goes back to waiting only when Gmail clearly refused it.
  async failed(id, error, from, mode) {
    const refused = error.refused || (error.httpStatus >= 400 && error.httpStatus < 500) || ['AUTH_REVOKED', 'ACCOUNT_MISSING', 'EGRESS_BLOCKED'].includes(error.code);
    if (refused) {
      const later = error.code === 'RATE_LIMIT' && mode === 'rule';
      await this.change(id, draft => { Object.assign(draft, { status: from, approval: null, ...(later ? { sendAt: new Date(this.now() + 10 * MINUTE).toISOString() } : {}) }); });
      if (error.code === 'AUTH_REVOKED') await this.selfPause('AUTH_REVOKED');
      else if (mode === 'rule' && !later) await this.hold(id, [`Gmail did not accept it: ${error instanceof AppError ? error.message : 'try again later.'}`]);
      throw error instanceof AppError ? error : new AppError('SEND_REFUSED', 'Gmail did not accept this message, so nothing was sent. Try again later.', 502);
    }
    // No clear answer. A draft that left Gmail Drafts and is in Sent mail did go out.
    const { draft } = this.find(id);
    if (draft?.gmail?.id) {
      const gone = await this.mail.draft(draft.accountId, draft.gmail.id).then(found => !found, () => false);
      const found = gone ? await this.mail.findSent(draft.accountId, id, { to: draft.to, subject: draft.subject, since: +new Date(draft.approval?.at) - MINUTE }).catch(() => null) : null;
      if (found) { await this.finish(id, found.id, mode); return { sent: true }; }
    }
    await this.change(id, current => { current.status = 'uncertain'; current.error = 'Gmail did not confirm this send. Check Sent mail before doing anything else.'; });
    if (mode === 'rule') await this.selfPause('UNCERTAIN');
    throw new AppError('SEND_UNCERTAIN', 'Gmail did not confirm the send. InboxPilot does not try again by itself, so nothing is sent twice.', 502);
  }
  reconcile(id) {
    return this.exclusive(id, async () => {
      const { draft } = this.find(id);
      if (!draft || draft.status !== 'uncertain') throw new AppError('SEND_STATE', 'Only uncertain sends can be checked.');
      const found = await this.mail.findSent(draft.accountId, id, { to: draft.to, subject: draft.subject, since: (+new Date(draft.approval?.at) || +new Date(draft.createdAt)) - MINUTE });
      if (found) { await this.finish(id, found.id, draft.approval?.mode || 'review'); return { found: true, message: 'It was sent: it is in your Sent mail.' }; }
      // Gmail removes a draft when it sends it, so one that is still there was not sent.
      if (draft.gmail?.id && await this.mail.draft(draft.accountId, draft.gmail.id)) {
        await this.change(id, current => { Object.assign(current, { status: 'review', approval: null, error: '', sendAt: '', held: ['An earlier try to send it did not go through. Nothing was sent.'] }); });
        return { found: false, message: 'It was not sent. It is still in your Gmail Drafts and waits for you under Applications to review.' };
      }
      return { found: false, message: 'Not found in Sent mail yet. Check Gmail yourself; InboxPilot does not send it again.' };
    });
  }

  // ---------- Yours to stop ----------
  // Cancel and Discard: it stops at once, then its draft is deleted from Gmail.
  discard(id) {
    return this.exclusive(id, async () => {
      const { draft } = this.find(id);
      if (!draft) throw new AppError('DRAFT_MISSING', 'Draft not found.');
      if (!OPEN.has(draft.status)) throw new AppError('DRAFT_STATE', 'Only unsent drafts can be discarded.');
      await this.change(id, current => { Object.assign(current, { status: 'review', sendAt: '', mode: 'manual', held: [], agreed: null, yours: true }); });
      let left = false;
      if (draft.gmail?.id) {
        try { await this.mail.deleteDraft(draft.accountId, draft.gmail.id); }
        catch (error) { if (error.code === 'MAIL_UNSUPPORTED') left = true; else throw new AppError('DRAFT_DELETE', `This application will not be sent, but its draft could not be deleted from Gmail. ${error instanceof AppError ? error.message : 'Try Discard again in a few minutes.'}`, 502); }
      }
      await this.store.update(state => { const current = state.drafts.find(item => item.id === id); if (current) this.remove(state, current); note(state, 'draft', `The application for ${named(draft.role, draft.company)} was ${draft.status === 'outbox' ? 'cancelled before it was sent' : 'discarded'}.${left ? ' Its draft is still in your Gmail Drafts.' : ''}`, this.stamp(), draftInboxes(state, draft)); });
      return { discarded: true, left };
    });
  }
  // Out of the outbox and into your review, to read or change first.
  keep(id) {
    return this.exclusive(id, async () => {
      const { draft } = this.find(id);
      if (draft?.status !== 'outbox') throw new AppError('DRAFT_STATE', 'This application is no longer waiting to go out.');
      await this.change(id, current => { Object.assign(current, { status: 'review', sendAt: '', mode: 'manual', held: [], agreed: null, yours: true }); });
      return { kept: true };
    });
  }
  // Everything that waits comes back to you, when Automatic is switched off.
  static recall(state, why) {
    for (const draft of state.drafts) if (draft.status === 'outbox') Object.assign(draft, { status: 'review', sendAt: '', held: [why], ...(draft.mode === 'command' ? { mode: 'manual', agreed: null } : {}) });
  }

  async pause() {
    await this.store.update(state => { if (sendingState(state).paused) return; state.sending = { ...sendingState(state), paused: true, pausedAt: this.stamp() }; note(state, 'sending', 'You paused all sending.', this.stamp()); });
    return { paused: true };
  }
  async resume() {
    await this.store.update(state => {
      const sending = sendingState(state);
      state.sending = { ...sending, paused: false, pausedAt: '', auto: null, resumedAt: this.stamp(), accepted: [...(sending.accepted || []), ...(sending.auto?.code ? [sending.auto.code] : [])].slice(-50) };
      note(state, 'sending', 'You resumed sending.', this.stamp());
      // What waited gets a new undo window, one after another.
      let at = this.now() + state.settings.undoMinutes * MINUTE;
      for (const draft of state.drafts.filter(item => item.status === 'outbox').sort((a, b) => a.sendAt.localeCompare(b.sendAt))) { const time = Math.max(at, +new Date(draft.sendAt)); draft.sendAt = new Date(time).toISOString(); at = time + SEND_GAP; }
    });
    return { paused: false };
  }
  // A delivery notice: marks the application it is about. After several of them, automatic sending stops until you look.
  async returned(bounce, receivedAt) {
    if (bounce.delayed) return null;
    const at = +new Date(receivedAt) || this.now();
    const find = state => state.drafts.filter(draft => draft.status === 'sent' && !draft.bounced && String(draft.to).toLowerCase() === bounce.to && +new Date(draft.sentAt) <= at + MINUTE).sort((a, b) => b.sentAt.localeCompare(a.sentAt))[0];
    const draft = find(this.store.read());
    if (!draft) return null;
    await this.change(draft.id, (current, state) => { current.bounced = { at: new Date(at).toISOString(), why: bounce.why, next: bounce.next }; note(state, 'sent', `The application for ${named(current.role, current.company)} was not delivered: ${bounce.why}.`, this.stamp(), draftInboxes(state, current)); });
    const state = this.store.read(), since = Math.max(this.now() - 7 * 24 * HOUR, +new Date(sendingState(state).resumedAt || 0) || 0);
    if (state.drafts.filter(item => item.approval?.mode === 'rule' && item.bounced && +new Date(item.bounced.at) > since).length >= BOUNCES) await this.selfPause('BOUNCED');
    return draft;
  }
  async selfPause(code, words = '') {
    const reason = words || PAUSE_REASONS[code];
    let fresh = false;
    await this.store.update(state => {
      const sending = sendingState(state);
      if (sending.auto) return;
      fresh = true;
      state.sending = { ...sending, auto: { paused: true, code: code || 'SECURITY', reason, at: this.stamp() } };
      note(state, 'sending', `Automatic sending paused itself. ${reason}`, this.stamp());
    });
    if (fresh) await this.tell('Automatic sending is paused', reason, { urgent: true, place: 'applications' });
  }
}
