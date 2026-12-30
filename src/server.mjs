import http from 'node:http';
import { access, readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';
import { OllamaProvider } from './ollama.mjs';
import { runWorkflow } from './workflows.mjs';
import { AppError, plainMessage } from './errors.mjs';
import { protectText } from './store.mjs';
import { dataFolders, openStore, openVault } from './db/open.mjs';
import { backupBeforeUpdate } from './db/backup.mjs';
import { StartCheck } from './start-check.mjs';
import { DB_FILE } from './db/database.mjs';
import { DataLock } from './security/lock.mjs';
import { backgroundJobs, revokeAll } from './background.mjs';
import { GoogleClient } from './google.mjs';
import { GmailRest } from './mail/gmail-rest.mjs';
import { GmailMcp } from './mail/gmail-mcp.mjs';
import { MailSwitch } from './mail/switch.mjs';
import { RequestMeter } from './mail/meter.mjs';
import { limitDays, tidyCopies } from './retention.mjs';
import { erase as eraseFiles, finishErase, oldBackups } from './security/erase.mjs';
import { Automation } from './automation.mjs';
import { automationApi } from './automation-api.mjs';
import { notifyWindows, setStartup } from './windows.mjs';
import { note } from './activity.mjs';
import { HealthLog, areaOf, usageOf } from './health.mjs';
import { Metrics } from './metrics.mjs';
import { join } from 'node:path';
import { CloudProvider, ModelRouter } from './cloud.mjs';
import { MAX_SECONDS, SAMPLE_RATE, VoiceService } from './voice.mjs';
import { UpdateChecker, VERSION, updateLine } from './updates.mjs';
import { dataIdFor, findRunning, runningSession, requestLink, writeServiceFile, removeServiceFile } from './instance.mjs';
import { Session } from './security/session.mjs';
import { installEgressGate } from './security/egress.mjs';
import { installLogRedaction } from './security/redact.mjs';

const exists = file => access(file).then(() => true, () => false);
const publicDir = new URL('../public/', import.meta.url);
const staticFiles = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/automation-ui.js', ['automation-ui.js', 'text/javascript; charset=utf-8']],
  ['/automation.css', ['automation.css', 'text/css; charset=utf-8']],
  ['/ask-ui.js', ['ask-ui.js', 'text/javascript; charset=utf-8']],
  ['/profile-ui.js', ['profile-ui.js', 'text/javascript; charset=utf-8']],
  ['/commands-ui.js', ['commands-ui.js', 'text/javascript; charset=utf-8']],
  ['/google-ui.js', ['google-ui.js', 'text/javascript; charset=utf-8']],
  ['/ats-ui.js', ['ats-ui.js', 'text/javascript; charset=utf-8']],
  ['/health-ui.js', ['health-ui.js', 'text/javascript; charset=utf-8']],
  ['/theme.js', ['theme.js', 'text/javascript; charset=utf-8']],
  ['/voice-ui.js', ['voice-ui.js', 'text/javascript; charset=utf-8']],
  ['/voice-capture.js', ['voice-capture.js', 'text/javascript; charset=utf-8']],
  ['/icon.svg', ['icon.svg', 'image/svg+xml']],
  ['/logo.svg', ['logo.svg', 'image/svg+xml']],
  ['/logo-dark.svg', ['logo-dark.svg', 'image/svg+xml']],
]);

// A recording, as raw 16-bit sound. It stays in memory.
async function readSound(req) {
  if (req.headers['content-type'] !== 'application/octet-stream') throw new AppError('CONTENT_TYPE', 'InboxPilot could not read this recording. Try again, or type your question.', 415);
  const chunks = [], limit = (MAX_SECONDS + 2) * SAMPLE_RATE * 2;
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new AppError('VOICE_LENGTH', `Speak for up to ${MAX_SECONDS} seconds at a time.`, 413);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

// Voice for Ask (voice.mjs): its settings, the one-time model download, and turning a recording into text.
async function voiceApi(path, req, res, voice, url) {
  if (path === '/api/voice' && req.method === 'GET') return voice.publicState();
  if (req.method !== 'POST') return null;
  if (path === '/api/voice/transcribe') {
    const sound = await readSound(req), controller = new AbortController(), onClose = () => controller.abort();
    res.on('close', onClose);
    try { return await voice.transcribe(sound, { final: url.searchParams.get('final') !== '0', signal: controller.signal }); }
    finally { res.off('close', onClose); }
  }
  const input = await readJson(req, 2000);
  if (path === '/api/voice/prepare') return voice.prepare();
  if (path === '/api/voice/settings') return voice.saveSettings(input);
  if (path === '/api/voice/download') return voice.startDownload();
  if (path === '/api/voice/download/cancel') return voice.cancelDownload();
  if (path === '/api/voice/remove') return voice.removeModel();
  return null;
}

async function readJson(req,limit=40000) {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new AppError('CONTENT_TYPE', 'InboxPilot did not understand that. Refresh the page and try again.', 415);
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new AppError('BODY_TOO_LARGE', 'The request is too large.', 413);
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new AppError('INVALID_JSON', 'InboxPilot did not understand that. Refresh the page and try again.'); }
}

// The passphrase lock's requests (security/lock.mjs). They work while InboxPilot is locked; Unlock is the only one that
// opens anything.
async function lockApi(path, req, lock, url, erase) {
  if (path === '/api/lock' && req.method === 'GET') return lock.status({ audit: url.searchParams.get('audit') === '1' });
  if (req.method !== 'POST') return null;
  const input = await readJson(req, 4000);
  if (path === '/api/lock/unlock') return lock.unlock(input.passphrase);
  if (path === '/api/lock/now') return lock.lock();
  if (path === '/api/lock/active') { if (!lock.locked) lock.touch(); return { locked: lock.locked }; }
  if (path === '/api/lock/passphrase') return lock.setPassphrase({ passphrase: input.passphrase, current: input.current });
  if (path === '/api/lock/passphrase/remove') return lock.removePassphrase(input.passphrase);
  if (path === '/api/lock/auto') return lock.setAutoLock(input.minutes);
  // Delete my data (security/erase.mjs), after your clear yes in the app.
  if (path === '/api/lock/erase' && erase) { if (input.confirm !== true) throw new AppError('ERASE_CONFIRM', 'Confirm that everything should be deleted first.'); return erase(input.passphrase); }
  return null;
}

// App health (health.mjs): the live charts, what was recorded, and the report to share. It works while InboxPilot is
// locked too, then without the amounts.
async function healthApi(path, req, health, metrics, automation, trial) {
  const state = automation?.store.read(), model = state?.settings.model || '', facts = async () => ({ settings: state?.settings || {}, usage: state ? usageOf(state) : {}, live: await metrics.read(model).catch(() => null) });
  if (req.method === 'GET' && path === '/api/health') return health.publicState();
  if (req.method === 'GET' && path === '/api/health/live') return metrics.read(model);
  if (req.method !== 'POST') return null;
  const input = await readJson(req, 2000);
  if (path === '/api/health/page') { health.page(input); trial?.problem(/^[a-z][a-z-]{1,30}\.js$/.test(input.file) ? input.file : '', input.kind, input.promise !== true); return { noted: true }; }
  // The page has loaded and shows what it should: the answer setup waits for after an update (start-check.mjs).
  if (path === '/api/health/ready') { trial?.ready(); return { noted: true }; }
  if (path === '/api/health/report') return { name: `InboxPilot-health-${new Date().toLocaleDateString('sv')}.zip`, data: health.zip(await facts()).toString('base64') };
  if (path === '/api/health/clear') return health.clear();
  return null;
}

export function createApp({ provider = new OllamaProvider(), automation = null, updates = null, dataId = '', session = new Session(), egress = null, lock = null, erase = null, voice = null, health = new HealthLog({ version: VERSION }), metrics = new Metrics({ provider }), trial = null } = {}) {
  let busy = false, active = 0;
  // A scan cannot be cancelled from the page, so say what is running and when to try again.
  const busyError = () => new AppError('BUSY', automation?.running ? 'InboxPilot is scanning your mail right now. Try again when the scan finishes; its progress shows on Daily assistant.' : 'Another model task is running. Wait for it to finish or cancel it.', 409);
  const lockSoon = () => {
    if (!lock || lock.locked || lock.protection !== 'passphrase') return false;
    const until = Date.now() + 15 * 60_000;
    const attempt = () => { if (!lock.locked && Date.now() < until) lock.lock().catch(error => { if (error.code === 'BUSY') setTimeout(attempt, 1000).unref(); }); };
    setTimeout(attempt, 300).unref();
    return true;
  };
  const server = http.createServer(async (req, res) => {
    const origin = `http://127.0.0.1:${server.address().port}`;
    const localhostOrigin = `http://localhost:${server.address().port}`;
    const allowedOrigins = [origin, localhostOrigin];
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    const json = (status, value) => {
      if (res.destroyed || res.writableEnded) return;
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(value));
    };
    try {
      if (![new URL(origin).host, new URL(localhostOrigin).host].includes(req.headers.host)) throw new AppError('FORBIDDEN', 'Open InboxPilot from the Start menu.', 403);
      if (req.headers.origin && !allowedOrigins.includes(req.headers.origin)) throw new AppError('FORBIDDEN', 'Open InboxPilot from the Start menu.', 403);
      const url = new URL(req.url, origin);
      // A top-level visit to the app page from a link elsewhere is harmless; the API stays same-site only and token-protected.
      const pageVisit = req.method === 'GET' && url.pathname === '/' && req.headers['sec-fetch-mode'] === 'navigate' && req.headers['sec-fetch-dest'] === 'document';
      if (req.headers['sec-fetch-site'] === 'cross-site' && !pageVisit) throw new AppError('FORBIDDEN', 'Open InboxPilot from the Start menu.', 403);
      if (req.method === 'GET' && staticFiles.has(url.pathname)) {
        const [filename, contentType] = staticFiles.get(url.pathname);
        const body = await readFile(new URL(filename, publicDir));
        if (url.pathname === '/') trial?.handedOut();
        res.writeHead(200, { 'Content-Type': contentType }); res.end(body); return;
      }
      // Tells a second start that InboxPilot runs here. The session secret is never part of it (see security/session.mjs).
      if (url.pathname === '/api/session' && req.method === 'GET') return json(200, { app: 'InboxPilot', version: VERSION, ...(dataId ? { dataId } : {}) });
      // A browser page opened through a one-time link exchanges the link's code for the secret, once.
      if (url.pathname === '/api/session/claim' && req.method === 'POST') {
        const input = await readJson(req, 2000), secret = session.redeem(input.code);
        if (!secret) throw new AppError('LINK_EXPIRED', 'This InboxPilot link has expired or was already used. Open InboxPilot again from the Start menu.', 401);
        return json(200, { token: secret });
      }
      if (url.pathname.startsWith('/api/') && !session.check(req.headers['x-app-token'])) throw new AppError('UNAUTHORIZED', 'This page is not connected to InboxPilot. Open InboxPilot again from the Start menu.', 401);
      // A new one-time link, used to open the app in the browser from the desktop app or a second start.
      if (url.pathname === '/api/session/link' && req.method === 'POST') return json(200, { url: `${origin}/#claim=${session.claim()}` });
      if (url.pathname === '/api/network' && req.method === 'GET') return json(200, egress ? egress.publicState() : { since: '', entries: [], destinations: [] });
      if (lock && (url.pathname === '/api/lock' || url.pathname.startsWith('/api/lock/'))) {
        const result = await lockApi(url.pathname, req, lock, url, erase);
        if (result) return json(200, result);
        throw new AppError('NOT_FOUND', 'This page does not exist.', 404);
      }
      if (url.pathname === '/api/health' || url.pathname.startsWith('/api/health/')) {
        const result = await healthApi(url.pathname, req, health, metrics, automation, trial);
        if (result) return json(200, result);
        throw new AppError('NOT_FOUND', 'This page does not exist.', 404);
      }
      // While locked, nothing that uses your data answers; checking for updates still works.
      if (lock?.locked && !url.pathname.startsWith('/api/update')) throw new AppError('LOCKED', 'InboxPilot is locked. Enter your passphrase to open it.', 423);
      // Something you did in the window counts as use, for locking after minutes without use.
      if (req.method === 'POST') lock?.touch();
      if (url.pathname === '/api/voice' || url.pathname.startsWith('/api/voice/')) {
        active++;
        try {
          const result = voice ? await voiceApi(url.pathname, req, res, voice, url) : null;
          if (result) return json(200, result);
        } finally { active--; }
        throw new AppError('NOT_FOUND', 'Voice is not available right now.', 404);
      }
      if (req.method === 'GET' && url.pathname === '/api/status') return json(200, { ...await provider.inspect(), busy });
      if (url.pathname === '/api/update' && req.method === 'GET') { updates?.seen(url.searchParams.get('visible') === '1'); return json(200, updates ? updates.publicState() : { current: VERSION, available: false }); }
      if (url.pathname === '/api/update/check' && req.method === 'POST') return json(200, updates ? await updates.check() : { current: VERSION, available: false });
      if (updates && req.method === 'POST' && ['/api/update/install', '/api/update/auto', '/api/update/postpone'].includes(url.pathname)) {
        const input = await readJson(req);
        if (url.pathname === '/api/update/auto') return json(200, await updates.setAuto(input.auto === true));
        if (url.pathname === '/api/update/postpone') return json(200, updates.postpone());
        if (busy || automation?.running) throw busyError();
        return json(200, await updates.requestInstall());
      }
      if (automation && (url.pathname==='/api/automation/state'&&req.method==='GET'))return json(200,{...automation.publicState(),profileHub:automation.profiles?await automation.profiles.publicState():null});
      if (automation && req.method==='POST' && /^\/api\/(profile|oauth|accounts|settings|startup|scan|resumes|overleaf|drafts|calendar|alerts|filtered|ask|ats|commands|routines|cloud|style|sending)(?:\/|$)/.test(url.pathname)) {
        const input=await readJson(req,['/api/resumes/upload','/api/profile/import','/api/profile/resume','/api/ats/check'].includes(url.pathname)?12*1024**2:40000);
        if((busy||automation.running)&&['/api/scan','/api/profile/extract'].includes(url.pathname))throw busyError();
        const usesModel=url.pathname==='/api/profile/extract';if(usesModel){busy=true;automation.modelBusy=true;}
        active++;
        try {
          const from=Date.now(),result=await automationApi(url.pathname,input,automation);
          if(url.pathname==='/api/ask')health.time('ask',Date.now()-from);
          // Emergency stop also locks your data, as soon as this answer and a scan's current step are finished.
          if(url.pathname==='/api/sending/stop')result.locking=lockSoon();
          return json(200,result);
        }finally{active--;if(usesModel){busy=false;automation.modelBusy=false;}}
      }
      if (req.method === 'POST' && url.pathname === '/api/runtime/start') return json(200, await provider.start());
      if (req.method === 'POST' && ['/api/run', '/api/download', '/api/model/check'].includes(url.pathname)) {
        const input = await readJson(req);
        if (busy||automation?.running) throw busyError();
        busy = true;
        if(automation)automation.modelBusy=true;
        const controller = new AbortController();
        const onClose = () => controller.abort();
        res.on('close', onClose);
        try {
          if (url.pathname === '/api/run') return json(200, await runWorkflow(provider, input, controller.signal));
          if (url.pathname === '/api/model/check') {
            const started = Date.now();
            const result = await runWorkflow(provider, {
              model: input.model, task: 'extract',
              email: 'Acme Labs is hiring a Python Developer in Pune. Required skills: Python and SQL.',
            }, controller.signal);
            if (result.result.company !== 'Acme Labs' || result.result.role !== 'Python Developer' || !result.result.skills.includes('Python') || !result.result.skills.includes('SQL') || result.result.deadline.toLowerCase() !== 'not specified') {
              throw new AppError('MODEL_CHECK_FAILED', 'The model answered, but not accurately enough for InboxPilot. Try another installed text model.', 422);
            }
            return json(200, { passed: true, model: input.model, durationMs: Date.now() - started });
          }
          // Headers are sent before progress; subsequent failures are NDJSON error events.
          res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8' });
          const event = value => { if (!res.destroyed) res.write(JSON.stringify(value) + '\n'); };
          try {
            await provider.download(input.model, progress => event({ type: 'progress', ...progress }), controller.signal);
            event({ type: 'complete', model: input.model });
          } catch (error) {
            event({ type: 'error', code: error.code || 'DOWNLOAD_FAILED', message: plainMessage(error instanceof AppError ? error.message : '', 'The download stopped. Check your internet connection and free disk space, then try again.') });
          }
          res.end();
        } finally {
          busy = false;
          if(automation)automation.modelBusy=false;
          res.off('close', onClose);
        }
        return;
      }
      json(404, { error: { code: 'NOT_FOUND', message: 'This page does not exist.' } });
    } catch (error) {
      // Unexpected failures go to the service log (the launcher window, or the desktop app's service.log) so they can be reported; the page gets a plain message.
      const path = String(req.url || '').split('?')[0]; health.problem(areaOf(path), path, error);
      if (!(error instanceof AppError)) console.error(`Unexpected error on ${String(req.url || '').split('?')[0]}:`, error);
      const message = plainMessage(error instanceof AppError ? error.message : '');
      if (error instanceof AppError && message !== error.message) console.error(`Not shown to you as written: ${error.message}`);
      json(error instanceof AppError ? error.status : 500, { error: { code: error.code || 'INTERNAL_ERROR', message, ...(error instanceof AppError && error.again > 0 ? { again: error.again } : {}) } });
    }
  });
  server.session = session;
  server.requestTimeout = 30_000;
  server.headersTimeout = 15_000;
  // A scan, a model task or a request that changes data is under way: locking waits for it.
  server.isBusy = () => busy || active > 0 || !!automation?.running || !!automation?.modelBusy || !!automation?.requests?.busy || !!automation?.commands?.busy;
  // Unlocking attaches the scanner and the model router that use the data; locking takes them away again.
  server.attach = services => { ({ automation = null, voice = null } = services); if (services.provider) { provider = services.provider; metrics.attach(provider); } };
  server.on('close', () => {metrics.close();updates?.stop();lock?.stop();if(!lock){automation?.stop();automation?.google.close();voice?.stop();}provider.stopOwnedRuntime?.();});
  return server;
}

function openInBrowser(url) {
  const command = process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  const child = spawn(command, [url], { stdio: 'ignore', windowsHide: true });
  child.on('error', () => console.log(`Open ${url} in your browser.`));
  child.unref();
}

function listen(server, port) {
  return new Promise((resolve, reject) => {
    const onError = error => { server.off('listening', onListening); reject(error); };
    const onListening = () => { server.off('error', onError); resolve(); };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, '127.0.0.1');
  });
}

// --desktop: started by InboxPilot.exe, which shows the app in its own window and stops this service by closing stdin.
// --open: the browser launcher, used when the desktop app is not available; opens the app in the default browser.
// The desktop app reads the session secret from this line of the service's output, which only it can see. The line is
// written straight to the pipe, so it never passes the log redaction or reaches service.log.
const sendSessionToDesktop = secret => process.stdout.write(`session:${secret}\n`);
// Started from a terminal without --open: the one-time link is shown there (redaction would hide it, so it is written directly).
// Words for the person, handed to the desktop app: a notice it shows as a Windows notification with InboxPilot's own name
// and icon, and the reason InboxPilot could not start.
const words = value => Buffer.from(String(value), 'utf8').toString('base64');
// About an application, the notice also carries its id and whether it can still be cancelled. About something else it says
// what InboxPilot shows when the notice is chosen: the update, one email, a conversation in Ask, or a page.
export const noticeLine = (title, body, { draftId = '', cancel = false, place = '' } = {}) => `notice:${words(title)}:${words(body)}${draftId ? `:${draftId}:${cancel ? 'cancel' : 'open'}` : /^[a-z]{2,20}(?:-[0-9a-f-]{32,36})?$/.test(place) ? `:${place}` : ''}\n`;
const notifyDesktop = async (title, body, about) => { process.stdout.write(noticeLine(title, body, about)); };
const problemToDesktop = message => process.stdout.write(`problem:${words(message)}\n`);
const showLink = link => process.stdout.write(`Open InboxPilot: ${link}\n(The link works once, within 2 minutes. Run the same command again for a new one.)\n`);

async function main() {
  const began = Date.now();
  installLogRedaction();
  const egress = installEgressGate();
  const desktop = process.argv.includes('--desktop'), open = !desktop && process.argv.includes('--open');
  const notifyPerson = desktop ? notifyDesktop : notifyWindows;
  // %LOCALAPPDATA%\InboxPilot Data, or the folder set in INBOXPILOT_DATA_DIR. Data from before 0.4 moves there (db/open.mjs).
  const folders = dataFolders(), customData = folders.custom, dataDirectory = folders.directory;
  const fixedPort = !!process.env.PORT, port = Number(process.env.PORT || 3210);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be between 1 and 65535.');
  // A second start reuses the running service: the desktop app attaches to it and the browser launcher opens it.
  const running = await findRunning(dataDirectory, { port, acceptLegacy: !customData });
  if (running) {
    const secret = await runningSession(dataDirectory, running);
    if (desktop) {
      if (secret) sendSessionToDesktop(secret);
      else console.log('Could not read the running service\'s session. Quit InboxPilot from its notification area icon and open it again.');
    }
    console.log(`InboxPilot is already running at ${running.url}`);
    if (!desktop) {
      const link = secret ? await requestLink(running.url, secret) : null;
      if (open) openInBrowser(link || running.url);
      else if (link) showLink(link);
    }
    return;
  }
  // InboxPilot 0.3 kept its data elsewhere. While an older version still runs on it, the data cannot move.
  if (!customData && !(await exists(join(dataDirectory, DB_FILE))) && await findRunning(folders.legacy, { port, acceptLegacy: true })) {
    const older = 'An older version of InboxPilot is still open. Quit it from its icon near the clock, then open InboxPilot again.';
    if (desktop) problemToDesktop(older); else console.error(older);
    process.exitCode = 1;
    return;
  }
  const health = new HealthLog({ file: join(dataDirectory, 'health.json'), version: VERSION });
  // Writes down a sudden end before the program goes down; what happens next stays the same.
  process.on('uncaughtExceptionMonitor', error => health.crash(error));
  await finishErase(folders);
  // Before a new version opens your data, it makes a checked copy of it.
  let updated = await backupBeforeUpdate({ directory: dataDirectory, version: VERSION });
  const trial = new StartCheck({ onFailure: error => health.problem('updates', 'check after an update', error), seen: (version, problem) => health.had(version, problem) });
  if (await trial.begin()) await trial.opening(updated);
  if (updated?.error) health.problem('data', 'copy before an update', updated.error);
  const vault = await openVault(dataDirectory);
  const local = new OllamaProvider(), session = new Session();
  let server = null;
  // Opening the data starts everything that uses it; closing stops it all, then closes the database.
  // The vault is asked for each time: after Delete my data it is a new one.
  const lock = new DataLock({
    vault,
    isBusy: () => !!server?.isBusy(),
    open: async () => {
      const store = await openStore({ directory: dataDirectory, legacy: folders.legacy, vault: lock.vault });
      if (updated?.folder) { updated = null; await store.record('data', `InboxPilot was updated to ${VERSION}. A copy of your data from before the update is kept for 30 days.`).catch(() => {}); }
      try {
        const cloud = new CloudProvider({ store }), provider = new ModelRouter({ local, cloud, timed: ms => health.time('answer', ms) });
        // Gmail goes through Google's Gmail MCP server, or through its REST API until 1 February 2027 (mail/switch.mjs).
        const meter = new RequestMeter({ load: () => store.meta('gmail-requests'), save: text => store.meta('gmail-requests', text) });
        const google = new GoogleClient(store, { strict: () => mail.strict(), connected: id => { mail.check(id, { again: true }).catch(() => {}); } });
        const mail = new MailSwitch({ store, google, rest: new GmailRest(google), mcp: new GmailMcp(google, { meter }), trouble: (method, error) => health.problem('google', `new way ${method.replace(/[A-Z]/g, letter => ` ${letter.toLowerCase()}`)}`, error) });
        // What stops automatic sending: a connection to a site InboxPilot does not use, or an audit log that does not add up.
        const security = accepted => {
          const blocked = egress.entries.findLast(entry => entry.blocked), site = blocked && { code: `site:${blocked.at}`, reason: `InboxPilot stopped a connection to ${blocked.host}, a site it does not use. Look at Network activity under Model & setup, then resume.` };
          if (site && !accepted.includes(site.code)) return site;
          const log = store.auditLog.verify(), broken = !log.ok && { code: `log:${log.brokenAt}`, reason: 'Entries in the record of what InboxPilot did were changed or removed by something else. Look at Data protection under Model & setup, then resume.' };
          return broken && !accepted.includes(broken.code) ? broken : null;
        };
        const automation = new Automation({ store, provider, google, mail, cloud, notify: notifyPerson, security });
        automation.health = health;
        // The copies of your data, from before 0.4 and before each update, follow the same limit as everything read from mail.
        let copiesAt = 0;
        automation.onTidy = async () => {
          const { settings } = store.read(), days = limitDays(settings, Date.now()), gone = days === Infinity ? 0 : await oldBackups(dataDirectory, { days }).catch(() => 0);
          if (gone) await store.record('data', 'InboxPilot removed the copy of your data it had made when it moved to its new storage.');
          if (Date.now() - copiesAt > 20 * 3600000) { copiesAt = Date.now(); await tidyCopies({ directory: dataDirectory, vault: lock.vault, settings }); }
        };
        automation.onForget = account => tidyCopies({ directory: dataDirectory, vault: lock.vault, settings: store.read().settings, account });
        await automation.initialize();
        automation.start();
        const jobs = backgroundJobs({ store, google });
        jobs.onProblem = error => health.problem('google', 'background task', error);
        jobs.start();
        const looking = setInterval(() => mail.checkAll(), 30 * 60000); looking.unref(); mail.checkAll();
        const voice = new VoiceService({ store, cloud });
        // Settings that live outside the stored settings, so that a command can change them too (agent/settings.mjs).
        automation.controls = { voice, updates, startup: async enabled => { await setStartup(enabled); await store.update(state => note(state, 'settings', `Start with Windows turned ${enabled ? 'on' : 'off'}.`)); } };
        server?.attach({ automation, provider, voice });
        if (store.migrated) console.log(`Your data moved to ${dataDirectory}. The old files are kept in ${store.migrated.backup}.`);
        return { store, automation, google, provider, voice, close: async () => {
          clearInterval(looking);
          server?.attach({ automation: null });
          await Promise.all([automation.stop(), jobs.stop(), voice.stop()]);
          google.close();
          await store.queue;
          store.close();
        } };
      } catch (error) { store.close(); throw error; }
    },
  });
  // Delete my data: what is going on ends first, then Google cancels InboxPilot's access, then the data goes.
  const erase = passphrase => lock.erase({
    passphrase,
    before: async ({ store, automation, google }) => {
      await automation.standDown();
      for (let tries = 0; tries < 240 && server.isBusy(); tries++) await new Promise(resolve => setTimeout(resolve, 250));
      if (server.isBusy()) throw new AppError('BUSY', 'InboxPilot is still finishing something. Try again in a minute. Nothing was deleted.', 409);
      return { byHand: await revokeAll(store, google) };
    },
    destroy: async () => { await eraseFiles(folders); health.clear(); return openVault(dataDirectory); },
  });
  // Update notices follow the person's Windows notification setting. An automatic update waits while a scan or model task runs.
  const updates = new UpdateChecker({ notify: (title, body) => (lock.store ? lock.store.read().settings.notifications : true) ? notifyPerson(title, body, { place: 'update' }) : Promise.resolve(), isBusy: () => !!server?.isBusy(), ...(desktop ? { onUnderway: (underway, version) => process.stdout.write(updateLine(underway, version)) } : {}) });
  await lock.start();
  server = createApp({ provider: lock.data?.provider || local, automation: lock.data?.automation || null, voice: lock.data?.voice || null, updates, dataId: dataIdFor(dataDirectory), session, egress, lock, erase, health, trial });
  try { await listen(server, port); }
  catch (error) {
    // Another program holds the usual port: take any free one. A PORT set on purpose is kept, so the failure is reported.
    if (error.code !== 'EADDRINUSE' || fixedPort) {
      console.error(error.code === 'EADDRINUSE' ? `Port ${port} is already in use. Close the other app or set PORT to another number.` : `Could not start the local service: ${error.code || 'unknown error'}`);
      process.exitCode = 1;
      return;
    }
    console.log(`Port ${port} is used by another program, so InboxPilot is using a free port instead.`);
    await listen(server, 0);
  }
  server.on('error', error => console.error(`Local service error: ${error.code || error.message}`));
  const actualPort = server.address().port, url = `http://127.0.0.1:${actualPort}`;
  // A second start (the desktop app, or the browser launcher) reads the secret from here; only this Windows account can decrypt it.
  const protectedSession = await protectText(session.token).catch(() => '');
  await writeServiceFile(dataDirectory, { pid: process.pid, port: actualPort, version: VERSION, url, startedAt: new Date().toISOString(), ...(protectedSession ? { session: protectedSession } : {}) });
  if (desktop) sendSessionToDesktop(session.token);
  console.log(`InboxPilot is running at ${url}`);
  console.log(desktop ? 'Opened by the InboxPilot desktop app; closing the app stops this service unless it runs in the background.' : 'Keep this window open or enable Start with Windows. Press Ctrl+C to stop.');
  console.log(lock.locked ? 'Your data is locked. Enter your passphrase in the InboxPilot window to open it.' : 'Your data is stored encrypted for this Windows account.');
  health.started(Date.now() - began);
  updates.start();
  trial.parts({ data: lock.data, pageFolder: publicDir }).catch(() => {});
  // The browser gets a one-time link; the page exchanges it for the session secret.
  if (open) openInBrowser(`${url}/#claim=${session.claim()}`);
  else if (!desktop) showLink(`${url}/#claim=${session.claim()}`);
  let stopping = false;
  const shutdown = () => {
    if (stopping) return;
    stopping = true;
    trial.closing();
    updates.stop();
    server.closeAllConnections();
    server.close();
    lock.close().catch(error => console.error(`Could not close your data cleanly: ${error.code || error.message}`));
    removeServiceFile(dataDirectory);
    health.stopped();
    // Normally the process ends by itself once open work finishes; this only covers a stuck request.
    setTimeout(() => process.exit(0), 5000).unref();
  };
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, shutdown);
  // The desktop app holds this pipe open while it runs. It closes when the app quits or crashes, so no service is left behind.
  if (desktop) {
    process.stdin.on('end', shutdown);
    process.stdin.on('close', shutdown);
    process.stdin.on('error', shutdown);
    process.stdin.resume();
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  main().catch(error => {
    console.error(error instanceof AppError ? error.message : error);
    if (error instanceof AppError && process.argv.includes('--desktop')) problemToDesktop(plainMessage(error.message));
    process.exitCode = 1;
  });
}
