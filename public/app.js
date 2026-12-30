const $ = id => document.getElementById(id);
let token = '', status = null, selected = '', activeController = null, lastResult = null;
// Set when the page runs inside the InboxPilot desktop app (its WebView2 window) rather than a browser tab.
const desktopHost = window.chrome?.webview || null;
// Asks the desktop window to come to the front, for example once Google sign-in in the browser has finished.
function bringAppToFront() { try { desktopHost?.postMessage('focus'); } catch { /* Not in the desktop app. */ } }
// The desktop app says "activated" when it is opened again (from the Start menu, or the browser after sign-in).
desktopHost?.addEventListener('message', event => {
  if (event.data === 'activated') { document.dispatchEvent(new Event('app-activated')); return; }
  // Opened from a Windows notification: about one application, or about something else InboxPilot has to show. The window
  // may open for it, so your data has to be there first.
  const application = /^application:([0-9a-f-]{36})$/.exec(event.data)?.[1], place = /^show:([a-z]{2,20}(?:-[0-9a-f-]{32,36})?)$/.exec(event.data)?.[1];
  if (application || place) dataReady.then(() => document.dispatchEvent(new CustomEvent(application ? 'open-application' : 'open-place', { detail: application || place })));
});
const dataReady = new Promise(resolve => document.addEventListener('session-ready', resolve, { once: true }));
let preferred = '';
try { preferred = localStorage.getItem('ollama-mail-model') || ''; } catch { /* Private browsing may disable storage. */ }
const tasks = { summarize: 'Summarize email', extract: 'Extract job details', draft: 'Draft a reply' };
const currentTask = () => document.querySelector('input[name=task]:checked').value;
const cloudProviderOf = name => typeof name === 'string' && name.startsWith('cloud:') ? name.slice(6).split('/')[0] : '';
// Local models first, then the strongest free models of each connected cloud provider.
function modelGroups(keep = '') {
  const groups = [{ label: 'On this computer (private)', options: (status?.models || []).filter(model => model.eligible).map(model => [`${model.name}${!model.fits ? ' — high memory requirement' : model.lowMemory ? ' — low free memory' : ''}`, model.name]) }];
  for (const provider of status?.cloud || []) {
    const options = provider.models.map(model => [model.label, model.name]);
    // A model chosen earlier stays selectable after it drops out of the top ten.
    if (cloudProviderOf(keep) === provider.provider && !options.some(([, name]) => name === keep)) options.push([`${keep.slice(provider.provider.length + 7)} (your earlier choice)`, keep]);
    groups.push({ label: `Free cloud · ${provider.label} — text is sent to ${provider.label}`, options });
  }
  return groups.filter(group => group.options.length);
}
function fillGroups(select, groups, placeholder, value) {
  select.replaceChildren();
  if (placeholder) select.add(new Option(placeholder, ''));
  for (const group of groups) {
    const element = document.createElement('optgroup'); element.label = group.label;
    for (const [text, name] of group.options) element.append(new Option(text, name));
    select.append(element);
  }
  select.value = groups.some(group => group.options.some(([, name]) => name === value)) ? value : '';
}
function describeModel(name) {
  const provider = status?.cloud?.find(item => item.provider === cloudProviderOf(name));
  if (!provider) return { text: name, cloud: false };
  const model = provider.models.find(item => item.name === name);
  return { text: `${provider.label} · ${model && name.includes('/') ? model.label.split(' · ')[0] : name.includes('/') ? name.slice(provider.provider.length + 7) : 'automatic'}`, cloud: true, provider };
}

// The sidebar says where email text goes: this computer, or the cloud provider chosen for scanning or the workspace.
function onlineService() {
  const scanning = typeof automationState !== 'undefined' && automationState ? automationState.settings.model : '';
  const cloud = [scanning, selected].map(name => describeModel(name)).find(model => model.cloud);
  return cloud?.provider?.label || cloudProviderOf(scanning) || cloudProviderOf(selected) || '';
}
function renderPrivacy() {
  const label = onlineService();
  $('privacy-title').textContent = label ? 'Using a free cloud model' : 'On your computer';
  $('privacy-copy').textContent = label ? `Email and resume text you analyze is sent to ${label}. Choose a local model to keep it on this computer.` : 'Your emails are processed by your local model.';
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    // Older browsers and some embedded views block the async clipboard; fall back to a hidden selection.
    const area = document.createElement('textarea'); area.value = text; area.setAttribute('readonly', ''); area.style.position = 'fixed'; area.style.opacity = '0';
    document.body.append(area); area.select();
    let copied = false; try { copied = document.execCommand('copy'); } catch { copied = false; }
    area.remove(); return copied;
  }
}
// Messages pop up over the page wherever you are scrolled, then fade away by themselves.
// A short confirmation stays 1.5 seconds, a longer one long enough to read it, and an error 6 seconds or until closed.
let notifyTimer = 0;
function hideNotification() {
  clearTimeout(notifyTimer);
  const box = $('notification');
  if (box.hidden) return;
  box.classList.add('leaving');
  notifyTimer = setTimeout(() => { box.hidden = true; box.classList.remove('leaving'); }, 180);
}
function scheduleNotificationHide(ms) { clearTimeout(notifyTimer); notifyTimer = setTimeout(hideNotification, ms); }
// `way` is a button that takes you to what the message is about: { label, go }. A message that names another page gets one
// by itself.
function notify(message, error = false, way = wayFrom(message)) {
  const box = $('notification'), text = String(message || ''), button = $('notification-go');
  clearTimeout(notifyTimer);
  $('notification-text').textContent = text;
  button.hidden = !way; if (way) { button.textContent = way.label; button.onclick = () => { hideNotification(); way.go(); }; }
  box.classList.toggle('error', error);
  box.setAttribute('aria-live', error ? 'assertive' : 'polite');
  box.classList.remove('leaving', 'shown'); box.hidden = false;
  void box.offsetWidth; box.classList.add('shown');
  box.dataset.duration = way ? 8000 : error ? 6000 : Math.min(5000, 1500 + Math.max(0, text.length - 60) * 35);
  scheduleNotificationHide(+box.dataset.duration);
}
// Pointing at a message keeps it open; it leaves a moment after the pointer does.
$('notification').addEventListener('mouseenter', () => clearTimeout(notifyTimer));
$('notification').addEventListener('mouseleave', () => scheduleNotificationHide(1000));
$('notification-close').addEventListener('click', hideNotification);
// InboxPilot's own question window, used in place of the browser's. Resolves to true only when you choose the action.
// Cancel is chosen first when the action cannot be undone, so Enter never deletes or sends by accident.
let answerUser = null;
function askUser({ title, text = '', yes = 'Continue', no = 'Cancel', danger = false }) {
  const box = $('ask-user');
  answerUser?.(false);
  $('ask-user-title').textContent = title; $('ask-user-text').textContent = text; $('ask-user-text').hidden = !text;
  $('ask-user-yes').textContent = yes; $('ask-user-no').textContent = no; $('ask-user-no').hidden = !no;
  $('ask-user-yes').classList.toggle('danger', danger);
  return new Promise(resolve => {
    answerUser = answer => { answerUser = null; if (box.open) box.close(); resolve(answer); };
    box.showModal(); $(danger ? 'ask-user-no' : 'ask-user-yes').focus();
  });
}
$('ask-user-yes').addEventListener('click', () => answerUser?.(true));
$('ask-user-no').addEventListener('click', () => answerUser?.(false));
$('ask-user').addEventListener('close', () => answerUser?.(false));
// Choosing the space around the window is Cancel.
$('ask-user').addEventListener('click', event => { if (event.target === $('ask-user')) answerUser?.(false); });
async function api(endpoint, body, signal) {
  const response = await fetch(endpoint, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', 'X-App-Token': token },
    body: body === undefined ? undefined : JSON.stringify(body), signal,
  });
  const result = await response.json();
  if (response.status === 401 && result.error?.code === 'UNAUTHORIZED') forgetSession();
  if (response.status === 423) showLockScreen();
  if (!response.ok) throw Object.assign(new Error(result.error?.message || 'InboxPilot could not do that. Try again.'), { status: response.status, code: result.error?.code || '', again: result.error?.again || 0 });
  return result;
}
// The session secret that lets this page use InboxPilot's local service. The desktop app gives it to its own window
// directly. In a browser, InboxPilot opens a one-time link (#claim=…) that this page exchanges for it once; it is then
// kept for this tab only, so a reload stays connected.
const SESSION_KEY = 'inboxpilot-session';
function forgetSession() { try { sessionStorage.removeItem(SESSION_KEY); } catch { /* Storage is unavailable. */ } }
function storedSession() { try { return sessionStorage.getItem(SESSION_KEY) || ''; } catch { return ''; } }
async function connectSession() {
  if (typeof window.inboxpilotSession === 'string' && window.inboxpilotSession) return window.inboxpilotSession;
  const claim = new URLSearchParams(location.hash.slice(1)).get('claim');
  if (claim) {
    history.replaceState(null, '', location.pathname + location.search);
    const response = await fetch('/api/session/claim', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: claim }) });
    const result = await response.json().catch(() => ({}));
    if (response.ok && typeof result.token === 'string') { try { sessionStorage.setItem(SESSION_KEY, result.token); } catch { /* Connected until this page closes. */ } return result.token; }
    // A used or expired link does not disconnect a tab that is already connected.
    if (storedSession()) return storedSession();
    throw Object.assign(new Error(result.error?.message || 'This InboxPilot link could not be used. Open InboxPilot again from the Start menu.'), { status: response.status === 401 ? 401 : 0 });
  }
  return storedSession();
}
// A new link opened in a tab that is already showing InboxPilot changes only the address's #, which does not load the
// page again: load it, so the link is used.
window.addEventListener('hashchange', () => { if (new URLSearchParams(location.hash.slice(1)).has('claim')) location.reload(); });
function friendlyError(error) {
  if (error.name === 'AbortError') return 'Cancelled. Your source text is still here.';
  if (error.name === 'TimeoutError') return 'InboxPilot is taking longer than usual. It tries again by itself.';
  if (error instanceof TypeError) return 'InboxPilot is not responding. Close it and open it again.';
  return error.message;
}
function showView(view) {
  for (const name of ['automation', 'applications', 'ask', 'profile', 'ats', 'accounts', 'workspace', 'setup', 'health']) {
    $(name+'-view').hidden=name!==view;
    $(name + '-tab').classList.toggle('active', name === view);
    if (name === view) $(name + '-tab').setAttribute('aria-current', 'page');
    else $(name + '-tab').removeAttribute('aria-current');
  }
  if (view === 'setup') { loadNetwork(); loadLock(); }
  $('settings-button').classList.toggle('active', ['accounts', 'workspace', 'setup', 'health'].includes(view)); openSettings(false);
  // Every page opens at its beginning, however far down you were on the one before.
  document.documentElement.scrollTop = 0;
  document.dispatchEvent(new CustomEvent('view-shown', { detail: view }));
}
// ---------- Taking you to the right part ----------
// What you click can show its result somewhere else on the page, or on another one. These bring you there.
const onView = view => !$(`${view}-view`).hidden;
const inSight = part => { const { top, bottom } = part.getBoundingClientRect(); return bottom > 0 && top < innerHeight; };
// Brings a part of the page into view, unless it stands there already. The focus goes along, so that the keyboard and a
// screen reader continue from there.
function bringIntoView(target) {
  const part = typeof target === 'string' ? $(target) : target; if (!part) return;
  for (const box of document.querySelectorAll('details')) if (box.contains(part)) box.open = true;
  if (!part.matches('input,select,textarea,button,summary,a[href]')) part.tabIndex = -1;
  part.focus({ preventScroll: true });
  const { top, bottom, height } = part.getBoundingClientRect();
  if (top >= 0 && (bottom <= innerHeight || top < innerHeight * .35)) return;
  // At once: a slow scroll stops halfway when the page changes meanwhile.
  part.scrollIntoView({ block: height > innerHeight * .8 ? 'start' : 'center' });
}
// `part` is an id, or a function that finds the part once the page is open.
function goTo(view, part = '') { if (!onView(view)) showView(view); if (part) bringIntoView(typeof part === 'function' ? part() : part); }
// The pages as messages name them, and the part of the page that a message means.
const PAGE_NAMES = { 'Daily assistant': 'automation', Applications: 'applications', 'Profile & resumes': 'profile', 'Accounts & schedules': 'accounts', 'Email workspace': 'workspace', 'Model & setup': 'setup' };
const PAGE_PARTS = {
  automation: [[/Scan now/, 'scan-now'], [/Resume sending/, 'sending-note']],
  profile: [[/Update matching/, 'hub-rebuild'], [/[Cc]onfirm your profile/, 'profile-confirmed'], [/[Aa]pprove/, 'resumes-list'], [/target roles/, 'hub-roles'], [/minimum/, 'hub-minfit'], [/lowest fit/, 'hub-askfit-on'], [/resume/, 'resume-drop']],
  accounts: [[/Connect again|account’s card/, 'accounts-list'], [/[Cc]onnect/, 'connect-google'], [/model/i, 'schedule-model'], [/one source|the source/i, 'rules-recruiter'], [/Automatic/, 'rules-applications'], [/routine/i, 'routines-list']],
  setup: [[/Data protection/, 'lock-section'], [/Network activity/, 'network-section'], [/\bkeys?\b/, 'cloud-providers'], [/Start it/, 'start-runtime'], [/[Dd]ownload|Set (?:one|it) up/, 'download-model'], [/model/i, 'model-select']],
};
// Words that send you to a page without naming it.
const PAGE_WORDS = [[/\b[Cc]onfirm your profile\b/, 'Profile & resumes'], [/\b(?:Rec|C)onnect (?:a Gmail|your personal Gmail|\S+@\S+)/, 'Accounts & schedules'], [/\bChoose a model for\b/, 'Accounts & schedules']];
const partFor = (view, text) => PAGE_PARTS[view]?.find(([words]) => words.test(text))?.[1] || '';
// The button for a message that sends you to a page, shown on the page `here`. None when you are there and nothing on it is meant.
function wayFrom(message, here = Object.values(PAGE_NAMES).find(onView)) {
  const text = String(message || ''), name = /\b(?:[Uu]nder|[Ii]n|[Oo]n|[Uu]se|[Oo]pen) (Daily assistant|Applications|Profile & resumes|Accounts & schedules|Email workspace|Model & setup)\b/.exec(text)?.[1] || PAGE_WORDS.find(([words]) => words.test(text))?.[1];
  const view = PAGE_NAMES[name], part = partFor(view, text);
  return !view || view === here && !part ? null : { label: view === here ? 'Show it' : `Open ${name}`, go: () => goTo(view, part) };
}
// The settings menu behind the gear: the theme, and the pages you need less often.
function openSettings(open) { $('settings-menu').hidden = !open; $('settings-button').setAttribute('aria-expanded', String(open)); }
$('settings-button').onclick = () => { const open = $('settings-menu').hidden; openSettings(open); if (open) ($('settings-menu').querySelector('input[name=theme]:checked') || $('accounts-tab')).focus(); };
document.addEventListener('pointerdown', event => { if (!$('settings-menu').hidden && !event.target.closest('.settings-box')) openSettings(false); });
document.addEventListener('keydown', event => { if (event.key === 'Escape' && !$('settings-menu').hidden) { openSettings(false); $('settings-button').focus(); } });
function showTheme() { for (const box of document.querySelectorAll('input[name=theme]')) box.checked = box.value === window.appTheme.chosen; }
for (const box of document.querySelectorAll('input[name=theme]')) box.onchange = async () => {
  window.appTheme.set(box.value); showTheme();
  try { await api('/api/settings', { theme: box.value }); if (window.automationSettings?.()) window.automationSettings().theme = box.value; } catch (error) { notify(friendlyError(error), true); }
};
showTheme();
// A mistake in the page's own code is noted for the health report: the file, the line and its kind, nothing else. One that
// happens while the page is still loading waits until the page is connected.
const problemNotes = []; let problemsTold = Promise.resolve();
const tellProblems = () => {
  if (!token) return;
  for (const note of problemNotes.splice(0)) problemsTold = Promise.all([problemsTold, fetch('/api/health/page', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-App-Token': token }, body: JSON.stringify(note) }).catch(() => {})]);
};
const pageProblem = (error, file = '', line = 0, promise = false) => {
  const own = /\/([a-z][a-z-]*\.js):(\d+):\d+/.exec(String(error?.stack || '')), view = document.querySelector('main > section:not([hidden])')?.id.replace('-view', '') || '';
  if ((own || file) && problemNotes.length < 20) { problemNotes.push({ file: own?.[1] || file, line: Number(own?.[2] || line), kind: error?.name || 'Error', view, promise }); tellProblems(); }
};
// Said once, when the page shows your data or asks for your passphrase: after an update, setup waits for it (start-check.mjs).
// Every file has loaded by then, and what went wrong in one of them has been told before.
let saidReady = false;
const pageLoaded = new Promise(done => { if (document.readyState === 'complete') done(); else window.addEventListener('load', () => done(), { once: true }); });
const pageReady = () => { if (saidReady) return; saidReady = true; pageLoaded.then(() => problemsTold).then(() => api('/api/health/ready', {})).catch(() => {}); };
window.addEventListener('error', event => pageProblem(event.error, String(event.filename || '').split('/').pop(), event.lineno));
window.addEventListener('unhandledrejection', event => pageProblem(event.reason, '', 0, true));
// Network activity: each connection the service made (the address only), from its egress gate.
async function loadNetwork() {
  try {
    const network = await api('/api/network');
    const rows = network.entries.map(entry => {
      const row = document.createElement('tr');
      const result = entry.blocked ? 'Blocked' : entry.error ? entry.error : `${entry.status} · ${entry.ms} ms`;
      for (const [text, title] of [[new Date(entry.at).toLocaleTimeString(), new Date(entry.at).toLocaleString()], [entry.service], [`${entry.method} ${entry.host}${entry.path}`], [result]]) {
        const cell = document.createElement('td'); cell.textContent = text; if (title) cell.title = title; row.append(cell);
      }
      if (entry.blocked) row.className = 'blocked';
      return row;
    });
    $('network-rows').replaceChildren(...rows);
    const blocked = network.entries.filter(entry => entry.blocked).length;
    $('network-summary').textContent = network.entries.length
      ? `${network.entries.length === 150 ? 'The latest 150' : network.entries.length} connection${network.entries.length === 1 ? '' : 's'} since ${new Date(network.since).toLocaleString()}${blocked ? `, ${blocked} blocked` : ''}.`
      : `No connections since InboxPilot started at ${new Date(network.since).toLocaleString()}.`;
    $('network-allowed').replaceChildren(...network.destinations.map(item => { const li = document.createElement('li'); const name = document.createElement('strong'); name.textContent = item.service; li.append(name, ` · ${item.purpose}`); return li; }));
  } catch (error) { $('network-summary').textContent = friendlyError(error); }
}
$('network-refresh').onclick = loadNetwork;
function updateControls() {
  const busy = !!activeController;
  $('run').disabled = busy || !selected || !$('email').value.trim();
  $('run').textContent = tasks[currentTask()];
  $('check-model').disabled = busy || !selected;
  $('download').disabled = busy || !status?.running;
  for (const id of ['refresh', 'start-runtime', 'clear', 'model-select', 'download-model', 'email', 'resume', 'instruction']) $(id).disabled = busy || (id === 'model-select' && !modelGroups().length);
  document.querySelectorAll('input[name=task]').forEach(input => { input.disabled = busy; });
  $('resume-field').hidden = currentTask() !== 'draft';
  $('email-count').textContent = `${$('email').value.length.toLocaleString()} / 6,500`;
  $('model-caption').textContent = selected ? `Using ${describeModel(selected).text}${describeModel(selected).cloud ? ' (free cloud)' : ''}` : 'Set up a local model or a free cloud model to begin';
}
// Where the active model ran last; nothing is said while it is not loaded.
const RUNS_ON = { graphics: ' Your model runs on the graphics chip.', both: ' Your model runs partly on the processor; a smaller model may fit on the graphics chip.', processor: ' Your model runs on the processor, which takes longer.' };
function renderStatus() {
  const groups = modelGroups(preferred), choices = groups.flatMap(group => group.options.map(([, name]) => name));
  selected = choices.includes(preferred) ? preferred : status.selected || status.cloud?.[0]?.models[0]?.name || '';
  if (!preferred && selected) preferred = selected;
  const chosenModel = describeModel(selected);
  $('status-label').textContent = selected ? `${chosenModel.text} · ${chosenModel.cloud ? 'Cloud' : 'Local'}` : status.running ? 'Choose a text model' : status.installed ? 'Ollama is stopped' : 'Ollama setup needed';
  $('status-button').classList.toggle('ready', !!selected);
  $('setup-banner').hidden = !!selected;
  $('banner-title').textContent = status.running ? 'Choose an AI model' : status.installed ? 'Start Ollama' : 'One small setup before you begin';
  $('banner-copy').textContent = status.running ? 'Open setup to select an installed model or download one through Ollama.' : status.installed ? 'Ollama is installed but isn’t responding. Open setup to start it.' : 'Install Ollama, then this app will detect your models automatically.';
  $('runtime-detail').textContent = status.running ? `Ollama ${status.version} is running on this computer.` : status.installed ? 'Ollama is installed, but is not responding.' : 'Ollama was not found. Install it using the official installer, then select Check again.';
  $('start-runtime').hidden = !status.installed || status.running;
  $('install-runtime').hidden = status.installed;
  $('memory-detail').textContent = `${status.hardware.totalGiB} GB system memory · ${status.hardware.freeGiB} GB currently available. Suitability is estimated; test your model before using it.${RUNS_ON[status.runsOn] || ''}`;
  fillGroups($('model-select'), groups, selected ? '' : choices.length ? 'Choose a model (check memory warning)' : 'No model found: install a local model or add a free cloud API key', selected);
  const chosen = status.models.find(model => model.eligible && model.name === selected);
  $('selection-detail').textContent = chosenModel.cloud
    ? `Free cloud model from ${chosenModel.provider.label}${selected.includes('/') ? '' : ', chosen automatically'}. If it fails or runs out of free quota, InboxPilot switches to the next strongest free model, then to your other connected providers. Email and resume text you process here is sent to ${chosenModel.provider.label}.${chosenModel.provider.error ? ` The model list could not be refreshed: ${chosenModel.provider.error}` : ''}`
    : chosen ? `${chosen.family} · ${chosen.capabilities.join(', ')}${!chosen.fits ? '. Estimated memory exceeds this computer’s budget; generation may fail. Choose a smaller model if needed.' : chosen.lowMemory ? '. Free memory is low; close other apps if generation fails.' : '. Ready for a model check.'}` : 'Automatic selection uses memory headroom, not model family. You can choose a model manually.';
  $('model-list').replaceChildren();
  for (const model of status.models) {
    const row = document.createElement('div'); row.className = 'model-row';
    const name = document.createElement('strong'); name.textContent = model.name;
    const detail = document.createElement('span'); detail.textContent = model.eligible ? `${(model.size / 1e9).toFixed(1)} GB · ${model.family}${!model.fits ? ' · High memory requirement' : model.lowMemory ? ' · Low free memory' : ' · Text generation'}` : model.reason;
    row.append(name, detail); $('model-list').append(row);
  }
  updateControls(); renderPrivacy();
  document.dispatchEvent(new Event('models-ready'));
}
async function refresh(autoStart = false) {
  try {
    status = await api('/api/status');
    if (autoStart && status.state === 'stopped') {
      $('status-label').textContent = 'Starting Ollama…';
      status = await api('/api/runtime/start', {});
    }
    renderStatus();
  } catch (error) { notify(friendlyError(error), true); if (status) renderStatus(); }
}
function clearResult() {
  lastResult = null;
  $('result-content').replaceChildren();
  $('result-content').hidden = true;
  $('result-actions').hidden = true;
  $('result-meta').textContent = '';
  $('empty-result').hidden = false;
}
function paragraph(parent, text) { const p = document.createElement('p'); p.textContent = text; parent.append(p); }
function heading(parent, text) { const h = document.createElement('h3'); h.textContent = text; parent.append(h); }
function list(parent, values) {
  if (!values.length) { paragraph(parent, 'None identified.'); return; }
  const ul = document.createElement('ul');
  for (const text of values) { const li = document.createElement('li'); li.textContent = text; ul.append(li); }
  parent.append(ul);
}
function renderResult(value) {
  lastResult = value;
  const root = $('result-content'); root.replaceChildren();
  $('empty-result').hidden = true; root.hidden = false; $('result-actions').hidden = false;
  $('result-meta').textContent = `${value.model} · ${(value.durationMs / 1000).toFixed(1)}s`;
  if (value.task === 'summarize') {
    heading(root, 'Summary'); paragraph(root, value.result.summary);
    heading(root, 'Key points'); list(root, value.result.keyPoints);
    heading(root, 'Next steps'); list(root, value.result.nextSteps);
  } else if (value.task === 'extract') {
    const dl = document.createElement('dl');
    for (const [key, label] of [['company', 'Company'], ['role', 'Role'], ['skills', 'Requested skills'], ['location', 'Location'], ['deadline', 'Deadline']]) {
      const dt = document.createElement('dt'); dt.textContent = label;
      const dd = document.createElement('dd'); dd.textContent = Array.isArray(value.result[key]) ? value.result[key].join(', ') || 'Not specified' : value.result[key];
      dl.append(dt, dd);
    }
    root.append(dl); heading(root, 'From the email'); list(root, value.result.evidence);
  } else {
    const subjectLabel = document.createElement('label'); subjectLabel.htmlFor = 'draft-subject'; subjectLabel.textContent = 'Subject';
    const subject = document.createElement('input'); subject.id = 'draft-subject'; subject.type = 'text'; subject.value = value.result.subject; subject.maxLength = 300;
    const bodyLabel = document.createElement('label'); bodyLabel.htmlFor = 'draft-body'; bodyLabel.textContent = 'Your reply — edit before using';
    const body = document.createElement('textarea'); body.id = 'draft-body'; body.value = value.result.body; body.maxLength = 12000;
    subject.addEventListener('input', () => { lastResult.result.subject = subject.value; });
    body.addEventListener('input', () => { lastResult.result.body = body.value; });
    root.append(subjectLabel, subject, document.createElement('br'), document.createElement('br'), bodyLabel, body);
    heading(root, 'Before you use this'); list(root, value.result.reviewNotes);
  }
}
function textResult() {
  if (!lastResult) return '';
  const r = lastResult.result;
  if (lastResult.task === 'draft') return `Subject: ${r.subject}\n\n${r.body}`;
  return Object.entries(r).map(([key, value]) => `${key.replace(/([A-Z])/g, ' $1')}:\n${Array.isArray(value) ? value.map(item => '- ' + item).join('\n') : value}`).join('\n\n');
}
async function run() {
  activeController = new AbortController(); updateControls();
  $('notification').hidden = true; clearResult();
  $('empty-result').hidden = true; $('working').hidden = false; $('cancel').hidden = false;
  const panel = document.querySelector('.result-panel'); panel.setAttribute('aria-busy', 'true');
  // In a narrow window the result stands below what you filled in.
  bringIntoView(panel);
  try {
    renderResult(await api('/api/run', { task: currentTask(), model: selected, email: $('email').value, resume: $('resume').value, instruction: $('instruction').value }, activeController.signal));
    notify(describeModel(selected).cloud ? `Ready to review. Your text was processed in the cloud by ${lastResult.model}.` : 'Ready to review. Your text was processed by the local model.', false, onView('workspace') && inSight(panel) ? null : { label: 'Show it', go: () => goTo('workspace', () => panel) });
  } catch (error) { notify(friendlyError(error), error.name !== 'AbortError'); $('empty-result').hidden = false; }
  finally {
    activeController = null; $('working').hidden = true; $('cancel').hidden = true;
    panel.setAttribute('aria-busy', 'false'); updateControls();
  }
}
async function checkModel() {
  activeController = new AbortController(); updateControls(); $('check-result').textContent = 'Checking the model…';
  try {
    const result = await api('/api/model/check', { model: selected }, activeController.signal);
    $('check-result').textContent = `Passed · ${(result.durationMs / 1000).toFixed(1)} seconds`;
    notify('The model passed InboxPilot’s accuracy check. You can use the workspace.');
  } catch (error) { $('check-result').textContent = 'Check failed'; notify(friendlyError(error), true); }
  finally { activeController = null; updateControls(); }
}
async function download() {
  const model = $('download-model').value.trim();
  if (!model) { notify('Enter a model name first.', true); return; }
  const existing = status.models.find(item => item.name === model || (!model.includes(':') && item.name === model + ':latest'));
  if (existing) {
    if (existing.eligible) preferred = existing.name;
    renderStatus(); notify(existing.eligible ? 'This model is already installed and has been selected.' : `This model is already installed: ${existing.reason}.`); return;
  }
  activeController = new AbortController(); updateControls();
  $('download-progress').hidden = false; $('cancel-download').hidden = false;
  $('progress').removeAttribute('value'); $('progress-label').textContent = 'Connecting to the model library…';
  let completed = false;
  try {
    const response = await fetch('/api/download', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-App-Token': token }, body: JSON.stringify({ model }), signal: activeController.signal });
    if (!response.ok) { const error = await response.json(); throw new Error(error.error?.message || 'Download could not start.'); }
    const reader = response.body.getReader(), decoder = new TextDecoder();
    let buffer = '';
    const consume = line => {
      if (!line.trim()) return;
      const event = JSON.parse(line);
      if (event.type === 'error') throw new Error(event.message);
      if (event.type === 'complete') { completed = true; return; }
      $('progress-label').textContent = event.status + (event.total ? ` — ${Math.round(event.completed / event.total * 100)}%` : '');
      if (event.total) $('progress').value = event.completed / event.total * 100;
      else $('progress').removeAttribute('value');
    };
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let index;
      while ((index = buffer.indexOf('\n')) >= 0) { consume(buffer.slice(0, index)); buffer = buffer.slice(index + 1); }
    }
    buffer += decoder.decode(); consume(buffer);
    if (!completed) throw new Error('Download interrupted. Select Download to resume.');
    preferred = model; $('progress').value = 100; $('progress-label').textContent = 'Installed and ready to test.';
    notify(/^nomic-embed-text\b/.test(model) ? 'Downloaded. Now choose Update matching under Profile & resumes.' : 'Model downloaded. You can choose it now under Model & setup.');
  } catch (error) {
    const message = error.name === 'AbortError' ? 'Download cancelled. Partial model files may remain in Ollama; downloading again can resume.' : friendlyError(error);
    $('progress-label').textContent = message; notify(message, error.name !== 'AbortError');
  } finally { activeController = null; $('cancel-download').hidden = true; await refresh(); }
}

$('workspace-tab').onclick = () => showView('workspace');
for (const id of ['setup-tab', 'status-button', 'banner-setup']) $(id).onclick = () => showView('setup');
$('refresh').onclick = () => refresh(true);
$('start-runtime').onclick = async () => {
  $('start-runtime').disabled = true;
  try { status = await api('/api/runtime/start', {}); renderStatus(); notify('Ollama is running.'); }
  catch (error) { notify(friendlyError(error), true); }
  finally { updateControls(); }
};
$('model-select').onchange = () => {
  preferred = $('model-select').value;
  try { localStorage.setItem('ollama-mail-model', preferred); } catch { /* Preference remains in this session. */ }
  $('check-result').textContent = ''; renderStatus();
};
$('clear').onclick = () => {
  for (const id of ['email', 'resume', 'instruction']) $(id).value = '';
  clearResult(); updateControls(); notify('Workspace cleared. No email or resume text was saved by the app.'); $('email').focus();
};
for (const id of ['email', 'resume', 'instruction']) $(id).addEventListener('input', () => { clearResult(); updateControls(); });
document.querySelectorAll('input[name=task]').forEach(input => input.addEventListener('change', () => { clearResult(); updateControls(); }));
document.addEventListener('cloud-changed', () => refresh());
$('run').onclick = run;
$('cancel').onclick = () => activeController?.abort();
$('check-model').onclick = checkModel;
$('download').onclick = download;
$('cancel-download').onclick = () => activeController?.abort();
$('copy').onclick = async () => {
  if (await copyText(textResult())) notify('Copied to your clipboard.');
  else notify('This could not be copied. Use Export text instead.', true);
};
$('export').onclick = () => {
  const url = URL.createObjectURL(new Blob([textResult()], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = `inboxpilot-${lastResult.task}.txt`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000); notify('Text export created. Check your Downloads folder.');
};
// Updates: the local service checks the public release page. In the installed app, Update now downloads the installer,
// checks it against its published checksum and installs it; InboxPilot then opens again. A source copy keeps the download link.
let updateState = null, updateTimer = null;
const megabytes = bytes => Math.max(1, Math.round(bytes / 1024 ** 2));
function countdown(at) {
  const seconds = Math.max(0, Math.round((Date.parse(at) - Date.now()) / 1000));
  return seconds >= 60 ? `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, '0')} s` : `${seconds} s`;
}
// What the update is doing. A step InboxPilot takes by itself is told once, with the way to it, when the bar is out of sight.
let updateStep;
function tellUpdate(step) {
  const before = updateStep; updateStep = step;
  if (before !== undefined && step && step !== before && !inSight($('update-bar'))) notify(`${$('update-title').textContent}.`, step === 'failed', { label: 'Show it', go: showUpdate });
}
// Takes you to the update bar. It stands above every page. False when there is nothing to update.
function showUpdate() {
  if ($('update-bar').hidden) return false;
  openSettings(false); bringIntoView('update-bar'); return true;
}
function renderUpdate(update) {
  updateState = update;
  const inApp = !!update?.canInstall;
  $('auto-update-row').hidden = !inApp; $('auto-update').checked = !!update?.auto; $('update-auto').checked = !!update?.auto;
  if (update?.updated && localStorage.getItem('inboxpilot-updated') !== update.updated) {
    localStorage.setItem('inboxpilot-updated', update.updated);
    notify(`InboxPilot is updated to version ${update.updated}. Your profile, resumes, accounts and settings are kept.`);
  }
  const bar = $('update-bar');
  const active = ['downloading', 'installing'].includes(update?.phase) || !!update?.installAt || !!update?.installRequested;
  // A download that was cut off, for example because InboxPilot was closed, is known before the first look for updates.
  const unfinished = !active && !!update?.unfinished, version = unfinished ? update.unfinished : update?.latest;
  // Later on an update puts off that one. It does not hide that its download was cut off afterwards.
  const putOff = unfinished ? `${version} unfinished` : version;
  if ((!update?.available && !unfinished) || (!active && !update.installError && localStorage.getItem('inboxpilot-update-later') === putOff)) { bar.hidden = true; tellUpdate(''); return; }
  const installer = inApp && (update.kind === 'installer' || unfinished), size = update.size ? ` (${megabytes(update.size)} MB)` : '';
  const kept = 'Your profile, resumes, accounts and settings are kept.';
  // Which version is open now, and when the new one is really there.
  const now = `You still have version ${update.current}.`, then = `Only then do you have version ${version}.`;
  let title = `InboxPilot ${version} is available`, copy, button = 'Update now', later = 'Later', progress = null;
  if (!installer) {
    copy = update.kind === 'installer'
      ? `You have version ${update.current}. Download the installer${size} and open it. It closes InboxPilot, installs the new version and keeps your profile, resumes, accounts and Start with Windows setting. If Windows says it protected your PC, choose More info, then Run anyway.`
      : `You have version ${update.current}. Download the new ZIP${size}, close InboxPilot, extract the ZIP to a new folder and open InboxPilot.exe there (Start InboxPilot.cmd in versions before 0.3.0). Your profile, resumes and accounts stay on this computer. If Start with Windows is on, turn it off here first and on again in the new version.`;
    button = '';
  } else if (update.phase === 'installing') {
    title = `Installing InboxPilot ${update.latest}`; copy = `${now} InboxPilot closes and opens again in a moment. ${then} ${kept}`; button = ''; later = '';
  } else if (update.phase === 'downloading') {
    progress = update.size ? Math.min(100, Math.round(update.received / update.size * 100)) : 0;
    title = `Downloading InboxPilot ${update.latest}`;
    copy = `${progress}% of ${megabytes(update.size)} MB. ${now} ${update.installRequested || update.auto ? `Keep InboxPilot open: when the download is done, it checks it, installs it and opens again. ${then}` : 'Keep InboxPilot open until the download is done. You can keep working meanwhile.'}`;
    button = '';
  } else if (update.installAt) {
    title = `InboxPilot ${update.latest} installs in ${countdown(update.installAt)}`;
    copy = `${now} The new version is downloaded and checked. InboxPilot closes, installs it and opens again. ${then} ${kept} Choose Not now to install it after InboxPilot next starts.`;
    button = 'Install now'; later = 'Not now';
  } else if (update.phase === 'ready') {
    title = `InboxPilot ${update.latest} is ready to install`;
    copy = `${now} The new version is downloaded and checked. Choose Install now: InboxPilot closes, installs it and opens again. ${then} ${kept}${update.auto && update.postponed ? ' It also installs after InboxPilot next starts.' : ''}`;
    button = 'Install now';
  } else if (unfinished) {
    const here = update.size && update.received ? ` ${megabytes(update.received)} of ${megabytes(update.size)} MB are here already.` : '';
    title = 'The update was not finished'; button = 'Continue';
    copy = `${now} Version ${version} is not installed yet.${here} ${update.auto && !update.postponed && !update.checkedAt ? 'InboxPilot goes on with it by itself in a moment. ' : ''}Choose Continue: InboxPilot downloads the rest, checks it, installs it and opens again. ${then} ${kept}`;
  } else {
    copy = `${now} Choose Update now: InboxPilot downloads version ${version}${size}, checks it, installs it and opens again. ${then} ${kept}`;
  }
  $('update-title').textContent = title; $('update-copy').textContent = copy;
  $('update-progress').hidden = progress === null; if (progress !== null) $('update-progress').value = progress;
  $('update-error').hidden = !update.installError; $('update-error').textContent = update.installError || '';
  $('update-install').hidden = !button; $('update-install').textContent = button; $('update-install').disabled = false;
  $('update-later').hidden = !later; $('update-later').textContent = later;
  // The download link stays as a fallback when an in-app update fails.
  $('update-download').hidden = (installer && !update.installError) || !update.downloadUrl;
  $('update-download').href = update.downloadUrl; $('update-download').dataset.kind = update.kind || 'zip'; $('update-notes').href = update.pageUrl;
  $('update-auto-row').hidden = !installer || update.auto || update.phase === 'installing';
  bar.dataset.version = putOff; bar.hidden = false;
  tellUpdate(update.phase === 'installing' ? 'installing' : update.installAt ? 'soon' : update.installError ? 'failed' : update.phase || 'offered');
}
// Asks often while something is happening, otherwise every 30 seconds. Telling the service whether this page is visible
// lets an automatic update reopen InboxPilot in the notification area when nobody is looking at the window.
window.refreshUpdates = () => loadUpdate();
async function loadUpdate() {
  clearTimeout(updateTimer);
  try { renderUpdate(await api(`/api/update?visible=${document.visibilityState === 'visible' ? 1 : 0}`)); } catch {}
  const active = ['downloading', 'installing'].includes(updateState?.phase) || !!updateState?.installRequested || !!updateState?.installAt;
  updateTimer = setTimeout(loadUpdate, active ? 1000 : 30000);
}
document.addEventListener('visibilitychange', () => { if (token) loadUpdate(); });
async function setAutoUpdate(on) {
  try { renderUpdate(await api('/api/update/auto', { auto: on })); notify(on ? 'InboxPilot now downloads and installs updates by itself. It tells you before it closes to install one.' : 'Automatic updates are off. InboxPilot still tells you when an update is out.'); await loadUpdate(); if (on) showUpdate(); }
  catch (error) { notify(friendlyError(error), true); loadUpdate(); }
}
$('auto-update').onchange = event => setAutoUpdate(event.target.checked);
$('update-auto').onchange = event => setAutoUpdate(event.target.checked);
$('update-install').onclick = async function () {
  this.disabled = true;
  try { localStorage.removeItem('inboxpilot-update-later'); renderUpdate(await api('/api/update/install', {})); loadUpdate(); }
  catch (error) { notify(friendlyError(error), true); this.disabled = false; }
};
$('update-later').onclick = async () => {
  if (updateState?.installAt) { try { renderUpdate(await api('/api/update/postpone', {})); } catch (error) { notify(friendlyError(error), true); } return; }
  localStorage.setItem('inboxpilot-update-later', $('update-bar').dataset.version || ''); $('update-bar').hidden = true;
};
$('update-download').onclick = () => notify($('update-download').dataset.kind === 'installer'
  ? 'Your browser is downloading the update. When it finishes, open the installer from your Downloads.'
  : 'Your browser is downloading the update. When it finishes, extract the ZIP and open InboxPilot.exe in the new folder.');
$('check-updates').onclick = async function () {
  this.disabled = true;
  try {
    const update = await api('/api/update/check', {}); localStorage.removeItem('inboxpilot-update-later'); renderUpdate(update);
    // The bar says where the update stands and has its buttons, so you are taken there.
    const shown = showUpdate();
    notify(update.error || (shown ? `${$('update-title').textContent}.` : `You have the latest version (${update.current}).`), !!update.error);
    loadUpdate();
  }
  catch (error) { notify(friendlyError(error), true); }
  finally { this.disabled = false; }
};
// Passphrase lock (src/security/lock.mjs). While InboxPilot is locked, this screen covers the page and the service
// answers nothing that uses your data.
let lockState = null, lastActivity = 0;
function showLockScreen(state) {
  if (state) lockState = state;
  if (!$('lock-screen').hidden) return;
  // Nothing about your mail stays open in front of the lock, and the microphone stops.
  for (const box of document.querySelectorAll('dialog[open]')) box.close();
  window.voiceInput?.stop();
  $('lock-screen').hidden = false; document.body.classList.add('locked');
  for (const part of document.querySelectorAll('body > .rail, body > main')) part.inert = true;
  $('unlock-message').textContent = lockState?.waitSeconds ? `Wait ${lockState.waitSeconds} seconds before trying again.` : '';
  $('unlock-passphrase').value = '';
  $('unlock-passphrase').focus();
}
function hideLockScreen() {
  $('lock-screen').hidden = true; document.body.classList.remove('locked');
  for (const part of document.querySelectorAll('body > .rail, body > main')) part.inert = false;
}
$('unlock-form').addEventListener('submit', async event => {
  event.preventDefault();
  const button = $('unlock-button'), field = $('unlock-passphrase');
  if (!field.value) { $('unlock-message').textContent = 'Enter your passphrase.'; field.focus(); return; }
  button.disabled = true; $('unlock-message').textContent = 'Opening your data…';
  try {
    lockState = await api('/api/lock/unlock', { passphrase: field.value });
    field.value = ''; hideLockScreen(); lastActivity = Date.now();
    document.dispatchEvent(new Event('session-ready')); await refresh(true);
  } catch (error) { $('unlock-message').textContent = friendlyError(error); field.select(); }
  finally { button.disabled = false; }
});
// Clicks and keys in this window count as use, so InboxPilot does not lock itself while you work in it. It is told at
// most once a minute, and only when it can lock by itself.
for (const type of ['pointerdown', 'keydown', 'wheel']) document.addEventListener(type, () => {
  if (!token || !lockState?.passphrase || !$('lock-screen').hidden || Date.now() - lastActivity < 60000) return;
  lastActivity = Date.now();
  api('/api/lock/active', {}).catch(() => {});
}, { passive: true, capture: true });
// It may have locked itself while the window sat unused: look every 30 seconds, and when the window is shown again.
async function checkLock() {
  if (!token || !lockState?.passphrase || !$('lock-screen').hidden) return;
  try { const state = await api('/api/lock'); if (state.locked) showLockScreen(state); } catch {}
}
setInterval(checkLock, 30000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkLock(); });
function renderLock(state) {
  lockState = state;
  const on = state.passphrase;
  $('lock-set').hidden = on; $('lock-manage').hidden = !on; $('erase-passphrase-row').hidden = !on;
  $('lock-summary').textContent = !on ? 'Passphrase: off. InboxPilot opens your data with your Windows sign-in alone.'
    : state.autoLockMinutes ? `Passphrase: on. InboxPilot asks for it each time it starts, and locks itself after ${state.autoLockMinutes >= 60 ? `${state.autoLockMinutes / 60} hour${state.autoLockMinutes === 60 ? '' : 's'}` : `${state.autoLockMinutes} minutes`} without use.`
    : 'Passphrase: on. InboxPilot asks for it each time it starts, and locks when you choose Lock now.';
  if (on) $('lock-auto').value = String(state.autoLockMinutes);
  if (state.audit) $('audit-check').textContent = state.audit.ok
    ? `Activity log: ${state.audit.count} ${state.audit.count === 1 ? 'entry' : 'entries'}, checked just now. None was changed or removed.`
    : `Activity log: entry ${state.audit.brokenAt} or one after it was changed or removed outside InboxPilot. InboxPilot keeps working; report this if you did not restore an older copy of your data.`;
}
async function loadLock() { try { renderLock(await api('/api/lock?audit=1')); } catch {} }
async function lockAction(button, work) {
  button.disabled = true;
  try { await work(); } catch (error) { notify(friendlyError(error), true); } finally { button.disabled = false; }
}
const samePassphrase = (first, second) => {
  if (first.value !== second.value) throw new Error('The two new passphrases are not the same. Type them again.');
  return first.value;
};
$('lock-save').onclick = function () {
  lockAction(this, async () => {
    const passphrase = samePassphrase($('lock-new'), $('lock-confirm'));
    renderLock(await api('/api/lock/passphrase', { passphrase }));
    $('lock-new').value = $('lock-confirm').value = '';
    notify('Passphrase set. InboxPilot now asks for it each time it starts. Keep it somewhere safe: nobody can recover it.');
    loadLock();
  });
};
$('lock-auto').onchange = function () {
  lockAction(this, async () => { renderLock(await api('/api/lock/auto', { minutes: Number(this.value) })); notify('Saved.'); loadLock(); });
};
$('lock-now').onclick = function () {
  lockAction(this, async () => { showLockScreen(await api('/api/lock/now', {})); });
};
$('lock-change').onclick = function () {
  lockAction(this, async () => {
    const passphrase = samePassphrase($('lock-change-new'), $('lock-change-confirm'));
    renderLock(await api('/api/lock/passphrase', { passphrase, current: $('lock-current').value }));
    for (const id of ['lock-current', 'lock-change-new', 'lock-change-confirm']) $(id).value = '';
    notify('Passphrase changed. Use the new one from now on.');
    loadLock();
  });
};
$('lock-remove').onclick = function () {
  lockAction(this, async () => {
    if (!await askUser({ title: 'Remove the passphrase?', text: 'InboxPilot will then open for anyone who is signed in to your Windows account.', yes: 'Remove passphrase', danger: true })) return;
    renderLock(await api('/api/lock/passphrase/remove', { passphrase: $('lock-current').value }));
    for (const id of ['lock-current', 'lock-change-new', 'lock-change-confirm']) $(id).value = '';
    notify('Passphrase removed.');
    loadLock();
  });
};
async function init() {
  try {
    token = await connectSession(); tellProblems();
    const session = await api('/api/session');
    if (session.version) $('edition').textContent = `Version ${session.version}`;
    if (!token) throw Object.assign(new Error(desktopHost ? 'InboxPilot did not start properly. Close it and open it again.' : 'This page is not connected to InboxPilot. Open InboxPilot from the Start menu or its desktop shortcut.'), { status: 401 });
    await api('/api/update'); // Confirms the session before anything else loads.
    loadUpdate();
    lockState = await api('/api/lock');
    if (lockState.locked) { $('status-label').textContent = 'Locked'; showLockScreen(lockState); pageReady(); return; }
    document.dispatchEvent(new Event('session-ready'));
    await refresh(true);
  }
  catch (error) {
    $('status-label').textContent = error.status === 401 ? 'Not connected' : 'Not responding';
    $('automation-status').textContent = error.status === 401 ? 'Open InboxPilot from the Start menu to see your mail.' : 'InboxPilot is not responding. Close it and open it again.';
    profileNotShown('InboxPilot could not load your profile. Nothing was removed. Close InboxPilot and open it again.');
    notify(friendlyError(error), true);
  }
}
// The page consists of several files, and each draws its own part. Data that arrives before one of them would leave that
// part empty, so nothing is asked for until all of them have run. Right after an update that can take a moment, because
// Windows checks every new file first.
document.addEventListener('DOMContentLoaded', init);
