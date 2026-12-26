import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { mkdir, open, rename, rm, stat } from 'node:fs/promises';
import { connect, createServer } from 'node:net';
import { availableParallelism, homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { AppError } from './errors.mjs';
import { endProcessTree } from './ollama.mjs';
import { allowVoiceEngine, closeVoiceEngine } from './security/egress.mjs';

// Voice for Ask: what you say becomes text in the question box. By default this happens on this PC with Whisper
// (large-v3-turbo) run by whisper.cpp, which ships with InboxPilot; its model is downloaded once, when you ask for it.
// Recordings are held in memory while they are read and are never written to disk. Groq's hosted Whisper is used only
// after you choose it and agree to send recordings there.

export const VOICE_MODEL = {
  file: 'ggml-large-v3-turbo-q5_0.bin', bytes: 574_041_195,
  sha256: '394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2',
  url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-large-v3-turbo-q5_0.bin',
};
const SILENCE_MODEL = 'ggml-silero-v6.2.0.bin', ENGINE = 'whisper-server.exe';
export const SAMPLE_RATE = 16_000, MAX_SECONDS = 60;
const IDLE_MS = 5 * 60_000, START_MS = 45_000, READ_MS = 90_000;
const RETRY = 'Try again, or type your question.';

// Whisper reads a 30-second window (1,500 steps) however short the recording is. Reading only the part with sound makes
// a short question about four times faster. Below 448 steps it starts to repeat itself, so that is the least it gets.
export function windowFor(seconds) { return Math.min(1500, Math.max(448, Math.ceil((seconds + 2) * 50 / 64) * 64)); }

export function toWav(pcm) {
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + pcm.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(SAMPLE_RATE, 24); head.writeUInt32LE(SAMPLE_RATE * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([head, pcm]);
}

// Whisper's sound labels ("[BLANK_AUDIO]", "(music)") are not words anyone said.
export const tidyTranscript = text => String(text || '').replace(/\[[^\]]{0,40}\]|\([^)]{0,40}\)|[♪♫]/g, ' ').replace(/\s+/g, ' ').replace(/\s+([,.?!])/g, '$1').trim();
const sentenceKey = text => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
// The same words said twice in a row are Whisper repeating itself. Returns the text once; `repeated` asks for a second look.
export function withoutRepeats(text) {
  const sentences = text.match(/[^.?!]+[.?!]*\s*/g) || [], kept = [];
  for (const sentence of sentences) if (!kept.length || sentenceKey(sentence).split(' ').length < 3 || sentenceKey(kept.at(-1)) !== sentenceKey(sentence)) kept.push(sentence);
  let out = kept.join('').trim(), repeated = kept.length !== sentences.length;
  // Without punctuation: "which lists name me which lists name me".
  const words = out.split(' ');
  for (let size = 3; size <= words.length / 2; size++) {
    if (words.length % size) continue;
    const first = sentenceKey(words.slice(0, size).join(' '));
    if (first && Array.from({ length: words.length / size }, (_, part) => sentenceKey(words.slice(part * size, (part + 1) * size).join(' '))).every(part => part === first)) { out = words.slice(0, size).join(' '); repeated = true; break; }
  }
  return { text: out, repeated };
}

// Words Whisper would otherwise have to guess: the app's own terms and the companies in your mail.
export function hintsFor(state) {
  const names = new Set();
  for (const alert of [...(state?.alerts || [])].reverse()) {
    for (const name of [alert.company, ...(alert.openings || []).map(opening => opening.company)]) if (name && name.length <= 40) names.add(name);
    if (names.size >= 25) break;
  }
  return ['shortlist', 'placement office', 'pre-placement talk', 'assessment', 'CGPA', 'internship', ...[...names].slice(0, 25)].join(', ').slice(0, 600) + '.';
}

const defaultEngineFolder = () => process.env.INBOXPILOT_VOICE_ENGINE || join(dirname(process.execPath), 'voice');
// Next to the app's other downloads, so uninstalling InboxPilot removes it.
const defaultModelFolder = () => process.env.INBOXPILOT_VOICE_MODELS || join(process.env.LOCALAPPDATA || tmpdir(), 'InboxPilot', 'voice');
const freePort = () => new Promise((resolve, reject) => { const probe = createServer(); probe.on('error', reject); probe.listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => resolve(port)); }); });
// Whether something answers at this port on this PC yet.
const answers = port => new Promise(resolve => { const socket = connect({ port, host: '127.0.0.1' }); const done = value => { socket.destroy(); resolve(value); }; socket.setTimeout(1000, () => done(false)); socket.once('connect', () => done(true)); socket.once('error', () => done(false)); });

export class VoiceService {
  constructor({ store, cloud = null, engineFolder = defaultEngineFolder(), modelFolder = defaultModelFolder(), model = VOICE_MODEL, fetchImpl = (...args) => globalThis.fetch(...args), spawnImpl = spawn, endTree = endProcessTree, answersAt = answers, idleMs = IDLE_MS }) {
    Object.assign(this, { store, cloud, engineFolder, modelFolder, model, fetch: fetchImpl, spawn: spawnImpl, endTree, answersAt, idleMs });
    this.modelPath = join(modelFolder, model.file);
    this.engine = null; this.starting = null; this.idle = null; this.download = null; this.line = Promise.resolve();
  }

  // ---------- Settings and state ----------
  settings() { const saved = this.store.read().voice || {}; return { provider: saved.provider === 'groq' ? 'groq' : 'local', groqConsent: saved.groqConsent === true, autoAsk: saved.autoAsk === true }; }
  hasEngine() { return existsSync(join(this.engineFolder, ENGINE)) && existsSync(join(this.engineFolder, SILENCE_MODEL)); }
  async hasModel() { return (await stat(this.modelPath).catch(() => null))?.size === this.model.bytes; }
  groqKey() { return !!this.cloud?.key('groq'); }
  usesGroq(settings = this.settings()) { return settings.provider === 'groq' && settings.groqConsent && this.groqKey(); }
  async publicState() {
    const settings = this.settings(), installed = await this.hasModel(), supported = this.hasEngine(), groq = this.usesGroq(settings);
    const job = this.download;
    return {
      ...settings, supported, installed, groqKey: this.groqKey(), ready: groq || (supported && installed), live: !groq, engine: groq ? 'groq' : 'local', bytes: this.model.bytes, maxSeconds: MAX_SECONDS,
      download: job ? { active: job.active, completed: job.completed, total: this.model.bytes, checking: !!job.checking, error: job.error || '' } : null,
    };
  }
  async saveSettings(input) {
    const next = this.settings();
    if ('provider' in input) { if (!['local', 'groq'].includes(input.provider)) throw new AppError('VOICE_SETTINGS', 'Choose where your speech is turned into text.'); next.provider = input.provider; }
    for (const key of ['groqConsent', 'autoAsk']) if (key in input) { if (typeof input[key] !== 'boolean') throw new AppError('VOICE_SETTINGS', 'That voice setting could not be saved. Try again.'); next[key] = input[key]; }
    if (next.provider === 'groq' && !this.groqKey()) throw new AppError('VOICE_SETTINGS', 'Add your free Groq key under Free cloud AI models first, then choose Groq here.');
    if (next.provider === 'groq' && !next.groqConsent) throw new AppError('VOICE_SETTINGS', 'Tick the box that lets InboxPilot send your recordings to Groq.');
    // Going back to this PC also takes back the permission to send recordings.
    if (next.provider === 'local') next.groqConsent = false;
    await this.store.update(state => { state.voice = next; });
    if (next.provider === 'groq') this.stopEngine();
    return this.publicState();
  }

  // ---------- The model download ----------
  async startDownload() {
    if (!this.hasEngine()) throw new AppError('VOICE_UNSUPPORTED', 'Voice on this PC is not part of this copy of InboxPilot. Install the latest InboxPilot to use it.');
    if (this.download?.active || await this.hasModel()) return this.publicState();
    const job = this.download = { active: true, completed: 0, error: '', controller: new AbortController() };
    job.done = this.fetchModel(job).then(() => { job.active = false; if (this.download === job) this.download = null; }, error => {
      job.active = false;
      job.error = job.controller.signal.aborted ? '' : error instanceof AppError ? error.message : 'The download stopped. Check your internet connection, then choose Download again; it carries on where it stopped.';
      if (!job.error && this.download === job) this.download = null;
    });
    return this.publicState();
  }
  async fetchModel(job) {
    await mkdir(this.modelFolder, { recursive: true });
    const part = this.modelPath + '.part';
    let have = (await stat(part).catch(() => null))?.size || 0;
    if (have > this.model.bytes) { await rm(part, { force: true }); have = 0; }
    if (have < this.model.bytes) {
      const response = await this.fetch(this.model.url, { headers: have ? { Range: `bytes=${have}-` } : {}, signal: job.controller.signal });
      if (have && response.status === 200) have = 0;
      if (!response.ok || !response.body) throw new Error('download');
      const file = await open(part, have ? 'a' : 'w');
      job.completed = have;
      try { for await (const chunk of response.body) { await file.write(chunk); job.completed += chunk.length; if (job.completed > this.model.bytes) break; } }
      catch (error) { if (error?.code === 'ENOSPC') throw new AppError('VOICE_DISK', 'There is not enough free space on this PC for the voice model. Free about 1 GB, then try again.'); throw error; }
      finally { await file.close(); }
      if (job.completed < this.model.bytes) throw new Error('download');
    }
    // Only the exact file that was tested is ever used.
    job.checking = true; job.completed = this.model.bytes;
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(part)) hash.update(chunk);
    if (hash.digest('hex') !== this.model.sha256) { await rm(part, { force: true }); throw new AppError('VOICE_DOWNLOAD', 'The voice model did not arrive complete, so it was not used. Choose Download to try again.'); }
    await rename(part, this.modelPath);
  }
  async cancelDownload() { const job = this.download; job?.controller.abort(); await job?.done; return this.publicState(); }
  async removeModel() {
    await this.cancelDownload(); await this.stopEngine();
    await rm(this.modelPath + '.part', { force: true });
    try { await rm(this.modelPath, { force: true }); } catch { throw new AppError('VOICE_BUSY', 'The voice model is still in use. Wait a moment, then try again.'); }
    return this.publicState();
  }

  // ---------- The engine on this PC ----------
  // It starts when you first use the microphone and stops after five minutes without use, which frees about 1 GB of memory.
  async startEngine() {
    if (this.engine) return this.engine;
    this.starting ??= this.launch().finally(() => { this.starting = null; });
    return this.starting;
  }
  async launch() {
    if (!this.hasEngine()) throw new AppError('VOICE_UNSUPPORTED', 'Voice on this PC is not part of this copy of InboxPilot. Install the latest InboxPilot to use it.');
    if (!await this.hasModel()) throw new AppError('VOICE_SETUP', 'Set up voice first: InboxPilot needs to download its voice model once.');
    // Other programs on this PC cannot use the engine: it answers only at an address with this random part in it.
    const port = await freePort(), path = '/' + randomBytes(24).toString('hex');
    const child = this.spawn(join(this.engineFolder, ENGINE), ['-m', this.modelPath, '-t', String(Math.max(2, Math.min(8, availableParallelism()))), '--host', '127.0.0.1', '--port', String(port), '--request-path', path, '-nt', '-sns', '-l', 'en', '--vad', '-vm', join(this.engineFolder, SILENCE_MODEL), '-vp', '200'],
      { cwd: homedir(), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const engine = { child, base: `http://127.0.0.1:${port}${path}`, port };
    const gone = () => { closeVoiceEngine(port); if (this.engine === engine) this.engine = null; };
    // What the engine prints can hold the words it heard, so it is thrown away and never logged.
    child.stdout.resume(); child.stderr.resume();
    let ended = false;
    child.once('error', () => { ended = true; gone(); }); child.once('exit', () => { ended = true; gone(); });
    // It answers once its model is loaded. (Its own ready line stays in a buffer when it is not printed to a window.)
    const giveUp = Date.now() + START_MS;
    while (!ended && Date.now() < giveUp && !await this.answersAt(port)) await new Promise(resolve => setTimeout(resolve, 60));
    if (ended || Date.now() >= giveUp) { gone(); if (!ended) this.endTree(child); throw new AppError('VOICE_START', `Voice could not start on this PC. ${RETRY}`, 503); }
    allowVoiceEngine(port);
    this.engine = engine; this.touch();
    return engine;
  }
  touch() { clearTimeout(this.idle); this.idle = setTimeout(() => this.stopEngine(), this.idleMs); this.idle.unref?.(); }
  async stopEngine() {
    clearTimeout(this.idle);
    if (this.starting) await this.starting.catch(() => {});
    const engine = this.engine; this.engine = null;
    if (!engine) return;
    const ended = new Promise(resolve => { engine.child.once('exit', resolve); setTimeout(resolve, 3000).unref?.(); });
    this.endTree(engine.child); await ended;
  }
  // Loads the engine while you start to speak, so the first words do not wait for it.
  async prepare() { if (!this.usesGroq()) await this.startEngine(); return { ready: true }; }

  async read(wav, { window, hints, signal }) {
    const engine = await this.startEngine(), form = new FormData();
    form.set('file', new Blob([wav], { type: 'audio/wav' }), 'speech.wav');
    for (const [key, value] of [['response_format', 'json'], ['temperature', '0'], ['audio_ctx', String(window)], ['prompt', hints]]) form.set(key, value);
    this.touch();
    let response;
    try { response = await this.fetch(`${engine.base}/inference`, { method: 'POST', body: form, signal: AbortSignal.any([AbortSignal.timeout(READ_MS), ...(signal ? [signal] : [])]) }); }
    catch (error) { if (signal?.aborted) throw new AppError('CANCELLED', 'Stopped.', 499); await this.stopEngine(); throw new AppError('VOICE_FAILED', `Your words could not be read this time. ${RETRY}`, 503); }
    const result = await response.json().catch(() => null);
    this.touch();
    if (!response.ok || typeof result?.text !== 'string') throw new AppError('VOICE_FAILED', `Your words could not be read this time. ${RETRY}`, 503);
    return withoutRepeats(tidyTranscript(result.text));
  }
  // One recording is read at a time.
  queue(task) { const next = this.line.then(task); this.line = next.catch(() => {}); return next; }

  // ---------- Speech to text ----------
  // `pcm` is 16-bit mono sound at 16 kHz. While you speak the page sends what it has so far (final: false) and shows the
  // words; when you stop it asks once more for the final text.
  async transcribe(pcm, { final = true, signal } = {}) {
    if (!Buffer.isBuffer(pcm) || pcm.length % 2 || pcm.length > MAX_SECONDS * SAMPLE_RATE * 2 + 64_000) throw new AppError('VOICE_LENGTH', `Speak for up to ${MAX_SECONDS} seconds at a time.`);
    const seconds = pcm.length / 2 / SAMPLE_RATE, hints = hintsFor(this.store.read());
    if (seconds < 0.3) return { text: '', engine: 'local' };
    const wav = toWav(pcm);
    let note = '';
    if (this.usesGroq()) {
      // Groq counts every request, so it reads only the finished recording.
      if (!final) return { text: '', engine: 'groq' };
      try { return { text: withoutRepeats(tidyTranscript(await this.cloud.transcribe(wav, { hints, signal }))).text, engine: 'groq' }; }
      catch (error) { if (signal?.aborted || !this.hasEngine() || !await this.hasModel()) throw error; note = 'Groq was not available, so this was done on your PC.'; }
    }
    return this.queue(async () => {
      if (signal?.aborted) throw new AppError('CANCELLED', 'Stopped.', 499);
      let result = await this.read(wav, { window: windowFor(seconds), hints, signal });
      // A repeated sentence is read again with the full window; if it still repeats, it is kept once.
      if (final && result.repeated) result = await this.read(wav, { window: 0, hints, signal });
      return { text: result.text, engine: 'local', ...(note ? { note } : {}) };
    });
  }

  async stop() { this.download?.controller.abort(); await this.download?.done; await this.stopEngine(); }
}
