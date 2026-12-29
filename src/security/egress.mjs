import { AppError } from '../errors.mjs';

// Every connection InboxPilot makes goes through this gate. It allows only the services below and records each request
// (never its contents) for the Network activity panel. Anything else is refused before it leaves the computer.
export const RELEASE_REPO_PATH = '/udityamerit/inboxpilot-releases/';
// A portfolio page you asked to import: its site may be reached for one minute, for that read only.
const pages = new Map();
// The site with or without "www.", since many sites redirect from one to the other.
const siteOf = url => url.hostname.replace(/^www\./, '') + (url.port ? `:${url.port}` : '');
export function allowPage(url, ms = 60_000, now = Date.now()) { pages.set(siteOf(new URL(url)), now + ms); }
const pageAllowed = url => { const site = siteOf(url), until = pages.get(site); if (until && until < Date.now()) pages.delete(site); return !!until && until >= Date.now(); };
// The voice engine runs on this computer, on a port chosen when it starts.
let voicePort = 0;
export function allowVoiceEngine(port) { voicePort = Number(port) || 0; }
// An engine that ends closes only its own address, never that of one started after it.
export function closeVoiceEngine(port) { if (voicePort === port) voicePort = 0; }
export const DESTINATIONS = [
  { service: 'Google sign-in', purpose: 'Connects your Gmail accounts and keeps them signed in.', match: url => url.protocol === 'https:' && url.hostname === 'oauth2.googleapis.com' },
  { service: 'Gmail', purpose: 'Reads your mail, keeps application drafts in your Gmail Drafts and sends the ones you allow.', match: url => url.protocol === 'https:' && url.hostname === 'gmailmcp.googleapis.com' && url.pathname.startsWith('/mcp/') },
  { service: 'Gmail', purpose: 'Reads your mail, keeps application drafts in your Gmail Drafts and sends the ones you allow.', match: url => url.protocol === 'https:' && url.hostname === 'gmail.googleapis.com' },
  { service: 'Google Calendar', purpose: 'Adds events you approve to your calendar.', match: url => url.protocol === 'https:' && url.hostname === 'www.googleapis.com' && url.pathname.startsWith('/calendar/') },
  { service: 'Updates', purpose: 'Checks GitHub for new InboxPilot versions and downloads them.', match: url => url.protocol === 'https:' && (
    (url.hostname === 'api.github.com' && url.pathname.startsWith('/repos' + RELEASE_REPO_PATH))
    || (url.hostname === 'github.com' && url.pathname.startsWith(RELEASE_REPO_PATH + 'releases/'))
    || url.hostname === 'release-assets.githubusercontent.com' || url.hostname === 'objects.githubusercontent.com') },
  { service: 'GitHub profile', purpose: 'Reads your public repositories, only when you import them in Profile.', match: url => url.protocol === 'https:' && (url.hostname === 'api.github.com' && /^\/users\/[A-Za-z0-9-]{1,39}(?:\/repos)?$/.test(url.pathname) || url.hostname === 'raw.githubusercontent.com' && /^\/[A-Za-z0-9-]{1,39}\/[\w.%-]{1,100}\/HEAD\/readme\.md$/i.test(url.pathname)) },
  { service: 'Your portfolio page', purpose: 'Reads the page you enter in Profile and the files it is made of, once, when you import it.', match: url => url.protocol === 'https:' && pageAllowed(url) },
  { service: 'OpenRouter', purpose: 'Free cloud models, only after you add a key and agree.', match: url => url.protocol === 'https:' && url.hostname === 'openrouter.ai' },
  { service: 'Groq', purpose: 'Free cloud models, and speech to text if you choose it, only after you add a key and agree.', match: url => url.protocol === 'https:' && url.hostname === 'api.groq.com' },
  { service: 'Google Gemini', purpose: 'Free cloud models, only after you add a key and agree.', match: url => url.protocol === 'https:' && url.hostname === 'generativelanguage.googleapis.com' },
  { service: 'Voice model', purpose: 'Downloads the voice model once from Hugging Face, when you set up voice.', match: url => url.protocol === 'https:' && ((url.hostname === 'huggingface.co' && url.pathname.startsWith('/ggerganov/whisper.cpp/resolve/')) || /^(?:[a-z0-9-]+\.)+hf\.co$/.test(url.hostname)) },
  { service: 'Voice', purpose: 'Turns your speech into text, on this computer.', local: true, hidePath: true, match: url => url.protocol === 'http:' && url.hostname === '127.0.0.1' && voicePort > 0 && url.port === String(voicePort) },
  { service: 'Ollama', purpose: 'Your local model, on this computer.', local: true, match: url => url.protocol === 'http:' && url.hostname === '127.0.0.1' && url.port === '11434' },
];
export const destinationFor = url => DESTINATIONS.find(rule => rule.match(url)) || null;

const MAX_REDIRECTS = 5, MAX_ENTRIES = 300;

export class EgressGate {
  constructor({ fetchImpl = globalThis.fetch, now = Date.now } = {}) {
    this.fetchImpl = fetchImpl;
    this.now = now;
    this.entries = [];
    this.startedAt = new Date(now()).toISOString();
    this.fetch = this.fetch.bind(this);
  }

  record(entry) {
    this.entries.push({ at: new Date(this.now()).toISOString(), ...entry });
    if (this.entries.length > MAX_ENTRIES) this.entries.splice(0, this.entries.length - MAX_ENTRIES);
  }

  // Only the address is recorded, without its query, so searches, tokens and mail text never appear in the list.
  describe(url, method) {
    const rule = destinationFor(url);
    return { service: rule?.service || 'Blocked', local: !!rule?.local, method, host: url.host, path: rule?.hidePath ? '' : url.pathname.length > 90 ? url.pathname.slice(0, 89) + '…' : url.pathname };
  }

  async fetch(input, init = {}) {
    let url = new URL(input instanceof Request ? input.url : String(input));
    let options = { ...init }, method = String(options.method || 'GET').toUpperCase();
    const follow = !options.redirect || options.redirect === 'follow';
    if (follow) options.redirect = 'manual';
    for (let hop = 0; ; hop++) {
      const entry = this.describe(url, method), started = this.now();
      if (!destinationFor(url)) {
        this.record({ ...entry, blocked: true, status: 0, ms: 0 });
        throw new AppError('EGRESS_BLOCKED', `InboxPilot did not connect to ${url.host}, because it is not one of the services it is allowed to use.`, 502);
      }
      let response;
      try { response = await this.fetchImpl(url.href, options); }
      catch (error) { this.record({ ...entry, status: 0, ms: this.now() - started, error: error?.name === 'AbortError' || error?.name === 'TimeoutError' ? 'Timed out or cancelled' : 'No connection' }); throw error; }
      this.record({ ...entry, status: response.status, ms: this.now() - started });
      const location = response.headers?.get?.('location');
      if (!follow || response.status < 300 || response.status >= 400 || !location || !['GET', 'HEAD'].includes(method)) return response;
      if (hop >= MAX_REDIRECTS) throw new AppError('EGRESS_REDIRECTS', `${url.host} could not be opened. Try again later.`, 502);
      const next = new URL(location, url);
      // Like a browser, credentials are not carried to another site.
      if (next.origin !== url.origin && options.headers) {
        const headers = new Headers(options.headers); headers.delete('authorization'); headers.delete('cookie');
        options = { ...options, headers };
      }
      url = next;
    }
  }

  publicState() {
    return {
      since: this.startedAt,
      entries: this.entries.slice(-150).reverse(),
      destinations: DESTINATIONS.map(({ service, purpose, local }) => ({ service, purpose, local: !!local })).filter((item, index, list) => list.findIndex(other => other.service === item.service) === index),
    };
  }
}

// Installs the gate for the whole service, so a request from any module or dependency passes through it.
export function installEgressGate(options) {
  const gate = new EgressGate(options);
  globalThis.fetch = gate.fetch;
  return gate;
}
