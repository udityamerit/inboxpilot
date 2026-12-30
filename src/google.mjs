import http from 'node:http';
import { randomBytes, createHash } from 'node:crypto';
import { AppError, unreachable } from './errors.mjs';
import { hash } from './mail.mjs';
import { listText, note } from './activity.mjs';
import { clientOf, sameProject, validClient } from './oauth-clients.mjs';
import { queueRevoke } from './background.mjs';
import { GMAIL } from './mail/gmail-rest.mjs';
import { accountKind } from './pipeline/rules.mjs';

// Signing in to Google and Google Calendar. Gmail itself is reached through a mail gateway (mail/gateway.mjs).
const CALENDAR = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const escapeHtml = text => text.replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);
// The address in Google's own statement of who signed in. It comes straight from Google over a secure connection.
const signedIn = token => { try { const { email = '' } = JSON.parse(Buffer.from(String(token).split('.')[1], 'base64url').toString('utf8')); return typeof email === 'string' ? email : ''; } catch { return ''; } };
// The page Google sends the browser back to. Started from the desktop app, it hands control back to the app through the
// inboxpilot:// link (the browser asks once whether to open InboxPilot); the app also notices the new account on its own.
export function callbackPage({ ok, heading, detail, returnToApp }) {
  const back = returnToApp ? `inboxpilot://${ok ? 'connected' : 'open'}` : '';
  const next = returnToApp ? 'You can close this tab. InboxPilot opens again by itself; if it does not, use the button.' : 'You can close this tab. The InboxPilot page updates by itself.';
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    + `<title>${escapeHtml(heading)} · InboxPilot</title>${back ? `<meta http-equiv="refresh" content="1;url=${back}">` : ''}`
    + '<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f3f6f8;color:#173f50;font:16px/1.5 "Segoe UI",system-ui,sans-serif}'
    + 'main{max-width:460px;margin:24px;padding:32px 36px;background:#fff;border:1px solid #d6e1e7;border-radius:12px}h1{margin:0 0 8px;font-size:22px}'
    + 'p{margin:0 0 12px;color:#58707b}.bad{color:#9b2c2c}a{display:inline-block;margin-top:6px;padding:10px 17px;border-radius:7px;background:#173f50;color:#fff;font-weight:600;text-decoration:none}</style></head>'
    + `<body><main><h1${ok ? '' : ' class="bad"'}>${escapeHtml(heading)}</h1><p>${escapeHtml(detail)}</p><p>${next}</p>${back ? `<a href="${back}">Open InboxPilot</a>` : ''}</main></body></html>`;
}
// compose covers drafts and sending; `send` alone was asked for before 0.7 and still works for accounts that hold it. The
// app never asks for gmail.modify or full access, so it cannot delete, move or forward your mail.
export const SCOPES = { read: 'https://www.googleapis.com/auth/gmail.readonly', compose: 'https://www.googleapis.com/auth/gmail.compose', send: 'https://www.googleapis.com/auth/gmail.send', calendar: 'https://www.googleapis.com/auth/calendar.events' };

// Google's reasons for refusing a sign-in that you can act on.
const CONSENT_ERRORS = {
  access_denied: 'Google connection was cancelled.',
  client_user_mismatch: 'Only the Google account that created a Personal-mode app can sign in with it. Sign in with that account, or connect this account with your Google app instead.',
  org_internal: 'This Google app is limited to its own organisation, so this account cannot sign in with it.',
};

export class GoogleClient {
  // Access tokens are kept only in memory (`access`), never in the vault: they last an hour and are fetched again with the
  // account's refresh token after a restart.
  // `strict()` is true once Google's rules for AI tools apply (mail/switch.mjs): Gmail's REST API is then not used here either.
  // `connected(id)` hears of every account that signed in.
  constructor(store, { fetchImpl = fetch, strict = () => false, connected = () => {} } = {}) { this.strict = strict; this.connected = connected; this.store = store; this.fetch = fetchImpl; this.refreshing = new Map(); this.pending = new Set(); this.access = new Map(); }
  async tokenRequest(body) {
    let response;
    try { response = await this.fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body), signal: AbortSignal.timeout(30000), redirect: 'error' }); }
    catch (error) { if (error instanceof AppError) throw error; throw unreachable('GOOGLE_OFFLINE', 'Google did not answer. Check your internet connection; InboxPilot tries again by itself.', error); }
    const value = await response.json().catch(() => ({}));
    if (!response.ok) {
      // Google's error code/description (e.g. invalid_client, redirect_uri_mismatch) contains no secrets and is needed to fix setup.
      const detail = [value.error, value.error_description].filter(item => typeof item === 'string').join(': ').slice(0, 300);
      console.error(`Google sign-in refused${detail ? ` (${detail})` : ''}`);
      const wrongClient = /^(?:invalid_client|unauthorized_client)$/.test(value.error);
      throw Object.assign(new AppError(value.error === 'invalid_grant' ? 'AUTH_REVOKED' : 'GOOGLE_AUTH', wrongClient ? 'Google did not accept your Google app details. Copy the client ID and secret again under Google app setup, then connect.' : 'Google ended InboxPilot’s access to this account. Choose Connect again under Accounts & schedules.', 401), { detail });
    }
    return value;
  }
  async accessToken(accountId) {
    const account = this.store.read().accounts.find(item => item.id === accountId);
    if (!account) throw new AppError('ACCOUNT_MISSING', 'This Gmail account is no longer connected.');
    const cached = this.access.get(accountId);
    if (cached && cached.expiresAt > Date.now() + 60000) return cached.token;
    if (!this.refreshing.has(accountId)) this.refreshing.set(accountId, (async () => {
      // A refresh token works only with the client that issued it: the account's own, or the shared Google app.
      const client = clientOf(this.store.read(), account);
      const value = await this.tokenRequest({ client_id: client.clientId, client_secret: client.clientSecret, grant_type: 'refresh_token', refresh_token: account.tokens?.refresh_token });
      // Google sends a refresh token here only when it replaces the old one; that one is kept in the vault.
      await this.store.update(state => {
        const current = state.accounts.find(item => item.id === accountId); if (!current) throw new AppError('ACCOUNT_MISSING', 'Account was disconnected.');
        if (value.refresh_token && value.refresh_token !== current.tokens?.refresh_token) current.tokens = { refresh_token: value.refresh_token };
      });
      this.access.set(accountId, { token: value.access_token, expiresAt: Date.now() + value.expires_in * 1000 });
      return value.access_token;
    })().finally(() => this.refreshing.delete(accountId)));
    return this.refreshing.get(accountId);
  }
  async request(accountId, url, { method = 'GET', body, retryAuth = true, allowedStatuses = [] } = {}) {
    let response;
    try { response = await this.fetch(url, { method, headers: { Authorization: `Bearer ${await this.accessToken(accountId)}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30000), redirect: 'error' }); }
    catch (error) { if (error instanceof AppError) throw error; throw unreachable('GOOGLE_OFFLINE', 'Google did not answer. Check your internet connection; InboxPilot tries again by itself.', error); }
    if (response.status === 401 && retryAuth) {
      this.access.delete(accountId);
      return this.request(accountId, url, { method, body, retryAuth: false, allowedStatuses });
    }
    if (allowedStatuses.includes(response.status)) return { httpStatus: response.status };
    if (!response.ok) throw Object.assign(new AppError(response.status === 401 ? 'AUTH_REVOKED' : response.status === 429 ? 'RATE_LIMIT' : 'GOOGLE_API', response.status === 401 ? 'Google ended InboxPilot’s access to this account. Choose Connect again under Accounts & schedules.' : response.status === 403 ? 'Google did not allow this. Choose Connect again under Accounts & schedules and tick every permission.' : response.status === 429 ? 'Google asked InboxPilot to slow down. It tries again by itself in a few minutes.' : 'Google could not do this right now. Try again in a few minutes.', response.status === 401 ? 401 : 502), { httpStatus: response.status });
    // A deleted draft is answered with an empty page.
    if (response.status === 204 || method === 'DELETE') return {};
    return response.json();
  }
  // Opens Google's sign-in. With `personal`, the account signs in with that Personal-mode client, which is saved with
  // the account once the sign-in succeeds. With `accountId`, that account signs in again with the client it already
  // uses. Otherwise the shared Google app is used. `send` asks for drafts and sending, which only a personal Gmail is
  // ever asked for: a university or work account is read-only.
  async beginAuth({ calendar = false, send = false, returnToApp = false, accountId = '', personal = null } = {}) {
    const data = this.store.read();
    const existing = accountId ? data.accounts.find(account => account.id === accountId) : null;
    if (accountId && !existing) throw new AppError('ACCOUNT_MISSING', 'This Gmail account is no longer connected.');
    let client;
    if (personal) {
      client = { clientId: String(personal.clientId || '').trim(), clientSecret: String(personal.clientSecret || '').trim(), personal: true };
      if (!validClient(client)) throw new AppError('OAUTH_CONFIG', 'Enter the client ID and secret of the Personal-mode app.');
    } else {
      // An account still on an earlier shared app changes over to the current one now.
      client = existing && !existing.oauth?.earlier ? clientOf(data, existing) : data.oauth || {};
      if (!client.clientId || !client.clientSecret) throw new AppError('OAUTH_SETUP', 'Save your Google Desktop OAuth client ID and secret first.');
    }
    // A new attempt starts clean, so the app can tell this attempt's failure from an earlier one.
    this.lastAuthError = '';
    const state = randomBytes(32).toString('base64url'), verifier = randomBytes(48).toString('base64url');
    const askToSend = send && (!existing || accountKind(existing.email) === 'personal');
    const strict = this.strict(), scopes = [...(strict ? ['openid', 'email'] : []), SCOPES.read, ...(askToSend ? [SCOPES.compose] : []), ...(calendar ? [SCOPES.calendar] : [])];
    let used = false, timer, redirect;
    const callback = http.createServer(async (req, res) => {
      res.setHeader('Content-Type','text/html; charset=utf-8'); res.setHeader('Cache-Control','no-store'); res.setHeader('Referrer-Policy','no-referrer'); res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'");
      let replaced = null;
      try {
        const url = new URL(req.url, redirect);
        if (url.pathname !== '/callback' || used || url.searchParams.get('state') !== state || req.headers.host !== new URL(redirect).host) { res.writeHead(400); res.end('This sign-in link has expired. Go back to InboxPilot and connect again.'); return; }
        used = true;
        if (url.searchParams.has('error')) { const error = url.searchParams.get('error'); throw new AppError('CONSENT_DECLINED', CONSENT_ERRORS[error] || 'Google did not allow the connection. Try again and choose Continue on each Google page.'); }
        const code = url.searchParams.get('code'); if (!code) throw new AppError('OAUTH_CODE', 'Google did not finish the sign-in. Try connecting again.');
        const tokens = await this.tokenRequest({ client_id: client.clientId, client_secret: client.clientSecret, code, code_verifier: verifier, redirect_uri: redirect, grant_type: 'authorization_code' });
        const granted = (tokens.scope || '').split(' ');
        if (!granted.includes(SCOPES.read)) throw new AppError('MISSING_SCOPE','Gmail read permission was not granted.');
        const profile = strict ? { emailAddress: signedIn(tokens.id_token) } : await this.gmailProfile(tokens);
        if (typeof profile.emailAddress !== 'string' || !profile.emailAddress) throw new AppError('GMAIL_PROFILE', 'Google did not say which account signed in. Try connecting again.');
        const id = hash(profile.emailAddress.toLowerCase()).slice(0,24);
        // Google says which address signed in only now. One that must stay read-only is not kept with permission to send.
        if (accountKind(profile.emailAddress) !== 'personal' && (granted.includes(SCOPES.compose) || granted.includes(SCOPES.send))) {
          // Cancelling it at Google would also end a connection this account already has, so then it is only thrown away.
          if (!this.store.read().accounts.some(account => account.id === id)) await this.revoke(tokens.refresh_token || tokens.access_token);
          throw new AppError('READ_ONLY_ACCOUNT', `${profile.emailAddress} is not a personal Gmail address, so InboxPilot only reads it and never sends from it. Untick the box about drafts and sending, then connect it again.`);
        }
        await this.store.update(data => {
          const previous = data.accounts.find(account => account.id === id);
          const own = client.personal ? { clientId: client.clientId, clientSecret: client.clientSecret, personal: true } : null;
          // A refresh token works only with the client that issued it, so an old one is kept only for the same client.
          const sameClient = previous && clientOf(data, previous).clientId === client.clientId;
          const refreshToken = tokens.refresh_token || (sameClient ? previous.tokens?.refresh_token : '');
          if (!refreshToken) throw new AppError('NO_REFRESH_TOKEN','Google did not give InboxPilot lasting access. Connect again and choose Continue on each Google page.');
          if (previous && !sameClient && previous.tokens?.refresh_token) replaced = structuredClone(previous);
          const { oauth: previousClient, ...rest } = previous || {};
          const account = { ...rest, id, email: profile.emailAddress, enabled: true, scopes: granted, tokens: { refresh_token: refreshToken }, ...(own ? { oauth: own } : {}), lastError: '', retryAfter: 0, mcp: null, googleAllows: null, connectedAt: new Date().toISOString() };
          data.accounts = [...data.accounts.filter(item => item.id !== id), account];
          const allowed = [granted.includes(SCOPES.read) && 'read your mail', (granted.includes(SCOPES.compose) ? 'keep application drafts in your Gmail and send them' : granted.includes(SCOPES.send) && 'send mail you approve'), granted.includes(SCOPES.calendar) && 'add calendar events'].filter(Boolean);
          note(data, 'account', `${profile.emailAddress} was connected${previous ? ' again' : ''}${own ? ' with its own Personal-mode Google app' : ''}. Google allows InboxPilot to ${listText(allowed)}.`);
        });
        this.access.set(id, { token: tokens.access_token, expiresAt: Date.now() + tokens.expires_in * 1000 });
        this.lastAuthError = '';
        this.connected(id);
        res.end(callbackPage({ ok: true, heading: 'Gmail connected', detail: `${profile.emailAddress} is connected to InboxPilot.`, returnToApp }));
      } catch (error) {
        const reason = error instanceof AppError ? error.message : 'Google returned an unexpected response.';
        this.lastAuthError = reason; console.error(`Gmail connection failed: ${reason}`);
        res.writeHead(400); res.end(callbackPage({ ok: false, heading: 'Connection not completed', detail: reason, returnToApp }));
      }
      finally {
        if (used) { clearTimeout(timer); callback.close(); this.pending.delete(callback); }
        if (replaced) { this.retiring = this.retire(replaced, client).catch(() => {}); await this.retiring; }
      }
    });
    await new Promise((resolve, reject) => { callback.once('error', reject); callback.listen(0,'127.0.0.1',resolve); });
    redirect = `http://127.0.0.1:${callback.address().port}/callback`;
    timer = setTimeout(() => { callback.close(); this.pending.delete(callback); }, 10 * 60000); timer.unref(); this.pending.add(callback);
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.search = new URLSearchParams({ client_id: client.clientId, redirect_uri: redirect, response_type: 'code', scope: scopes.join(' '), state, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', access_type: 'offline', prompt: 'consent select_account', ...(existing ? { login_hint: existing.email } : {}) });
    return { url: url.href };
  }
  // Which address signed in, from Gmail itself, which also shows that the Gmail API is turned on.
  async gmailProfile(tokens) {
    const response = await this.fetch(GMAIL + '/profile', { headers: { Authorization: `Bearer ${tokens.access_token}` }, signal: AbortSignal.timeout(30000), redirect: 'error' });
    if (response.ok) return response.json();
    const failure = await response.json().catch(() => ({}));
    console.error(`Gmail refused the first read (${response.status})${typeof failure.error?.message === 'string' ? `: ${failure.error.message.slice(0, 300)}` : ''}`);
    throw new AppError('GMAIL_PROFILE', 'Google signed you in, but Gmail is not turned on for your Google app yet. Do step 2 under Google app setup (enable the Gmail API), wait a few minutes, then connect again.');
  }
  // An account now signs in with another client, so the access it gave the old client is cancelled. Not when both belong to
  // one Google Cloud project: Google would end the new sign-in with it.
  async retire(previous, client) {
    const email = previous.email;
    if (sameProject(clientOf(this.store.read(), previous), client)) return this.store.update(state => note(state, 'account', `${email} changed over to your new Google app. Both apps are in one Google Cloud project, so there was no access to cancel. When every account has changed over, you can delete the old client in Google Cloud.`));
    if (await this.revoke(previous.tokens.refresh_token)) return this.store.update(state => note(state, 'account', `Google cancelled the access ${email} had given the Google app it used before.`));
    const queued = queueRevoke(this.store, previous, { replaced: true });
    return this.store.update(state => note(state, queued ? 'account' : 'account-error', queued
      ? `Google could not be reached to cancel the access ${email} had given the Google app it used before. InboxPilot keeps trying in the background.`
      : `Google could not be reached to cancel the access ${email} had given the Google app it used before. Remove it at myaccount.google.com/permissions.`));
  }
  async insertEvent(accountId, event) {
    const result = await this.request(accountId, CALENDAR + '?sendUpdates=none', { method:'POST', body:event, allowedStatuses:[409] });
    if (result.httpStatus === 409) return this.request(accountId, CALENDAR + '/' + event.id);
    return result;
  }
  // Changes an event InboxPilot created: a new time for a postponed test, or "Cancelled" in its title. Guests are never notified.
  async updateEvent(accountId, eventId, changes) {
    if (!/^[a-v0-9]{5,1024}$/.test(eventId)) throw new AppError('CALENDAR_EVENT', 'That calendar event cannot be changed.');
    return this.request(accountId, `${CALENDAR}/${eventId}?sendUpdates=none`, { method:'PATCH', body:changes });
  }
  // Cancels InboxPilot's access to the account at Google, so a copy of the token kept anywhere stops working.
  // Returns false when Google could not be reached; the account is then disconnected here only.
  async revoke(refreshToken) {
    if (!refreshToken) return false;
    try {
      const response = await this.fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: refreshToken }), signal: AbortSignal.timeout(15000), redirect: 'error' });
      if (response.ok) return true;
      // Google answers invalid_token when the access was already cancelled or has expired, which is the same result.
      const value = await response.json().catch(() => ({}));
      return response.status === 400 && value.error === 'invalid_token';
    } catch { return false; }
  }
  // Drops the short-lived access kept in memory, for Emergency stop.
  forget() { this.access.clear(); }
  close() { for (const server of this.pending) server.close(); this.pending.clear(); }
}
