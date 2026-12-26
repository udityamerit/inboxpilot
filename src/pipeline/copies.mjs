// The same email twice: a digest that reaches both your university and your personal inbox, or a notice the placement
// office forwards unchanged. Its content key is the same, so it is read once and the second copy joins the first.
import { hash } from '../mail.mjs';

const FORWARD = /^-{2,}\s*(?:forwarded message|original message)\s*-{2,}[^\n]*\n(?:[ \t]*(?:from|date|sent|subject|to|cc)\s*:[^\n]*\n)*/im;

export function contentKey(message) {
  const subject = String(message.subject || '').replace(/^(?:\s*(?:re|fwd?|fw)\s*:\s*)+/i, '').trim().toLowerCase();
  let text = String(message.text || '').replace(/\r/g, '');
  // A forward counts as the same email only when the person forwarding it added nothing above the forwarded part.
  const forward = text.match(FORWARD);
  if (forward && !text.slice(0, forward.index).trim()) text = text.slice(forward.index + forward[0].length);
  text = text.split('\n').map(line => line.replace(/^(?:>\s?)+/, '')).join('\n').replace(/\s+/g, ' ').trim().toLowerCase();
  const files = (message.attachments || []).map(file => `${file.name}:${file.size}`).sort().join('|');
  return hash(`${subject}\n${text}\n${files}`).slice(0, 40);
}
