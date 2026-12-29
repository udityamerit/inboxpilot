import { randomUUID } from 'node:crypto';

// Adds an entry to Activity, inside a store.update(). Activity shows the newest 500; the database store also writes every
// new entry into the audit log (security/audit-log.mjs), where entries cannot be changed or removed unseen.
// `accounts` names whose mail the entry is about, so that it shows only while one of them is chosen (agent/scope.mjs).
export function note(state, type, message, at = new Date().toISOString(), accounts = null) {
  state.audit.push({ id: randomUUID(), type, message: String(message), at, ...(accounts ? { accounts: [...new Set(accounts)] } : {}) });
  state.audit = state.audit.slice(-500);
}

// "a", "a and b", "a, b and c".
export const listText = items => items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;

const onOff = value => value ? 'on' : 'off';

// What a settings change does, in words, for Activity. Only changes that decide what InboxPilot may do by itself are named.
export function settingsChanges(before, after) {
  const changes = [];
  if ((before.account || 'all') !== (after.account || 'all')) changes.push(after.account === 'all' ? 'mail from every connected account chosen' : 'mail from one account chosen');
  if (before.enabled !== after.enabled) changes.push(`scheduled scanning turned ${onOff(after.enabled)}`);
  const differs = key => JSON.stringify(before[key] ?? null) !== JSON.stringify(after[key] ?? null), word = value => value === 'automatic' ? 'Automatic' : value === 'manual' ? 'Manual' : 'the same as the main switch';
  if (before.applications !== after.applications) changes.push(`applications set to ${word(after.applications)}`);
  if ((before.sources?.recruiter || 'same') !== (after.sources?.recruiter || 'same')) changes.push(`applications to recruiters who write to you set to ${word(after.sources.recruiter)}`);
  if ((before.sources?.placement || 'same') !== (after.sources?.placement || 'same')) changes.push(`applications from placement-office mail set to ${word(after.sources.placement)}`);
  if (differs('onlyTo')) changes.push(after.onlyTo?.length ? `automatic applications limited to ${after.onlyTo.length} ${after.onlyTo.length === 1 ? 'address or company' : 'addresses or companies'}` : 'automatic applications no longer limited to chosen addresses');
  if (differs('blocked')) changes.push(`addresses never to write to changed (${(after.blocked || []).length} now)`);
  if (before.undoMinutes !== after.undoMinutes) changes.push(`time to cancel an application set to ${after.undoMinutes} minutes`);
  if (before.dailyCap !== after.dailyCap) changes.push(`daily limit set to ${after.dailyCap} ${after.dailyCap === 1 ? 'application' : 'applications'}`);
  if (differs('quietHours')) changes.push(after.quietHours?.on ? `quiet hours set to ${after.quietHours.from} to ${after.quietHours.to}` : 'quiet hours turned off');
  if (!!before.automaticCloud !== !!after.automaticCloud) changes.push(`automatic sending with an online model ${after.automaticCloud ? 'allowed' : 'no longer allowed'}`);
  if (before.calendar !== after.calendar) changes.push(`calendar events turned ${onOff(after.calendar)}`);
  if (differs('keepDays')) changes.push(`what was read from mail is kept for ${after.keepDays} days`);
  if (before.model !== after.model) changes.push(after.model ? `scanning model changed to ${after.model}` : 'scanning model cleared');
  if (before.resumeId !== after.resumeId || (before.resumePick || 'always') !== (after.resumePick || 'always')) changes.push(after.resumePick === 'closest' ? 'each application gets the resume closest to the job' : 'default resume changed');
  if (before.template !== after.template || before.signature !== after.signature) changes.push('letter template changed');
  return changes;
}
