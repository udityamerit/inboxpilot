import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { downloadFile } from './download.mjs';
import { AppError } from './errors.mjs';
import { RELEASE_PUBLIC_KEY, verifyRelease } from './security/release-key.mjs';

// The public release page. A check is a plain request to GitHub: no account, email or mail data is sent.
export const RELEASE_REPO = 'udityamerit/inboxpilot-releases';
export const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const DAY = 86_400_000;
const MAX_INSTALLER = 512 * 1024 ** 2;
const APP_FOLDER = fileURLToPath(new URL('..', import.meta.url));
// The desktop app's own folder (%LOCALAPPDATA%\InboxPilot): downloaded installers and the update preference live here.
const HOME = join(process.env.LOCALAPPDATA || tmpdir(), 'InboxPilot');
export const UPDATE_FOLDER = join(HOME, 'updates');

// True when version a is newer than version b (numeric dotted versions, optional leading "v").
export function isNewer(a, b) {
  const parts = value => String(value || '').trim().replace(/^v/i, '').split(/[.+-]/).slice(0, 3).map(part => Number.parseInt(part, 10) || 0);
  const [x, y] = [parts(a), parts(b)];
  for (let index = 0; index < 3; index++) if ((x[index] || 0) !== (y[index] || 0)) return (x[index] || 0) > (y[index] || 0);
  return false;
}

// The line of the service's output that tells the desktop app whether an update is "downloading" or "installing", or "none",
// and which version (Service.OnLine in scripts/desktop/InboxPilot.cs). The app says so before it is closed.
export const updateLine = (underway, version = '') => `update:${underway}:${Buffer.from(String(version), 'utf8').toString('base64')}\n`;

// Only a packaged Windows copy (installed, or the portable ZIP) can update itself: its setup replaces the installed app.
// A source checkout keeps the download link instead.
const packagedCopy = folder => process.platform === 'win32' && existsSync(join(folder, 'runtime', 'node.exe')) && existsSync(join(folder, 'InboxPilot.exe'));

async function sha256(file) {
  const hash = createHash('sha256');
  await pipeline(createReadStream(file), hash);
  return hash.digest('hex');
}

export class UpdateChecker {
  constructor({
    fetchImpl = globalThis.fetch, repo = RELEASE_REPO, current = VERSION, arch = process.arch, notify = async () => {}, now = () => Date.now(),
    folder = UPDATE_FOLDER, settingsFile = join(HOME, 'update-settings.json'), canInstall = packagedCopy(APP_FOLDER),
    spawnImpl = spawn, isBusy = () => false, installDelay = 120_000, retryDelay = 60_000, publicKey = RELEASE_PUBLIC_KEY, downloadWait = 1000, onUnderway = () => {},
  } = {}) {
    Object.assign(this, { fetchImpl, repo, arch, notify, now, folder, settingsFile, spawnImpl, isBusy, installDelay, retryDelay, publicKey, downloadWait, onUnderway });
    this.closing = new AbortController();
    this.pendingFile = join(folder, 'pending.json');
    // Written by setup when a new version did not work and the one before came back (scripts/installer/Setup.cs).
    this.returnedFile = join(folder, 'returned.json');
    this.state = {
      current, latest: '', available: false, downloadUrl: '', pageUrl: `https://github.com/${repo}/releases/latest`, fileName: '', kind: '', size: 0, notes: '', publishedAt: '', checkedAt: '', error: '',
      // In-app updates: phase is '' (nothing yet), 'downloading', 'ready' (downloaded and checked) or 'installing'.
      canInstall: !!canInstall, auto: false, phase: '', received: 0, installAt: '', installError: '', installRequested: false, updated: '',
      // The newer version whose download was cut off, for example because InboxPilot was closed. `received` is what is here of it.
      unfinished: '',
    };
    this.underway = 'none';
    this.notified = '';
    this.postponed = '';
    this.visibleAt = 0;
  }
  publicState() { return { ...this.state, postponed: !!this.postponed && this.postponed === this.state.latest }; }
  // Tells the desktop app whether an update is on its way, so that it can say so before InboxPilot is closed. While
  // InboxPilot closes there is nobody left to tell.
  tellUnderway() {
    const { phase, installRequested, latest } = this.state;
    const underway = phase === 'installing' ? 'installing' : phase === 'downloading' || installRequested ? 'downloading' : 'none';
    if (underway === this.underway || this.closing.signal.aborted) return;
    this.underway = underway;
    this.onUnderway(underway, underway === 'none' ? '' : latest);
  }
  headers(extra = {}) { return { 'User-Agent': `InboxPilot/${this.state.current}`, ...extra }; }
  // Release files for this computer's processor, best first: the installer, then the portable ZIP (all releases up to 0.2.2).
  fileNames(version) { return [['installer', `InboxPilot-${version}-windows-${this.arch}-setup.exe`], ['zip', `InboxPilot-${version}-windows-${this.arch}.zip`]]; }
  // GitHub's API allows 60 unauthenticated requests an hour per network address, which a shared campus or office
  // network can use up. When it refuses, the public release page is used instead: /releases/latest redirects to the
  // newest published (non-draft, non-pre-release) tag, and the expected file names are confirmed with HEAD requests.
  async fetchRelease() {
    const response = await this.fetchImpl(`https://api.github.com/repos/${this.repo}/releases/latest`, {
      headers: this.headers({ Accept: 'application/vnd.github+json' }), signal: AbortSignal.timeout(15_000),
    });
    if (response.status === 404) return null;
    if (response.ok) return response.json();
    if (response.status === 403 || response.status === 429 || response.status >= 500) return this.fetchReleaseFromPage();
    throw new Error(`GitHub answered ${response.status}`);
  }
  async fetchReleaseFromPage() {
    const page = await this.fetchImpl(`https://github.com/${this.repo}/releases/latest`, {
      method: 'HEAD', redirect: 'manual', headers: this.headers(), signal: AbortSignal.timeout(15_000),
    });
    if (page.status === 404) return null;
    if (page.status < 300 || page.status >= 400) throw new Error(`GitHub answered ${page.status}`);
    const releases = `https://github.com/${this.repo}/releases/`;
    const location = page.headers.get('location') || '';
    if (!location.startsWith(`${releases}tag/`)) return null; // The repository has no published release yet.
    const tag = location.slice(`${releases}tag/`.length);
    if (!/^[\w.+-]+$/.test(tag)) throw new Error('Unexpected release tag');
    const assets = [];
    for (const [, name] of this.fileNames(tag.replace(/^v/i, ''))) {
      const url = `${releases}download/${tag}/${name}`;
      const file = await this.fetchImpl(url, { method: 'HEAD', headers: this.headers(), signal: AbortSignal.timeout(15_000) });
      if (file.ok) { assets.push({ name, browser_download_url: url, size: Number(file.headers.get('content-length')) || 0 }); break; }
    }
    return { tag_name: tag, draft: false, prerelease: false, html_url: `${releases}tag/${tag}`, body: '', published_at: '', assets };
  }
  async check() {
    const checkedAt = new Date(this.now()).toISOString();
    try {
      const release = await this.fetchRelease();
      if (!release) { await this.forgetUnfinished(''); Object.assign(this.state, { available: false, latest: '', downloadUrl: '', fileName: '', size: 0, error: '', checkedAt }); return this.publicState(); }
      const latest = String(release.tag_name || '').replace(/^v/i, '');
      // Only this repository's own release files are offered, matching this computer's processor; the installer is preferred.
      const prefix = `https://github.com/${this.repo}/releases/download/`;
      const ours = (release.assets || []).filter(item => typeof item.browser_download_url === 'string' && item.browser_download_url.startsWith(prefix));
      let asset = null, kind = '';
      for (const [type, name] of this.fileNames(latest)) {
        asset = ours.find(item => String(item.name || '').toLowerCase() === name.toLowerCase()) || null;
        if (asset) { kind = type; break; }
      }
      const pageUrl = typeof release.html_url === 'string' && release.html_url.startsWith(`https://github.com/${this.repo}/releases/`) ? release.html_url : this.state.pageUrl;
      const available = !release.draft && !release.prerelease && !!latest && isNewer(latest, this.state.current) && !!asset;
      if (this.state.phase !== 'installing' && (!available || (this.state.latest && latest !== this.state.latest))) this.resetInstall();
      if (!available || latest !== this.state.unfinished) await this.forgetUnfinished(latest);
      Object.assign(this.state, {
        latest, available, pageUrl, kind: available ? kind : '',
        downloadUrl: available ? asset.browser_download_url : '', fileName: available ? asset.name : '', size: available ? Number(asset.size) || 0 : 0,
        notes: String(release.body || '').slice(0, 2000), publishedAt: release.published_at || '', checkedAt, error: '',
      });
      if (available && this.notified !== latest) {
        this.notified = latest;
        const body = !this.installable() ? `Version ${latest} is ready to download. Open InboxPilot to get it.`
          : this.state.auto && this.postponed !== latest ? `Version ${latest} is downloading. InboxPilot installs it by itself and opens again.`
          : `Version ${latest} is ready. Open InboxPilot and choose Update now.`;
        await this.notify('InboxPilot update available', body).catch(() => {});
      }
      if (available) this.autoUpdate().catch(() => {});
    } catch {
      Object.assign(this.state, { checkedAt, error: 'Could not check for updates. Check your internet connection and try again.' });
    }
    return this.publicState();
  }

  // ---- In-app updates: download the installer, check it against the release's checksum file, run it silently. ----
  installable() { return this.state.available && this.state.canInstall && this.state.kind === 'installer'; }
  resetInstall() {
    this.cancelSchedule();
    this.ready = null;
    Object.assign(this.state, { phase: this.downloading ? this.state.phase : '', installError: '' });
  }
  // What is left of a download that was cut off: the newest version for this computer that is newer than this one. The
  // download carries on from there (download.mjs).
  async findUnfinished() {
    let version = '', received = 0;
    if (this.state.canInstall) for (const name of await readdir(this.folder).catch(() => [])) {
      const match = /^InboxPilot-(\d+(?:\.\d+){1,2})-windows-(\w+)-setup\.exe\.partial$/i.exec(name);
      if (!match || match[2].toLowerCase() !== this.arch || !isNewer(match[1], version || this.state.current)) continue;
      const size = (await stat(join(this.folder, name)).catch(() => null))?.size || 0;
      if (size) { version = match[1]; received = size; }
    }
    Object.assign(this.state, { unfinished: version, received });
  }
  // The version on offer is another one now. The part of an older one is of no use any more.
  async forgetUnfinished(latest) {
    const version = this.state.unfinished;
    if (!version) return;
    Object.assign(this.state, { unfinished: '', received: 0 });
    if (isNewer(latest, version)) await rm(join(this.folder, `${this.fileNames(version)[0][1]}.partial`), { force: true }).catch(() => {});
  }
  cancelSchedule() { clearTimeout(this.installTimer); this.installTimer = null; this.state.installAt = ''; }

  // Each release publishes "<file>.sha256" next to the file. Without it, or when it does not match, nothing is installed.
  async expectedHash(url) {
    const response = await this.fetchImpl(`${url}.sha256`, { headers: this.headers(), signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new AppError('UPDATE_CHECKSUM', 'This update could not be checked, so InboxPilot did not install it. Use Download update instead.', 502);
    const match = /\b([a-f0-9]{64})\b/i.exec(await response.text());
    if (!match) throw new AppError('UPDATE_CHECKSUM', 'This update could not be checked, so InboxPilot did not install it. Use Download update instead.', 502);
    return match[1].toLowerCase();
  }

  // Each release also publishes "<file>.sig", the release key's signature over the file's name and checksum. Without a
  // valid signature nothing is installed, so a file changed or put up by someone else cannot reach this computer.
  async checkSignature(url, fileName, sha256) {
    const response = await this.fetchImpl(`${url}.sig`, { headers: this.headers(), signal: AbortSignal.timeout(30_000) });
    if (!response.ok || !verifyRelease(fileName, sha256, await response.text(), this.publicKey)) {
      throw new AppError('UPDATE_SIGNATURE', 'InboxPilot could not confirm that this update is genuine, so it did not install it.', 502);
    }
  }

  download() {
    if (!this.installable()) return Promise.reject(new AppError('UPDATE_UNAVAILABLE', 'No update can be installed from here right now. Choose Check for updates first.', 409));
    if (this.ready?.version === this.state.latest) return Promise.resolve(this.ready);
    if (this.downloading) return this.downloading;
    const { latest, downloadUrl, fileName } = this.state;
    const run = async () => {
      Object.assign(this.state, { phase: 'downloading', received: this.state.unfinished === latest ? this.state.received : 0, installError: '', unfinished: '' });
      this.tellUnderway();
      try {
        const expected = await this.expectedHash(downloadUrl);
        await this.checkSignature(downloadUrl, fileName, expected);
        await mkdir(this.folder, { recursive: true });
        const target = join(this.folder, fileName), partial = `${target}.partial`;
        // A file kept from an earlier download is used again when it still matches.
        if (!existsSync(target) || await sha256(target) !== expected) {
          // A dropped connection carries on where it stopped, now or the next time you choose Update now.
          const state = this.state;
          await downloadFile({ fetchImpl: this.fetchImpl, url: downloadUrl, headers: this.headers(), file: partial, size: state.size || 0, max: MAX_INSTALLER, signal: AbortSignal.any([this.closing.signal, AbortSignal.timeout(60 * 60_000)]), waitMs: this.downloadWait, onProgress: bytes => { state.received = bytes; } });
          if (await sha256(partial) !== expected) {
            await rm(partial, { force: true });
            throw new AppError('UPDATE_CHECKSUM', 'The update did not arrive complete, so InboxPilot deleted it. Try again later.', 502);
          }
          await rm(target, { force: true });
          await rename(partial, target);
        }
        this.ready = { version: latest, file: target };
        Object.assign(this.state, { phase: 'ready', received: this.state.size || this.state.received });
        this.tellUnderway();
        return this.ready;
      } catch (error) {
        Object.assign(this.state, { phase: '', received: 0, installError: error instanceof AppError ? error.message : 'The update could not be downloaded. Check your internet connection and try again.' });
        await this.findUnfinished();
        this.tellUnderway();
        throw error instanceof AppError ? error : new AppError('UPDATE_DOWNLOAD', this.state.installError, 502);
      }
    };
    this.downloading = run().finally(() => { this.downloading = null; });
    return this.downloading;
  }

  // Setup closes InboxPilot, replaces it, keeps the person's data and settings, and opens InboxPilot again.
  async install({ background = false } = {}) {
    if (this.state.phase === 'installing') return this.publicState();
    if (this.isBusy()) throw new AppError('BUSY', 'InboxPilot is busy with your mail right now. Install the update when it finishes.', 409);
    const ready = await this.download();
    if (ready.version !== this.state.latest) throw new AppError('UPDATE_UNAVAILABLE', 'A newer update is available now. Try again.', 409);
    // InboxPilot was closed meanwhile. Setup would open it again, so the update waits for the next time.
    if (this.closing.signal.aborted) throw new AppError('UPDATE_UNAVAILABLE', 'InboxPilot is closing. The update goes on the next time you open it.', 409);
    this.cancelSchedule();
    await writeFile(this.pendingFile, JSON.stringify({ version: ready.version, at: new Date(this.now()).toISOString() }) + '\n');
    try {
      // Setup must not start inside the app folder (the service's working folder): Windows cannot replace a folder in use.
      const child = this.spawnImpl(ready.file, ['/S', '/UPDATE', '/LAUNCH', ...(background ? ['/BACKGROUND'] : [])], { cwd: this.folder, detached: true, stdio: 'ignore', windowsHide: true });
      await new Promise((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject); });
      child.unref();
    } catch {
      await rm(this.pendingFile, { force: true });
      this.state.installError = 'Windows did not start the update. Try again, or download the installer from the release page.';
      throw new AppError('UPDATE_INSTALL', this.state.installError, 500);
    }
    Object.assign(this.state, { phase: 'installing', installError: '' });
    this.tellUnderway();
    console.log(`Installing InboxPilot ${ready.version}; the app closes and opens again.`);
    return this.publicState();
  }

  // "Update now": installs at once when the update is downloaded; otherwise downloads it first in the background
  // (the page follows the progress) and then installs it.
  async requestInstall() {
    if (this.isBusy()) throw new AppError('BUSY', 'InboxPilot is busy with your mail right now. Install the update when it finishes.', 409);
    if (this.ready?.version === this.state.latest) return this.install();
    // Continue, chosen before InboxPilot has looked for updates since it opened.
    if (!this.state.available && this.state.unfinished) { const { error } = await this.check(); if (error) throw new AppError('UPDATE_DOWNLOAD', 'The update could not go on. Check your internet connection and try again.', 502); }
    if (!this.installable()) await this.download(); // Rejects with the reason.
    this.state.installRequested = true;
    this.download().then(() => this.install()).catch(error => {
      if (!this.state.installError) this.state.installError = error instanceof AppError ? error.message : 'The update could not be installed. Try again.';
    }).finally(() => { this.state.installRequested = false; this.tellUnderway(); });
    return this.publicState();
  }

  async setAuto(on) {
    this.state.auto = !!on;
    await mkdir(dirname(this.settingsFile), { recursive: true });
    await writeFile(this.settingsFile, JSON.stringify({ auto: this.state.auto }) + '\n');
    if (this.state.auto) { this.postponed = ''; this.autoUpdate().catch(() => {}); }
    else this.cancelSchedule();
    return this.publicState();
  }

  // With automatic updates on: download in the background, then install after a short notice in the app.
  // "Not now" waits until InboxPilot next starts. A scan or model task in progress delays the install.
  async autoUpdate() {
    if (!this.state.auto || !this.installable() || this.postponed === this.state.latest || this.state.phase === 'installing') return;
    await this.download();
    if (this.installTimer || !this.state.auto || this.postponed === this.state.latest) return;
    this.scheduleInstall(this.installDelay);
  }
  scheduleInstall(delay) {
    this.state.installAt = new Date(this.now() + delay).toISOString();
    this.installTimer = setTimeout(() => this.installWhenFree(), delay);
    this.installTimer.unref?.();
  }
  async installWhenFree() {
    this.installTimer = null; this.state.installAt = '';
    if (!this.state.auto || this.postponed === this.state.latest || !this.installable()) return;
    if (this.isBusy()) { this.scheduleInstall(this.retryDelay); return; }
    // When nobody is looking at the window, InboxPilot reopens in the notification area instead of in a window.
    try { await this.install({ background: !this.recentlyVisible() }); } catch {}
  }
  postpone() { this.postponed = this.state.latest; this.cancelSchedule(); return this.publicState(); }
  // The open app page reports whether it is visible each time it asks for the update state.
  seen(visible) { if (visible) this.visibleAt = this.now(); }
  recentlyVisible() { return this.now() - this.visibleAt < 90_000; }

  // On start: read the preference, report the result of the last update and remove installers no longer needed.
  async prepare() {
    try { this.state.auto = JSON.parse(await readFile(this.settingsFile, 'utf8')).auto === true; } catch {}
    try {
      const pending = JSON.parse(await readFile(this.pendingFile, 'utf8'));
      await rm(this.pendingFile, { force: true });
      if (pending.version === this.state.current) this.state.updated = pending.version;
      else if (isNewer(pending.version, this.state.current)) {
        // Not tried again by itself, so a failing update cannot keep restarting the app.
        this.postponed = String(pending.version);
        this.state.installError = `InboxPilot could not install version ${pending.version} and kept version ${this.state.current}. Choose Update now to try again, or download the installer from the release page. Details are in ${join(tmpdir(), 'InboxPilot-setup.log')}.`;
      }
    } catch {}
    try {
      const { version, told } = JSON.parse(await readFile(this.returnedFile, 'utf8'));
      if (typeof version !== 'string' || !isNewer(version, this.state.current)) await rm(this.returnedFile, { force: true });
      else {
        // It stays as it is until a newer version comes out: that one is offered and installed as usual.
        this.postponed = version;
        this.state.installError = `InboxPilot ${version} did not work properly on this PC, so InboxPilot went back to version ${this.state.current} by itself. Your data is kept. You get the next version as soon as it is out.`;
        if (!told) {
          await writeFile(this.returnedFile, JSON.stringify({ version, told: true }) + '\n');
          await this.notify(`InboxPilot is back on version ${this.state.current}`, `Version ${version} did not work properly on this PC. Your data is kept.`).catch(() => {});
        }
      }
    } catch {}
    try {
      for (const name of await readdir(this.folder)) {
        const match = /^InboxPilot-(\d+(?:\.\d+){1,2})-windows-[\w]+-setup\.exe(?:\.partial)?$/i.exec(name);
        if (match && !isNewer(match[1], this.state.current)) await rm(join(this.folder, name), { force: true });
      }
    } catch {}
    await this.findUnfinished();
  }

  // First check shortly after start, then twice a day while the app runs.
  start() {
    this.prepared = this.prepare();
    this.first = setTimeout(() => this.prepared.then(() => this.check()), 20_000); this.first.unref?.();
    this.timer = setInterval(() => this.check(), DAY / 2); this.timer.unref?.();
  }
  // InboxPilot closes: a download stops where it is and goes on from there the next time.
  stop() { clearTimeout(this.first); clearInterval(this.timer); this.cancelSchedule(); this.closing.abort(); }
}
