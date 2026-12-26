import { AppError } from '../errors.mjs';
import { parseMessage } from '../mail.mjs';
import { MailGateway } from './gateway.mjs';

export const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me';

// Gmail's preview text arrives HTML-escaped ("don&#39;t").
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export const decodeEntities = text => String(text).replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (match, dec, hex, name) => {
  const code = dec ? Number(dec) : hex ? parseInt(hex, 16) : null;
  if (code !== null) return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
  return NAMED[name.toLowerCase()] ?? match;
});

// Gmail through its REST API. `google` (google.mjs) signs each request in as the account.
export class GmailRest extends MailGateway {
  constructor(google) { super('Gmail REST'); this.google = google; }

  async listMessages(accountId, query, pageToken = '') {
    const params = new URLSearchParams({ q: query, maxResults: '50', includeSpamTrash: 'false', ...(pageToken ? { pageToken } : {}) });
    return this.google.request(accountId, GMAIL + '/messages?' + params);
  }

  // Only the sender, subject, Gmail's labels and its short preview: enough to sort a scan without reading every email.
  async messageSummary(accountId, id) {
    const params = new URLSearchParams([['format', 'metadata'], ['metadataHeaders', 'From'], ['metadataHeaders', 'Subject']]);
    const raw = await this.google.request(accountId, GMAIL + `/messages/${encodeURIComponent(id)}?${params}`);
    const header = name => (raw.payload?.headers || []).find(item => String(item.name).toLowerCase() === name)?.value || '';
    return { id: raw.id || id, threadId: raw.threadId || '', from: header('from'), subject: header('subject'), snippet: decodeEntities(raw.snippet || ''), labels: Array.isArray(raw.labelIds) ? raw.labelIds : [] };
  }

  async message(accountId, id) {
    const raw = await this.google.request(accountId, GMAIL + `/messages/${encodeURIComponent(id)}?format=full`);
    const message = parseMessage(raw);
    for (const file of message.attachments.filter(file => (file.mimeType === 'text/calendar' || /\.ics$/i.test(file.name)) && file.id && file.size <= 200000).slice(0, 3)) {
      const attachment = await this.google.request(accountId, GMAIL + `/messages/${encodeURIComponent(id)}/attachments/${encodeURIComponent(file.id)}`);
      message.calendars.push(Buffer.from(attachment.data || '', 'base64url').toString('utf8'));
    }
    return message;
  }

  async attachment(accountId, messageId, attachmentId) {
    const result = await this.google.request(accountId, GMAIL + `/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`);
    const data = Buffer.from(result.data || '', 'base64url');
    if (data.length > 8 * 1024 ** 2) throw new AppError('FILE_SIZE', 'Attachment exceeds the 8 MB scan limit.');
    return data;
  }

  async send(accountId, raw, threadId = '') {
    return this.google.request(accountId, GMAIL + '/messages/send', { method: 'POST', body: { raw, ...(threadId ? { threadId } : {}) } });
  }

  // Where the mailbox's history stands now. A later changes() call returns what reached the inbox after it.
  async startCursor(accountId) {
    const profile = await this.google.request(accountId, GMAIL + '/profile');
    return profile.historyId ? String(profile.historyId) : null;
  }

  // Ids of messages added to the inbox since `cursor`, and the cursor to use next. Gmail keeps about a week of history: for
  // an older cursor (HTTP 404), or more changes than ten pages hold, this returns null and the caller searches instead.
  async changes(accountId, cursor) {
    const ids = new Set();
    let pageToken = '', latest = String(cursor);
    for (let page = 0; page < 10; page++) {
      const params = new URLSearchParams({ startHistoryId: String(cursor), historyTypes: 'messageAdded', labelId: 'INBOX', maxResults: '500', ...(pageToken ? { pageToken } : {}) });
      const result = await this.google.request(accountId, GMAIL + '/history?' + params, { allowedStatuses: [404] });
      if (result.httpStatus === 404) return null;
      for (const entry of result.history || []) for (const added of entry.messagesAdded || []) {
        const labels = added.message?.labelIds;
        if (added.message?.id && (!Array.isArray(labels) || labels.includes('INBOX'))) ids.add(added.message.id);
      }
      latest = result.historyId ? String(result.historyId) : latest;
      if (!result.nextPageToken) return { ids: [...ids], cursor: latest };
      pageToken = result.nextPageToken;
    }
    return null;
  }

  async findSent(accountId, draftId) {
    const result = await this.listMessages(accountId, `in:sent rfc822msgid:${draftId}@ollama-mail.local`);
    return result.messages?.[0] || null;
  }
}
