import { JobRunner } from './db/jobs.mjs';
import { note } from './activity.mjs';
import { hash } from './mail.mjs';
import { clientOf, sameProject } from './oauth-clients.mjs';

// Retries for cancelling Google's access, a day and more apart at the end: about three days in all.
export const REVOKE_ATTEMPTS = 20;

// Queues cancelling the access an account gave one OAuth client, when Google could not be reached: after the account
// was disconnected, or after it moved to another client (`replaced`). Returns false when the store keeps no job queue
// (or the job could not be saved), so the caller can say what to do by hand.
export function queueRevoke(store, account, { replaced = false } = {}) {
  const refreshToken = account.tokens?.refresh_token;
  if (!store.jobs || !refreshToken) return false;
  try {
    const clientId = clientOf(store.read(), account).clientId || '';
    store.jobs.add({ kind: 'google.revoke', dedupe: `revoke:${hash(refreshToken).slice(0, 24)}`, maxAttempts: REVOKE_ATTEMPTS, payload: { accountId: account.id, email: account.email, refreshToken, clientId, replaced } });
    return true;
  } catch { return false; }
}

// Cancels every access to Google at once: the accounts that are connected, and those still waiting to be cancelled.
// Returns the addresses for which Google could not be reached.
export async function revokeAll(store, google) {
  const tokens = new Map([...(store.jobs?.payloads('google.revoke') || []).map(item => [item.refreshToken, item.email]), ...store.read().accounts.map(account => [account.tokens?.refresh_token, account.email])].filter(([token]) => token)), missed = new Set();
  await Promise.all([...tokens].map(async ([token, email]) => { if (!(await google.revoke(token))) missed.add(email); }));
  return [...missed];
}

// The jobs InboxPilot runs in the background while your data is open. Each records its outcome in Activity.
export function backgroundJobs({ store, google, interval = 30_000 }) {
  const outcome = new Map();
  const handlers = {
    // Google ends the access of every client in a Google Cloud project when one of its tokens is revoked, so an account that
    // signs in through the same project again must not be touched. (Jobs queued before clients were kept per account have no
    // clientId.)
    'google.revoke': async ({ accountId, refreshToken, clientId }, job) => {
      const state = store.read();
      // An account that Emergency stop signed out is still listed but holds no access of its own.
      if (state.accounts.some(account => account.id === accountId && account.tokens?.refresh_token && (!clientId || sameProject(clientOf(state, account), { clientId })))) { outcome.set(job.id, 'reconnected'); return; }
      if (!(await google.revoke(refreshToken))) throw new Error('Google could not be reached.');
      outcome.set(job.id, 'revoked');
    },
  };
  const ended = async (job, ok) => {
    if (job.kind !== 'google.revoke') return;
    const { email, replaced } = job.payload, result = outcome.get(job.id);
    outcome.delete(job.id);
    const access = replaced ? `the access ${email} had given the Google app it used before` : `its Google access for ${email}`;
    const message = !ok ? `InboxPilot could not cancel ${access} after ${job.attempt} tries. Remove it yourself at myaccount.google.com/permissions.`
      : result === 'reconnected' ? `InboxPilot did not cancel ${access}, because ${replaced ? 'the account signs in with that app again' : 'you connected that account again'}.`
      : replaced ? `Google cancelled the access ${email} had given the Google app it used before.`
      : `Google cancelled InboxPilot's access for ${email}.`;
    await store.update(state => note(state, ok ? 'account' : 'account-error', message));
  };
  return new JobRunner(store.jobs, handlers, { interval, ended });
}
