import { AppError } from '../errors.mjs';

// Every read of Gmail and every send goes through a MailGateway, so the way InboxPilot reaches Gmail can change without
// touching the rest of the app. Today that is Gmail's REST API (gmail-rest.mjs). Google wants AI tools to use its Gmail
// MCP server from 1 February 2027 (plan 4.3); an MCP gateway will implement the same methods.
//
// Accounts are named by InboxPilot's account id. Message ids and thread ids are Gmail's.
export class MailGateway {
  constructor(name) { this.name = name; }

  // Messages matching a Gmail search, newest first, 50 at a time: { messages: [{ id, threadId }], nextPageToken }.
  async listMessages(accountId, query, pageToken = '') { this.unsupported('search mail'); }

  // What sorting a scan needs, without reading the email: { id, threadId, from, subject, snippet, labels }.
  async messageSummary(accountId, id) { this.unsupported('read message summaries'); }

  // The whole message, parsed by mail.mjs parseMessage(), with the text of up to three calendar invitations in
  // `calendars`.
  async message(accountId, id) { this.unsupported('read messages'); }

  // One attachment's bytes as a Buffer, at most 8 MB.
  async attachment(accountId, messageId, attachmentId) { this.unsupported('read attachments'); }

  // Sends a complete message (RFC 822, base64url), in the thread when threadId is given. Returns { id, threadId }.
  async send(accountId, raw, threadId = '') { this.unsupported('send mail'); }

  // The sent message that carries a draft's Message-ID, or null. Used to check whether a send that timed out went out.
  async findSent(accountId, draftId) { this.unsupported('find sent mail'); }

  // Live sync. startCursor() gives a mark for "now"; changes(cursor) the ids of messages that reached the inbox after it,
  // as { ids, cursor } with the next mark, or null when the mark is too old and a search must take its place. A gateway
  // without history (Google's Gmail MCP server has none) leaves these unsupported, and InboxPilot searches instead.
  async startCursor(accountId) { this.unsupported('follow new mail'); }
  async changes(accountId, cursor) { this.unsupported('follow new mail'); }

  unsupported(what) { throw new AppError('MAIL_UNSUPPORTED', `${this.name} cannot ${what} yet.`); }
}

export const MAIL_METHODS = ['listMessages', 'messageSummary', 'message', 'attachment', 'send', 'findSent'];
