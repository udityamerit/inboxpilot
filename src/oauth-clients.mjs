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
