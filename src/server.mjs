import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { spawn } from 'node:child_process';
import { OllamaProvider } from './ollama.mjs';
import { runWorkflow } from './workflows.mjs';
import { AppError } from './errors.mjs';
import { EncryptedStore } from './store.mjs';
import { GoogleClient } from './google.mjs';
import { Automation } from './automation.mjs';
import { automationApi } from './automation-api.mjs';
import { notifyWindows } from './windows.mjs';
import { join } from 'node:path';
import { CloudProvider, ModelRouter } from './cloud.mjs';
import { UpdateChecker, VERSION } from './updates.mjs';
import { dataIdFor, findRunning, writeServiceFile, removeServiceFile } from './instance.mjs';

const publicDir = new URL('../public/', import.meta.url);
const staticFiles = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/automation-ui.js', ['automation-ui.js', 'text/javascript; charset=utf-8']],
  ['/automation.css', ['automation.css', 'text/css; charset=utf-8']],
  ['/icon.svg', ['icon.svg', 'image/svg+xml']],
  ['/logo.svg', ['logo.svg', 'image/svg+xml']],
  ['/logo-dark.svg', ['logo-dark.svg', 'image/svg+xml']],
]);

async function readJson(req,limit=40000) {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new AppError('CONTENT_TYPE', 'Expected JSON.', 415);
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new AppError('BODY_TOO_LARGE', 'The request is too large.', 413);
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new AppError('INVALID_JSON', 'The request is not valid JSON.'); }
}

export function createApp({ provider = new OllamaProvider(), automation = null, updates = null, dataId = '' } = {}) {
  const token = randomBytes(32).toString('hex');
  let busy = false;
  // A scan cannot be cancelled from the page, so say what is running and when to try again.
  const busyError = () => new AppError('BUSY', automation?.running ? 'InboxPilot is scanning your mail right now. Try again when the scan finishes; its progress shows on Daily assistant.' : 'Another model task is running. Wait for it to finish or cancel it.', 409);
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
      if (![new URL(origin).host, new URL(localhostOrigin).host].includes(req.headers.host)) throw new AppError('FORBIDDEN', 'Invalid local host.', 403);
      if (req.headers.origin && !allowedOrigins.includes(req.headers.origin)) throw new AppError('FORBIDDEN', 'Only this local app can access the service.', 403);
      const url = new URL(req.url, origin);
      // A top-level visit to the app page from a link elsewhere is harmless; the API stays same-site only and token-protected.
      const pageVisit = req.method === 'GET' && url.pathname === '/' && req.headers['sec-fetch-mode'] === 'navigate' && req.headers['sec-fetch-dest'] === 'document';
      if (req.headers['sec-fetch-site'] === 'cross-site' && !pageVisit) throw new AppError('FORBIDDEN', 'Cross-site access is blocked.', 403);
      if (req.method === 'GET' && staticFiles.has(url.pathname)) {
        const [filename, contentType] = staticFiles.get(url.pathname);
        const body = await readFile(new URL(filename, publicDir));
        res.writeHead(200, { 'Content-Type': contentType }); res.end(body); return;
      }
      if (url.pathname === '/api/session' && req.method === 'GET') return json(200, { app: 'InboxPilot', token, version: VERSION, ...(dataId ? { dataId } : {}) });
      if (url.pathname.startsWith('/api/')) {
        const supplied = Buffer.from(req.headers['x-app-token'] || '');
        const expected = Buffer.from(token);
        if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) throw new AppError('UNAUTHORIZED', 'Refresh the app to reconnect to this local session.', 401);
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
      if (automation && (url.pathname==='/api/automation/state'&&req.method==='GET'))return json(200,automation.publicState());
      if (automation && req.method==='POST' && /^\/api\/(profile|oauth|accounts|settings|startup|scan|resumes|overleaf|drafts|calendar|alerts|cloud|style)(?:\/|$)/.test(url.pathname)) {
        const input=await readJson(req,url.pathname==='/api/resumes/upload'?12*1024**2:40000);
        if((busy||automation.running)&&['/api/scan','/api/profile/extract','/api/drafts/create'].includes(url.pathname))throw busyError();
        const usesModel=['/api/profile/extract','/api/drafts/create'].includes(url.pathname);if(usesModel){busy=true;automation.modelBusy=true;}
        try{return json(200,await automationApi(url.pathname,input,automation));}finally{if(usesModel){busy=false;automation.modelBusy=false;}}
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
              throw new AppError('MODEL_CHECK_FAILED', 'The model responded but missed the sample’s facts. Try another installed text model.', 422);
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
            event({ type: 'error', code: error.code || 'DOWNLOAD_FAILED', message: error instanceof AppError ? error.message : 'Download interrupted. Check your connection and disk space, then retry.' });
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
      if (!(error instanceof AppError)) console.error(`Unexpected error on ${String(req.url || '').split('?')[0]}:`, error);
      json(error instanceof AppError ? error.status : 500, { error: { code: error.code || 'INTERNAL_ERROR', message: error instanceof AppError ? error.message : 'The local service encountered a problem. Try again.' } });
    }
  });
  server.requestTimeout = 30_000;
  server.headersTimeout = 15_000;
  server.on('close', () => {updates?.stop();automation?.stop();automation?.google.close();provider.stopOwnedRuntime?.();});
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
async function main() {
  const desktop = process.argv.includes('--desktop'), open = !desktop && process.argv.includes('--open');
  // Keep the existing vault location so upgrades preserve profiles, resumes and pending sends.
  const customData = !!(process.env.INBOXPILOT_DATA_DIR || process.env.OLLAMA_MAIL_DATA_DIR);
  const dataDirectory=process.env.INBOXPILOT_DATA_DIR||process.env.OLLAMA_MAIL_DATA_DIR||join(process.env.APPDATA||process.cwd(),'OllamaMail');
  const fixedPort = !!process.env.PORT, port = Number(process.env.PORT || 3210);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be between 1 and 65535.');
  // A second start reuses the running service: the desktop app attaches to it and the browser launcher opens it.
  const running = await findRunning(dataDirectory, { port, acceptLegacy: !customData });
  if (running) {
    console.log(`InboxPilot is already running at ${running.url}`);
    if (open) openInBrowser(running.url);
    return;
  }
  const store=await EncryptedStore.open(dataDirectory);
  const cloud=new CloudProvider({store}),provider=new ModelRouter({local:new OllamaProvider(),cloud}),google=new GoogleClient(store),automation=new Automation({store,provider,google,cloud,notify:notifyWindows});
  // Update notices follow the person's Windows notification setting.
  // An automatic update waits while a scan or model task runs.
  const updates=new UpdateChecker({notify:(title,body)=>store.read().settings.notifications?notifyWindows(title,body):Promise.resolve(),isBusy:()=>automation.running||automation.modelBusy});
  const server = createApp({provider,automation,updates,dataId:dataIdFor(dataDirectory)});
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
  await automation.initialize();
  const actualPort = server.address().port, url = `http://127.0.0.1:${actualPort}`;
  await writeServiceFile(dataDirectory, { pid: process.pid, port: actualPort, version: VERSION, url, startedAt: new Date().toISOString() });
  console.log(`InboxPilot is running at ${url}`);
  console.log(desktop ? 'Opened by the InboxPilot desktop app; closing the app stops this service unless it runs in the background.' : 'Keep this window open or enable Start with Windows. Press Ctrl+C to stop.');
  console.log('Automation data is stored encrypted for this Windows account.');
  automation.start();
  updates.start();
  if (open) openInBrowser(url);
  let stopping = false;
  const shutdown = () => {
    if (stopping) return;
    stopping = true;
    server.closeAllConnections();
    server.close();
    removeServiceFile(dataDirectory);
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
    process.exitCode = 1;
  });
}
