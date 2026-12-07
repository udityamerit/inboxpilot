import { readFileSync } from 'node:fs';

// The public release page. A check is a plain request to GitHub: no account, email or mail data is sent.
export const RELEASE_REPO = 'udityamerit/inboxpilot-releases';
export const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const DAY = 86_400_000;

// True when version a is newer than version b (numeric dotted versions, optional leading "v").
export function isNewer(a, b) {
  const parts = value => String(value || '').trim().replace(/^v/i, '').split(/[.+-]/).slice(0, 3).map(part => Number.parseInt(part, 10) || 0);
  const [x, y] = [parts(a), parts(b)];
  for (let index = 0; index < 3; index++) if ((x[index] || 0) !== (y[index] || 0)) return (x[index] || 0) > (y[index] || 0);
  return false;
}

export class UpdateChecker {
  constructor({ fetchImpl = globalThis.fetch, repo = RELEASE_REPO, current = VERSION, arch = process.arch, notify = async () => {}, now = () => Date.now() } = {}) {
    Object.assign(this, { fetchImpl, repo, arch, notify, now });
    this.state = { current, latest: '', available: false, downloadUrl: '', pageUrl: `https://github.com/${repo}/releases/latest`, fileName: '', kind: '', size: 0, notes: '', publishedAt: '', checkedAt: '', error: '' };
    this.notified = '';
  }
  publicState() { return { ...this.state }; }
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
      if (!release) { Object.assign(this.state, { available: false, latest: '', downloadUrl: '', fileName: '', size: 0, error: '', checkedAt }); return this.publicState(); }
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
      Object.assign(this.state, {
        latest, available, pageUrl, kind: available ? kind : '',
        downloadUrl: available ? asset.browser_download_url : '', fileName: available ? asset.name : '', size: available ? Number(asset.size) || 0 : 0,
        notes: String(release.body || '').slice(0, 2000), publishedAt: release.published_at || '', checkedAt, error: '',
      });
      if (available && this.notified !== latest) { this.notified = latest; await this.notify('InboxPilot update available', `Version ${latest} is ready to download. Open InboxPilot to get it.`).catch(() => {}); }
    } catch {
      Object.assign(this.state, { checkedAt, error: 'Could not check for updates. Check your internet connection and try again.' });
    }
    return this.publicState();
  }
  // First check shortly after start, then twice a day while the app runs.
  start() {
    this.first = setTimeout(() => this.check(), 20_000); this.first.unref?.();
    this.timer = setInterval(() => this.check(), DAY / 2); this.timer.unref?.();
  }
  stop() { clearTimeout(this.first); clearInterval(this.timer); }
}
