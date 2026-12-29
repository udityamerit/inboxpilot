import { AppError } from '../errors.mjs';

// Every read of Gmail and every send goes through a MailGateway, so the way InboxPilot reaches Gmail can change without
// touching the rest of the app. There are two: Google's Gmail MCP server (gmail-mcp.mjs), which AI tools must use from
// 1 February 2027 (plan 4.3), and Gmail's REST API (gmail-rest.mjs). switch.mjs decides which one serves an account.
//
// Accounts are named by InboxPilot's account id. Message ids and thread ids are Gmail's.
export class MailGateway {
  constructor(name) { this.name = name; }

  // Messages matching a Gmail search, newest first, 50 at a time: { messages: [{ id, threadId }], nextPageToken }.
  async listMessages(accountId, query, pageToken = '') { this.unsupported('search mail'); }

  // What sorting a scan needs, without reading the email: { id, threadId, from, subject, snippet, labels }.
  async messageSummary(accountId, id) { this.unsupported('read message summaries'); }

  // The whole message, parsed by mail.mjs parseMessage(), with the text of up to three calendar invitations in
  // `calendars`. An attached file that cannot be opened this way is marked `locked` and has no id. With `quick`, the
  // caller only needs the text: the address for answers and the Message-ID may then be missing.
  async message(accountId, id, { quick = false } = {}) { this.unsupported('read messages'); }

  // One attachment's bytes as a Buffer, at most 8 MB.
  async attachment(accountId, messageId, attachmentId) { this.unsupported('read attachments'); }

  // Sends a complete message (RFC 822, base64url), in the thread when threadId is given. Returns { id, threadId }.
  // `letter` is the same message in parts (mail.mjs letterParts), for a gateway that takes no finished message.
  // When Google wants your OK for this email first, this throws MAIL_CONFIRMATION with Google's form in `confirmation`;
  // your answer goes back as { state, choice } with the same call.
  async send(accountId, raw, threadId = '', letter = null, answer = null) { this.unsupported('send mail'); }

  // The sent message that came from a draft, or null: by the draft's own Message-ID, or by its recipient, subject and time
  // (Gmail gives most messages a new Message-ID when it sends them). Used to check whether a send that timed out went out.
  async findSent(accountId, draftId, { to, subject, since } = {}) { this.unsupported('find sent mail'); }

  // Ids of the messages sent to an address in the last `days` days.
  async sentTo(accountId, address, days) { this.unsupported('search sent mail'); }

  // The Message-ID header a sent message was given, so that answers to it can be recognised.
  async messageIdOf(accountId, id) { this.unsupported('read sent mail'); }

  // Drafts in Gmail. A draft keeps its id for as long as it exists; its message id changes with every edit, here or in
  // Gmail, which is how an edit is noticed. createDraft() and updateDraft() return { id, messageId, threadId };
  // updateDraft() and draft() return null, and deleteDraft() false, when the draft is no longer there.
  // draft() returns what mail.mjs parseDraft() gives, with `attachments: null` when the files cannot be seen this way.
  // listDrafts() gives { drafts: [{ id, messageId }], complete }, where complete is false when there are too many to
  // list; `ids` names the only ones the caller asks about.
  async createDraft(accountId, raw, threadId = '', letter = null) { this.unsupported('create drafts'); }
  async updateDraft(accountId, id, raw, threadId = '', letter = null) { this.unsupported('change drafts'); }
  async draft(accountId, id) { this.unsupported('read drafts'); }
  async listDrafts(accountId, ids = null) { this.unsupported('list drafts'); }
  async deleteDraft(accountId, id) { this.unsupported('delete drafts'); }
  // Sends a draft exactly as it stands in Gmail, which deletes it from Drafts. Returns { id, threadId } of the sent message.
  // Google may want your OK first, as for send().
  async sendDraft(accountId, id, answer = null) { this.unsupported('send drafts'); }

  // Live sync. startCursor() gives a mark for "now"; changes(cursor) the ids of messages that reached the inbox after it,
  // as { ids, cursor } with the next mark, or null when the mark is too old and a search must take its place.
  async startCursor(accountId) { this.unsupported('follow new mail'); }
  async changes(accountId, cursor) { this.unsupported('follow new mail'); }

  // How long to leave between two checks for new mail and between two looks at open drafts, in milliseconds; 0 leaves it to
  // the caller. spent() says why nothing more can be asked for this account today, or ''.
  pace(accountId, { drafts = 0 } = {}) { return { live: 0, drafts: 0 }; }
  spent(accountId) { return ''; }

  unsupported(what) { throw new AppError('MAIL_UNSUPPORTED', `${this.name} cannot ${what} yet.`); }
}

export const MAIL_METHODS = ['listMessages', 'messageSummary', 'message', 'attachment', 'send', 'findSent', 'sentTo', 'messageIdOf', 'createDraft', 'updateDraft', 'draft', 'listDrafts', 'deleteDraft', 'sendDraft'];
