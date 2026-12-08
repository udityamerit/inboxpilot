import http from 'node:http';
import { randomBytes, createHash } from 'node:crypto';
import { AppError } from './errors.mjs';
import { hash, parseMessage } from './mail.mjs';
import { listText, note } from './activity.mjs';

const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me';
const CALENDAR = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const escapeHtml = text => text.replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);
// Gmail's preview text arrives HTML-escaped ("don&#39;t").
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export const decodeEntities = text => String(text).replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (match, dec, hex, name) => {
  const code = dec ? Number(dec) : hex ? parseInt(hex, 16) : null;
  if (code !== null) return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
  return NAMED[name.toLowerCase()] ?? match;
});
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
export const SCOPES = { read: 'https://www.googleapis.com/auth/gmail.readonly', send: 'https://www.googleapis.com/auth/gmail.send', calendar: 'https://www.googleapis.com/auth/calendar.events' };

export class GoogleClient {
  // Access tokens are kept only in memory (`access`), never in the vault: they last an hour and are fetched again with the
  // account's refresh token after a restart.
  constructor(store, { fetchImpl = fetch } = {}) { this.store = store; this.fetch = fetchImpl; this.refreshing = new Map(); this.pending = new Set(); this.access = new Map(); }
  async tokenRequest(body) {
    let response;
    try { response = await this.fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body), signal: AbortSignal.timeout(30000), redirect: 'error' }); }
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
    const cached = this.access.get(accountId);
    if (cached && cached.expiresAt > Date.now() + 60000) return cached.token;
    if (!this.refreshing.has(accountId)) this.refreshing.set(accountId, (async () => {
      const { oauth } = this.store.read();
      const value = await this.tokenRequest({ client_id: oauth.clientId, client_secret: oauth.clientSecret, grant_type: 'refresh_token', refresh_token: account.tokens?.refresh_token });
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
    catch (error) { if (error instanceof AppError) throw error; throw new AppError('GOOGLE_OFFLINE', 'Google did not return a response. The operation may need reconciliation.', 503); }
    if (response.status === 401 && retryAuth) {
      this.access.delete(accountId);
      return this.request(accountId, url, { method, body, retryAuth: false, allowedStatuses });
    }
    if (allowedStatuses.includes(response.status)) return { httpStatus: response.status };
    if (!response.ok) throw new AppError(response.status === 401 ? 'AUTH_REVOKED' : response.status === 429 ? 'RATE_LIMIT' : 'GOOGLE_API', `Google returned HTTP ${response.status}. ${response.status === 403 ? 'Check API access and reconnect with the required permissions.' : 'The app will record the failure for review or retry.'}`, response.status === 401 ? 401 : 502);
    if (response.status === 204) return {};
    return response.json();
  }
  async beginAuth({ calendar = false, send = false, returnToApp = false } = {}) {
    const { oauth } = this.store.read();
    if (!oauth.clientId || !oauth.clientSecret) throw new AppError('OAUTH_SETUP', 'Save your Google Desktop OAuth client ID and secret first.');
    // A new attempt starts clean, so the app can tell this attempt's failure from an earlier one.
    this.lastAuthError = '';
    const state = randomBytes(32).toString('base64url'), verifier = randomBytes(48).toString('base64url');
    const scopes = [SCOPES.read, ...(send ? [SCOPES.send] : []), ...(calendar ? [SCOPES.calendar] : [])];
    let used = false, timer, redirect;
    const callback = http.createServer(async (req, res) => {
      res.setHeader('Content-Type','text/html; charset=utf-8'); res.setHeader('Cache-Control','no-store'); res.setHeader('Referrer-Policy','no-referrer'); res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'");
      try {
        const url = new URL(req.url, redirect);
        if (url.pathname !== '/callback' || used || url.searchParams.get('state') !== state || req.headers.host !== new URL(redirect).host) { res.writeHead(400); res.end('Invalid or expired connection attempt.'); return; }
        used = true;
        if (url.searchParams.has('error')) throw new AppError('CONSENT_DECLINED','Google connection was cancelled.');
        const code = url.searchParams.get('code'); if (!code) throw new AppError('OAUTH_CODE', 'Google did not return an authorization code.');
        const tokens = await this.tokenRequest({ client_id: oauth.clientId, client_secret: oauth.clientSecret, code, code_verifier: verifier, redirect_uri: redirect, grant_type: 'authorization_code' });
        const granted = (tokens.scope || '').split(' ');
        if (!granted.includes(SCOPES.read)) throw new AppError('MISSING_SCOPE','Gmail read permission was not granted.');
        const profileResponse = await this.fetch(GMAIL + '/profile', { headers: { Authorization: `Bearer ${tokens.access_token}` }, signal: AbortSignal.timeout(30000), redirect: 'error' });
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
          const account = { ...previous, id, email: profile.emailAddress, enabled: true, scopes: granted, tokens: { refresh_token: refreshToken }, lastError: '', connectedAt: new Date().toISOString() };
          data.accounts = [...data.accounts.filter(item => item.id !== id), account];
          const allowed = [granted.includes(SCOPES.read) && 'read your mail', granted.includes(SCOPES.send) && 'send mail you approve', granted.includes(SCOPES.calendar) && 'add calendar events'].filter(Boolean);
          note(data, 'account', `${profile.emailAddress} was connected${previous ? ' again' : ''}. Google allows InboxPilot to ${listText(allowed)}.`);
        });
        this.access.set(id, { token: tokens.access_token, expiresAt: Date.now() + tokens.expires_in * 1000 });
        this.lastAuthError = '';
        res.end(callbackPage({ ok: true, heading: 'Gmail connected', detail: `${profile.emailAddress} is connected to InboxPilot.`, returnToApp }));
      } catch (error) {
        const reason = error instanceof AppError ? error.message : 'Google returned an unexpected response.';
        this.lastAuthError = reason; console.error(`Gmail connection failed: ${reason}`);
        res.writeHead(400); res.end(callbackPage({ ok: false, heading: 'Connection not completed', detail: `${reason} Check your OAuth setup and permissions in InboxPilot, then connect again.`, returnToApp }));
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
  // Only the sender, subject, Gmail's labels and its short preview: enough to sort a scan without reading every email.
  async messageSummary(accountId, id) {
    const params = new URLSearchParams([['format', 'metadata'], ['metadataHeaders', 'From'], ['metadataHeaders', 'Subject']]);
    const raw = await this.request(accountId, GMAIL + `/messages/${encodeURIComponent(id)}?${params}`);
    const header = name => (raw.payload?.headers || []).find(item => String(item.name).toLowerCase() === name)?.value || '';
    return { id: raw.id || id, threadId: raw.threadId || '', from: header('from'), subject: header('subject'), snippet: decodeEntities(raw.snippet || ''), labels: Array.isArray(raw.labelIds) ? raw.labelIds : [] };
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
  close() { for (const server of this.pending) server.close(); this.pending.clear(); }
}
