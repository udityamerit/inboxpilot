// The resume your applications carry, and keeping the ones that wait in step with it.
//
// The resume your profile was filled from goes with every application: it is what InboxPilot knows you by. You can choose
// another approved resume instead, or let each application get the one closest to its job (settings.resumePick 'closest').
import { MIME } from '../documents.mjs';
import { note } from '../activity.mjs';
import { hash } from '../mail.mjs';
import { anyAutomatic } from './policy.mjs';
import { renewSignature, shortLinks } from '../signature.mjs';

export const usable = file => !!file?.approved && file.mimeType !== MIME.tex;
export const mainResume = state => state.settings.resumePick === 'closest' ? null : state.attachments.find(file => file.id === state.settings.resumeId && usable(file)) || null;

export function useResume(state, id) {
  const file = state.attachments.find(item => item.id === id);
  file.approved = true;
  state.settings.resumeId = file.id; state.settings.resumePick = 'always';
  return file;
}

// Once, for data from before 0.11.1: several approved resumes go on being matched to each job, and a single one goes with
// every application. The resume your confirmed profile was filled from is used when no other is approved. In Automatic mode
// it still waits for your own yes, since applications then go out without one.
export function upgradeResumes(state, at) {
  if (state.settings.resumePick) return false;
  const approved = state.attachments.filter(usable), source = (state.profileSources || []).filter(item => item.kind === 'resume').sort((a, b) => String(b.importedAt).localeCompare(String(a.importedAt)))[0];
  const filled = source && state.attachments.find(file => file.sha256 === source.sha256 && file.mimeType !== MIME.tex);
  if (approved.length > 1) state.settings.resumePick = 'closest';
  else if (approved.length) useResume(state, approved[0].id);
  else if (filled && state.profile.confirmed && !state.profile.reviewPending && !anyAutomatic(state.settings)) { useResume(state, filled.id); note(state, 'resume', `${filled.name} filled your profile, so it now goes with your applications. Choose another one under Profile & resumes at any time.`, at); }
  else state.settings.resumePick = 'always';
  return true;
}

// The links in a stored signature are the direct ones, written short. The one learned from your letters is treated the same,
// so that a signature you never changed is still known as such (retention.mjs).
export function upgradeSignature(state) {
  for (const part of [state.settings, state.style]) if (part?.signature) part.signature = shortLinks(part.signature);
}

// What stands at the end of your letters. It changes when you change your signature or your name.
export const signatureKey = state => hash({ signature: state.settings.signature || '', name: state.profile.name || '' });
const ends = state => ({ signature: state.settings.signature || '', name: state.profile.name || '' });

// What an application that has not gone out needs: { resume, body }, or null when it is as it should be. One you confirmed
// on a list, or that Google asks about, stays exactly as you saw it. So does one with a file you attached in Gmail.
export function renewalOf(draft, state, key = signatureKey(state)) {
  if (!(draft.status === 'review' || (draft.status === 'outbox' && draft.mode === 'automatic')) || draft.google || draft.strangeFiles?.length) return null;
  const files = (draft.attachmentIds || []).map(id => state.attachments.find(file => file.id === id)), main = mainResume(state);
  // A resume you chose for this one application stays with it.
  const chosen = draft.resumeBy === 'you' || (draft.resumeBy === undefined && !!draft.yours);
  const resume = !files.length || files.some(file => !file) ? state.attachments.some(usable) : !!main && !chosen && files[0].id !== main.id;
  const signs = draft.signedWith !== key;
  return resume || signs ? { resume, signs } : null;
}
export const renewedBody = (draft, state) => renewSignature(draft.body, { ...ends(state), yours: !!draft.yours });
