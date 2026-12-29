import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { note } from './activity.mjs';
import { backupFolder, pruneCopies, updateCopies } from './db/backup.mjs';
import { openStore } from './db/open.mjs';
import { RULES_FROM } from './mail/switch.mjs';

// How long InboxPilot keeps what it made from your mail: 30 days at most, or fewer if you choose (Settings, "Keep what
// was read from mail for"). Google's rules for AI tools set that limit, and nothing at all may stay once an account is
// disconnected. Your mail itself stays in Gmail: only InboxPilot's own copies and notes go.
//
// The limit begins with those rules, on 1 February 2027. Before that day nothing goes because of its age, so an update never
// removes anything, unless you chose fewer days yourself.
//
// What you gave InboxPilot yourself is not made from mail and stays until you delete it: your profile, resumes and
// knowledge base, your settings and routines, your keys, and your sign-ins to Google.
export const KEEP_MAX = 30, KEEP_MIN = 7;
const DAY = 86400000;
// Entries in Activity that are about InboxPilot itself, not about what was in your mail.
const ABOUT_THE_APP = new Set(['settings', 'security', 'sending', 'profile', 'resume', 'update', 'cloud', 'voice', 'account', 'account-error', 'data']);

export const keepDays = settings => Math.min(KEEP_MAX, Math.max(KEEP_MIN, Number(settings?.keepDays) || KEEP_MAX));
// The limit in force on a day, in days: Infinity while there is none.
export const limitDays = (settings, now) => now >= RULES_FROM || keepDays(settings) < KEEP_MAX ? keepDays(settings) : Infinity;
export const keptSince = (settings, now) => now - limitDays(settings, now) * DAY;
// The clock starts when InboxPilot wrote something down. Without a time it cannot be shown to be young enough, so it goes.
const younger = (since, ...times) => { if (since === -Infinity) return true; const at = +new Date(times.find(Boolean) ?? NaN); return at > since; };
const timeOf = entry => typeof entry === 'string' ? entry : entry?.at;

// Your writing style: the example letters, and a signature learned from them that you never changed. The letters you
// told InboxPilot to leave out stay left out.
export function forgetStyle(state) {
  const { signature = '', excluded = [] } = state.style || {};
  if (signature && state.settings.signature === signature) state.settings.signature = '';
  state.style = { examples: [], signature: '', learnedAt: '', excluded };
}

// Removes what is older than the limit. Returns how many emails and applications went. An application that is on its way
// out is left until that is settled.
export function expire(state, now) {
  const since = keptSince(state.settings, now), count = list => (list || []).length, before = { emails: count(state.alerts) + count(state.filtered), applications: count(state.drafts) };
  const kept = (name, keep) => { if (Array.isArray(state[name])) state[name] = state[name].filter(keep); };
  kept('alerts', alert => younger(since, alert.createdAt, alert.receivedAt));
  kept('filtered', entry => younger(since, entry.at));
  kept('drafts', draft => ['sending', 'outbox'].includes(draft.status) || younger(since, draft.sentAt, draft.createdAt));
  const alerts = new Set((state.alerts || []).map(alert => alert.id));
  kept('requests', request => request.status === 'writing' || younger(since, request.at) && alerts.has(request.alertId));
  kept('suggestions', item => !item.alertId || alerts.has(item.alertId));
  kept('commands', command => younger(since, command.updatedAt, command.at));
  for (const conversation of state.conversations || []) conversation.messages = (conversation.messages || []).filter(message => younger(since, message.at, conversation.updatedAt));
  kept('conversations', conversation => younger(since, conversation.updatedAt) && conversation.messages.length > 0);
  kept('audit', entry => ABOUT_THE_APP.has(entry.type) || younger(since, entry.at));
  for (const [key, entry] of Object.entries(state.processed || {})) if (!younger(since, timeOf(entry))) delete state.processed[key];
  for (const [key, at] of Object.entries(state.declined || {})) if (!younger(since, timeOf(at))) delete state.declined[key];
  for (const account of state.accounts || []) if (account.readAnyway?.length) account.readAnyway = account.readAnyway.filter(id => state.processed[`${account.id}:${id}`] || account.retry?.includes(id));
  if (state.style?.examples?.length && !younger(since, state.style.learnedAt)) forgetStyle(state);
  return { emails: before.emails - count(state.alerts) - count(state.filtered), applications: before.applications - count(state.drafts) };
}

// Removes everything that came from one account, when it is disconnected. An email that also reached another connected
// account stays with that one.
export function forgetAccount(state, account) {
  const { id } = account, address = String(account.email).toLowerCase(), names = text => String(text || '').toLowerCase().includes(address);
  state.alerts = state.alerts.filter(alert => {
    if (alert.accountId !== id) { if (alert.copies) alert.copies = alert.copies.filter(copy => copy.accountId !== id); return true; }
    const next = (alert.copies || []).find(copy => copy.accountId !== id && state.accounts.some(item => item.id === copy.accountId));
    if (!next) return false;
    Object.assign(alert, { accountId: next.accountId, messageId: next.messageId || alert.messageId, copies: alert.copies.filter(copy => copy !== next && copy.accountId !== id) });
    return true;
  });
  const alerts = new Set(state.alerts.map(alert => alert.id));
  state.accounts = state.accounts.filter(item => item.id !== id);
  if (state.settings.account === id) state.settings.account = 'all';
  state.drafts = state.drafts.filter(draft => draft.accountId !== id && (draft.inboxId || draft.accountId) !== id);
  state.filtered = (state.filtered || []).filter(entry => entry.accountId !== id);
  state.requests = (state.requests || []).filter(item => alerts.has(item.alertId));
  state.suggestions = (state.suggestions || []).filter(item => !item.alertId || alerts.has(item.alertId));
  // A conversation held with All accounts was answered from this account's mail too.
  state.conversations = (state.conversations || []).filter(item => ![id, 'all', undefined].includes(item.account));
  state.commands = (state.commands || []).filter(item => ![id, 'all', undefined].includes(item.account));
  state.routines = (state.routines || []).filter(item => item.account !== id);
  for (const map of ['processed', 'slots']) for (const key of Object.keys(state[map] || {})) if (key.startsWith(`${id}:`) || key.startsWith(`${id}|`)) delete state[map][key];
  // Jobs you turned down are kept by a code that does not say which account they came from.
  state.declined = {};
  if (state.style?.accountEmail === account.email || !state.style?.accountEmail) { forgetStyle(state); state.style.excluded = []; }
  if (state.sending) state.sending.notices = [];
  state.audit = state.audit.filter(entry => stays(entry, { id, names }));
}
// Whether an entry of Activity may stay once an account is gone: it is about the app, or known to be about another account.
const stays = (entry, { id, names }) => !names(entry.message) && (ABOUT_THE_APP.has(entry.type) || !!entry.accounts?.length && !entry.accounts.includes(id));

// The same limits for the audit log, which keeps more than Activity shows. It is written again without the old entries,
// so that what stays still proves that nothing was changed (security/audit-log.mjs).
export const pruneLog = (store, now) => store.auditLog?.prune(entry => ABOUT_THE_APP.has(entry.type) || younger(keptSince(store.read().settings, now), entry.at)) || 0;
export const forgetInLog = (store, account) => { const address = String(account.email).toLowerCase(); return store.auditLog?.prune(entry => stays(entry, { id: account.id, names: text => String(text || '').toLowerCase().includes(address) })) || 0; };

const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
// The regular clean-up. Says in Activity what went, in numbers only.
export async function tidy(store, now = Date.now()) {
  const old = store.peek(state => { const copy = structuredClone(state), gone = expire(copy, now); return gone.emails || gone.applications || JSON.stringify(copy) !== JSON.stringify(state) ? gone : null; });
  if (old) await store.update(state => {
    const { emails, applications } = expire(state, now), what = [emails && plural(emails, 'email', 'emails'), applications && plural(applications, 'application', 'applications')].filter(Boolean).join(' and ');
    if (what) note(state, 'data', `InboxPilot removed its copy of ${what} older than ${keepDays(state.settings)} days. ${applications ? 'Your mail and what you sent are' : 'Your mail is'} still in Gmail.`, new Date(now).toISOString());
  });
  const entries = pruneLog(store, now);
  if (old || entries) store.compact?.();
  return { ...(old || { emails: 0, applications: 0 }), entries };
}

// The copies made before an update (db/backup.mjs) hold the same data, so they follow the same rules. They are cleaned once
// a day, with a day to spare; after an account is disconnected, `account` goes from them too. Each stays a copy you can go
// back to. One that cannot be cleaned goes as a whole when nothing of an account may stay.
export async function tidyCopies({ directory, vault, settings, account = null, now = Date.now(), protector }) {
  await pruneCopies(directory, { now });
  if (!account && limitDays(settings, now) === Infinity) return;
  for (const name of await updateCopies(directory)) {
    const folder = join(backupFolder(directory), name);
    let copy = null;
    try {
      copy = await openStore({ directory: folder, vault, ...(protector ? { protector } : {}) });
      const theirs = account && copy.read().accounts.find(item => item.id === account.id || item.email === account.email);
      await copy.update(state => { state.settings.keepDays = keepDays(settings); if (theirs) forgetAccount(state, theirs); });
      if (theirs) forgetInLog(copy, theirs);
      await tidy(copy, now + DAY);
      copy.compact(); copy.close();
    } catch {
      try { copy?.close(); } catch { /* It was closed already. */ }
      if (account) await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
    }
  }
}
