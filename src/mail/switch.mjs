import { AppError } from '../errors.mjs';
import { MailGateway } from './gateway.mjs';

// Which way an account's mail goes: through Google's Gmail MCP server, or through Gmail's REST API.
//
// From 1 February 2027 Google allows AI tools the first way only. Until then an account changes over as soon as its Google
// app is set up for it, and REST still does what the new way cannot: attached files, Gmail's history of changes, and what a
// draft holds. From that day REST is not used for Gmail at all, whatever the settings say.
export const RULES_FROM = Date.UTC(2027, 1, 1, 8);   // midnight in California
const RETRY = 6 * 3600000;
const ALLOWED_DAYS = 90;             // Google forgets an “Always allow” after this many
// What is wrong with the Google app, not with the request: these show the steps to put it right.
export const SETUP = new Set(['MCP_API_DISABLED', 'MCP_FORBIDDEN']);
// Until the date, what REST does although an account has changed over.
const GAPS = new Set(['attachment', 'draft', 'listDrafts', 'deleteDraft', 'startCursor', 'messageIdOf']);
// Until the date, what REST does over again when the new way fails: a read, or a change that leaves the same draft when it is
// made twice. A send is never in here. These errors would be the same either way.
const AGAIN = new Set(['listMessages', 'messageSummary', 'message', 'findSent', 'sentTo', 'updateDraft']);
const SAME = new Set(['AUTH_REVOKED', 'ACCOUNT_MISSING', 'GOOGLE_OFFLINE', 'EGRESS_BLOCKED', 'CANCELLED']);
// Expected, so App health does not hear of them: REST does it, and nothing went wrong.
const QUIET = new Set(['RATE_LIMIT', 'READ_CONFIRMATION']);

export class MailSwitch extends MailGateway {
  // `trouble(method, error)` hears of every call the new way could not do and REST did instead, for App health.
  constructor({ store, google, rest, mcp, now = Date.now, only = process.env.INBOXPILOT_MCP_ONLY === '1', trouble = () => {} }) {
    super('Gmail');
    Object.assign(this, { store, google, rest, mcp, now, only, trouble });
    this.checking = new Map();
    this.forms = new Map();       // Google's question about reading an account, while you look at it
    // Until the date, what Google has a question about is read through REST at once instead of being asked for each time.
    if (mcp) mcp.held = (id, tool) => !this.strict() && !!this.account(id)?.asks?.[tool];
  }

  account(id) { return this.store.peek(state => { const { mcp = null } = state.accounts.find(item => item.id === id) || {}; return mcp && { ...mcp }; }); }
  strict() { return this.only || this.now() >= RULES_FROM; }
  way(id) { return this.strict() || this.account(id)?.ready ? 'mcp' : 'rest'; }

  // Remembers whether Google lets this account in the new way, for its card under Accounts & schedules.
  async mark(id, code = '') {
    const before = this.account(id);
    if (before && before.ready === !code && before.code === code && this.now() - +new Date(before.at) < RETRY / 2) return;
    await this.store.update(state => { const account = state.accounts.find(item => item.id === id); if (account) account.mcp = { ...account.mcp, ready: !code, code, at: new Date(this.now()).toISOString() }; });
  }
  change(id, change) { return this.store.update(state => { const account = state.accounts.find(item => item.id === id); if (account?.mcp) change(account.mcp); }); }

  // ---------- Google's question about reading ----------
  // In the account of a school or a company Google may want your OK before it shows InboxPilot an email from outside. Kept
  // is one call that Google asked about, so that you can answer when you like; the answer is always your own click.
  async noted(id, { tool, args }) { if (this.account(id) && !this.account(id).asks?.[tool]) await this.change(id, mcp => { mcp.asks = { ...mcp.asks, [tool]: args }; delete mcp.reads; delete mcp.told; }); }
  async settled(id, tool, reads = null) {
    await this.change(id, mcp => { const { [tool]: _, ...asks } = mcp.asks || {}; if (Object.keys(asks).length) mcp.asks = asks; else delete mcp.asks; if (reads) mcp.reads = reads; });
  }
  opened(id, question, { message, title, options, state }) { this.forms.set(id, { ...question, options, state }); return { message, title, options }; }
  // The question as Google words it now, or null when Google asks nothing any more.
  async question(id) {
    this.forms.delete(id);
    for (const [tool, args] of Object.entries(this.account(id)?.asks || {})) {
      // An email that is gone cannot be asked about. The next one from outside brings the question back.
      const form = await this.mcp.ask(id, { tool, args }).catch(error => { if (error.httpStatus === 404) return null; throw error; });
      if (form) return this.opened(id, { tool, args }, form);
      await this.settled(id, tool);
    }
    return null;
  }
  // Your answer, one of those Google offers. After an “Always allow” the next question follows at once, if there is one.
  async answer(id, choice) {
    const form = this.forms.get(id), option = form?.options.find(item => item.value === choice);
    if (!form) throw new AppError('GOOGLE_QUESTION', 'Google’s question is no longer open. Choose Answer Google again.');
    if (!option) throw new AppError('GOOGLE_QUESTION', 'Choose one of the answers Google offers.');
    this.forms.delete(id);
    let given = null;
    try { given = await this.mcp.answer(id, form, { state: form.state, choice }); }
    catch (error) {
      if (error.code === 'READ_CONFIRMATION' && error.confirmation) return { google: this.opened(id, { tool: form.tool, args: form.args }, error.confirmation) };
      if (error.code !== 'MAIL_DENIED') throw error;
    }
    if (!/^ALLOW/.test(choice)) return { denied: true };
    if (!/ALWAYS/.test(choice)) return { once: true };
    await this.settled(id, form.tool, /TOOL_ALWAYS/.test(choice) ? { label: option.label, until: new Date(this.now() + ALLOWED_DAYS * 86400000).toISOString() } : null);
    // Long conversations are read in another way, which has a question of its own.
    if (form.tool === 'get_message' && given?.threadId) await this.noted(id, { tool: 'get_thread', args: { threadId: given.threadId, messageFormat: 'MINIMAL' } });
    return { label: option.label, google: await this.question(id).catch(() => null) };
  }
  // Tries the new way once. `again` is your click on Check again: a fresh sign-in is used, so that a change in Google Cloud
  // counts at once.
  check(id, { again = false } = {}) {
    if (this.checking.has(id)) return this.checking.get(id);
    const work = (async () => {
      const known = this.account(id);
      if (!again && known && (known.ready || this.now() - +new Date(known.at) < RETRY)) return known;
      if (again) this.google.access?.delete(id);
      try { await this.mcp.probe(id); await this.mark(id); }
      catch (error) { if (!SETUP.has(error.code)) { if (again) throw error; return known; } await this.mark(id, error.code); }
      return this.account(id);
    })().finally(() => this.checking.delete(id));
    this.checking.set(id, work);
    return work;
  }

  // Every connected account that is not in the new way yet.
  async checkAll() { for (const id of this.store.peek(state => state.accounts.filter(account => account.enabled !== false && account.tokens?.refresh_token && !account.mcp?.ready).map(account => account.id))) await this.check(id).catch(() => {}); }

  // `via(way)` hears which way served the call.
  async run(method, id, args, via = () => {}) {
    const rest = () => { via('rest'); return this.rest[method](id, ...args); };
    if (!this.strict() && (this.way(id) === 'rest' || GAPS.has(method))) return rest();
    try {
      const result = await this.mcp[method](id, ...args);
      via('mcp');
      if (this.strict() && !this.account(id)?.ready) await this.mark(id);
      return result;
    } catch (error) {
      if (SETUP.has(error.code)) await this.mark(id, error.code);
      if (error.question) await this.noted(id, error.question);
      // Never after a send that may have gone out, and never around a question of Google's.
      if (!this.strict() && (SETUP.has(error.code) || QUIET.has(error.code))) return rest();
      if (!this.strict() && this.again(method, error)) { this.trouble(method, error); return rest(); }
      throw error;
    }
  }

  again(method, error) {
    if (SAME.has(error.code) || error.httpStatus === 404) return false;
    return AGAIN.has(method) || (method === 'createDraft' && !!error.refused && !error.draft);
  }

  // A search is continued the way it was begun, because the two ways number their pages differently. One begun through REST
  // before the date starts again after it, and one that the new way cannot go on with starts again through REST.
  async listMessages(id, query, pageToken = '') {
    const [, begun, own] = /^(mcp|rest):([\s\S]*)$/.exec(pageToken) || [null, pageToken ? 'rest' : '', pageToken];
    let way = begun, page;
    if (begun === 'mcp') {
      try { page = await this.mcp.listMessages(id, query, own); }
      catch (error) {
        if (error.question) await this.noted(id, error.question);
        if (this.strict() || !(SETUP.has(error.code) || QUIET.has(error.code) || this.again('listMessages', error))) throw error;
        if (!QUIET.has(error.code)) this.trouble('listMessages', error);
        page = await this.rest.listMessages(id, query, ''); way = 'rest';
      }
    }
    else if (begun === 'rest' && !this.strict()) page = await this.rest.listMessages(id, query, own);
    else page = await this.run('listMessages', id, [query, ''], used => { way = used; });
    return page.nextPageToken ? { ...page, nextPageToken: `${way}:${page.nextPageToken}` } : page;
  }
  messageSummary(id, ...args) { return this.run('messageSummary', id, args); }
  async message(id, ...args) {
    const message = await this.run('message', id, args);
    return !this.strict() && message.attachments.some(file => file.locked) ? this.rest.message(id, ...args) : message;
  }
  attachment(id, ...args) { return this.run('attachment', id, args); }
  send(id, ...args) { return this.run('send', id, args); }
  findSent(id, ...args) { return this.run('findSent', id, args); }
  sentTo(id, ...args) { return this.run('sentTo', id, args); }
  messageIdOf(id, ...args) { return this.run('messageIdOf', id, args); }
  createDraft(id, ...args) { return this.run('createDraft', id, args); }
  updateDraft(id, ...args) { return this.run('updateDraft', id, args); }
  draft(id, ...args) { return this.run('draft', id, args); }
  listDrafts(id, ...args) { return this.run('listDrafts', id, args); }
  deleteDraft(id, ...args) { return this.run('deleteDraft', id, args); }
  sendDraft(id, ...args) { return this.run('sendDraft', id, args); }
  startCursor(id) { return this.run('startCursor', id, []); }
  // A mark of the other way cannot be followed: null has a search take its place, which leaves a new mark.
  async changes(id, cursor) {
    if (/^t:/.test(String(cursor))) return this.strict() ? this.run('changes', id, [cursor]) : null;
    return this.strict() ? null : this.rest.changes(id, cursor);
  }
  pace(id, options) { return this.strict() ? this.mcp.pace(id, options) : { live: 0, drafts: 0 }; }
  spent(id) { return this.strict() ? this.mcp.spent(id) : ''; }
}
