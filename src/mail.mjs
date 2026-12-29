import { createHash, randomBytes } from 'node:crypto';
import { AppError } from './errors.mjs';

export const hash = value => createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex');
export function address(text) {
  if (typeof text !== 'string' || /[\r\n]/.test(text)) return '';
  const match = text.trim().match(/^(?:[^<>]*<)?([a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,})(?:>)?$/i);
  return match ? match[1].toLowerCase() : '';
}
// The same address without the dots before the @, to compare with one from a search through Google's Gmail MCP server,
// which leaves them out. Nothing is ever sent to an address in this form.
export const bare = email => { const [local = '', domain = ''] = String(address(email) || email || '').toLowerCase().split('@'); return `${local.replaceAll('.', '')}@${domain}`; };
// An address as a person wrote it in an email. A word can be glued to its end ("hr@contoso.comSubject: …" where a line
// break was lost, or "hr@contoso.com.Please send …"), which is cut off. '' for text from a mail header, such as
// "smtp.mailfrom=alex@example.com": nobody asks for a resume there.
const ENDINGS = '(?:com|org|net|edu|gov|in|co|ai|io|tech|dev|app)';
const GLUED = '(?:subject|sub|please|pls|kindly|with|and|or|for|before|by|to|if|we|the|your|note|mention|send|share|apply|attach|regards|thanks|thank|best|warm|deadline|last|date|contact|phone|mobile|call|whatsapp|website|visit|location|salary|stipend|experience|eligibility|role|position|resume|cv|email|mail|interested|candidates|join|follow|cc)';
export function writtenAddress(value) {
  const text = String(value || '').trim(), at = text.lastIndexOf('@');
  if (at < 1 || text.includes('=')) return '';
  const local = text.slice(0, at).replace(/^[^a-z0-9]+/i, ''), labels = text.slice(at + 1).replace(/\.+$/, '').split('.');
  const last = labels.at(-1), before = labels.at(-2) || '', ending = new RegExp(`^${ENDINGS}$`, 'i');
  if (labels.length > 2 && ending.test(before) && (new RegExp(`^${GLUED}$`, 'i').test(last) || /^[A-Z][a-z]{2,}$/.test(last) && /^[a-z]+$/.test(before))) labels.pop();
  else labels[labels.length - 1] = last.match(/^[a-z]{2,}(?=[A-Z][a-z])/)?.[0] || last.match(new RegExp(`^(${ENDINGS})${GLUED}$`, 'i'))?.[1] || last;
  return address(`${local}@${labels.join('.')}`);
}
const decode = value => Buffer.from(value || '', 'base64url').toString('utf8');
const ENTITIES = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", zwnj: '', zwj: '', shy: '', lrm: '', rlm: '', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', hellip: '…', bull: '•', middot: '·', copy: '©', reg: '®', trade: '™', rarr: '→', larr: '←', raquo: '»', laquo: '«', euro: '€', pound: '£', times: '×', ensp: ' ', emsp: ' ', thinsp: ' ' };
// Newsletters pad their preview line with HTML entities and zero-width characters; decode them so they don't fill the model's budget.
export const decodeEntities = text => String(text).replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z][a-z0-9]{1,8});/gi, (match, name) => {
  if (name[0] !== '#') return ENTITIES[name.toLowerCase()] ?? match;
  const code = name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
  return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : match;
});
// Style sheets that some senders put in the plain-text part ("@media … { … }", ".class { color: … }").
const stripCss = text => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@media[^{}\n]{0,200}\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/gi, '').replace(/^[ \t]*[.#a-z][^{}\n]{0,200}\{([^{}]*)\}/gim, (block, inner) => /[a-z-]+\s*:\s*[^;]+;/i.test(inner) ? '' : block);
const tidy = text => stripCss(decodeEntities(text)).replace(/[​-‍⁠﻿­͏]/g, '').replace(/\r/g, '').replace(/[ \t ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
const MEETING_LINK = /^https:\/\/(?:meet\.google\.com|(?:[a-z0-9-]+\.)?zoom\.us|teams\.microsoft\.com|teams\.live\.com)\//i;
export const stripHtml = html => tidy(String(html)
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/<(script|style|head|title|noscript|template|svg)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
  // Meeting links often sit behind a "Join" button; keep the address so reminders can show it.
  .replace(/<a\b[^>]*?\bhref\s*=\s*["']([^"']+)["'][^>]*>/gi, (tag, href) => MEETING_LINK.test(decodeEntities(href)) ? ` ${decodeEntities(href)} ` : ' ')
  .replace(/<(?:br|hr)\b[^>]*>/gi, '\n')
  .replace(/<\/(?:p|div|tr|li|h[1-6]|table|section|article|header|footer|blockquote|ul|ol|td)\s*>/gi, '\n')
  .replace(/<[^>]+>/g, ' '));
// Many senders put only "Please enable HTML" or "View this email in your browser" in the plain-text part.
export function bestText(plain, html) {
  const text = tidy(plain), rich = stripHtml(html);
  if (!rich) return text;
  const stub = text.length < 300 && /enable html|html (?:version|email)|view (?:this|it|the)? ?(?:e-?mail|message)? ?(?:in|on) (?:your|a|the)? ?(?:web )?browser|does not support html|can(?:no|')t (?:see|view|display)/i.test(text);
  return !text || stub || text.length * 3 < rich.length && text.length < 400 ? rich : text;
}
export function parseMessage(message) {
  const headers = Object.fromEntries((message.payload?.headers || []).map(h => [h.name.toLowerCase(), h.value]));
  const plain = [], html = [], calendars = [], attachments = [];
  function walk(part) {
    if (part.filename) attachments.push({ name: part.filename, mimeType: part.mimeType, id: part.body?.attachmentId, size: part.body?.size || 0 });
    if (part.mimeType === 'text/calendar' && part.body?.data) calendars.push(decode(part.body.data));
    if (!part.filename && part.mimeType === 'text/plain' && part.body?.data) plain.push(decode(part.body.data));
    if (!part.filename && part.mimeType === 'text/html' && part.body?.data) html.push(decode(part.body.data));
    for (const child of part.parts || []) walk(child);
  }
  walk(message.payload || {});
  const from = address(headers.from), replyTo = address(headers['reply-to']) || from;
  return { id: message.id, threadId: message.threadId, subject: headers.subject || '(No subject)', from, replyTo, fromName: (headers.from || '').split('<')[0].replaceAll('"','').trim(), messageId: headers['message-id'] || '', receivedAt: new Date(Number(message.internalDate) || Date.now()).toISOString(), text: (bestText(plain.join('\n'), html.join('\n')) || decodeEntities(message.snippet || '')).slice(0, 60000), calendars, attachments };
}

// A draft's formatted text as plain text. Its links stand between other words, so nothing is put in their place.
export const draftText = html => stripHtml(String(html).replace(/<\/?a\b[^>]*>/gi, ''));

// Every address in a To, Cc or Bcc line.
const addresses = value => (String(value || '').match(/[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}/gi) || []).map(item => item.toLowerCase());
// A draft as it stands in Gmail: who it goes to, its text and its files. Text written in Gmail's own editor has a formatted
// part without the hard line breaks of the plain one, so that part is read when there is one.
export function parseDraft(draft) {
  const message = draft.message || {}, parsed = parseMessage(message);
  const headers = Object.fromEntries((message.payload?.headers || []).map(h => [h.name.toLowerCase(), h.value]));
  const plain = [], html = [];
  (function walk(part) {
    if (!part.filename && part.body?.data && part.mimeType === 'text/plain') plain.push(decode(part.body.data));
    if (!part.filename && part.body?.data && part.mimeType === 'text/html') html.push(decode(part.body.data));
    for (const child of part.parts || []) walk(child);
  })(message.payload || {});
  const body = html.length ? draftText(html.join('\n')) : plain.join('\n').replace(/\r/g, '').trim();
  return { id: draft.id, messageId: message.id || '', threadId: message.threadId || '', to: addresses(headers.to), cc: addresses(headers.cc), bcc: addresses(headers.bcc), subject: headers.subject || '', body, attachments: parsed.attachments };
}

export function calendarEvent(ics, now = Date.now()) {
  if (typeof ics !== 'string' || ics.length > 200000 || /METHOD:CANCEL/i.test(ics)) return null;
  const events = [...ics.replace(/\r?\n[ \t]/g, '').matchAll(/BEGIN:VEVENT\r?\n([\s\S]*?)END:VEVENT/g)];
  if (events.length !== 1 || /(?:RRULE|RECURRENCE-ID):/.test(events[0][1])) return null;
  const lines = events[0][1].split(/\r?\n/), fields = {};
  for (const line of lines) { const split = line.indexOf(':'); if (split > 0) fields[line.slice(0,split)] = line.slice(split+1); }
  // Only explicit UTC timestamps are auto-added. Floating/TZID/relative times need review.
  function utc(value) {
    const m = value?.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/);
    if (!m) return null;
    const iso = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`;
    const date = new Date(iso);
    return Number.isFinite(+date) && date.toISOString().slice(0,19) === iso.slice(0,19) ? date.toISOString() : null;
  }
  const start = utc(fields.DTSTART), end = utc(fields.DTEND);
  if (!start || !end || +new Date(start) <= now || +new Date(end) <= +new Date(start) || +new Date(end) - +new Date(start) > 86400000) return null;
  return { start, end, uid: fields.UID || '', title: (fields.SUMMARY || 'Interview').replace(/\\[,;nN]/g, ' ').slice(0,200), source: 'calendar invitation' };
}

export function explicitTextEvent(text, now = Date.now()) {
  // Conservative deterministic fallback: exactly two explicit ISO timestamps with offsets.
  const times = [...text.matchAll(/\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})\b/g)].map(m => m[0]);
  if (times.length !== 2 || !/interview|meeting|call/i.test(text)) return null;
  const start = new Date(times[0]), end = new Date(times[1]);
  if (!Number.isFinite(+start) || !Number.isFinite(+end) || +start <= now || +end <= +start || +end - +start > 86400000) return null;
  return { start: start.toISOString(), end: end.toISOString(), uid: '', title: 'Interview / meeting', source: 'explicit timestamps in email' };
}

export function safeLinks(text) {
  return [...new Set((text.match(/https:\/\/[^\s<>"']+/g) || []).map(link => link.replace(/[).,;]+$/, '')))].filter(link => {
    try { const url = new URL(link); return !url.username && !url.password && /^(?:meet\.google\.com|(?:[a-z0-9-]+\.)?zoom\.us|teams\.microsoft\.com|teams\.live\.com)$/.test(url.hostname); } catch { return false; }
  }).slice(0,5);
}

const GONE = 'The resume of this application is no longer in InboxPilot. Choose another one first.';
export function approvalHash(draft, attachments) {
  return hash({ accountId: draft.accountId, to: draft.to, subject: draft.subject, body: draft.body, threadId: draft.threadId, messageId: draft.messageId, ...(draft.gmail?.messageId ? { gmail: draft.gmail.messageId } : {}), attachments: draft.attachmentIds.map(id => {
    const file = attachments.find(file => file.id === id); if (!file) throw new AppError('ATTACHMENT_MISSING', GONE);
    return { id, hash: file.sha256, name: file.name };
  }) });
}

// The letter with links that open with a click, also where they are written short ("GitHub: github.com/asha-verma"). A short
// one counts only as a whole entry of a line, so that "Node.js" or "socket.io" in a sentence stays a word.
const escapeHtml = text => text.replace(/[&<>"]/g, sign => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[sign]));
const LINKS = /(https?:\/\/[^\s<>"']*[^\s<>"'.,;:!?)\]])|(?<=(?:^|[:|•·])[ \t]*)((?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s<>"'|]*[^\s<>"'|.,;:!?)\]])?)(?=[ \t]*(?:$|[|•·]))/gi;
const PAGE = /(?:^|\W)(?:portfolio|website|web|site|blog|homepage|home page|page|demo|live|link)\s*[:–-]\s*$/i;
export function letterHtml(body) {
  const line = text => {
    let out = '', from = 0;
    const links = [...text.matchAll(LINKS)], pages = links.some(([shown]) => shown.includes('/'));
    // A bare name such as Node.js or ASP.NET is a link only where a page is meant: after "Portfolio:", or beside other links.
    for (const match of links.filter(({ 0: shown, index }) => pages || shown.includes('/') || PAGE.test(text.slice(0, index)))) { const shown = match[0]; out += `${escapeHtml(text.slice(from, match.index))}<a href="${escapeHtml(match[1] ? shown : `https://${shown}`)}">${escapeHtml(shown)}</a>`; from = match.index + shown.length; }
    return out + escapeHtml(text.slice(from));
  };
  return `<div dir="ltr">${String(body).replace(/\r/g, '').split('\n').map(text => `<div>${text.trim() ? line(text) : '<br>'}</div>`).join('')}</div>`;
}

// The same message in parts, for a gateway that builds it itself. `replyTo` is Gmail's id of the email it answers. The
// files are checked by mimeMessage(), which is always built first.
export const letterParts = (draft, attachments, replyTo = '') => ({
  to: draft.to || '', subject: draft.subject, body: draft.body, html: letterHtml(draft.body), replyTo,
  files: draft.attachmentIds.map(id => attachments.find(file => file.id === id)).map(file => ({ name: file.name.replace(/[^a-zA-Z0-9._ -]/g, '_'), mimeType: file.mimeType, data: file.data })),
});

// `unfinished` allows a draft without a recipient yet, which Gmail can keep but never send.
export function mimeMessage(draft, from, attachments, { unfinished = false } = {}) {
  if (!address(from) || (!address(draft.to) && !(unfinished && !draft.to)) || /[\r\n]/.test(draft.subject) || draft.subject.length > 300) throw new AppError('INVALID_RECIPIENT', 'Check the recipient’s email address and the subject, then try again.');
  const boundary = 'om_' + randomBytes(18).toString('hex'), versions = 'om_' + randomBytes(18).toString('hex');
  const encoded = value => `=?UTF-8?B?${Buffer.from(value).toString('base64')}?=`;
  const wrap = bytes => bytes.toString('base64').match(/.{1,76}/g)?.join('\r\n') || '';
  const lines = [`From: ${from}`, ...(draft.to ? [`To: ${draft.to}`] : []), `Subject: ${encoded(draft.subject)}`, `Message-ID: <${draft.id}@ollama-mail.local>`, 'MIME-Version: 1.0', `Content-Type: multipart/mixed; boundary="${boundary}"`];
  if (/^<[^<>\s]+@[^<>\s]+>$/.test(draft.messageId || '')) lines.push(`In-Reply-To: ${draft.messageId}`, `References: ${draft.messageId}`);
  // The letter twice, as every email program expects it: as plain text, and with links to click.
  lines.push('', `--${boundary}`, `Content-Type: multipart/alternative; boundary="${versions}"`, '');
  for (const [type, text] of [['text/plain', draft.body], ['text/html', letterHtml(draft.body)]]) lines.push(`--${versions}`, `Content-Type: ${type}; charset=UTF-8`, 'Content-Transfer-Encoding: base64', '', wrap(Buffer.from(text)));
  lines.push(`--${versions}--`, '');
  for (const id of draft.attachmentIds) {
    const file = attachments.find(item => item.id === id); if (!file) throw new AppError('ATTACHMENT_MISSING', GONE);
    const bytes = Buffer.from(file.data, 'base64'); if (hash(bytes) !== file.sha256) throw new AppError('ATTACHMENT_CHANGED', 'The attached resume changed since you approved it, so nothing was sent. Approve the resume again.');
    lines.push(`--${boundary}`, `Content-Type: ${file.mimeType}`, `Content-Disposition: attachment; filename="${file.name.replace(/[^a-zA-Z0-9._ -]/g,'_')}"`, 'Content-Transfer-Encoding: base64', '', wrap(bytes));
  }
  lines.push(`--${boundary}--`, ''); return Buffer.from(lines.join('\r\n')).toString('base64url');
}
