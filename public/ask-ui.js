// Ask: a chat about your mail, and the place to say what InboxPilot should do (commands-ui.js shows the steps). Answers come
// from what InboxPilot has already read, as a sentence and a table or cards, each row linked to its source email. Conversations stay encrypted on this PC for 30 days and can be deleted.
(() => {
  const el = id => document.getElementById(id);
  const node = (tag, text, className) => { const item = document.createElement(tag); if (text !== undefined) item.textContent = text; if (className) item.className = className; return item; };
  let conversations = [], suggestions = [], current = '', sending = false, spoken = false;

  // The source email in Gmail: the exact message by its Message-ID, in the account that received it.
  function sourceLink(alertId) {
    const state = window.automationState || (typeof automationState !== 'undefined' ? automationState : null);
    const alert = state?.alerts?.find(item => item.id === alertId);
    if (!alert) return null;
    const account = state.accounts.find(item => item.id === alert.accountId);
    const rfc822 = String(alert.rfc822Id || '').replace(/^<|>$/g, ''), search = rfc822 ? `rfc822msgid:${rfc822}` : alert.subject;
    const link = node('a', 'Open email', 'ask-source');
    link.href = `https://mail.google.com/mail/u/?authuser=${encodeURIComponent(account?.email || '')}#search/${encodeURIComponent(search)}`;
    link.target = '_blank'; link.rel = 'noreferrer';
    return link;
  }

  function renderAnswer(message, place) {
    const box = node('div', undefined, 'ask-answer'), text = window.commandsUi.textOf(message, place.newest);
    if (text) box.append(node('p', text, 'ask-text'));
    if (message.table?.rows?.length) {
      const wrap = node('div', undefined, 'ask-table-wrap'), table = node('table', undefined, 'ask-table'), head = node('tr');
      for (const column of [...message.table.columns, 'Source']) head.append(node('th', column));
      table.append(node('thead')); table.tHead.append(head);
      const body = node('tbody');
      for (const row of message.table.rows) {
        const line = node('tr', undefined, row.struck ? 'struck' : '');
        row.cells.forEach((cell, index) => {
          const td = node('td');
          if (index === 0 && row.was) { const was = node('s', row.was); td.append(was, document.createTextNode(' '), node('span', cell)); } else td.textContent = cell;
          line.append(td);
        });
        const source = node('td'); const link = sourceLink(row.alertId); source.append(link || node('span', row.subject || '', 'meta')); if (link) link.title = row.subject || '';
        line.append(source); body.append(line);
      }
      table.append(body); wrap.append(table); box.append(wrap);
    }
    if (message.cards?.length) {
      const list = node('div', undefined, 'ask-cards');
      for (const card of message.cards) {
        const item = node('article', undefined, 'ask-card');
        item.append(node('h4', card.title));
        for (const line of card.lines || []) item.append(node('p', line));
        const link = sourceLink(card.alertId); if (link) item.append(link);
        list.append(item);
      }
      box.append(list);
    }
    box.append(...window.commandsUi.extras(message, place));
    return box;
  }

  // Only a new chat offers something to start with; once you talk, the space belongs to the conversation.
  function renderSuggestions() {
    const box = el('ask-suggestions'), own = suggestions.some(item => item.yours); box.hidden = !!current || sending || !suggestions.length; if (box.hidden) return;
    box.replaceChildren(node('span', own ? 'You often ask' : 'You can ask', 'suggestions-title'), ...suggestions.map(item => { const chip = node('button', item.label, 'ask-suggestion secondary'); chip.type = 'button'; chip.onclick = () => send(item.say); return chip; }));
  }
  // The history at the side can be put away to give the chat the whole width. The choice is kept in this window.
  const HISTORY = 'inboxpilot-ask-history';
  function showHistory(open) {
    el('ask-layout').classList.toggle('wide', !open); el('ask-side').inert = !open;
    el('ask-history').setAttribute('aria-expanded', String(open)); el('ask-history').querySelector('span').textContent = open ? 'Hide history' : 'Show history';
    try { localStorage.setItem(HISTORY, open ? 'open' : 'closed'); } catch { /* It holds until this window closes. */ }
  }
  function renderConversation() {
    const log = el('ask-log'); log.replaceChildren(); window.commandsUi.forget(); renderSuggestions();
    const conversation = conversations.find(item => item.id === current);
    if (!conversation) { log.append(node('p', 'Ask about your tests, deadlines, shortlists and drives, or say what to do, such as “Find the jobs that fit me and write the letters”. Nothing is sent before you confirm the list.', 'empty-note')); window.commandsUi.renderRunning(); return; }
    const { messages } = conversation;
    messages.forEach((message, index) => log.append(message.role === 'user' ? node('div', message.text, 'ask-question') : renderAnswer(message, { last: index === messages.length - 1, newest: !messages.slice(index + 1).some(later => later.commandId === message.commandId) })));
    log.scrollTop = log.scrollHeight; if (messages.at(-1)?.commandId) window.commandsUi.toQuestion(); window.commandsUi.renderRunning();
  }

  function renderList() {
    const list = el('ask-list'); list.replaceChildren();
    const filter = el('ask-search').value.trim().toLowerCase();
    for (const conversation of conversations.filter(item => !filter || item.title.toLowerCase().includes(filter) || item.messages.some(message => String(message.text).toLowerCase().includes(filter)))) {
      const row = node('div', undefined, `ask-item${conversation.id === current ? ' active' : ''}`);
      const open = node('button', conversation.title, 'ask-open'); open.type = 'button'; open.onclick = () => { current = conversation.id; renderList(); renderConversation(); };
      const remove = node('button', '×', 'ask-delete'); remove.type = 'button'; remove.title = 'Delete this conversation'; remove.setAttribute('aria-label', `Delete the conversation "${conversation.title}"`);
      remove.onclick = async () => { if (!await askUser({ title: 'Delete this conversation?', text: `“${conversation.title}” will be removed for good. Your emails are not affected.`, yes: 'Delete', danger: true })) return; try { ({ conversations, suggestions = [] } = await api('/api/ask/delete', { id: conversation.id })); if (current === conversation.id) current = ''; renderList(); renderConversation(); notify('Conversation deleted.'); } catch (error) { notify(friendlyError(error), true); } };
      row.append(open, remove); list.append(row);
    }
    if (!conversations.length) list.append(node('p', 'No conversations yet.', 'meta'));
  }

  async function send(question) {
    // Asking while you speak first writes down the rest of what you said.
    if (!question && window.voiceInput?.active() && !await window.voiceInput.finish()) return;
    if (question) window.voiceInput?.stop();
    window.quiet?.();
    const text = String(question || el('ask-input').value).trim();
    if (!text || sending) return;
    const byVoice = !question && spoken; spoken = false;
    sending = true; el('ask-send').disabled = true; el('ask-input').value = ''; renderSuggestions();
    const log = el('ask-log'); if (!current) log.replaceChildren();
    log.append(node('div', text, 'ask-question'), node('p', 'One moment…', 'ask-pending'));
    log.scrollTop = log.scrollHeight;
    try {
      // The service is told which list you had in front of you, so a "yes" can never mean another one.
      const result = await api('/api/ask', { conversationId: current, question: text, spoken: byVoice, seen: window.commandsUi.seen(current) });
      conversations = result.conversations; suggestions = result.suggestions || []; current = result.conversationId; window.commandsUi.take(result);
      renderList(); renderConversation();
      if (byVoice) window.commandsUi.spoken(result.answer);
      // A setting changed by a command: every form shows the new value, so that a later Save cannot bring the old one back.
      if (result.settings) await window.settingsChanged(); else if (result.moved) await loadAutomation(false);
      window.commandsUi.go(result.answer);
    } catch (error) {
      log.querySelector('.ask-pending')?.remove();
      log.append(node('p', typeof friendlyError === 'function' ? friendlyError(error) : error.message, 'review-warning'));
    } finally { sending = false; el('ask-send').disabled = false; renderSuggestions(); if (!el('ask-view').hidden) el('ask-input').focus(); }
  }

  async function load() {
    try { ({ conversations, suggestions = [] } = await api('/api/ask/list', {})); } catch { conversations = []; }
    if (!conversations.some(item => item.id === current)) current = '';
    renderList(); await window.commandsUi.poll(); renderConversation();
  }

  // For voice-ui.js and commands-ui.js: ask what stands in the box, or say something for you; open a conversation.
  window.askNow = () => send();
  window.askSay = text => send(text);
  window.askSpoken = () => { spoken = true; };
  window.askSource = sourceLink;
  window.askOpen = (id, only = false) => { const found = conversations.some(item => item.id === id); if (found && !only) { current = id; renderList(); renderConversation(); } return found; };
  // Opens Ask, on one conversation when it is named.
  window.askShow = async (id = '') => { showView('ask'); await load(); if (id) window.askOpen(id); };
  // Conversations belong to the account they were held under.
  document.addEventListener('account-chosen', () => { if (!sending) load(); });

  document.addEventListener('DOMContentLoaded', () => {
    if (!el('ask-view')) return;
    el('ask-tab').addEventListener('click', load);
    el('ask-new').onclick = () => { current = ''; renderList(); renderConversation(); el('ask-input').focus(); };
    el('ask-search').oninput = renderList;
    el('ask-send').onclick = () => send();
    // Corrected words are still what you said; an empty box starts afresh.
    el('ask-input').addEventListener('input', () => { if (!el('ask-input').value.trim()) spoken = false; });
    el('ask-input').addEventListener('keydown', event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); send(); } });
    let open = true; try { open = localStorage.getItem(HISTORY) !== 'closed'; } catch { /* Open it is. */ }
    showHistory(open); el('ask-history').onclick = () => showHistory(el('ask-layout').classList.contains('wide'));
  });
})();
