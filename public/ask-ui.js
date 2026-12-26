// Ask: a chat about your mail. Answers come from what InboxPilot has already read, as a sentence and a table or cards,
// each row linked to its source email. Conversations stay encrypted on this PC for 30 days and can be deleted.
(() => {
  const el = id => document.getElementById(id);
  const node = (tag, text, className) => { const item = document.createElement(tag); if (text !== undefined) item.textContent = text; if (className) item.className = className; return item; };
  let conversations = [], current = '', sending = false;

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

  function renderAnswer(message) {
    const box = node('div', undefined, 'ask-answer');
    box.append(node('p', message.text, 'ask-text'));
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
    return box;
  }

  function renderConversation() {
    const log = el('ask-log'); log.replaceChildren();
    const conversation = conversations.find(item => item.id === current);
    if (!conversation) { log.append(node('p', 'Ask about your tests, deadlines, shortlists and drives. Answers come only from the mail InboxPilot has read.', 'empty-note')); return; }
    for (const message of conversation.messages) log.append(message.role === 'user' ? node('div', message.text, 'ask-question') : renderAnswer(message));
    log.scrollTop = log.scrollHeight;
  }

  function renderList() {
    const list = el('ask-list'); list.replaceChildren();
    const filter = el('ask-search').value.trim().toLowerCase();
    for (const conversation of conversations.filter(item => !filter || item.title.toLowerCase().includes(filter) || item.messages.some(message => String(message.text).toLowerCase().includes(filter)))) {
      const row = node('div', undefined, `ask-item${conversation.id === current ? ' active' : ''}`);
      const open = node('button', conversation.title, 'ask-open'); open.type = 'button'; open.onclick = () => { current = conversation.id; renderList(); renderConversation(); };
      const remove = node('button', '×', 'ask-delete'); remove.type = 'button'; remove.title = 'Delete this conversation'; remove.setAttribute('aria-label', `Delete the conversation "${conversation.title}"`);
      remove.onclick = async () => { if (!await askUser({ title: 'Delete this conversation?', text: `“${conversation.title}” will be removed for good. Your emails are not affected.`, yes: 'Delete', danger: true })) return; try { ({ conversations } = await api('/api/ask/delete', { id: conversation.id })); if (current === conversation.id) current = ''; renderList(); renderConversation(); notify('Conversation deleted.'); } catch (error) { notify(friendlyError(error), true); } };
      row.append(open, remove); list.append(row);
    }
    if (!conversations.length) list.append(node('p', 'No conversations yet.', 'meta'));
  }

  async function send(question) {
    // Asking while you speak first writes down the rest of what you said.
    if (!question && window.voiceInput?.active() && !await window.voiceInput.finish()) return;
    if (question) window.voiceInput?.stop();
    const text = String(question || el('ask-input').value).trim();
    if (!text || sending) return;
    sending = true; el('ask-send').disabled = true; el('ask-input').value = '';
    const log = el('ask-log'); if (!current) log.replaceChildren();
    log.append(node('div', text, 'ask-question'), node('p', 'Looking through your mail…', 'ask-pending'));
    log.scrollTop = log.scrollHeight;
    try {
      const result = await api('/api/ask', { conversationId: current, question: text });
      conversations = result.conversations; current = result.conversationId;
      renderList(); renderConversation();
    } catch (error) {
      log.querySelector('.ask-pending')?.remove();
      log.append(node('p', typeof friendlyError === 'function' ? friendlyError(error) : error.message, 'review-warning'));
    } finally { sending = false; el('ask-send').disabled = false; el('ask-input').focus(); }
  }

  async function load() {
    try { ({ conversations } = await api('/api/ask/list', {})); } catch { conversations = []; }
    if (!conversations.some(item => item.id === current)) current = '';
    renderList(); renderConversation();
  }

  window.askNow = () => send();
  // Conversations belong to the account they were held under.
  document.addEventListener('account-chosen', () => { if (!sending) load(); });

  document.addEventListener('DOMContentLoaded', () => {
    if (!el('ask-view')) return;
    el('ask-tab').addEventListener('click', load);
    el('ask-new').onclick = () => { current = ''; renderList(); renderConversation(); el('ask-input').focus(); };
    el('ask-search').oninput = renderList;
    el('ask-send').onclick = () => send();
    el('ask-input').addEventListener('keydown', event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); send(); } });
    for (const chip of document.querySelectorAll('.ask-suggestion')) chip.onclick = () => send(chip.dataset.question || chip.textContent);
  });
})();
