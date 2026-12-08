import test from 'node:test';
import assert from 'node:assert/strict';
import { GmailMcp, McpClient, GMAIL_MCP, MCP_VERSION } from '../src/mail/gmail-mcp.mjs';
import { MAIL_METHODS, MailGateway } from '../src/mail/gateway.mjs';

const json = (value, status = 200, type = 'application/json; charset=UTF-8') => new Response(typeof value === 'string' ? value : JSON.stringify(value), { status, headers: { 'Content-Type': type } });

// A Gmail MCP server that insists on what Google's did on 8 December 2026, and answers tools from `tools`.
function fakeServer(tools = {}, { token = 'access-1' } = {}) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    assert.equal(url, GMAIL_MCP);
    assert.equal(options.method, 'POST');
    assert.equal(options.redirect, 'error');
    const headers = new Headers(options.headers), body = JSON.parse(options.body);
    calls.push({ method: body.method, name: body.params.name, arguments: body.params.arguments, authorization: headers.get('authorization') });
    if (headers.get('authorization') !== `Bearer ${token}`) return json({ jsonrpc: '2.0', id: body.id, error: { code: -32001, message: 'Unauthenticated' } }, 401);
    const meta = body.params._meta || {};
    if (meta['io.modelcontextprotocol/protocolVersion'] !== MCP_VERSION || !meta['io.modelcontextprotocol/clientCapabilities']) return json({ jsonrpc: '2.0', id: body.id, error: { code: -32602, message: 'Missing or invalid io.modelcontextprotocol/protocolVersion or io.modelcontextprotocol/clientCapabilities in _meta' } }, 400);
    if (headers.get('mcp-method') !== body.method || (body.method === 'tools/call' && headers.get('mcp-name') !== body.params.name) || headers.get('mcp-protocol-version') !== MCP_VERSION) return json({ jsonrpc: '2.0', id: body.id, error: { code: -32020, message: 'Header mismatch' } }, 400);
    assert.match(headers.get('accept'), /application\/json/);
    assert.match(headers.get('accept'), /text\/event-stream/);
    if (body.method === 'server/discover') return json({ jsonrpc: '2.0', id: body.id, result: { resultType: 'complete', supportedVersions: [MCP_VERSION], _meta: { 'io.modelcontextprotocol/serverInfo': { name: 'gmailmcp' } } } });
    if (body.method === 'tools/list') return json({ jsonrpc: '2.0', id: body.id, result: { tools: Object.keys(tools).map(name => ({ name })) } });
    const answer = tools[body.params.name](body.params.arguments);
    return answer instanceof Response ? answer : json({ jsonrpc: '2.0', id: body.id, result: { resultType: 'complete', structuredContent: answer, content: [{ type: 'text', text: JSON.stringify(answer) }] } });
  };
  return { fetchImpl, calls };
}
const fakeGoogle = (tokens = ['access-1']) => {
  const google = { issued: 0, access: new Map([['a1', {}]]), accessToken: async () => tokens[Math.min(google.issued++, tokens.length - 1)] };
  return google;
};

test('every request carries what Google\'s Gmail MCP server insists on', async () => {
  const { fetchImpl, calls } = fakeServer({ search_threads: () => ({ threads: [] }) });
  const mcp = new McpClient({ token: async () => 'access-1', fetchImpl });
  const discovered = await mcp.discover();
  assert.equal(discovered._meta['io.modelcontextprotocol/serverInfo'].name, 'gmailmcp');
  assert.deepEqual((await mcp.listTools()).map(tool => tool.name), ['search_threads']);
  assert.deepEqual(await mcp.callTool('search_threads', { query: 'x' }), { threads: [] });
  assert.deepEqual(calls.map(call => call.method), ['server/discover', 'tools/list', 'tools/call']);
});

test('a search lists every message of the matching threads, newest first, and reads a long thread whole', async () => {
  const { fetchImpl, calls } = fakeServer({
    search_threads: args => ({
      threads: [
        { id: 't1', messageCount: 2, messages: [{ id: 'm1' }, { id: 'm2' }] },
        { id: 't2', messageCount: 7, messages: ['a', 'b', 'c', 'd', 'e'].map(id => ({ id })) },
      ],
      ...(args.pageToken ? {} : { nextPageToken: 'next' }),
    }),
    get_thread: args => ({ id: args.threadId, messages: ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(id => ({ id, threadId: args.threadId })) }),
  });
  const mail = new GmailMcp(fakeGoogle(), { fetchImpl });
  const page = await mail.listMessages('a1', 'newer_than:2d');
  assert.deepEqual(page.messages.map(message => message.id), ['m2', 'm1', 'g', 'f', 'e', 'd', 'c', 'b', 'a']);
  assert.equal(page.messages[0].threadId, 't1');
  assert.equal(page.nextPageToken, 'next');
  assert.deepEqual(calls[0].arguments, { query: 'newer_than:2d', pageSize: 50, view: 'THREAD_VIEW_IDS_ONLY' });
  assert.deepEqual(calls[1].arguments, { threadId: 't2', messageFormat: 'METADATA_ONLY' });
  const last = await mail.listMessages('a1', 'newer_than:2d', 'next');
  assert.equal(last.nextPageToken, undefined);
  assert.equal(calls.at(-2).arguments.pageToken, 'next');
});

test('summaries and messages arrive in the shapes the rest of InboxPilot reads', async () => {
  const { fetchImpl, calls } = fakeServer({
    get_message: args => args.messageFormat === 'MINIMAL'
      ? { id: args.messageId, threadId: 't1', sender: 'hr@example.com', addressDisplayNames: { 'hr@example.com': 'Example HR' }, subject: 'Interview', snippet: 'Hello', labelIds: ['INBOX', 'IMPORTANT'] }
      : { id: args.messageId, threadId: 't1', sender: 'Example HR <HR@example.com>', subject: '', date: '2026-12-08T10:00:00Z', plaintextBody: 'Body text', attachments: [{ id: 'att-1', partId: '1', filename: 'jd.pdf', mimeType: 'application/pdf' }] },
  });
  const mail = new GmailMcp(fakeGoogle(), { fetchImpl });
  assert.deepEqual(await mail.messageSummary('a1', 'm1'), { id: 'm1', threadId: 't1', from: 'Example HR <hr@example.com>', subject: 'Interview', snippet: 'Hello', labels: ['INBOX', 'IMPORTANT'] });
  const message = await mail.message('a1', 'm1');
  assert.deepEqual(message, {
    id: 'm1', threadId: 't1', subject: '(No subject)', from: 'hr@example.com', replyTo: 'hr@example.com', fromName: 'Example HR', messageId: '',
    receivedAt: '2026-12-08T10:00:00.000Z', text: 'Body text', calendars: [], attachments: [{ name: 'jd.pdf', mimeType: 'application/pdf', id: 'att-1', size: 0 }],
  });
  assert.deepEqual(calls.map(call => call.arguments.messageFormat), ['MINIMAL', 'PLAIN_TEXT']);
});

test('an expired access token is renewed once; Google\'s refusals say what to do', async () => {
  const { fetchImpl, calls } = fakeServer({ search_threads: () => ({ threads: [{ id: 't9', messages: [{ id: 'm9' }] }] }) }, { token: 'access-2' });
  const google = fakeGoogle(['access-1', 'access-2']);
  const mail = new GmailMcp(google, { fetchImpl });
  assert.deepEqual(await mail.findSent('a1', 'draft-1'), { id: 'm9', threadId: 't9' });
  assert.deepEqual(calls.map(call => call.authorization), ['Bearer access-1', 'Bearer access-2']);
  assert.equal(calls[1].arguments.query, 'in:sent rfc822msgid:draft-1@ollama-mail.local');
  assert.equal(google.access.has('a1'), false, 'the refused token is forgotten');

  const disabled = 'Gmail MCP API has not been used in project 123 before or it is disabled. Enable it by visiting https://console.developers.google.com/apis/api/gmailmcp.googleapis.com/overview?project=123 then retry.';
  const refuse = response => new McpClient({ token: async () => 'access-1', fetchImpl: async () => response });
  await assert.rejects(refuse(json({ jsonrpc: '2.0', id: 1, result: { resultType: 'complete', isError: true, content: [{ type: 'text', text: disabled }] } }, 403)).callTool('search_threads', {}),
    { code: 'MCP_API_DISABLED', message: /overview\?project=123\), wait a few minutes/ });
  await assert.rejects(refuse(json({ jsonrpc: '2.0', id: 1, result: { isError: true, content: [{ type: 'text', text: 'The caller does not have permission' }] } }, 403)).callTool('search_threads', {}),
    { code: 'MCP_FORBIDDEN', message: /AI-powered agent/ });
  await assert.rejects(refuse(json({ jsonrpc: '2.0', id: 1, result: { resultType: 'input_required', inputRequests: { approval_choice: {} }, requestState: 's' } })).callTool('send_message', {}), { code: 'MAIL_CONFIRMATION' });
  await assert.rejects(refuse(json({ jsonrpc: '2.0', id: 1, error: { code: -32021, message: 'Use a client that supports form elicitation to perform this action.' } }, 400)).callTool('send_message', {}), { code: 'MAIL_CONFIRMATION' });
  await assert.rejects(refuse(json({ jsonrpc: '2.0', id: 1, error: { code: 429, message: 'Quota exceeded' } }, 429)).callTool('search_threads', {}), { code: 'RATE_LIMIT' });
  await assert.rejects(new McpClient({ token: async () => 'x', fetchImpl: async () => { throw new TypeError('fetch failed'); } }).discover(), { code: 'GOOGLE_OFFLINE' });
});

test('an answer streamed as server-sent events is read', async () => {
  const stream = 'event: message\ndata: {"jsonrpc":"2.0","id":1,"result":{"resultType":"complete","structuredContent":{"threads":[]}}}\n\n';
  const mcp = new McpClient({ token: async () => 'x', fetchImpl: async () => json(stream, 200, 'text/event-stream') });
  assert.deepEqual(await mcp.callTool('search_threads', {}), { threads: [] });
});

test('Gmail MCP says plainly that it cannot download attachments or send without Google\'s confirmation form', async () => {
  const mail = new GmailMcp(fakeGoogle(), { fetchImpl: async () => assert.fail('no request expected') });
  for (const method of MAIL_METHODS) assert.equal(typeof mail[method], 'function', method);
  assert.ok(mail instanceof MailGateway);
  await assert.rejects(mail.attachment('a1', 'm1', 'att-1'), { code: 'MAIL_UNSUPPORTED', message: 'Gmail MCP has no tool that downloads attachments.' });
  await assert.rejects(mail.send('a1', 'cmF3'), { code: 'MAIL_UNSUPPORTED', message: /confirmation in Google's own form/ });
});
