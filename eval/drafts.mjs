// Gmail Drafts and Sent mail, in memory: what the outbox works with in the evaluation and in tests. It behaves as Gmail
// does where that matters: a draft keeps its id while its message id changes with every edit, sending removes the draft and
// gives the message an id of its own, and a deleted draft is gone. It is never part of a release.
import { parseDraft } from '../src/mail.mjs';

const split = (text, mark) => { const at = text.indexOf(mark); return at < 0 ? [text, ''] : [text.slice(0, at), text.slice(at + mark.length)]; };
const headersOf = text => text.replace(/\r\n[ \t]+/g, ' ').split('\r\n').filter(Boolean).map(line => { const [name, value] = split(line, ':'); return { name, value: value.trim().replace(/=\?UTF-8\?B\?([^?]*)\?=/gi, (_, data) => Buffer.from(data, 'base64').toString()) }; });
// The letter of a message: its plain text, or its formatted version.
const textOf = (message, type = 'text/plain') => { const all = part => [part, ...(part.parts || []).flatMap(all)]; const found = all(message.payload).filter(part => !part.filename && part.body?.data); return Buffer.from((found.find(part => part.mimeType === type) || (type === 'text/plain' ? found[0] : null))?.body.data || '', 'base64url').toString(); };
const header = (message, name) => message.payload.headers.find(item => item.name.toLowerCase() === name)?.value || '';

export class SyntheticDrafts {
  constructor({ now = Date.now, files = new Map() } = {}) {
    Object.assign(this, { now, files, count: 0, drafts: new Map(), sent: [], calls: { create: 0, update: 0, delete: 0, sendDraft: 0, send: 0, get: 0, list: 0 }, fail: {} });
  }
  // The message as Gmail stores it, from the raw text InboxPilot hands over.
  message(raw, threadId = '') {
    const id = `gm-${++this.count}`, [head, body] = split(Buffer.from(raw, 'base64url').toString('latin1'), '\r\n\r\n');
    const headers = headersOf(head), kind = list => list.find(item => /^content-type$/i.test(item.name))?.value || '', boundaryOf = list => kind(list).match(/boundary="([^"]+)"/)?.[1];
    const partsOf = (text, boundary) => text.split(`--${boundary}`).slice(1, -1).map((part, index) => {
      const [own, data] = split(part.replace(/^\r\n/, ''), '\r\n\r\n'), partHeaders = headersOf(own), type = kind(partHeaders).split(';')[0];
      if (type.startsWith('multipart/')) return { mimeType: type, filename: '', body: { size: 0 }, parts: partsOf(data, boundaryOf(partHeaders)) };
      const filename = partHeaders.find(item => /^content-disposition$/i.test(item.name))?.value.match(/filename="([^"]*)"/)?.[1] || '', bytes = Buffer.from(data.replace(/\s/g, ''), 'base64');
      if (!filename) return { mimeType: type, filename: '', body: { data: bytes.toString('base64url'), size: bytes.length } };
      const attachmentId = `${id}:${index}`; this.files.set(attachmentId, bytes);
      return { mimeType: type, filename, body: { attachmentId, size: bytes.length } };
    });
    return { id, threadId: threadId || `thread-${id}`, payload: { mimeType: 'multipart/mixed', headers, parts: partsOf(body, boundaryOf(headers)) } };
  }
  stop(name) { const error = this.fail[name]; if (error) { if (!error.keep) delete this.fail[name]; throw error; } }
  handle(accountId, id) { const found = this.drafts.get(id); return found?.accountId === accountId ? found : null; }
  stored(id, message) { return { id, messageId: message.id, threadId: message.threadId }; }

  async createDraft(accountId, raw, threadId = '') { this.calls.create++; this.stop('createDraft'); const id = `draft-${this.drafts.size + this.calls.delete + this.calls.sendDraft + 1}-${this.calls.create}`, message = this.message(raw, threadId); this.drafts.set(id, { accountId, raw, message }); return this.stored(id, message); }
  async updateDraft(accountId, id, raw, threadId = '') { this.calls.update++; this.stop('updateDraft'); if (!this.handle(accountId, id)) return null; const message = this.message(raw, threadId); this.drafts.set(id, { accountId, raw, message }); return this.stored(id, message); }
  async draft(accountId, id) { this.calls.get++; this.stop('draft'); const found = this.handle(accountId, id); return found ? parseDraft({ id, message: found.message }) : null; }
  async listDrafts(accountId) { this.calls.list++; this.stop('listDrafts'); return { drafts: [...this.drafts].filter(([, item]) => item.accountId === accountId).map(([id, item]) => ({ id, messageId: item.message.id })), complete: true }; }
  async deleteDraft(accountId, id) { this.calls.delete++; this.stop('deleteDraft'); return !!this.handle(accountId, id) && this.drafts.delete(id); }
  record(accountId, message) {
    const id = `sent-${this.sent.length + 1}`;
    this.sent.push({ id, threadId: message.threadId, accountId, to: header(message, 'to').toLowerCase(), cc: header(message, 'cc'), subject: header(message, 'subject'), replyTo: header(message, 'in-reply-to'), messageId: header(message, 'message-id'), own: `<${id}@mail.synthetic.test>`, body: textOf(message), html: textOf(message, 'text/html'), files: message.payload.parts.filter(part => part.filename).map(part => part.filename), at: this.now() });
    return { id, threadId: message.threadId };
  }
  async sendDraft(accountId, id) {
    this.calls.sendDraft++; this.stop('sendDraft');
    const found = this.handle(accountId, id);
    if (!found) throw Object.assign(new Error('Not found'), { code: 'GOOGLE_API', httpStatus: 404 });
    this.drafts.delete(id);
    const result = this.record(accountId, found.message);
    // Gmail took it, but its answer was lost on the way.
    this.stop('sendAnswer');
    return result;
  }
  async send(accountId, raw, threadId = '') { this.calls.send++; this.stop('send'); return this.record(accountId, this.message(raw, threadId)); }
  async findSent(accountId, draftId, { to = '', subject = '', since = 0 } = {}) { this.stop('findSent'); return this.sent.find(item => item.accountId === accountId && (item.messageId === `<${draftId}@ollama-mail.local>` || (to && item.to === to && item.subject === subject && item.at >= since))) || null; }
  async sentTo(accountId, to) { this.stop('sentTo'); return this.sent.filter(item => item.accountId === accountId && item.to === to).map(item => item.id); }
  async messageIdOf(accountId, id) { return this.sent.find(item => item.accountId === accountId && item.id === id)?.own || ''; }
  file(attachmentId) { return this.files.get(attachmentId); }

  // What you do in Gmail itself: change a draft, or send it from there. `html` is how Gmail stores a text you edited.
  edit(id, { to, cc, subject, body, html, addFile } = {}) {
    const found = this.drafts.get(id), message = structuredClone(found.message); message.id = `gm-${++this.count}`;
    const set = (name, value) => { if (value === undefined) return; const item = message.payload.headers.find(entry => entry.name.toLowerCase() === name); if (item) item.value = value; else message.payload.headers.push({ name, value }); };
    set('to', to); set('cc', cc); set('subject', subject);
    if (body !== undefined) message.payload.parts[0] = { mimeType: 'text/plain', filename: '', body: { data: Buffer.from(body).toString('base64url') } };
    if (html !== undefined) message.payload.parts[0] = { mimeType: 'multipart/alternative', filename: '', body: {}, parts: [{ mimeType: 'text/plain', filename: '', body: { data: Buffer.from('wrapped\r\ntext').toString('base64url') } }, { mimeType: 'text/html', filename: '', body: { data: Buffer.from(html).toString('base64url') } }] };
    for (const part of message.payload.parts) if (part.body.attachmentId) { const bytes = this.files.get(part.body.attachmentId); part.body.attachmentId = `${message.id}:${part.filename}`; this.files.set(part.body.attachmentId, bytes); }
    if (addFile) { const attachmentId = `${message.id}:${addFile.name}`; this.files.set(attachmentId, addFile.bytes); message.payload.parts.push({ mimeType: 'application/pdf', filename: addFile.name, body: { attachmentId, size: addFile.bytes.length } }); }
    this.drafts.set(id, { ...found, message });
  }
  sendFromGmail(accountId, id) { const found = this.handle(accountId, id); this.drafts.delete(id); const result = this.record(accountId, found.message); this.sent.at(-1).messageId = this.sent.at(-1).own; return result; }
}
// The mail methods an engine calls for drafts, on top of what a test gives for reading.
export function withDrafts(mail, box = new SyntheticDrafts()) {
  for (const name of ['createDraft', 'updateDraft', 'draft', 'listDrafts', 'deleteDraft', 'sendDraft', 'send', 'findSent', 'sentTo', 'messageIdOf']) mail[name] = box[name].bind(box);
  const attachment = mail.attachment?.bind(mail);
  mail.attachment = async (accountId, messageId, id) => box.files.get(id) || attachment?.(accountId, messageId, id);
  mail.box = box;
  return mail;
}
