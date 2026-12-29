// Read-only check of Google's Gmail MCP server with each connected account of a data folder.
//   node scripts/gmail-mcp-check.mjs <data folder>        (set INBOXPILOT_PASSPHRASE when the folder is locked)
// Never point it at the folder the running app uses: work on a copy. It calls only tools that read, and prints
// counts and field names, never mail text.
import { openVault, openStore } from '../src/db/open.mjs';
import { GoogleClient } from '../src/google.mjs';
import { GmailMcp } from '../src/mail/gmail-mcp.mjs';

const directory = process.argv[2];
if (!directory) { console.error('Usage: node scripts/gmail-mcp-check.mjs <data folder>'); process.exit(2); }
const vault = await openVault(directory);
if (vault.locked) await vault.unlock(process.env.INBOXPILOT_PASSPHRASE || '');
const store = await openStore({ directory, vault });
const google = new GoogleClient(store);
const step = async (name, run) => {
  try { return { step: name, ok: true, ...(await run()) }; }
  catch (error) { return { step: name, ok: false, code: error.code || error.name, message: error.message }; }
};
try {
  const { accounts } = store.read();
  if (!accounts.length) throw new Error('No account is connected in this data folder.');
  for (const [index, account] of accounts.entries()) {
  console.log(`Account ${index + 1} of ${accounts.length}`);
  const mail = new GmailMcp(google), mcp = mail.client(account.id);
  const results = [
    await step('discover', async () => { const result = await mcp.discover(); return { server: result._meta?.['io.modelcontextprotocol/serverInfo'], versions: result.supportedVersions }; }),
    await step('tools/list', async () => ({ tools: (await mcp.listTools()).map(tool => tool.name).length })),
  ];
  const search = await step('search', async () => { const page = await mail.listMessages(account.id, 'newer_than:2d'); return { messages: page.messages.length, more: !!page.nextPageToken, first: page.messages[0]?.id }; });
  results.push(search);
  if (search.first) {
    results.push(await step('summary', async () => ({ fields: Object.entries(await mail.messageSummary(account.id, search.first)).filter(([, value]) => value !== '' && !(Array.isArray(value) && !value.length)).map(([key]) => key) })));
    results.push(await step('message', async () => { const message = await mail.message(account.id, search.first); return { textChars: message.text.length, attachments: message.attachments.length }; }));
  }
  for (const result of results) { delete result.first; console.log(JSON.stringify(result)); }
  }
} finally { google.close(); store.close(); }
