// The synthetic test mailbox: a MailGateway that serves an evaluation set instead of Gmail. Used by the evaluation and
// by tests only; it is never part of a release. Sending records the message and returns, so nothing leaves the computer.
import { strToU8, zipSync } from 'fflate';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { MailGateway } from '../src/mail/gateway.mjs';
import { address } from '../src/mail.mjs';

const PAGE = 50;
const MIME = { pdf: 'application/pdf', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ics: 'text/calendar' };
const xml = value => String(value).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));

// A minimal workbook: one sheet whose cells are shared strings.
function workbook(rows) {
  const strings = [...new Set(rows.flat().map(String))], column = index => String.fromCharCode(65 + index);
  const sheet = rows.map((row, r) => `<row r="${r + 1}">${row.map((cell, c) => `<c r="${column(c)}${r + 1}" t="s"><v>${strings.indexOf(String(cell))}</v></c>`).join('')}</row>`).join('');
  return Buffer.from(zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>'),
    '_rels/.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'),
    'xl/workbook.xml': strToU8('<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>'),
    'xl/worksheets/sheet1.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheet}</sheetData></worksheet>`),
    'xl/sharedStrings.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${strings.length}" uniqueCount="${strings.length}">${strings.map(text => `<si><t>${xml(text)}</t></si>`).join('')}</sst>`),
  }));
}

async function pdf(lines) {
  const document = await PDFDocument.create(), font = await document.embedFont(StandardFonts.Helvetica);
  const wrapped = lines.flatMap(line => String(line).match(/.{1,90}(?:\s|$)|.{1,90}/g) || ['']);
  for (let start = 0; start < Math.max(1, wrapped.length); start += 48) {
    const page = document.addPage([595, 842]);
    wrapped.slice(start, start + 48).forEach((line, index) => page.drawText(line.trimEnd(), { x: 40, y: 800 - index * 16, size: 10, font }));
  }
  return Buffer.from(await document.save({ useObjectStreams: false }));
}

async function render(file) {
  if (file.kind === 'xlsx') return workbook(file.rows);
  if (file.kind === 'pdf') return pdf(file.lines || file.rows.map(row => row.join('    ')));
  return Buffer.from(file.text || '', 'utf8');
}

export class SyntheticMailbox extends MailGateway {
  constructor(set) {
    super('Synthetic mailbox');
    this.set = set;
    this.byId = new Map(set.emails.map(email => [email.id, email]));
    this.files = new Map();
    this.sent = [];
    this.reads = { list: 0, summary: 0, message: 0, attachment: 0 };
  }

  async listMessages(accountId, query = '', pageToken = '') {
    this.reads.list++;
    if (/\bin:sent\b/.test(query)) {
      const id = query.match(/rfc822msgid:(\S+)/)?.[1];
      return { messages: this.sent.filter(item => item.accountId === accountId && (!id || item.messageId === `<${id}>`)).map(({ id, threadId }) => ({ id, threadId })) };
    }
    const after = Number(query.match(/\bafter:(\d+)/)?.[1] || 0) * 1000, before = Number(query.match(/\bbefore:(\d+)/)?.[1] || Infinity) * 1000;
    const matching = this.set.emails.filter(email => email.account === accountId && Date.parse(email.receivedAt) >= after && Date.parse(email.receivedAt) < before)
      .sort((a, b) => Date.parse(b.receivedAt) - Date.parse(a.receivedAt));
    const start = Number(pageToken) || 0, page = matching.slice(start, start + PAGE);
    return { messages: page.map(email => ({ id: email.id, threadId: email.id })), ...(start + PAGE < matching.length ? { nextPageToken: String(start + PAGE) } : {}) };
  }

  email(id) {
    const email = this.byId.get(id);
    if (!email) throw Object.assign(new Error('Not found'), { code: 'GOOGLE_API' });
    return email;
  }

  async messageSummary(accountId, id) {
    this.reads.summary++;
    const email = this.email(id);
    return { id, threadId: id, from: email.from, subject: email.subject, snippet: email.snippet, labels: email.labels };
  }

  async bytes(email, index) {
    const key = `${email.id}:${index}`;
    if (!this.files.has(key)) this.files.set(key, await render(email.attachments[index]));
    return this.files.get(key);
  }

  // The parsed message, as GmailRest.message() returns it.
  async message(accountId, id) {
    this.reads.message++;
    const email = this.email(id), from = address(email.from);
    const attachments = await Promise.all(email.attachments.map(async (file, index) => ({ name: file.name, mimeType: MIME[file.kind] || 'application/octet-stream', id: `${id}:${index}`, size: (await this.bytes(email, index)).length })));
    return {
      id, threadId: id, subject: email.subject, from, replyTo: address(email.replyTo || '') || from, fromName: email.from.split('<')[0].replaceAll('"', '').trim(),
      messageId: `<${id}@synthetic.test>`, receivedAt: email.receivedAt, text: email.text,
      calendars: email.attachments.filter(file => file.kind === 'ics').map(file => file.text), attachments,
    };
  }

  async attachment(accountId, messageId, attachmentId) {
    this.reads.attachment++;
    const [id, index] = [attachmentId.slice(0, attachmentId.lastIndexOf(':')), Number(attachmentId.slice(attachmentId.lastIndexOf(':') + 1))];
    if (id !== messageId) throw Object.assign(new Error('Not found'), { code: 'GOOGLE_API' });
    return this.bytes(this.email(id), index);
  }

  // Records what would have been sent. Nothing leaves the computer.
  async send(accountId, raw, threadId = '') {
    const mime = Buffer.from(raw, 'base64url').toString('utf8'), header = name => mime.match(new RegExp(`^${name}: (.*)$`, 'mi'))?.[1]?.trim() || '';
    const record = { id: `sent-${this.sent.length + 1}`, threadId: threadId || `sent-thread-${this.sent.length + 1}`, accountId, to: address(header('To')), messageId: header('Message-ID') };
    this.sent.push(record);
    return { id: record.id, threadId: record.threadId };
  }

  async findSent(accountId, draftId) {
    return this.sent.find(item => item.accountId === accountId && item.messageId === `<${draftId}@ollama-mail.local>`) || null;
  }
}
