import { readFileSync } from 'node:fs';
import { AppError } from '../errors.mjs';
import { address } from '../mail.mjs';
import { MailGateway } from './gateway.mjs';

// Gmail through Google's Gmail MCP server, which Google wants AI tools to use from 1 February 2027 (plan 4.3). Not
// switched on yet: the Phase 0 spike (docs/research/gmail-mcp-spike.md) found what it can and cannot do.
//
// The server is stateless Streamable HTTP: one JSON-RPC request per POST and no `initialize`. On 8 December 2026 it
// refused requests whose `_meta` lacked the protocol version and client capabilities (-32602), and requests whose
// headers did not repeat the JSON-RPC method and tool name (-32020 "Header mismatch").
export const GMAIL_MCP = 'https://gmailmcp.googleapis.com/mcp/v1';
export const MCP_VERSION = '2026-07-28';
const VERSION = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version;
const PAGE = 50, THREAD_PREVIEW = 5, TIMEOUT = 30_000;

// The last JSON-RPC message of an SSE stream, or the JSON body.
async function readBody(response) {
  let text = await response.text();
  if ((response.headers.get('content-type') || '').includes('text/event-stream')) {
    const events = text.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).trim()).filter(Boolean);
    text = events.at(-1) || '';
  }
  try { return text ? JSON.parse(text) : null; } catch { return null; }
}

// Google's own wording, made into something a person can act on.
function refusal(text, status) {
  const enable = String(text).match(/https:\/\/console\.developers\.google\.com\/apis\/api\/gmailmcp\.googleapis\.com\/overview\?project=\d+/);
  if (enable) return new AppError('MCP_API_DISABLED', `Turn on the Gmail MCP API in the Google Cloud project of this account's Google app (${enable[0]}), wait a few minutes and try again.`, 502);
  if (status === 401 || status === 403) return new AppError('MCP_FORBIDDEN', 'Google refused the Gmail MCP request. The Google app must have "Use this client for an AI-powered agent" ticked and the Gmail MCP API turned on.', 502);
  if (status === 429) return new AppError('RATE_LIMIT', 'Gmail MCP asked InboxPilot to slow down. It will try again later.', 502);
  return new AppError('GOOGLE_API', `Gmail MCP could not do this${status ? ` (HTTP ${status})` : ''}.`, 502);
}
const confirmationNeeded = () => new AppError('MAIL_CONFIRMATION', 'Google asks for a confirmation in its own form before this action, which InboxPilot cannot show yet.', 409);

export class McpClient {
  // `token()` gives an access token, and `expired()` forgets it after a 401 so the next one is fresh.
  constructor({ token, expired = () => {}, endpoint = GMAIL_MCP, fetchImpl = (...args) => globalThis.fetch(...args) }) {
    Object.assign(this, { token, expired, endpoint, fetch: fetchImpl, id: 0 });
  }

  meta() {
    return {
      'io.modelcontextprotocol/protocolVersion': MCP_VERSION,
      'io.modelcontextprotocol/clientInfo': { name: 'InboxPilot', version: VERSION },
      // No form elicitation yet: a call that needs a confirmation is refused rather than shown.
      'io.modelcontextprotocol/clientCapabilities': {},
    };
  }

  async rpc(method, params = {}, retryAuth = true) {
    const headers = {
      Authorization: `Bearer ${await this.token()}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': MCP_VERSION, 'Mcp-Method': method, ...(params.name ? { 'Mcp-Name': params.name } : {}),
    };
    let response;
    try { response = await this.fetch(this.endpoint, { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: ++this.id, method, params: { ...params, _meta: this.meta() } }), signal: AbortSignal.timeout(TIMEOUT), redirect: 'error' }); }
    catch (error) { if (error instanceof AppError) throw error; throw new AppError('GOOGLE_OFFLINE', 'Gmail MCP did not return a response.', 503); }
    if (response.status === 401 && retryAuth) { await response.body?.cancel?.(); this.expired(); return this.rpc(method, params, false); }
    const body = await readBody(response);
    if (body?.error) {
      if (body.error.code === -32021) throw confirmationNeeded();
      throw refusal(body.error.message, response.status);
    }
    const result = body?.result;
    if (!result) throw refusal('', response.status);
    if (result.resultType === 'input_required') throw confirmationNeeded();
    if (result.isError) throw refusal((result.content || []).map(part => part.text || '').join(' '), response.status);
    return result;
  }

  async discover() { return this.rpc('server/discover'); }
  async listTools() { return (await this.rpc('tools/list')).tools || []; }

  async callTool(name, args) {
    const result = await this.rpc('tools/call', { name, arguments: args });
    if (result.structuredContent) return result.structuredContent;
    const text = (result.content || []).find(part => part.type === 'text')?.text;
    try { return text ? JSON.parse(text) : {}; } catch { throw refusal('', 0); }
  }
}

// What the parsed REST message (mail.mjs parseMessage) holds, from Gmail MCP's message.
function sender(message) {
  const email = address(message.sender || '') || '';
  const names = message.addressDisplayNames;
  const name = (Array.isArray(names) ? names.find(item => address(item?.address || item?.email || '') === email)?.displayName : names?.[message.sender] || names?.[email]) || String(message.sender || '').split('<')[0].replaceAll('"', '').trim();
  return { email, name: name && name !== email ? name : '' };
}

export class GmailMcp extends MailGateway {
  constructor(google, { fetchImpl } = {}) {
    super('Gmail MCP');
    this.google = google;
    this.fetchImpl = fetchImpl;
  }

  client(accountId) {
    return new McpClient({ token: () => this.google.accessToken(accountId), expired: () => this.google.access?.delete(accountId), ...(this.fetchImpl ? { fetchImpl: this.fetchImpl } : {}) });
  }

  // Gmail MCP searches threads, not messages, and lists at most five messages of each. A longer thread is read whole.
  // Every message of a matching thread is returned, also ones the search alone would not have matched.
  async listMessages(accountId, query, pageToken = '') {
    const mcp = this.client(accountId);
    const page = await mcp.callTool('search_threads', { query, pageSize: PAGE, view: 'THREAD_VIEW_IDS_ONLY', ...(pageToken ? { pageToken } : {}) });
    const messages = [];
    for (const thread of page.threads || []) {
      let listed = thread.messages || [];
      if (Number(thread.messageCount) > listed.length && listed.length >= THREAD_PREVIEW) listed = (await mcp.callTool('get_thread', { threadId: thread.id, messageFormat: 'METADATA_ONLY' })).messages || listed;
      for (const message of [...listed].reverse()) messages.push({ id: message.id, threadId: message.threadId || thread.id });
    }
    return { messages, ...(page.nextPageToken ? { nextPageToken: page.nextPageToken } : {}) };
  }

  async messageSummary(accountId, id) {
    const message = await this.client(accountId).callTool('get_message', { messageId: id, messageFormat: 'MINIMAL' });
    const from = sender(message);
    return { id: message.id || id, threadId: message.threadId || '', from: from.name ? `${from.name} <${from.email}>` : from.email, subject: message.subject || '', snippet: message.snippet || '', labels: Array.isArray(message.labelIds) ? message.labelIds : [] };
  }

  // Gmail MCP gives no Reply-To or Message-ID header and cannot download attachments, so replies go to the sender, a
  // reply cannot name the message it answers, and calendar invitations are not read.
  async message(accountId, id) {
    const message = await this.client(accountId).callTool('get_message', { messageId: id, messageFormat: 'PLAIN_TEXT' });
    const from = sender(message), received = Date.parse(message.date || '') || Number(message.internalDate) || Date.now();
    return {
      id: message.id || id, threadId: message.threadId || '', subject: message.subject || '(No subject)', from: from.email, replyTo: from.email, fromName: from.name,
      messageId: '', receivedAt: new Date(received).toISOString(), text: String(message.plaintextBody || message.snippet || '').slice(0, 60000), calendars: [],
      attachments: (message.attachments || []).map(file => ({ name: file.filename || '', mimeType: file.mimeType || 'application/octet-stream', id: file.id || '', size: 0 })),
    };
  }

  async attachment() { throw new AppError('MAIL_UNSUPPORTED', 'Gmail MCP has no tool that downloads attachments.'); }

  // Google decides for each send whether you confirm it in its own form; InboxPilot cannot show that form yet.
  async send() { throw new AppError('MAIL_UNSUPPORTED', 'Gmail MCP sends only after a confirmation in Google\'s own form, which InboxPilot cannot show yet.'); }

  // Gmail MCP shows no Message-ID, so the newest message of the matching thread stands for the sent one.
  async findSent(accountId, draftId) {
    const page = await this.client(accountId).callTool('search_threads', { query: `in:sent rfc822msgid:${draftId}@ollama-mail.local`, pageSize: 1, view: 'THREAD_VIEW_IDS_ONLY' });
    const thread = page.threads?.[0], message = thread?.messages?.at(-1);
    return message ? { id: message.id, threadId: message.threadId || thread.id } : null;
  }
}
