// Accounts sign in to Google through an OAuth client: by default the Google app you published, which every account can
// share (state.oauth), or the account's own Personal-mode client (account.oauth). Only the Google account that created
// a Personal-mode app can sign in to it, and it is never signed out after 7 days (plan 4.2).
export const CLIENT_ID = /^[A-Za-z0-9._-]+\.apps\.googleusercontent\.com$/;

export function validClient(client) {
  return CLIENT_ID.test(client?.clientId || '') && typeof client.clientSecret === 'string' && client.clientSecret.length >= 5 && client.clientSecret.length <= 300;
}

// The client an account signs in with.
export function clientOf(state, account) {
  return account?.oauth?.clientId ? account.oauth : state.oauth || {};
}

// The Google Cloud project a client belongs to: the number its ID begins with. Google keeps one permission for each person
// and project, so ending one sign-in ends the sign-ins of every client in that project.
const projectOf = client => /^(\d+)-/.exec(client?.clientId || '')?.[1] || client?.clientId || '';
export const sameProject = (a, b) => !!projectOf(a) && projectOf(a) === projectOf(b);

// Puts another shared Google app in place. An account that signed in through the one before keeps that one (`earlier`)
// until it signs in again, so it goes on working and nothing made from its mail is touched. Returns how many still have to
// sign in again.
export function replaceSharedClient(state, { clientId, clientSecret }) {
  const before = state.oauth || {};
  let waiting = 0;
  for (const account of state.accounts || []) {
    if (account.oauth?.earlier && account.oauth.clientId === clientId) delete account.oauth;
    else if (!account.oauth?.clientId && before.clientId && before.clientId !== clientId && account.tokens?.refresh_token) account.oauth = { clientId: before.clientId, clientSecret: before.clientSecret, earlier: true };
    if (account.oauth?.earlier) waiting++;
  }
  state.oauth = { clientId, clientSecret };
  return waiting;
}
