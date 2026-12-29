// Google's rules for AI tools, on the page: Google's own question before an application goes out, what each Gmail account
// still needs, what InboxPilot tells you before you connect one, and Delete my data. Uses the page's shared helpers.

// ---------- Google's question ----------
// It is shown as Google wrote it, with Google's answers. Nothing is chosen for you, and closing the window answers nothing.
let answerGoogleBox = null;
function showGoogleQuestion(form, reading = false) {
  const box = $('google-question'), text = $('google-question-text'), list = $('google-question-options'), send = $('google-question-send');
  answerGoogleBox?.('');
  // Google marks words in its question with ** **; nothing else in it is given a meaning.
  text.replaceChildren(...String(form.message || '').split(/(\*\*[^*]+\*\*)/).filter(Boolean).map(part => /^\*\*[^*]+\*\*$/.test(part) ? make('strong', part.slice(2, -2)) : document.createTextNode(part)));
  $('google-question-legend').textContent = form.title || 'Your answer';
  list.replaceChildren(...form.options.map((option, index) => {
    const label = make('label', undefined, 'check-label'), input = make('input');
    Object.assign(input, { type: 'radio', name: 'google-answer', value: option.value, id: `google-answer-${index}` });
    input.onchange = () => { send.disabled = false; $('google-question-always').hidden = reading || !/ALWAYS/.test(input.value); };
    label.append(input, make('span', option.label)); return label;
  }));
  send.disabled = true; $('google-question-always').hidden = true; $('google-question-reading').hidden = !reading;
  return new Promise(resolve => {
    answerGoogleBox = answer => { answerGoogleBox = null; if (box.open) box.close(); resolve(answer); };
    box.showModal(); list.querySelector('input')?.focus();
  });
}
$('google-question-send').onclick = () => answerGoogleBox?.($('google-question-options').querySelector('input:checked')?.value || '');
$('google-question-later').onclick = () => answerGoogleBox?.('');
$('google-question').addEventListener('close', () => answerGoogleBox?.(''));

// After you approved an application: it went out, or Google asks you first.
async function afterSending(id, result) {
  if (!result.google) { notify('Gmail accepted the approved application.'); return true; }
  const choice = await showGoogleQuestion(result.google);
  if (!choice) { notify('Nothing was sent. Google’s question stays with the application until you answer it.'); return false; }
  let answer; try { answer = await api('/api/drafts/google', { id, choice }); } catch (error) { await loadAutomation(false); throw error; }
  if (answer.google) return afterSending(id, answer);
  notify(answer.denied ? 'You told Google not to allow it, so nothing was sent.' : 'Gmail accepted the approved application.');
  return !answer.denied;
}
// Google's question about reading an account: it is fetched now, and after an “Always allow” the next one follows at once.
async function answerReading(id) {
  let { google } = await api('/api/accounts/question', { id });
  if (!google) { notify('Google has no question about this account now.'); return; }
  while (google) {
    const choice = await showGoogleQuestion(google, true);
    if (!choice) { notify('Nothing was answered. Google’s question stays with this account until you answer it.'); return; }
    const answer = await api('/api/accounts/answer', { id, choice });
    google = answer.google;
    if (!google) notify(answer.denied ? 'You told Google not to allow it. The question stays with this account.' : answer.once ? 'Google allowed this one email and asks again at the next one.' : 'Done. Google has your answer.');
  }
}
const discardedText = (result, text) => result.left ? `${text} Its draft is still in your Gmail, because InboxPilot may not delete anything there. You can delete it yourself.` : text;
const discardAsk = () => automationState.googleRules?.on ? 'It has not been sent. Its draft stays in your Gmail until you delete it there. You can write it again from the email later.' : 'It has not been sent. Its draft is deleted from your Gmail too. You can write it again from the email later.';

// ---------- Each Gmail account ----------
const GOOGLE_SETUP = ['MCP_API_DISABLED', 'MCP_FORBIDDEN'];
function link(text, href) { const node = make('a', text); node.href = href; node.target = '_blank'; node.rel = 'noreferrer'; return node; }
function googleRulesPart(account) {
  const out = [], on = automationState.googleRules?.on, state = account.mcp;
  if (account.earlierApp) out.push(make('p', `This account still signs in with your earlier Google app. Choose Connect again to change it over to the new one. Everything InboxPilot made from its mail stays.${on && !state?.ready ? ' Until then, InboxPilot cannot read this account.' : ''}`, 'review-warning'));
  else if (state?.ready) {
    out.push(make('p', on ? 'Set up for Google’s rules for AI tools.' : 'Set up for Google’s rules for AI tools, which start on 1 February 2027.', 'field-hint'));
    if (state.asks) out.push(make('p', on ? 'Google asks for your OK before InboxPilot may read some emails in this account. Until you answer, InboxPilot cannot read them.' : 'Google asks for your OK before InboxPilot may read some emails in this account under these rules. Everything works as before until 1 February 2027. Please answer by then.', on ? 'review-warning' : 'field-hint'), action('Answer Google', () => answerReading(account.id)));
    else if (state.reads && new Date(state.reads.until) > new Date()) out.push(make('p', `Google lets InboxPilot read this account without asking each time (“${state.reads.label}”), until ${new Date(state.reads.until).toLocaleDateString()} at the latest.`, 'field-hint'));
  }
  else if (GOOGLE_SETUP.includes(state?.code)) {
    // The number at the start of a client ID is its project, so the links open the right one.
    const project = (account.personalClient || automationState.clientId || '').match(/^(\d+)-/)?.[1], at = page => `https://console.cloud.google.com/${page}${project ? `?project=${project}` : ''}`;
    out.push(make('p', on ? 'Google’s rules for AI tools are in force, and your Google app is not set up for them yet. InboxPilot cannot read this account until you do the two steps below.' : 'From 1 February 2027, Google needs two more settings in your Google app. Until then, everything works as before.', on ? 'review-warning' : 'field-hint'));
    out.push(make('p', `The quickest way is a new Google app for this account, made in a few clicks.${/@(?:gmail|googlemail)\.com$/i.test(account.email) ? '' : ' If your school or company does not allow it, use the two steps below.'} Everything InboxPilot made from its mail stays.`, 'field-hint'), action('Set it up in a few clicks', async () => openConnectWindow(againFor(account))));
    const steps = make('details', undefined, 'google-steps'), list = make('ol', undefined, 'setup-steps'), first = make('li'), second = make('li'), third = make('li');
    steps.open = !!on || openSteps.has(account.id); steps.ontoggle = () => steps.open ? openSteps.add(account.id) : openSteps.delete(account.id);
    first.append('Open the ', link('Gmail MCP API', at('apis/library/gmailmcp.googleapis.com')), ' in Google Cloud and choose ', make('b', 'Enable'), '.');
    second.append('Open ', link('Clients', at('auth/clients')), ', choose the client you use for InboxPilot, tick ', make('b', 'Use this client for an AI-powered agent'), ' and save.');
    third.append('Wait a few minutes, then choose ', make('b', 'Check again'), '.');
    // Google left clients that were not marked by 12 November 2026 as they are, so those need a new one.
    const cannot = make('p', undefined, 'field-hint');
    cannot.append(make('b', 'You cannot tick it?'), ' Google no longer changes clients that were not marked by 12 November 2026. ');
    if (account.personalClient) cannot.append('Make a new Personal-mode app for this account, and connect the account with it under ', make('b', 'More ways to connect'), ', or choose ', make('b', 'Set it up in a few clicks'), '.');
    else cannot.append(link('Create a new client', at('auth/clients/create')), ' in the same project: choose ', make('b', 'Desktop app'), ' and tick the box there. Paste its ID and secret above under ', make('b', 'More ways to connect'), ' in ', make('b', 'Google app setup'), ' and save. Then choose ', make('b', 'Connect again'), ' on each account.');
    cannot.append(' Nothing InboxPilot made from your mail is removed.');
    list.append(first, second, third); steps.append(make('summary', account.personalClient ? 'The two steps in Google Cloud' : 'Or keep your Google app: two steps in Google Cloud'), make('p', account.personalClient ? 'Do them while you are signed in to Google Cloud with this account.' : 'Do them once, while you are signed in to Google Cloud with the account you made your Google app with. They count for every account connected through it.', 'field-hint'), list, cannot, action('Check again', async () => {
      const found = await api('/api/accounts/check', { id: account.id });
      notify(found.ready ? 'Done. This account is set up for Google’s rules.' : found.code === 'MCP_API_DISABLED' ? 'Google says the Gmail MCP API is not turned on yet. After you enable it, Google can take a few minutes.' : found.code === 'MCP_FORBIDDEN' ? 'Google does not let your app in yet. Check that “Use this client for an AI-powered agent” is ticked, then wait a few minutes. If you cannot tick it, make a new client: the steps are on the card.' : 'Google could not be asked right now. Try again in a few minutes.', !found.ready);
    }));
    out.push(steps);
  }
  const limit = automationState.limits?.[account.id]; if (limit) out.push(make('p', limit, 'review-warning'));
  if (account.googleAllows && new Date(account.googleAllows.until) > new Date()) {
    const line = make('p', `Google lets InboxPilot send from this account without asking you each time (“${account.googleAllows.label}”), until ${new Date(account.googleAllows.until).toLocaleDateString()} at the latest. `, 'field-hint');
    line.append('You can take that back in ', link('Google’s settings', 'https://studio.workspace.google.com/settings'), '.'); out.push(line);
  }
  return out;
}
const openSteps = new Set();
// Fewer days than before: what is older goes at once, so that is said first.
const askFewerDays = async days => !(days >= 7 && days < (automationState?.settings.keepDays || 30)) || askUser({
  title: `Keep only the last ${days} days?`, text: `InboxPilot then removes the summaries, applications and answers it made more than ${days} days ago. Your mail stays in Gmail.`, yes: 'Keep only these', no: 'Change nothing',
});
// Said before Google's sign-in opens, every time an account is connected for the first time.
const askBeforeConnecting = () => askUser({
  title: 'Before you connect Gmail',
  text: `InboxPilot reads the emails in this account to sort and summarise them, find dates and prepare applications for you.\n\n${onlineService() ? `The model you chose runs online, so the text of those emails goes to ${onlineService()}. Choose a model on this PC to keep them here.` : 'Your model runs on this PC, so the text of your emails stays here. It leaves this PC only if you choose an online model.'}\n\nWhat InboxPilot makes from your mail is kept locked on this PC, from 1 February 2027 for ${automationState?.settings.keepDays || 30} days at most. It is never sold, used for advertising or used to train a model. You can disconnect the account or delete everything at any time.`,
  yes: 'Continue to Google', no: 'Not now',
});

// ---------- Connecting in a few clicks ----------
// Google's own page makes a Google app for one account in one step and hands out a small file. InboxPilot finds that file in
// Downloads, or reads the one you pick, and then Google's sign-in opens (src/google-app-file.mjs).
let connecting = null;
// What an account may do now stays, and a permission ticked above is added.
const againFor = account => { const has = scope => (account.scopes || []).includes(scope); return { accountId: account.id, email: account.email, calendar: $('grant-calendar').checked || has(SCOPE.calendar), send: $('grant-send').checked || has(SCOPE.send) || has(SCOPE.drafts) }; };
function connectSay(text, bad = false) { const line = $('connect-status'); line.textContent = text; line.hidden = !text; line.classList.toggle('bad', bad); }
function connectStep(step) {
  for (const item of $('connect-steps').children) {
    const own = Number(item.dataset.step);
    item.classList.toggle('done', own < step); item.classList.toggle('now', own === step);
    if (own === step) item.setAttribute('aria-current', 'step'); else item.removeAttribute('aria-current');
  }
  $('connect-open').classList.toggle('secondary', step > 1); $('connect-open').textContent = step > 1 ? 'Open Google’s page again' : 'Open Google’s page';
  $('connect-signin').hidden = step < 3;
}
function openConnectWindow(options) {
  connecting = { ...options, clientId: '' };
  $('connect-title').textContent = options.email ? 'Set up this account in a few clicks' : 'Connect Gmail';
  $('connect-lead').textContent = 'Three steps, once for each account. Google gives you a small file, and InboxPilot does the rest.';
  $('connect-who').textContent = options.email ? `Sign in there with ${options.email}.` : 'Sign in there with the Gmail you want to connect.';
  connectStep(1); connectSay(''); $('connect-window').showModal(); $('connect-open').focus();
}
async function connectTry(button, work) {
  const own = connecting; button.disabled = true;
  try { await work(own); } catch (error) { if (own && own === connecting) connectSay(friendlyError(error), true); } finally { button.disabled = false; }
}
$('connect-open').onclick = function () {
  connectTry(this, async own => {
    const { page, watching } = await api('/api/oauth/setup', {});
    if (own !== connecting) return;
    window.open(page, '_blank', 'noopener,noreferrer'); connectStep(2);
    connectSay(watching ? 'InboxPilot is waiting for the file from Google.' : 'InboxPilot cannot look into your Downloads folder. When Google has given you the file, choose it yourself.', !watching);
    if (watching) connectLook(own, own.look = {});
  });
};
async function connectLook(own, look) {
  while (own === connecting && own.look === look) {
    await new Promise(resolve => setTimeout(resolve, 1500));
    let found; try { found = await api('/api/oauth/look', {}); } catch { continue; }
    if (own !== connecting || own.look !== look) return;
    if (found.clientId) { try { await connectSignIn(own, found.clientId); } catch (error) { connectSay(friendlyError(error), true); } return; }
    if (found.problem) connectSay(found.problem, true);
    if (!found.watching) { connectSay('InboxPilot has stopped waiting. Open Google’s page again, or choose the file yourself.', true); return; }
  }
}
async function connectSignIn(own, clientId) {
  own.look = null; own.clientId = clientId;
  const { url } = await api('/api/oauth/connect', { personal: { clientId }, accountId: own.accountId || '', calendar: own.accountId ? own.calendar : $('grant-calendar').checked, send: own.accountId ? own.send : $('grant-send').checked, desktop: !!desktopHost });
  if (own !== connecting) return;
  connectStep(3); connectSay('InboxPilot has the file. Finish signing in to Google in your browser.');
  window.open(url, '_blank', 'noopener,noreferrer');
  // An error is shown in this window while it is open. Once connected, it closes.
  watchGoogleConnection(problem => {
    if (own !== connecting) return false;
    if (problem) { connectSay(problem, true); $('connect-signin').focus(); return true; }
    $('connect-window').close(); return true;
  });
}
$('connect-signin').onclick = function () { connectTry(this, own => connectSignIn(own, own.clientId)); };
$('connect-cancel').onclick = () => $('connect-window').close();
$('connect-window').addEventListener('close', () => { const waiting = connecting?.look; connecting = null; if (waiting) api('/api/oauth/setup/stop', {}).catch(() => {}); });
// The file you pick: for the window above, or for the Google app that several accounts share.
let filePicked = null;
const pickGoogleFile = use => { filePicked = use; $('google-file').value = ''; $('google-file').click(); };
$('google-file').onchange = async () => { const file = $('google-file').files[0]; if (file) await filePicked?.(file.size > 20000 ? '' : await file.text()); };
$('connect-file').onclick = function () { pickGoogleFile(text => connectTry(this, async own => connectSignIn(own, (await api('/api/oauth/file', { text })).clientId))); };
$('oauth-file').onclick = function () {
  pickGoogleFile(text => lockAction(this, async () => {
    const { clientId } = await api('/api/oauth/file', { text });
    $('oauth-client').value = clientId; $('oauth-secret').value = ''; $('oauth-secret').placeholder = 'Taken from the file';
    notify('InboxPilot has read the file. Now choose Save Google app settings.');
  }));
};

// ---------- Delete my data ----------
$('erase-data').onclick = function () {
  lockAction(this, async () => {
    const passphrase = $('erase-passphrase').value;
    if (lockState?.passphrase && !passphrase) { $('erase-passphrase').focus(); throw new Error('Enter your passphrase first.'); }
    if (!await askUser({ title: 'Delete all your data?', text: 'InboxPilot signs out of every Gmail account at Google and deletes everything it keeps on this PC: summaries, applications, resumes, your profile, questions, settings and keys.\n\nNobody can bring it back. Your mail, and the drafts and sent mail in Gmail, stay as they are. The app and your AI models stay too.', yes: 'Delete everything', danger: true })) return;
    notify('Deleting your data. This can take a minute.');
    const result = await api('/api/lock/erase', { confirm: true, ...(passphrase ? { passphrase } : {}) });
    $('erase-passphrase').value = '';
    // This tab stays connected; everything else the page kept goes.
    try { const own = sessionStorage.getItem(SESSION_KEY); localStorage.clear(); sessionStorage.clear(); if (own) sessionStorage.setItem(SESSION_KEY, own); } catch { /* Nothing was kept. */ }
    hideNotification();
    await askUser({ title: 'Your data is deleted', text: result.byHand?.length ? `Google could not be reached to end the access to ${result.byHand.join(' and ')}. Open myaccount.google.com/permissions with that account and remove InboxPilot there.` : 'InboxPilot is signed out of your Gmail and starts again as new.', yes: 'Start again', no: '' });
    location.reload();
  });
};
