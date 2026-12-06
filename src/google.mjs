import http from 'node:http';
import { randomBytes, createHash } from 'node:crypto';
import { AppError } from './errors.mjs';
import { hash, parseMessage } from './mail.mjs';

const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me';
const CALENDAR = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const escapeHtml = text => text.replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);
export const SCOPES = { read: 'https://www.googleapis.com/auth/gmail.readonly', send: 'https://www.googleapis.com/auth/gmail.send', calendar: 'https://www.googleapis.com/auth/calendar.events' };

export class GoogleClient {
  constructor(store, { fetchImpl = fetch } = {}) { this.store = store; this.fetch = fetchImpl; this.refreshing = new Map(); this.pending = new Set(); }
  async tokenRequest(body) {
    let response;
    try { response = await this.fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body), signal: AbortSignal.timeout(30000) }); }
    catch { throw new AppError('GOOGLE_OFFLINE', 'Cannot reach Google. The app will retry when online.', 503); }
    const value = await response.json().catch(() => ({}));
    if (!response.ok) {
      // Google's error code/description (e.g. invalid_client, redirect_uri_mismatch) contains no secrets and is needed to fix setup.
      const detail = [value.error, value.error_description].filter(item => typeof item === 'string').join(': ').slice(0, 300);
      throw new AppError(value.error === 'invalid_grant' ? 'AUTH_REVOKED' : 'GOOGLE_AUTH', `Google authorization failed${detail ? ` (${detail})` : ''}. Reconnect this account in Accounts.`, 401);
    }
    return value;
  }
  async accessToken(accountId) {
    const account = this.store.read().accounts.find(item => item.id === accountId);
    if (!account) throw new AppError('ACCOUNT_MISSING', 'This Gmail account is no longer connected.');
    if (account.tokens.expiresAt > Date.now() + 60000) return account.tokens.access_token;
    if (!this.refreshing.has(accountId)) this.refreshing.set(accountId, (async () => {
      const { oauth } = this.store.read();
      const value = await this.tokenRequest({ client_id: oauth.clientId, client_secret: oauth.clientSecret, grant_type: 'refresh_token', refresh_token: account.tokens.refresh_token });
      await this.store.update(state => {
        const current = state.accounts.find(item => item.id === accountId); if (!current) throw new AppError('ACCOUNT_MISSING', 'Account was disconnected.');
        current.tokens = { ...current.tokens, ...value, expiresAt: Date.now() + value.expires_in * 1000 };
      });
      return value.access_token;
    })().finally(() => this.refreshing.delete(accountId)));
    return this.refreshing.get(accountId);
  }
  async request(accountId, url, { method = 'GET', body, retryAuth = true, allowedStatuses = [] } = {}) {
    let response;
    try { response = await this.fetch(url, { method, headers: { Authorization: `Bearer ${await this.accessToken(accountId)}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30000), redirect: 'error' }); }
    catch (error) { if (error instanceof AppError) throw error; throw new AppError('GOOGLE_OFFLINE', 'Google did not return a response. The operation may need reconciliation.', 503); }
    if (response.status === 401 && retryAuth) {
      await this.store.update(state => { const account = state.accounts.find(item => item.id === accountId); if (account) account.tokens.expiresAt = 0; });
      return this.request(accountId, url, { method, body, retryAuth: false, allowedStatuses });
    }
    if (allowedStatuses.includes(response.status)) return { httpStatus: response.status };
    if (!response.ok) throw new AppError(response.status === 401 ? 'AUTH_REVOKED' : response.status === 429 ? 'RATE_LIMIT' : 'GOOGLE_API', `Google returned HTTP ${response.status}. ${response.status === 403 ? 'Check API access and reconnect with the required permissions.' : 'The app will record the failure for review or retry.'}`, response.status === 401 ? 401 : 502);
    if (response.status === 204) return {};
    return response.json();
  }
  async beginAuth({ calendar = false, send = false } = {}) {
    const { oauth } = this.store.read();
    if (!oauth.clientId || !oauth.clientSecret) throw new AppError('OAUTH_SETUP', 'Save your Google Desktop OAuth client ID and secret first.');
    const state = randomBytes(32).toString('base64url'), verifier = randomBytes(48).toString('base64url');
    const scopes = [SCOPES.read, ...(send ? [SCOPES.send] : []), ...(calendar ? [SCOPES.calendar] : [])];
    let used = false, timer, redirect;
    const callback = http.createServer(async (req, res) => {
      res.setHeader('Content-Type','text/html; charset=utf-8'); res.setHeader('Cache-Control','no-store'); res.setHeader('Referrer-Policy','no-referrer'); res.setHeader('Content-Security-Policy',"default-src 'none'");
      try {
        const url = new URL(req.url, redirect);
        if (url.pathname !== '/callback' || used || url.searchParams.get('state') !== state || req.headers.host !== new URL(redirect).host) { res.writeHead(400); res.end('Invalid or expired connection attempt.'); return; }
        used = true;
        if (url.searchParams.has('error')) throw new AppError('CONSENT_DECLINED','Google connection was cancelled.');
        const code = url.searchParams.get('code'); if (!code) throw new AppError('OAUTH_CODE', 'Google did not return an authorization code.');
        const tokens = await this.tokenRequest({ client_id: oauth.clientId, client_secret: oauth.clientSecret, code, code_verifier: verifier, redirect_uri: redirect, grant_type: 'authorization_code' });
        const granted = (tokens.scope || '').split(' ');
        if (!granted.includes(SCOPES.read)) throw new AppError('MISSING_SCOPE','Gmail read permission was not granted.');
        const profileResponse = await this.fetch(GMAIL + '/profile', { headers: { Authorization: `Bearer ${tokens.access_token}` }, signal: AbortSignal.timeout(30000) });
        if (!profileResponse.ok) {
          const failure = await profileResponse.json().catch(() => ({}));
          const detail = typeof failure.error?.message === 'string' ? `: ${failure.error.message.slice(0, 300)}` : '';
          throw new AppError('GMAIL_PROFILE', `Gmail API returned HTTP ${profileResponse.status}${detail}. Check that the Gmail API is enabled in your Google Cloud project.`);
        }
        const profile = await profileResponse.json();
        if (typeof profile.emailAddress !== 'string') throw new AppError('GMAIL_PROFILE', 'Gmail did not return the account address.');
        const id = hash(profile.emailAddress.toLowerCase()).slice(0,24);
        await this.store.update(data => {
          const previous = data.accounts.find(account => account.id === id);
          const refreshToken = tokens.refresh_token || previous?.tokens.refresh_token;
          if (!refreshToken) throw new AppError('NO_REFRESH_TOKEN','Google did not grant offline access. Reconnect and approve consent.');
          const account = { ...previous, id, email: profile.emailAddress, enabled: true, scopes: granted, tokens: { ...tokens, refresh_token: refreshToken, expiresAt: Date.now() + tokens.expires_in * 1000 }, lastError: '', connectedAt: new Date().toISOString() };
          data.accounts = [...data.accounts.filter(item => item.id !== id), account];
        });
        this.lastAuthError = '';
        res.end('<!doctype html><title>Gmail connected</title><h1>Gmail connected</h1><p>Return to InboxPilot and select Refresh accounts.</p>');
      } catch (error) {
        const reason = error instanceof AppError ? error.message : 'Google returned an unexpected response.';
        this.lastAuthError = reason; console.error(`Gmail connection failed: ${reason}`);
        res.writeHead(400); res.end(`<!doctype html><title>Connection failed</title><h1>Connection not completed</h1><p>${escapeHtml(reason)}</p><p>Return to InboxPilot, check your OAuth setup and permissions, then connect again.</p>`);
      }
      finally { if (used) { clearTimeout(timer); callback.close(); this.pending.delete(callback); } }
    });
    await new Promise((resolve, reject) => { callback.once('error', reject); callback.listen(0,'127.0.0.1',resolve); });
    redirect = `http://127.0.0.1:${callback.address().port}/callback`;
    timer = setTimeout(() => { callback.close(); this.pending.delete(callback); }, 10 * 60000); timer.unref(); this.pending.add(callback);
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.search = new URLSearchParams({ client_id: oauth.clientId, redirect_uri: redirect, response_type: 'code', scope: scopes.join(' '), state, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', access_type: 'offline', prompt: 'consent select_account' });
    return { url: url.href };
  }
  async listMessages(accountId, query, pageToken = '') {
    const params = new URLSearchParams({ q: query, maxResults: '50', includeSpamTrash: 'false', ...(pageToken ? { pageToken } : {}) });
    return this.request(accountId, GMAIL + '/messages?' + params);
  }
  async message(accountId, id) {
    const raw = await this.request(accountId, GMAIL + `/messages/${encodeURIComponent(id)}?format=full`);
    const message = parseMessage(raw);
    for (const file of message.attachments.filter(file => (file.mimeType === 'text/calendar' || /\.ics$/i.test(file.name)) && file.id && file.size <= 200000).slice(0,3)) {
      const attachment = await this.request(accountId, GMAIL + `/messages/${encodeURIComponent(id)}/attachments/${encodeURIComponent(file.id)}`);
      message.calendars.push(Buffer.from(attachment.data || '', 'base64url').toString('utf8'));
    }
    return message;
  }
  async attachment(accountId,messageId,attachmentId) {
    const result=await this.request(accountId,GMAIL+`/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`);
    const data=Buffer.from(result.data||'','base64url');if(data.length>8*1024**2)throw new AppError('FILE_SIZE','Attachment exceeds the 8 MB scan limit.');return data;
  }
  async insertEvent(accountId, event) {
    const result = await this.request(accountId, CALENDAR + '?sendUpdates=none', { method:'POST', body:event, allowedStatuses:[409] });
    if (result.httpStatus === 409) return this.request(accountId, CALENDAR + '/' + event.id);
    return result;
  }
  async send(accountId, raw, threadId) { return this.request(accountId, GMAIL + '/messages/send', { method: 'POST', body: { raw, ...(threadId ? { threadId } : {}) } }); }
  async findSent(accountId, draftId) {
    const result = await this.listMessages(accountId, `in:sent rfc822msgid:${draftId}@ollama-mail.local`);
    return result.messages?.[0] || null;
  }
  close() { for (const server of this.pending) server.close(); this.pending.clear(); }
}
