import { JobRunner } from './db/jobs.mjs';
import { note } from './activity.mjs';

// Retries for cancelling Google's access, a day and more apart at the end: about three days in all.
export const REVOKE_ATTEMPTS = 20;

// Queues cancelling Google's access for an account that was disconnected while Google could not be reached. Returns
// false when the store keeps no job queue (or the job could not be saved), so the caller can say what to do by hand.
export function queueRevoke(store, account) {
  if (!store.jobs || !account.tokens?.refresh_token) return false;
  try {
    store.jobs.add({ kind: 'google.revoke', dedupe: `revoke:${account.id}`, maxAttempts: REVOKE_ATTEMPTS, payload: { accountId: account.id, email: account.email, refreshToken: account.tokens.refresh_token } });
    return true;
  } catch { return false; }
}

// The jobs InboxPilot runs in the background while your data is open. Each records its outcome in Activity.
export function backgroundJobs({ store, google, interval = 30_000 }) {
  const outcome = new Map();
  const handlers = {
    // Google ends the whole grant when one token is revoked, so an account connected again since must not be touched.
    'google.revoke': async ({ accountId, refreshToken }, job) => {
      if (store.read().accounts.some(account => account.id === accountId)) { outcome.set(job.id, 'reconnected'); return; }
      if (!(await google.revoke(refreshToken))) throw new Error('Google could not be reached.');
      outcome.set(job.id, 'revoked');
    },
  };
  const ended = async (job, ok) => {
    if (job.kind !== 'google.revoke') return;
    const email = job.payload.email, result = outcome.get(job.id);
    outcome.delete(job.id);
    const message = !ok ? `InboxPilot could not cancel its Google access for ${email} after ${job.attempt} tries. Remove it yourself at myaccount.google.com/permissions.`
      : result === 'reconnected' ? `InboxPilot did not cancel its Google access for ${email}, because you connected that account again.`
      : `Google cancelled InboxPilot's access for ${email}.`;
    await store.update(state => note(state, ok ? 'account' : 'account-error', message));
  };
  return new JobRunner(store.jobs, handlers, { interval, ended });
}
