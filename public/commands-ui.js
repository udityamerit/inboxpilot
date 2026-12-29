// Commands in Ask: the steps of what you asked for, the list you confirm, stop and undo, and the routines you saved. The
// service does the work and keeps the state; this file shows it. Uses the page's shared helpers (api, notify, askUser).
(() => {
  const el = id => document.getElementById(id);
  const node = (tag, text, className) => { const item = document.createElement(tag); if (text !== undefined) item.textContent = text; if (className) item.className = className; return item; };
  const button = (label, fn, style = 'secondary') => { const item = node('button', label, style); item.type = 'button'; item.onclick = async () => { item.disabled = true; try { await fn(); } catch (error) { notify(friendlyError(error), true); await poll(); } finally { item.disabled = false; } }; return item; };
  const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
  const when = value => new Date(value).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const clock = value => new Date(value).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const STATES = { waiting: 'Waiting', working: 'Working', done: 'Done', 'needs-you': 'Needs you', failed: 'Did not work', left: 'Not done' };
  const ACTIVE = ['waiting', 'working'], GOING = [...ACTIVE, 'sending'], DAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']];
  let commands = [], cards = new Map(), timer = 0, asking = false;
  // Commands you gave by voice are answered by voice, once for each state.
  const aloud = new Map();

  const byId = id => commands.find(item => item.id === id);
  const openApplication = id => document.dispatchEvent(new CustomEvent('open-application', { detail: id }));
  const named = item => item.title || [item.role, item.company].filter(Boolean).join(' at ') || 'this application';

  // ---------- One command ----------
  function stepsOf(command) {
    const list = node('ol', undefined, 'command-steps');
    for (const step of command.steps) {
      const line = node('li', undefined, step.state), text = node('div');
      text.append(node('span', step.label, 'step-name'));
      if (step.result) text.append(node('span', step.result, 'step-result'));
      line.append(text, node('span', STATES[step.state] || '', 'step-state')); list.append(line);
    }
    return list;
  }
  const OUTCOMES = { sent: () => 'Sent', going: item => item.sendAt ? `Goes out at ${clock(item.sendAt)}` : 'On its way', held: item => item.why || 'Waits for you', uncertain: item => item.why, gone: item => item.why || 'Removed', added: () => 'Added' };
  // Settings as they are and as they would be, with what each change allows.
  function changesOf(command) {
    const wrap = node('div', undefined, 'ask-table-wrap'), table = node('table', undefined, 'ask-table command-list'), head = node('tr'), body = node('tbody');
    for (const column of ['Setting', 'Now', 'New', 'What it allows']) head.append(node('th', column));
    table.append(node('thead')); table.tHead.append(head);
    for (const item of command.list) { const row = node('tr'); for (const cell of [item.title, item.from, item.to, item.why || '']) row.append(node('td', cell)); body.append(row); }
    table.append(body); wrap.append(table); return wrap;
  }
  // The list you confirm: company, role, address and resume, exactly as they would be sent.
  function listOf(command) {
    if (command.what === 'settings') return changesOf(command);
    const calendar = command.what === 'calendar', open = command.status === 'confirm', wrap = node('div', undefined, 'ask-table-wrap'), table = node('table', undefined, 'ask-table command-list'), head = node('tr');
    for (const column of [...(calendar ? ['Event', 'When'] : ['Company', 'Role', 'Goes to', 'Resume']), open ? '' : 'Status']) head.append(node('th', column));
    table.append(node('thead')); table.tHead.append(head);
    const body = node('tbody');
    for (const item of command.list) {
      const row = node('tr'), cells = calendar ? [item.title, when(item.start)] : [item.company || 'Not named', item.role || 'Not named', item.to, item.resume];
      for (const cell of cells) row.append(node('td', cell));
      const last = node('td', undefined, 'command-row-actions');
      if (open) {
        if (!calendar) last.append(button('Read', () => openApplication(item.id), 'text-button'));
        if (command.list.length > 1) { const out = button('Take out', () => act('/api/commands/narrow', { id: command.id, keep: command.list.filter(other => other.id !== item.id).map(other => other.id) }), 'text-button'); out.setAttribute('aria-label', `Take ${named(item)} off the list`); last.append(out); }
      } else last.append(node('span', (OUTCOMES[item.outcome] || (() => 'Not sent'))(item)));
      row.append(last); body.append(row);
    }
    table.append(body); wrap.append(table); return wrap;
  }
  function notes(title, items, line) {
    const box = node('div', undefined, 'command-notes'); box.append(node('p', title, 'command-notes-title'));
    const list = node('ul'); for (const item of items) { const entry = node('li'); line(entry, item); list.append(entry); }
    box.append(list); return box;
  }
  // The jobs it compared: those that fit are numbered, so "apply to number 2" means the same to both of you.
  function jobsOf(command, open) {
    const box = node('div', undefined, 'command-jobs'), of = verdict => command.jobs.filter(job => job.verdict === verdict), fits = of('fits'), forms = of('yours'), rest = command.jobs.filter(job => ['no', 'applied', 'failed'].includes(job.verdict));
    if (fits.length && open) {
      const wrap = node('div', undefined, 'ask-table-wrap'), table = node('table', undefined, 'ask-table'), head = node('tr'), body = node('tbody');
      for (const column of ['', 'Company', 'Role', 'Fit', 'Last date', 'Source']) head.append(node('th', column));
      table.append(node('thead')); table.tHead.append(head);
      fits.forEach((job, index) => {
        const row = node('tr'); for (const cell of [String(index + 1), job.company || 'Not named', job.role || 'Not named', job.score === null ? '' : String(job.score), job.deadline ? when(job.deadline) : 'Not given']) row.append(node('td', cell));
        if (job.why) row.title = job.why;
        const source = node('td'), link = window.askSource?.(job.alertId); if (link) source.append(link); row.append(source); body.append(row);
      });
      table.append(body); wrap.append(table); box.append(wrap);
    }
    if (forms.length) box.append(notes('For you to do, on a form or a website', forms, (entry, job) => {
      entry.append(node('strong', named(job)), document.createTextNode(job.link ? ' ' : `: ${job.why}`));
      if (job.link) { const link = node('a', 'Open the page', 'ask-source'); link.href = job.link; link.target = '_blank'; link.rel = 'noreferrer'; try { link.title = new URL(job.link).hostname; } catch { /* The link opens all the same. */ } entry.append(link); }
    }));
    if (rest.length) {
      const more = node('details', undefined, 'card-more'); more.append(node('summary', `${plural(rest.length, 'job')} left out, and why`));
      const list = node('ul'); for (const job of rest) { const entry = node('li'); entry.append(node('strong', named(job)), document.createTextNode(`: ${job.why}`)); list.append(entry); }
      more.append(list); box.append(more);
    }
    return box.childNodes.length ? box : null;
  }
  function buttonsOf(command) {
    const row = node('div', undefined, 'command-actions'), count = command.list.length, calendar = command.what === 'calendar';
    if (command.status === 'confirm' && command.what === 'settings') {
      row.append(button('Yes, change it', () => act('/api/commands/confirm', { id: command.id, seal: command.seal }, true), ''), button('Leave it as it is', () => act('/api/commands/decline', { id: command.id })));
    } else if (command.status === 'confirm') {
      // The seal says which list you saw. When anything on it changed, the service shows it again instead of sending.
      row.append(button(calendar ? count === 1 ? 'Add it' : `Add all ${count}` : count === 1 ? 'Send it' : `Send all ${count}`, async () => { if (calendar || await resumeForList(count)) await act('/api/commands/confirm', { id: command.id, seal: command.seal }, true); }, ''));
      row.append(button(calendar ? 'Don’t add' : 'Don’t send', () => act('/api/commands/decline', { id: command.id })));
    } else if (GOING.includes(command.status)) row.append(button('Stop', () => act('/api/commands/stop', { id: command.id })));
    else {
      // What it made is on another page.
      const way = wayFrom(command.report, 'ask'); if (way) row.append(button(way.label, async () => way.go()));
      if (command.undo) row.append(button(command.undo, () => act('/api/commands/undo', { id: command.id }, true)));
      if (command.repeatable) row.append(button('Save as routine', () => openRoutine({ command })));
      const fits = command.jobs.filter(job => job.verdict === 'fits').length;
      if (command.status === 'done' && fits && !command.steps.some(step => step.label === 'Write the letters')) row.append(button('Write drafts for these', () => window.askSay('Write drafts for all of these jobs')), button('Apply to these', () => window.askSay('Apply to all of these jobs')));
    }
    return row.childNodes.length ? row : null;
  }
  function fill(card, command) {
    const wasOpen = card.querySelector('details')?.open; card.replaceChildren(); card.dataset.status = command.status; card.dataset.mark = JSON.stringify(command);
    const single = command.steps.length === 1 && !GOING.includes(command.status) && command.steps[0].state !== 'failed';
    if (!single) card.append(stepsOf(command));
    if (command.status === 'confirm') card.append(node('p', command.what === 'settings' ? 'This lets InboxPilot do more by itself. Shall it change? Say “yes, change it” or press the button.' : command.what === 'calendar' ? 'Add these to your calendar? Say “yes, add them” or press the button.' : 'Send these from your personal Gmail? Read the list, then say “yes, send them” or press the button.', 'command-ask'));
    if (command.list.length && (command.status === 'confirm' || command.confirmed)) card.append(listOf(command));
    // The buttons belong to the list, so they stand right under it.
    const buttons = buttonsOf(command); if (buttons && command.status === 'confirm') card.append(buttons);
    if (command.waits?.length && ['confirm', 'sending', 'done'].includes(command.status)) card.append(notes('Not on the list; waits for you', command.waits, (entry, item) => { entry.append(node('strong', named(item)), document.createTextNode(`: ${item.why} `)); if (!item.gone) entry.append(button('Read', () => openApplication(item.id), 'text-button')); }));
    if (!GOING.includes(command.status) && command.status !== 'confirm' && command.report) card.append(node('p', command.report, 'command-report'));
    if (command.set?.length) card.append(setOf(command.set));
    if (command.letter) card.append(letterOf(command.letter));
    const jobs = !ACTIVE.includes(command.status) && command.jobs.length ? jobsOf(command, !command.steps.some(step => step.label === 'Write the letters')) : null; if (jobs) card.append(jobs);
    if (buttons && command.status !== 'confirm') card.append(buttons);
    if (wasOpen && card.querySelector('details')) card.querySelector('details').open = true;
  }
  // What was changed, and a way to the page where it stands.
  function setOf(set) {
    const box = node('div', undefined, 'command-set'), pages = new Map(); for (const item of set) if (item.page && !pages.has(item.page)) pages.set(item.page, item);
    for (const item of set) { const line = node('p'); line.append(node('strong', item.label), node('span', item.from, 'was'), node('span', '→', 'arrow'), node('span', item.to, 'now')); line.querySelector('.arrow').setAttribute('aria-label', 'is now'); box.append(line); }
    for (const { page, pageName, key } of pages.values()) box.append(button(`Open ${pageName}`, () => showPage(page, key), 'text-button'));
    return box;
  }
  function letterOf(letter) {
    const box = node('div', undefined, 'ask-card'); box.append(node('h4', letter.subject), node('p', letter.body, 'letter-text'), button('Open it under Applications', () => openApplication(letter.id), 'text-button')); return box;
  }
  function cardOf(id) {
    const command = byId(id); if (!command) return null;
    const card = node('article', undefined, 'command-card'); card.setAttribute('aria-label', `Command: ${command.text}`); cards.set(id, card); fill(card, command); return card;
  }

  // ---------- Keeping up with the service ----------
  function take(result) {
    if (!Array.isArray(result?.commands)) return;
    const before = new Map(commands.map(item => [item.id, item.status])); commands = result.commands;
    const log = el('ask-log'), low = log.scrollHeight - log.scrollTop - log.clientHeight < 60; let changed = false, ready = null;
    for (const [id, card] of cards) { const command = byId(id); if (command && card.isConnected && card.dataset.mark !== JSON.stringify(command)) { fill(card, command); changed = true; if (command.status === 'confirm' && before.get(id) !== 'confirm') ready = card; } }
    // A list that has just become ready is shown from its question on, otherwise the newest line stays in view.
    if (ready) toQuestion(ready); else if (changed && low) log.scrollTop = log.scrollHeight;
    for (const command of commands) if (before.has(command.id) && before.get(command.id) !== command.status) settled(command);
    renderRunning(); schedule();
  }
  // Settings that a command changed show everywhere at once: in the forms, the theme, voice and the updates.
  window.settingsChanged = async () => { await loadAutomation(true); window.refreshVoice?.(); window.refreshUpdates?.(); };
  function toQuestion(card) { const log = el('ask-log'), question = card.querySelector('.command-ask'); if (question) log.scrollTop += question.getBoundingClientRect().top - log.getBoundingClientRect().top - 8; }
  function settled(command) {
    if (command.set?.length && !ACTIVE.includes(command.status)) window.settingsChanged(); else if (!ACTIVE.includes(command.status)) loadAutomation(false);
    if (el('ask-view').hidden && command.status === 'confirm') notify('Your list is ready. Open Ask to read and confirm it.', false, { label: 'Open Ask', go: () => window.askShow(command.conversationId) });
    if (!GOING.includes(command.status)) say(command);
  }
  const schedule = () => { clearTimeout(timer); const busy = commands.some(item => ACTIVE.includes(item.status)), sending = commands.some(item => item.status === 'sending'), waits = commands.some(item => item.status === 'confirm'); if (busy || sending || waits) timer = setTimeout(poll, busy ? el('ask-view').hidden ? 4000 : 900 : sending ? 5000 : 15000); };
  async function poll() { if (asking) return; asking = true; try { take(await api('/api/commands/state', {})); } catch { clearTimeout(timer); timer = setTimeout(poll, 15000); } finally { asking = false; } }
  async function act(path, body, speak = false) {
    window.quiet?.();
    const result = await api(path, body); if (speak && result.text) notify(result.text);
    take(result); if (result.settings) await window.settingsChanged(); else await loadAutomation(false);
    // Undoing a change of account brings the other account's conversations back.
    if (result.moved) document.dispatchEvent(new Event('account-chosen'));
  }
  // What still runs, when its conversation is not the one on the screen.
  function renderRunning() {
    const box = el('ask-running'), going = commands.find(item => [...GOING, 'confirm'].includes(item.status) && !cards.get(item.id)?.isConnected);
    box.hidden = !going; if (!going) { box.replaceChildren(); box.dataset.mark = ''; return; }
    // Its conversation can arrive later than the command itself, just after the page opens.
    const known = !!going.conversationId && !!window.askOpen?.(going.conversationId, true), mark = `${going.id}${going.status}${known}`; if (box.dataset.mark === mark) return; box.dataset.mark = mark;
    const text = going.status === 'confirm' ? 'A list waits for your OK' : going.status === 'sending' ? 'On its way' : 'Still working on';
    box.replaceChildren(node('span', `${text}: ${going.routine ? `your routine “${going.routine.name}”` : `“${going.text}”`}`));
    if (known) box.append(button('Show', async () => window.askOpen(going.conversationId)));
    if (going.status !== 'confirm') box.append(button('Stop', () => act('/api/commands/stop', { id: going.id })));
  }

  // ---------- For the conversation (ask-ui.js) ----------
  // What a reply adds below its sentence. Only the newest reply about a command shows its card; `last` replies have buttons.
  function extras(message, { last = false, newest = false } = {}) {
    const out = [];
    if (message.letter) out.push(letterOf(message.letter));
    if (message.commandId) {
      const card = newest ? cardOf(message.commandId) : null;
      if (card) out.push(card); else if (newest && !message.text) out.push(node('p', 'The steps of this command are no longer kept.', 'meta')); else if (!newest) out.push(node('p', 'Its steps are shown further down.', 'meta'));
    }
    if (last && message.options?.length) { const row = node('div', undefined, 'command-actions'); for (const option of message.options) row.append(button(option.label, () => window.askSay(option.say))); out.push(row); }
    if (message.page && !el(`${message.page}-tab`)?.classList.contains('active')) { const row = node('div', undefined, 'command-actions'); row.append(button(`Open ${message.pageName || 'the page'}`, () => showPage(message.page, message.setting, message.text))); out.push(row); }
    // An answer that names a page without being about one has the way there too.
    else if (!message.page && !message.commandId) { const way = wayFrom(message.text, 'ask'); if (way) { const row = node('div', undefined, 'command-actions'); row.append(button(way.label, async () => way.go())); out.push(row); } }
    return out;
  }
  // The sentence of a reply, unless its card says it.
  const textOf = (message, newest) => { const command = message.commandId && newest ? byId(message.commandId) : null; return command && (message.text === command.report || GOING.includes(command.status) && !message.text) ? '' : message.text; };
  // The field of each setting, so that a page opens on the one you changed or asked about.
  const FIELDS = {
    scanMode: 'scan-mode', sending: 'sending-pause', readAloud: 'voice-read',
    lookbackDays: 'schedule-lookback', keepDays: 'schedule-keep', times: 'schedule-times', intervalMinutes: 'schedule-interval', sync: 'schedule-sync', enabled: 'schedule-enabled', timezone: 'schedule-zone', jobPortals: 'schedule-portals', query: 'schedule-query', model: 'schedule-model', notifications: 'schedule-notifications', reminderMinutes: 'reminder-minutes', calendar: 'schedule-calendar', startup: 'enable-startup',
    applications: 'rules-applications', recruiter: 'rules-recruiter', placement: 'rules-placement', automaticCloud: 'rules-cloud', dailyCap: 'rules-cap', undoMinutes: 'rules-undo', quietHours: 'rules-quiet', onlyTo: 'rules-only', blocked: 'rules-blocked', autoDraft: 'auto-draft', signature: 'application-signature', template: 'application-template', resumeId: 'default-resume',
    minFit: 'hub-minfit', askMinFit: 'hub-askfit-on', skipCompanies: 'hub-skip', neverClaim: 'hub-never', targetRoles: 'hub-roles', domains: 'hub-domains', jobTypes: 'hub-type-internship', cgpaScale: 'hub-scale', cgpa: 'hub-cgpa', class10: 'hub-class10', class12: 'hub-class12', backlogs: 'hub-backlogs', graduationYear: 'hub-graduation', degree: 'hub-degree', branch: 'hub-branch', university: 'hub-university', phone: 'hub-phone', github: 'hub-link-github', linkedin: 'hub-link-linkedin', portfolio: 'hub-link-portfolio', leetcode: 'hub-link-leetcode',
    skills: 'profile-skills', persona: 'profile-persona', identity: 'profile-identity', email: 'profile-email', name: 'profile-name',
  };
  window.settingFields = FIELDS;
  const showPage = async (page, key = '', text = '') => { showView(page); if (page === 'accounts' || page === 'profile') await loadAutomation(true); bringIntoView(Object.hasOwn(FIELDS, key) ? FIELDS[key] : partFor(page, text)); };
  // A command that opens a page does it once, when it is given.
  function go(answer) { const command = answer?.commandId && byId(answer.commandId); if (!command?.go) return; if (command.go.draftId) openApplication(command.go.draftId); else showPage(command.go.page); }

  // ---------- Reading aloud ----------
  function say(command) {
    if (!aloud.has(command.id) || aloud.get(command.id) === command.status) return;
    aloud.set(command.id, command.status);
    if (command.status !== 'confirm') { window.readAloud?.(command.report); return; }
    if (command.what === 'settings') { window.readAloud?.(`${command.list.map(item => `${item.title}: from ${item.from} to ${item.to}.`).join(' ')} To change it, say: yes, change it.`); return; }
    const items = command.list.map((item, index) => `${index + 1}: ${named(item)}.`).join(' ');
    window.readAloud?.(command.what === 'calendar' ? `${plural(command.list.length, 'event')} to add. ${items} To add them, say: yes, add them.` : `${plural(command.list.length, 'application is', 'applications are')} ready to send. ${items} The addresses and resumes are on the screen. To send them, say: yes, send them.`);
  }
  function spoken(answer) {
    const command = answer.commandId && byId(answer.commandId);
    if (!command) { window.readAloud?.(answer.text); return; }
    if (ACTIVE.includes(command.status)) { aloud.set(command.id, command.status); return; }
    if (command.status === 'confirm' && !answer.text) { aloud.set(command.id, ''); say(command); return; }
    aloud.set(command.id, command.status); window.readAloud?.(answer.text || command.report);
  }

  // ---------- Routines ----------
  let editing = null;
  function openRoutine({ command = null, routine = null }) {
    editing = { commandId: command?.id || '', id: routine?.id || '', sends: routine ? routine.sends : command.steps.some(step => step.label.startsWith('Send them')) };
    const least = automationState?.profile?.hub?.preferences?.minFit ?? 0, cap = Math.min(10, automationState?.settings.dailyCap || 10);
    el('routine-title').textContent = routine ? 'Change this routine' : 'Save as routine';
    el('routine-text').textContent = `“${command?.text || routine.text}” then runs by itself for new jobs${editing.sends ? '. The same eleven checks, daily limit and time to cancel apply.' : ' and writes drafts for you to read. It sends nothing.'}`;
    el('routine-name').value = routine?.name || (command.text.length > 60 ? `${command.text.slice(0, 57)}…` : command.text);
    el('routine-fit').value = routine?.minFit ?? Math.max(80, least); el('routine-fit').min = least; el('routine-day').value = routine?.perDay ?? Math.min(3, cap); el('routine-day').max = cap; el('routine-time').value = routine?.time || '18:00';
    for (const box of document.querySelectorAll('#routine-days input')) box.checked = (routine?.days || [1, 2, 3, 4, 5]).includes(Number(box.value));
    el('routine-agree-row').hidden = !editing.sends || !!routine; el('routine-agree').checked = false; el('routine-error').hidden = true;
    el('routine-dialog').showModal();
  }
  async function saveRoutine() {
    const body = { ...(editing.id ? { id: editing.id } : { commandId: editing.commandId, agreed: el('routine-agree').checked }), name: el('routine-name').value, minFit: el('routine-fit').value, perDay: el('routine-day').value, time: el('routine-time').value, days: [...document.querySelectorAll('#routine-days input:checked')].map(box => Number(box.value)) };
    el('routine-save').disabled = true;
    try { const known = new Set((automationState?.routines || []).map(item => item.id)); await api(editing.id ? '/api/routines/change' : '/api/routines/save', body); el('routine-dialog').close(); notify(editing.id ? 'Routine changed.' : 'Routine saved. You find it under Accounts & schedules.', false, editing.id ? null : { label: 'Show it', go: () => goTo('accounts', () => cardIn('routines-list', (automationState?.routines || []).find(item => !known.has(item.id))?.id) || el('routines-list')) }); await loadAutomation(false); }
    catch (error) { el('routine-error').textContent = friendlyError(error); el('routine-error').hidden = false; }
    finally { el('routine-save').disabled = false; }
  }
  function renderRoutines() {
    const root = el('routines-list'), routines = automationState?.routines || [], mark = JSON.stringify(routines);
    if (root.dataset.mark === mark) return; root.dataset.mark = mark;
    const opened = new Set([...root.querySelectorAll('details[open]')].map(item => item.closest('article').dataset.id));
    root.replaceChildren(); el('routines-empty').hidden = !!routines.length;
    for (const routine of routines) {
      const card = node('article', undefined, 'record'), actions = node('div', undefined, 'actions'), days = routine.days.length === 7 ? 'every day' : DAYS.filter(([day]) => routine.days.includes(day)).map(([, name]) => name).join(', ');
      card.dataset.id = routine.id;
      card.append(node('span', routine.on ? 'On' : 'Off', 'badge'), node('span', routine.sends ? 'Sends without asking' : 'Writes drafts only', 'badge'), node('h3', routine.name), node('p', `New jobs with a fit of ${routine.minFit} or more, at most ${routine.perDay} a day, at ${routine.time}, ${days}.`));
      if (routine.problem) card.append(lineWithWay(`It did not run. ${routine.problem}`, 'review-warning', 'accounts'));
      const change = (path, body, text) => button(text.label, async () => { const result = await api(path, body); notify(`${text.done}${result.back ? ` ${plural(result.back, 'application')} came back to you.` : ''}`); await loadAutomation(false); });
      actions.append(routine.on ? change('/api/routines/turn', { id: routine.id, on: false }, { label: 'Turn off', done: 'Routine turned off.' }) : change('/api/routines/turn', { id: routine.id, on: true }, { label: 'Turn on', done: 'Routine turned on. It looks only at jobs that arrive from now on.' }), button('Change', async () => openRoutine({ routine })), button('Remove', async () => {
        if (!await askUser({ title: 'Remove this routine?', text: `“${routine.name}” will not run again. Applications it sent before are not affected.`, yes: 'Remove', danger: true })) return;
        const result = await api('/api/routines/remove', { id: routine.id }); notify(`Routine removed.${result.back ? ` ${plural(result.back, 'application')} came back to you.` : ''}`); await loadAutomation(false);
      }));
      card.append(actions);
      const past = node('details'); past.append(node('summary', routine.runs.length ? `Past runs (${routine.runs.length})` : 'No runs yet')); for (const run of routine.runs) past.append(node('p', `${run.at}: ${run.report}`, 'meta'));
      past.open = opened.has(routine.id); if (routine.runs.length) card.append(past); else card.append(node('p', 'It has not run yet.', 'meta'));
      root.append(card);
    }
  }

  window.renderRoutines = renderRoutines;
  // The seal of the list on the screen, or nothing when none waits there.
  const seen = conversationId => commands.filter(item => item.status === 'confirm' && (item.conversationId === conversationId || cards.get(item.id)?.isConnected)).at(-1)?.seal || '';
  window.commandsUi = { seen, take, extras, textOf, go, spoken, poll, toQuestion: () => { const waits = [...cards.values()].filter(card => card.isConnected && card.dataset.status === 'confirm').at(-1); if (waits) toQuestion(waits); }, forget: () => cards.clear(), renderRunning };
  document.addEventListener('DOMContentLoaded', () => {
    if (!el('ask-view')) return;
    el('routine-days').append(...DAYS.map(([day, name]) => { const label = node('label', undefined, 'check-label'), box = node('input'); box.type = 'checkbox'; box.value = day; label.append(box, document.createTextNode(name)); return label; }));
    el('routine-save').onclick = saveRoutine; el('routine-cancel').onclick = () => el('routine-dialog').close();
  });
  document.addEventListener('session-ready', () => poll());
})();
