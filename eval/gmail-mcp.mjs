// Google's Gmail MCP server, in memory, for tests and for trying InboxPilot without a Google account. It insists on what
// Google's insists on, behaves as its guide and its tool list say (searches by day and by thread, drafts without a list of
// files, Google's own question before an email goes out), and it is never part of a release.
import { GMAIL_MCP, MCP_VERSION } from '../src/mail/gmail-mcp.mjs';

const PREFIX = 'io.modelcontextprotocol/';
const dotless = email => { const [local, domain] = String(email).toLowerCase().split('@'); return `${local.replaceAll('.', '')}@${domain}`; };
const day = text => Date.parse(`${text.replaceAll('/', '-')}T00:00:00Z`);
export const CHOICES = [['ALLOW_ONCE', 'Allow once'], ['ALLOW_AUDIENCE_ALWAYS', 'Always allow for this recipient'], ['ALLOW_TOOL_ALWAYS', 'Always allow this tool'], ['DENY_ONCE', 'Don’t allow']];

const READING = [CHOICES[0], ['ALLOW_OWNER_ALWAYS', 'Always allow for this owner'], CHOICES[2], CHOICES[3]];

export class McpMailbox {
  // `asks` is what Google does before an email goes out: it asks, unless you allowed the tool for good. With `inside`, the
  // domain of a school or a company, it also asks before it shows an email from anywhere else.
  constructor({ messages = [], now = Date.now, asks = true, inside = '', refuse = null } = {}) {
    Object.assign(this, { now, asks, inside, refuse, count: 0, messages: messages.map(message => ({ to: [], labels: ['INBOX'], attachments: [], ...message })), drafts: new Map(), calls: [], forms: new Map(), allowed: new Set() });
    this.fetchImpl = (url, options) => this.answer(url, options);
  }
  get sent() { return this.messages.filter(message => message.labels.includes('SENT')); }
  named(name) { return this.calls.filter(call => call.name === name); }

  // The question Google has about this call: what it says, and what you may answer.
  question(name, args) {
    if (this.allowed.has(name)) return null;
    if (name === 'send_message') return this.asks ? ['InboxPilot wants to **send an email** to ' + this.recipients(args).join(', '), CHOICES] : null;
    const touched = !this.inside ? [] : name === 'get_message' ? this.messages.filter(message => message.id === args.messageId) : name === 'get_thread' ? this.messages.filter(message => message.threadId === args.threadId) : [];
    const outside = touched.filter(message => !message.from.endsWith(`@${this.inside}`));
    return outside.length ? ['InboxPilot wants to **read an email** from ' + outside[0].from, READING] : null;
  }

  async answer(url, options) {
    if (url !== GMAIL_MCP) throw new Error(`Only Google's Gmail MCP server may be asked, not ${url}`);
    const headers = new Headers(options.headers), body = JSON.parse(options.body), { params } = body;
    const say = (value, status = 200) => new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, ...value }), { status, headers: { 'Content-Type': 'application/json; charset=UTF-8' } });
    const meta = params._meta || {};
    if (options.method !== 'POST' || !headers.get('authorization') || meta[`${PREFIX}protocolVersion`] !== MCP_VERSION || !meta[`${PREFIX}clientCapabilities`]) return say({ error: { code: -32602, message: 'Missing or invalid _meta' } }, 400);
    if (headers.get('mcp-method') !== body.method || headers.get('mcp-protocol-version') !== MCP_VERSION || (params.name || '') !== (headers.get('mcp-name') || '')) return say({ error: { code: -32020, message: 'Header mismatch' } }, 400);
    this.calls.push({ name: params.name || body.method, arguments: params.arguments });
    if (this.refuse) return this.refuse(say);
    if (body.method !== 'tools/call') return say({ result: { tools: [] } });
    const fail = (message, extra = {}) => say({ result: { resultType: 'complete', isError: true, content: [{ type: 'text', text: message }], ...extra } });
    try {
      const question = this.question(params.name, params.arguments);
      if (question) {
        const bound = JSON.stringify([params.name, params.arguments]), form = this.forms.get(params.requestState), choice = params.inputResponses?.approval_choice;
        if (!form || form !== bound || !choice) {
          if (!meta[`${PREFIX}clientCapabilities`].elicitation?.form) return say({ error: { code: -32021, message: 'Use a client that supports form elicitation to perform this action.' } }, 400);
          const state = `form-${++this.count}`; this.forms.set(state, bound);
          return say({ result: { resultType: 'input_required', requestState: state, inputRequests: { approval_choice: { method: 'elicitation/create', params: { mode: 'form', message: question[0], requestedSchema: { type: 'object', properties: { approval_choice: { type: 'string', title: 'Allow this?', enum: question[1].map(item => item[0]), enumNames: question[1].map(item => item[1]) } }, required: ['approval_choice'] } } } } } });
        }
        this.forms.delete(params.requestState);
        const answer = choice.action === 'accept' ? choice.content.approval_choice : 'DENY_ONCE';
        if (answer === 'DENY_ONCE') return fail('Action canceled. The user declined the confirmation request.', { _meta: { 'google.com/error': { code: 400, status: 'FAILED_PRECONDITION', details: [{ reason: 'UserDeniedAction' }] } } });
        if (answer === 'ALLOW_TOOL_ALWAYS') this.allowed.add(params.name);
      }
      const result = this[params.name](params.arguments);
      return say({ result: { resultType: 'complete', structuredContent: result, content: [{ type: 'text', text: JSON.stringify(result) }] } });
    } catch (error) { return error.missing ? fail('Requested entity was not found.', { _meta: { 'google.com/error': { code: 404, status: 'NOT_FOUND' } } }) : fail(`Tool failed: ${error.message}`); }
  }
  recipients(args) { return args.draftId ? this.draftOf(args.draftId).to : args.to; }

  // ---------- Reading ----------
  matches(message, query) {
    for (const [, name, value] of query.matchAll(/\b(in|to|after|before|newer_than):(\S+)/g)) {
      if (name === 'in' && !message.labels.includes(value.toUpperCase())) return false;
      if (name === 'to' && !message.to.some(email => dotless(email) === dotless(value))) return false;
      if (['after', 'before'].includes(name) && !/^\d{4}\/\d\d\/\d\d$/.test(value)) throw new Error('Dates are YYYY/MM/DD');
      if (name === 'after' && message.at < day(value) || name === 'before' && message.at >= day(value)) return false;
      if (name === 'newer_than' && message.at < this.now() - Number.parseInt(value) * (value.endsWith('y') ? 365 : 1) * 86400000) return false;
    }
    return true;
  }
  // In a search Google leaves out the dots before the @.
  summary(message, plain = false) { const shown = plain ? email => email : dotless; return { id: message.id, snippet: message.text.slice(0, 150), subject: message.subject, sender: shown(message.from), toRecipients: message.to.map(shown), date: new Date(message.at).toISOString(), labelIds: message.labels, addressDisplayNames: message.name ? [{ emailAddress: shown(message.from), displayName: message.name }] : [] }; }
  search_threads({ query, pageSize = 20, pageToken = '0', view }) {
    const ids = [...new Set([...this.messages].sort((a, b) => b.at - a.at).filter(message => this.matches(message, query)).map(message => message.threadId))], from = Number(pageToken);
    const threads = ids.slice(from, from + pageSize).map(id => { const all = this.messages.filter(message => message.threadId === id).sort((a, b) => a.at - b.at); return view === 'THREAD_VIEW_IDS_ONLY' ? { id } : { id, messageCount: all.length, messages: all.slice(0, 5).map(message => this.summary(message)) }; });
    return { threads, ...(ids.length > from + pageSize ? { nextPageToken: String(from + pageSize) } : {}) };
  }
  get_thread({ threadId }) { return { id: threadId, messages: this.messages.filter(message => message.threadId === threadId).sort((a, b) => a.at - b.at).map(message => ({ ...this.summary(message), threadId })) }; }
  get_message({ messageId, messageFormat }) {
    const message = this.messages.find(item => item.id === messageId);
    if (!message) throw Object.assign(new Error('missing'), { missing: true });
    if (messageFormat === 'RAW') {
      if (message.attachments.length) throw new Error('INVALID_ARGUMENT: only body-only messages');
      return { raw: Buffer.from(`From: ${message.from}\r\nReply-To: ${message.replyTo || message.from}\r\nMessage-ID: <${message.id}@mail.example>\r\nSubject: x\r\n\r\n${message.text}`).toString('base64url') };
    }
    return { ...this.summary(message, true), threadId: message.threadId, ...(messageFormat === 'MINIMAL' ? {} : { plaintextBody: message.text, attachments: message.attachments.map((file, index) => ({ id: `file-${index}`, ...file })) }) };
  }

  // ---------- Drafts and sending ----------
  draftOf(id) { const draft = this.drafts.get(id); if (!draft) throw Object.assign(new Error('missing'), { missing: true }); return draft; }
  create_draft({ to = [], subject = '', body = '', attachments = [], replyToMessageId = '' }) {
    const id = `d-${++this.count}`, first = this.messages.find(message => message.id === replyToMessageId);
    this.drafts.set(id, { id, messageId: `v-${++this.count}`, threadId: first?.threadId || `t-${id}`, to, cc: [], subject, body: first ? `${body}\n\nOn an earlier day, someone wrote:\n> ${first.text}` : body, attachments });
    return { id, threadId: this.drafts.get(id).threadId, viewUrl: '' };
  }
  update_draft({ draftId, to, subject, body, attachments = [] }) {
    const draft = this.draftOf(draftId);
    Object.assign(draft, { messageId: `v-${++this.count}`, ...(to ? { to } : {}), ...(subject === undefined ? {} : { subject }), ...(body === undefined ? {} : { body }), attachments });
    return { id: draftId, threadId: draft.threadId };
  }
  get_draft({ draftId, messageFormat }) {
    const draft = this.draftOf(draftId), out = { id: draftId, messageId: draft.messageId, threadId: draft.threadId, toRecipients: draft.to, ccRecipients: draft.cc };
    return messageFormat === 'METADATA_ONLY' ? out : { ...out, subject: draft.subject, plaintextBody: draft.body, ...(draft.html ? { htmlBody: draft.html } : {}) };
  }
  // What you do in Gmail itself.
  edit(id, change) { Object.assign(this.draftOf(id), change, { messageId: `v-${++this.count}` }); }
  send_message({ draftId, to, subject, body, attachments = [], replyThreadId = '' }) {
    const draft = draftId ? this.draftOf(draftId) : { to, cc: [], subject, body, attachments, threadId: replyThreadId }, id = `s-${++this.count}`;
    if (draftId) this.drafts.delete(draftId);
    this.messages.push({ id, threadId: draft.threadId || `t-${id}`, from: 'me@example.com', to: draft.to, cc: draft.cc, subject: draft.subject, text: draft.body, at: this.now(), labels: ['SENT'], attachments: draft.attachments });
    return { id, threadId: draft.threadId || `t-${id}` };
  }
}
