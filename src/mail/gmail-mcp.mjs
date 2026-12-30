import { readFileSync } from 'node:fs';
import { AppError, unreachable } from '../errors.mjs';
import { address, bare, bestText, draftText } from '../mail.mjs';
import { clientOf } from '../oauth-clients.mjs';
import { MailGateway } from './gateway.mjs';
import { KEPT, RequestMeter, costOf } from './meter.mjs';

// Gmail through Google's Gmail MCP server, which AI tools must use from 1 February 2027 (plan 4.3).
//
// The server is stateless Streamable HTTP: one JSON-RPC request per POST and no `initialize`. Every request carries the
// protocol version and InboxPilot's capabilities in `_meta`, and headers that repeat the method and the tool name.
//
// Before it sends an email the server may ask for your OK. It answers with a form instead of a result; InboxPilot shows
// that form as Google wrote it, and only your click answers it (confirmationNeeded, and `answer` in callTool).
export const GMAIL_MCP = 'https://gmailmcp.googleapis.com/mcp/v1';
export const MCP_VERSION = '2026-07-28';
export const FORM_DAYS = 7;          // Google keeps an unanswered form this long
const VERSION = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version;
const PAGE = 50, TIMEOUT = 30_000, DAY = 86400000, OVERLAP = 6 * 3600000, REMEMBERED = 3000;

// The last JSON-RPC message of an SSE stream, or the JSON body.
async function readBody(response) {
  let text = await response.text();
  if ((response.headers.get('content-type') || '').includes('text/event-stream')) {
    const events = text.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).trim()).filter(Boolean);
    text = events.at(-1) || '';
  }
  try { return text ? JSON.parse(text) : null; } catch { return null; }
}

// Google's own wording, made into something a person can act on. `refused` says that nothing was done: a send that ends
// this way did not go out.
const refused = (code, message, status = 502) => Object.assign(new AppError(code, message, status), { refused: true });
// Reading can need your OK as well: in the account of a school or a company, Google may ask before it shows an email from
// outside. Such a question is about the account, not about an email that goes out. `question` is the call it was about.
const READS = new Set(['search_threads', 'get_thread', 'get_message']);
const readQuestion = (tool, args, confirmation) => Object.assign(refused('READ_CONFIRMATION', 'Google asks for your OK before InboxPilot may read some emails in this account. Choose Answer Google under Accounts & schedules.', 409), { question: { tool, args }, ...(confirmation ? { confirmation } : {}) });
function refusal(text, status, error = {}) {
  const words = String(text || ''), reasons = (error.details || []).map(item => item?.reason), code = Number(error.code) || status;
  if (reasons.includes('UserDeniedAction') || /user declined the confirmation/i.test(words)) return refused('MAIL_DENIED', 'You chose not to allow it, so nothing was sent.', 409);
  if (reasons.includes('AdminPolicyBlock') || /administrator has blocked/i.test(words)) return refused('MAIL_POLICY', 'The organisation that manages this Google account does not allow InboxPilot to do this.', 403);
  if (/gmailmcp\.googleapis\.com/.test(words) && /has not been used|is disabled|enable it/i.test(words)) return refused('MCP_API_DISABLED', 'The Gmail MCP API is not turned on for your Google app yet. Turn it on in Google Cloud, wait a few minutes, then choose Check again.');
  if (status === 429 || code === 429 || /quota exceeded|rate limit|resource.?exhausted/i.test(words)) return Object.assign(refused('RATE_LIMIT', 'Google asked InboxPilot to slow down. It tries again by itself later.'), { day: /per day|daily/i.test(words) });
  if (code === 404 || error.status === 'NOT_FOUND' || /\bnot found\b/i.test(words)) return Object.assign(refused('GOOGLE_API', 'This email is no longer in your Gmail.'), { httpStatus: 404 });
  if (reasons.includes('ACCESS_TOKEN_SCOPE_INSUFFICIENT') || /insufficient (?:authentication )?scopes?/i.test(words)) return refused('GOOGLE_API', 'Google did not allow this. Choose Connect again under Accounts & schedules and tick every permission.');
  if ([401, 403].includes(status) || [401, 403].includes(code)) return refused('MCP_FORBIDDEN', 'Your Google app is not set up as an AI assistant yet: it needs “Use this client for an AI-powered agent”. The steps are on the account’s card under Accounts & schedules.');
  const failure = new AppError('GOOGLE_API', 'Google could not do this right now. Try again in a few minutes.', 502);
  return code >= 400 && code < 500 ? Object.assign(failure, { refused: true }) : failure;
}

// Google's form, as it wrote it: the text, the question, and exactly the answers it offers.
function confirmationNeeded(result = null) {
  const request = result?.inputRequests?.approval_choice?.params, field = request?.requestedSchema?.properties?.approval_choice;
  const options = (field?.enum || []).map((value, index) => ({ value: String(value), label: String(field.enumNames?.[index] || value) }));
  const error = refused('MAIL_CONFIRMATION', 'Google asks for your OK before this email goes out.', 409);
  if (options.length && result.requestState) error.confirmation = { message: String(request.message || ''), title: String(field.title || ''), options, state: String(result.requestState) };
  return error;
}

export class McpClient {
  // `token()` gives an access token, and `expired()` forgets it after a 401 so the next one is fresh. `spend(cost)` counts
  // a request before it is made and throws when the day's requests are used up; `empty()` hears from Google that they are.
  // `held(tool)` says that Google's question about reading this way still waits for you, so nothing is asked meanwhile.
  constructor({ token, expired = () => {}, spend = () => {}, empty = () => {}, held = () => false, endpoint = GMAIL_MCP, fetchImpl = (...args) => globalThis.fetch(...args) }) {
    Object.assign(this, { token, expired, spend, empty, held, endpoint, fetch: fetchImpl, id: 0 });
  }

  meta() {
    return {
      'io.modelcontextprotocol/protocolVersion': MCP_VERSION,
      'io.modelcontextprotocol/clientInfo': { name: 'InboxPilot', version: VERSION },
      'io.modelcontextprotocol/clientCapabilities': { elicitation: { form: {} } },
    };
  }

  async rpc(method, params = {}, retryAuth = true) {
    const headers = {
      Authorization: `Bearer ${await this.token()}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'Accept-Language': 'en',
      'MCP-Protocol-Version': MCP_VERSION, 'Mcp-Method': method, ...(params.name ? { 'Mcp-Name': params.name } : {}),
    };
    this.spend(costOf(params.name));
    let response;
    try { response = await this.fetch(this.endpoint, { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: ++this.id, method, params: { ...params, _meta: this.meta() } }), signal: AbortSignal.timeout(TIMEOUT), redirect: 'error' }); }
    catch (error) { if (error instanceof AppError) throw error; throw unreachable('GOOGLE_OFFLINE', 'Google did not answer. Check your internet connection; InboxPilot tries again by itself.', error); }
    if (response.status === 401 && retryAuth) { await response.body?.cancel?.(); this.expired(); return this.rpc(method, params, false); }
    const body = await readBody(response), fail = error => { if (error.day) this.empty(); throw error; };
    if (body?.error) {
      if (body.error.code === -32021) throw confirmationNeeded();
      // The server answers this way before it runs a tool, so nothing was done.
      fail(Object.assign(refusal(body.error.message, response.status, body.error.data || {}), { refused: true }));
    }
    const result = body?.result;
    if (!result) fail(refusal('', response.status));
    if (result.resultType === 'input_required') throw confirmationNeeded(result);
    if (result.isError) fail(refusal((result.content || []).map(part => part.text || '').join(' '), response.status, result._meta?.['google.com/error']));
    return result;
  }

  async discover() { return this.rpc('server/discover'); }
  async listTools() { return (await this.rpc('tools/list')).tools || []; }

  // `answer` is your choice in Google's form for this very call: { state, choice }.
  async callTool(name, args, answer = null) {
    const reply = answer ? { requestState: answer.state, inputResponses: { approval_choice: { action: 'accept', content: { approval_choice: answer.choice } } } } : {};
    if (!answer && READS.has(name) && this.held(name)) throw readQuestion(name, args);
    const result = await this.rpc('tools/call', { name, arguments: args, ...reply }).catch(error => { throw error.code === 'MAIL_CONFIRMATION' && READS.has(name) ? readQuestion(name, args, error.confirmation) : error; });
    if (result.structuredContent) return result.structuredContent;
    const text = (result.content || []).find(part => part.type === 'text')?.text;
    try { return text ? JSON.parse(text) : {}; } catch { throw refusal('', 0); }
  }
}

// ---------- What Gmail MCP gives, in the shapes the rest of InboxPilot reads ----------
function sender(message) {
  const email = address(message.sender || '') || '', names = message.addressDisplayNames;
  const own = Array.isArray(names) ? names.find(item => bare(item?.emailAddress || item?.address || item?.email || '') === bare(email))?.displayName : names?.[message.sender] || names?.[email];
  const name = own || String(message.sender || '').split('<')[0].replaceAll('"', '').trim();
  return { email, name: name && name !== email ? name : '' };
}
const timeOf = message => Number(message.internalDate) || Date.parse(message.date || '') || 0;
const labelsOf = message => Array.isArray(message.labelIds) ? message.labelIds : [];
const day = (time, shift = 0) => new Date(time + shift * DAY).toISOString().slice(0, 10).replaceAll('-', '/');
const plain = value => String(value || '').replace(/\s+/g, ' ').trim().toLowerCase();

// The header block of a message given as it was sent. A header can go on over several lines.
export function headersOf(raw) {
  let text = String(raw || '');
  if (text && !/^[\w-]+:/m.test(text.slice(0, 2000))) text = Buffer.from(text, 'base64url').toString('latin1');
  const headers = {};
  for (const line of text.split(/\r?\n\r?\n/)[0].replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) { const at = line.indexOf(':'); if (at > 0) headers[line.slice(0, at).trim().toLowerCase()] ??= line.slice(at + 1).trim(); }
  return headers;
}

// Google's server reads days, not seconds. The exact times of a scan are kept and applied to what comes back.
export function searchOf(query) {
  let after = 0, before = Infinity;
  const text = String(query || '').replace(/\bafter:(\d{9,})\b/g, (_, seconds) => { after = Number(seconds) * 1000; return `after:${day(after, -1)}`; })
    .replace(/\bbefore:(\d{9,})\b/g, (_, seconds) => { before = Number(seconds) * 1000; return `before:${day(before, 2)}`; });
  const either = /\bOR\b|\{/.test(text.replace(/\([^()]*\)/g, ' ')), place = label => !either && new RegExp(`(?:^|\\s)in:${label}\\b`, 'i').test(text);
  const wants = place('sent') ? 'SENT' : place('inbox') ? 'INBOX' : '';
  // A thread is listed whole, so messages that are not what was searched for are left out here.
  return { text, fits: message => { const labels = labelsOf(message), at = timeOf(message); return !labels.includes('DRAFT') && (wants ? !labels.length || labels.includes(wants) : !labels.includes('SENT')) && (!at || (at >= after && at < before)); } };
}

export class GmailMcp extends MailGateway {
  constructor(google, { fetchImpl, meter = new RequestMeter(), now = Date.now } = {}) {
    super('Gmail MCP');
    Object.assign(this, { google, fetchImpl, meter, now });
    this.held = () => false;      // whether Google's question about reading an account with a tool waits for you (switch.mjs)
    this.summaries = new Map();   // what a search already told about a message, in memory only
    this.threads = new Map();     // long threads read whole, until they grow
  }

  // ---------- Requests ----------
  app(accountId) { const state = this.google.store?.read(), account = state?.accounts.find(item => item.id === accountId); return RequestMeter.app(state ? clientOf(state, account).clientId : ''); }
  sharing(accountId) { const state = this.google.store?.read(), app = this.app(accountId); return state ? state.accounts.filter(account => account.enabled !== false && RequestMeter.app(clientOf(state, account).clientId) === app).length : 1; }
  usedUp() { const at = new Date(this.meter.resetsAt()).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); return `Google allows a set number of requests a day, and today’s are used up. InboxPilot goes on by itself at ${at}.`; }
  spent(accountId) { return this.meter.left(this.app(accountId)) <= KEPT ? this.usedUp() : ''; }
  pace(accountId, { drafts = 0 } = {}) {
    const app = this.app(accountId);
    // Looking at a draft is one request; ten open ones are looked at every half hour, two every quarter.
    return { live: this.meter.every(app, this.sharing(accountId)), drafts: this.spent(accountId) ? Infinity : Math.max(15, drafts * 3) * 60000 };
  }
  client(accountId, { held = tool => this.held(accountId, tool) } = {}) {
    const app = this.app(accountId);
    return new McpClient({
      held,
      token: () => this.google.accessToken(accountId), expired: () => this.google.access?.delete(accountId),
      spend: cost => { if (this.meter.left(app) < cost) throw refused('RATE_LIMIT', this.usedUp()); this.meter.add(app, cost); },
      empty: () => this.meter.empty(app), ...(this.fetchImpl ? { fetchImpl: this.fetchImpl } : {}),
    });
  }
  // A read that shows nothing, to learn whether Google lets this account in here.
  async probe(accountId) { await this.client(accountId).callTool('search_threads', { query: 'in:inbox newer_than:1d', pageSize: 1, view: 'THREAD_VIEW_IDS_ONLY' }); return true; }

  // ---------- Google's question about reading ----------
  // A question counts for one exact call and for seven days, so it is fetched anew when you want to answer it. Null: Google
  // asks nothing here any more.
  async ask(accountId, { tool, args }) {
    try { await this.client(accountId, { held: () => false }).callTool(tool, args); return null; }
    catch (error) { if (error.code === 'READ_CONFIRMATION' && error.confirmation) return error.confirmation; throw error; }
  }
  async answer(accountId, { tool, args }, answer) { return this.client(accountId).callTool(tool, args, answer); }

  // ---------- Reading ----------
  remember(accountId, message, threadId) {
    const from = sender(message);
    this.summaries.set(`${accountId}:${message.id}`, { id: message.id, threadId: message.threadId || threadId || '', from: from.name ? `${from.name} <${from.email}>` : from.email, subject: message.subject || '', snippet: message.snippet || '', labels: labelsOf(message) });
    if (this.summaries.size > REMEMBERED) this.summaries.delete(this.summaries.keys().next().value);
  }
  // One page of a search: every message of the matching threads that is itself what was asked for, newest thread first.
  // Google lists at most five messages of a thread; a longer one is read whole, once for each time it grows.
  async search(accountId, query, pageToken = '', size = PAGE) {
    const mcp = this.client(accountId), { text, fits } = searchOf(query), found = [];
    const page = await mcp.callTool('search_threads', { query: text, pageSize: size, view: 'THREAD_VIEW_MINIMAL', ...(pageToken ? { pageToken } : {}) });
    for (const thread of page.threads || []) {
      let listed = thread.messages || [];
      const count = Number(thread.messageCount) || listed.length, key = `${accountId}:${thread.id}`;
      if (count > listed.length) {
        if (this.threads.get(key)?.count !== count) {
          const whole = await mcp.callTool('get_thread', { threadId: thread.id, messageFormat: 'MINIMAL' });
          this.threads.set(key, { count, messages: whole.messages || listed });
          if (this.threads.size > REMEMBERED / 10) this.threads.delete(this.threads.keys().next().value);
        }
        listed = this.threads.get(key).messages;
      }
      for (const message of [...listed].reverse()) if (message.id && fits(message)) { this.remember(accountId, message, thread.id); found.push({ ...message, threadId: message.threadId || thread.id }); }
    }
    return { messages: found, nextPageToken: page.nextPageToken || '' };
  }

  async listMessages(accountId, query, pageToken = '') {
    const { messages, nextPageToken } = await this.search(accountId, query, pageToken);
    return { messages: messages.map(({ id, threadId }) => ({ id, threadId })), ...(nextPageToken ? { nextPageToken } : {}) };
  }

  // A search brings the summaries with it, so sorting a scan usually asks nothing more.
  async messageSummary(accountId, id) {
    const key = `${accountId}:${id}`;
    if (!this.summaries.has(key)) this.remember(accountId, { id, ...await this.client(accountId).callTool('get_message', { messageId: id, messageFormat: 'MINIMAL' }) });
    return { ...this.summaries.get(key) };
  }

  // Attached files, calendar invitations included, cannot be opened this way: they are named, and marked `locked`. The
  // address for answers and the Message-ID stand only in a message's own headers, which Google gives for one without
  // files.
  async message(accountId, id, { quick = false } = {}) {
    const mcp = this.client(accountId), message = await mcp.callTool('get_message', { messageId: id, messageFormat: 'FULL_CONTENT' });
    const from = sender(message), attachments = (message.attachments || []).map(file => ({ name: file.filename || '', mimeType: file.mimeType || 'application/octet-stream', id: '', size: 0, locked: true }));
    const headers = quick || attachments.length ? {} : await mcp.callTool('get_message', { messageId: id, messageFormat: 'RAW' }).then(found => headersOf(found.raw), error => { if (error.refused && !['RATE_LIMIT', 'MCP_FORBIDDEN', 'MCP_API_DISABLED', 'READ_CONFIRMATION'].includes(error.code)) return {}; throw error; });
    return {
      id: message.id || id, threadId: message.threadId || '', subject: message.subject || '(No subject)', from: from.email, replyTo: address(headers['reply-to'] || '') || from.email, fromName: from.name,
      messageId: headers['message-id'] || '', receivedAt: new Date(timeOf(message) || this.now()).toISOString(),
      text: String(bestText(message.plaintextBody || '', message.htmlBody || '') || message.snippet || '').slice(0, 60000), calendars: [], attachments, ...(quick && !attachments.length ? { quick: true } : {}),
    };
  }

  async attachment() { throw new AppError('MAIL_UNSUPPORTED', 'Google does not let InboxPilot open attached files. Open this one in Gmail.'); }

  // New mail is found by a search; the mark is a time. Six hours are looked at again, for mail that arrived late.
  async startCursor() { return `t:${this.now()}`; }
  async changes(accountId, cursor) {
    const since = Number(/^t:(\d+)$/.exec(String(cursor))?.[1]) - OVERLAP, started = this.now();
    if (!Number.isFinite(since) || started - since > 7 * DAY) return null;
    const ids = new Set();
    let pageToken = '';
    for (let page = 0; page < 6; page++) {
      const { messages, nextPageToken } = await this.search(accountId, `in:inbox after:${Math.floor(since / 1000)}`, pageToken);
      for (const message of messages) ids.add(message.id);
      if (!nextPageToken) return { ids: [...ids], cursor: `t:${started}` };
      pageToken = nextPageToken;
    }
    return null;
  }

  // The message InboxPilot sent, by its recipient, subject and time: Gmail gives it a new Message-ID.
  async findSent(accountId, draftId, { to = '', subject = '', since = 0 } = {}) {
    if (!address(to)) return null;
    const { messages } = await this.search(accountId, `in:sent to:${address(to)}${since > 0 ? ` after:${Math.floor(since / 1000)}` : ''}`);
    const found = messages.find(message => plain(message.subject) === plain(subject));
    return found ? { id: found.id, threadId: found.threadId } : null;
  }
  async sentTo(accountId, to, days) {
    if (!address(to)) return [];
    const { messages } = await this.search(accountId, `in:sent to:${address(to)} newer_than:${days}d`);
    return messages.filter(message => !message.toRecipients || message.toRecipients.some(email => bare(email) === bare(to))).map(message => message.id);
  }
  // Not shown for a message with a file, which every application is: an answer is known by its sender.
  async messageIdOf() { return ''; }

  // ---------- Drafts ----------
  // Gmail's id for the stored version, and anyone else the draft goes to, are read back after every change.
  async stored(mcp, draft) {
    const now = await mcp.callTool('get_draft', { draftId: draft.id, messageFormat: 'METADATA_ONLY' });
    return { id: draft.id, messageId: now.messageId || '', threadId: now.threadId || draft.threadId || '', others: [...(now.ccRecipients || []), ...(now.bccRecipients || [])].map(email => address(email) || String(email)) };
  }
  fields(letter) { return { ...(letter.to ? { to: [letter.to] } : {}), subject: letter.subject, body: letter.body, ...(letter.html ? { htmlBody: letter.html } : {}) }; }
  files(letter) { return letter.files.length ? { attachments: letter.files.map(file => ({ filename: file.name, mimeType: file.mimeType, content: file.data })) } : {}; }

  async createDraft(accountId, raw, threadId = '', letter = null) {
    const mcp = this.client(accountId), answers = threadId && letter.replyTo;
    if (!answers) return this.stored(mcp, await mcp.callTool('create_draft', { ...this.fields(letter), ...this.files(letter) }));
    // Google adds the earlier email to the text of an answer. The letter is then written over it, so that the draft holds
    // exactly what you see in InboxPilot.
    const draft = await mcp.callTool('create_draft', { ...this.fields(letter), replyToMessageId: letter.replyTo });
    try { await mcp.callTool('update_draft', { draftId: draft.id, ...this.fields(letter), ...this.files(letter) }); return await this.stored(mcp, draft); }
    catch (error) { throw Object.assign(error, { draft: { id: draft.id, messageId: '', threadId: draft.threadId || threadId } }); }
  }
  // Files are always given again: Google takes out the ones that are not.
  async updateDraft(accountId, id, raw, threadId = '', letter = null) {
    const mcp = this.client(accountId);
    try { await mcp.callTool('update_draft', { draftId: id, ...this.fields(letter), ...this.files(letter) }); return await this.stored(mcp, { id, threadId }); }
    catch (error) { if (error.httpStatus === 404) return null; throw error; }
  }
  async draft(accountId, id) {
    let found;
    try { found = await this.client(accountId).callTool('get_draft', { draftId: id, messageFormat: 'FULL_CONTENT' }); }
    catch (error) { if (error.httpStatus === 404) return null; throw error; }
    const people = list => (list || []).map(email => address(email)).filter(Boolean);
    return {
      id, messageId: found.messageId || '', threadId: found.threadId || '', to: people(found.toRecipients), cc: people(found.ccRecipients), bcc: people(found.bccRecipients), subject: found.subject || '',
      body: found.htmlBody ? draftText(found.htmlBody) : String(found.plaintextBody || '').replace(/\r/g, '').trim(), attachments: null,
    };
  }
  // Only the drafts asked about are looked at, one small request each.
  async listDrafts(accountId, ids = null) {
    const mcp = this.client(accountId), drafts = [];
    for (const id of ids || []) {
      try { const found = await mcp.callTool('get_draft', { draftId: id, messageFormat: 'METADATA_ONLY' }); drafts.push({ id, messageId: found.messageId || '' }); }
      catch (error) { if (error.httpStatus !== 404) throw error; }
    }
    return { drafts, complete: !!ids };
  }
  async deleteDraft() { throw new AppError('MAIL_UNSUPPORTED', 'Google does not let InboxPilot delete a draft. Delete it in Gmail if you do not need it.'); }

  // ---------- Sending ----------
  async sendDraft(accountId, id, answer = null) { return this.client(accountId).callTool('send_message', { draftId: id }, answer); }
  async send(accountId, raw, threadId = '', letter = null, answer = null) {
    return this.client(accountId).callTool('send_message', { ...this.fields(letter), ...this.files(letter), ...(threadId ? { replyThreadId: threadId } : {}) }, answer);
  }
}
