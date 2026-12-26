// The account you chose. One rule, kept here for every part of InboxPilot: with one account chosen, only its mail is
// fetched, and only what came from its mail is shown or answered from; with All accounts, every connected one. The page
// never receives what belongs to another account, so nothing on a screen has to remember to hide it.
//
// An application belongs to the account the job email reached, whichever account sends it. An email that reached both
// accounts belongs to both.
export const ALL = 'all';

export const chosenAccount = state => state.accounts.some(account => account.id === state.settings?.account) ? state.settings.account : ALL;
export const inboxesOf = alert => [alert.accountId, ...(alert.copies || []).map(copy => copy.accountId)];
export function draftInboxes(state, draft) {
  const alert = state.alerts.find(item => item.id === draft.alertId);
  return alert ? inboxesOf(alert) : [draft.inboxId || draft.accountId];
}
export const mayFetch = (state, accountId) => { const chosen = chosenAccount(state); return chosen === ALL || chosen === accountId; };

// Activity without an account of its own is about InboxPilot itself (settings, security, your profile). What is about
// mail but does not say whose is left out while one account is chosen.
const GENERAL = new Set(['settings', 'security', 'sending', 'profile', 'resume', 'update', 'cloud', 'style', 'voice', 'account', 'account-error']);
function activityFor(state, chosen) {
  const others = state.accounts.filter(account => account.id !== chosen).map(account => account.email.toLowerCase());
  return state.audit.filter(entry => entry.accounts ? entry.accounts.includes(chosen) : GENERAL.has(entry.type) && !others.some(email => String(entry.message).toLowerCase().includes(email)));
}

// The state as one account sees it. `everyAccount` keeps the full list, to tell whose address is whose.
export function scoped(state) {
  const chosen = chosenAccount(state);
  if (chosen === ALL) return { ...state, everyAccount: state.accounts };
  const alerts = state.alerts.filter(alert => inboxesOf(alert).includes(chosen)).map(alert => {
    if (alert.accountId === chosen) return alert.copies?.length ? { ...alert, copies: [] } : alert;
    // The same email, as it lies in the chosen account.
    const copy = alert.copies.find(item => item.accountId === chosen);
    return { ...alert, accountId: chosen, messageId: copy.messageId || alert.messageId, copies: [] };
  });
  const ids = new Set(alerts.map(alert => alert.id));
  return {
    ...state, alerts, everyAccount: state.accounts,
    accounts: state.accounts.filter(account => account.id === chosen),
    drafts: state.drafts.filter(draft => draftInboxes(state, draft).includes(chosen)),
    requests: (state.requests || []).filter(request => ids.has(request.alertId)),
    filtered: (state.filtered || []).filter(entry => entry.accountId === chosen),
    suggestions: (state.suggestions || []).filter(item => !item.alertId || ids.has(item.alertId)),
    // A conversation belongs to the choice it was held under: its answers are built from that mail.
    conversations: (state.conversations || []).filter(conversation => conversation.account === chosen),
    audit: activityFor(state, chosen),
  };
}

// How many applications of other accounts wait or are about to go out, so that none goes out without a word.
export function elsewhere(state) {
  const chosen = chosenAccount(state), others = chosen === ALL ? [] : state.drafts.filter(draft => !draftInboxes(state, draft).includes(chosen));
  return { waiting: others.filter(draft => ['review', 'uncertain'].includes(draft.status)).length, going: others.filter(draft => ['outbox', 'sending'].includes(draft.status)).length };
}
