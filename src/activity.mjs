import { randomUUID } from 'node:crypto';

// Adds an entry to Activity, inside a store.update(). Activity shows the newest 500; the database store also writes every
// new entry into the audit log (security/audit-log.mjs), where entries cannot be changed or removed unseen.
export function note(state, type, message, at = new Date().toISOString()) {
  state.audit.push({ id: randomUUID(), type, message: String(message), at });
  state.audit = state.audit.slice(-500);
}

// "a", "a and b", "a, b and c".
export const listText = items => items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;

const onOff = value => value ? 'on' : 'off';

// What a settings change does, in words, for Activity. Only changes that decide what InboxPilot may do by itself are named.
export function settingsChanges(before, after) {
  const changes = [];
  if (before.enabled !== after.enabled) changes.push(`scheduled scanning turned ${onOff(after.enabled)}`);
  if (before.autoSend !== after.autoSend) changes.push(`automatic sending turned ${onOff(after.autoSend)}`);
  if (before.autoSendTailored !== after.autoSendTailored) changes.push(`automatic sending of tailored letters turned ${onOff(after.autoSendTailored)}`);
  if (JSON.stringify(before.allowedRecruiters || []) !== JSON.stringify(after.allowedRecruiters || [])) changes.push(`approved recruiter addresses changed (${(after.allowedRecruiters || []).length} now)`);
  if (before.calendar !== after.calendar) changes.push(`calendar events turned ${onOff(after.calendar)}`);
  if (before.model !== after.model) changes.push(after.model ? `scanning model changed to ${after.model}` : 'scanning model cleared');
  if (before.resumeId !== after.resumeId) changes.push('default resume changed');
  if (before.template !== after.template || before.signature !== after.signature) changes.push('letter template changed');
  return changes;
}
