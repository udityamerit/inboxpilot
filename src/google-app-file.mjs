// The file Google hands out at the end of its one-page setup ("Download JSON") holds the client ID and secret of the
// Google app it made. InboxPilot reads that file, so nobody has to copy keys: from Downloads, while the connect window
// waits for it, or from the file the user picks. The secret stays in this service; the page only learns the client ID.
import { execFile } from 'node:child_process';
import { lstat, readFile, readdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { AppError } from './errors.mjs';
import { validClient } from './oauth-clients.mjs';

// Google's page for all of it: a project of your own, the Gmail and Calendar services, and a desktop client marked for AI.
export const SETUP_PAGE = 'https://console.cloud.google.com/auth/overview/personal?apis=ws,wsmcp,tasksmcp&clientType=desktop&isAgent=true';
const NAME = /^client_secret.*\.json$/i, MOST = 20_000, WAIT = 30 * 60_000;

export function readClientFile(text) {
  let file; try { file = JSON.parse(String(text || '').replace(/^\uFEFF/, '')); } catch { file = null; }
  if (file?.web && !file.installed) throw new AppError('CLIENT_FILE_KIND', 'This file is for a website. On Google’s page, choose Desktop app as the application type, then download the file again.');
  const client = { clientId: String(file?.installed?.client_id || '').trim(), clientSecret: String(file?.installed?.client_secret || '').trim() };
  if (!validClient(client)) throw new AppError('CLIENT_FILE', 'This is not the file Google gives you at the end of its page. The name of that file begins with client_secret.');
  return client;
}

// Windows lets people move their Downloads folder, so its registry says where it is.
export function downloadsFolder({ platform = process.platform, home = os.homedir(), env = process.env, run = execFile } = {}) {
  // For a browser that saves its downloads somewhere else, and for tests.
  if (env.INBOXPILOT_DOWNLOADS_DIR) return Promise.resolve(env.INBOXPILOT_DOWNLOADS_DIR);
  const usual = path.join(home, 'Downloads');
  if (platform !== 'win32') return Promise.resolve(usual);
  const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders', value = '{374DE290-123F-4565-9164-39C4925E467B}';
  return new Promise(resolve => run(path.join(env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe'), ['query', key, '/v', value], { windowsHide: true, timeout: 5000 }, (error, out) => {
    const found = !error && /REG_(?:EXPAND_)?SZ\s+(.+?)\s*$/m.exec(String(out))?.[1];
    const full = found ? found.replace(/%([^%]+)%/g, (whole, name) => env[name] ?? env[Object.keys(env).find(item => item.toLowerCase() === name.toLowerCase())] ?? whole) : '';
    resolve(path.isAbsolute(full) ? full : usual);
  }));
}

export class ClientFiles {
  constructor({ folder = downloadsFolder, now = Date.now } = {}) { Object.assign(this, { folder, now, waiting: null, held: null }); }

  async names(folder) { try { return (await readdir(folder)).filter(name => NAME.test(name)); } catch { return null; } }

  // From here on, only a file that was not there before counts. `watching` is false when Downloads cannot be read.
  async start() {
    const folder = await this.folder(), names = await this.names(folder);
    this.held = null; this.waiting = names ? { folder, before: new Set(names), until: this.now() + WAIT } : null;
    return { page: SETUP_PAGE, watching: !!names };
  }

  // One look into Downloads. A file that is not Google's is passed over once and said in words.
  async look() {
    const waiting = this.waiting;
    if (!waiting || this.now() > waiting.until) { this.waiting = null; return { watching: false }; }
    for (const name of await this.names(waiting.folder) || []) {
      if (waiting.before.has(name)) continue;
      const file = path.join(waiting.folder, name);
      let text; try { const info = await lstat(file); if (!info.isFile() || info.size > MOST) { waiting.before.add(name); continue; } if (!info.size) continue; text = await readFile(file, 'utf8'); } catch { continue; }
      waiting.before.add(name);
      try { return this.keep(readClientFile(text)); } catch (error) { return { watching: true, problem: error.message }; }
    }
    return { watching: true };
  }

  read(text) { if (String(text || '').length > MOST) throw new AppError('CLIENT_FILE', 'This is not the file Google gives you at the end of its page. The name of that file begins with client_secret.'); return this.keep(readClientFile(text)); }
  keep(client) { this.held = { ...client, until: this.now() + WAIT }; this.waiting = null; return { clientId: client.clientId }; }

  // The whole client for an ID the page names without its secret.
  whole({ clientId, clientSecret } = {}) {
    const id = String(clientId || '').trim(), held = this.held;
    return !clientSecret && held && held.clientId === id && this.now() < held.until ? { clientId: held.clientId, clientSecret: held.clientSecret } : { clientId: id, clientSecret: String(clientSecret || '').trim() };
  }
  stop() { this.waiting = null; return { stopped: true }; }
}
