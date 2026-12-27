import os from 'node:os';
import path from 'node:path';
import { access } from 'node:fs/promises';
import { spawn, spawnSync } from 'node:child_process';
import { AppError } from './errors.mjs';

const GIB = 1024 ** 3;

/** Ends a process and every process it started. On Windows, ending `ollama serve` alone leaves its model runners
 * (llama-server) running: they keep the model in memory and the folder Ollama was started in stays in use. */
export function endProcessTree(child, { platform = process.platform, run = spawnSync, systemRoot = process.env.SystemRoot || 'C:\\Windows' } = {}) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  if (platform === 'win32') {
    const result = run(path.join(systemRoot, 'System32', 'taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', timeout: 10_000 });
    if (result?.status === 0) return;
  }
  child.kill();
}
// Lets the person's other programs go first: heavy work on the processor then never makes the PC slow for them. The
// programs it starts (Ollama's model runners) keep this lower priority on Windows.
export function letOthersGoFirst(child) { try { os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* It runs at the usual priority. */ } }
export function validDownloadName(name) {
  return typeof name === 'string' && name.length <= 150 && /^(?:[a-z0-9][a-z0-9_-]*\/)?[a-z0-9][a-z0-9._-]*(?::[a-z0-9][a-z0-9._-]*)?$/i.test(name) && !/(?:[:\-]cloud)(?:$|[:\-])/i.test(name);
}
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

export function classifyModel(model, memory) {
  const name = model.name || model.model || '';
  const local = !model.remote_host && !model.remote_model && !/(?:[:\-]cloud)(?:$|[:\-])/i.test(name);
  const completion = !model.capabilities || model.capabilities.includes('completion');
  // Disk size is only a conservative starting estimate; a real inference check remains required.
  const estimatedBytes = Number(model.size) * 1.3 + 1.5 * GIB;
  const fits = Number.isFinite(estimatedBytes) && Number(model.size) > 0 && estimatedBytes < memory.total - 3 * GIB;
  const reason = !local ? 'Cloud-backed model' : !completion ? 'Embedding / non-text model' : !(Number(model.size) > 0) ? 'Model files unavailable' : '';
  return {
    name, size: Number(model.size) || 0, digest: model.digest || '',
    parameterSize: model.details?.parameter_size || '',
    quantization: model.details?.quantization_level || '',
    family: model.details?.family || 'unknown', capabilities: model.capabilities || [],
    estimatedBytes, eligible: !reason, reason, fits,
    lowMemory: estimatedBytes > memory.free,
  };
}

export function chooseModel(models, preferred) {
  const eligible = models.filter(model => model.eligible);
  if (preferred) return eligible.find(model => model.name === preferred) || null;
  // Family-neutral: prefer a model that fits currently available memory, then
  // the largest within that budget. Under pressure use the smallest installed model.
  return eligible.filter(m => m.fits).sort((a, b) => {
    if (a.lowMemory !== b.lowMemory) return Number(a.lowMemory) - Number(b.lowMemory);
    return a.lowMemory ? a.size - b.size : b.size - a.size;
  })[0] || null;
}

export async function findOllama({ env = process.env, platform = process.platform, exists = access } = {}) {
  const filename = platform === 'win32' ? 'ollama.exe' : 'ollama';
  const candidates = (env.PATH || env.Path || '').split(path.delimiter).filter(Boolean).map(dir => path.join(dir.replace(/^"|"$/g, ''), filename));
  if (platform === 'win32') {
    if (env.LOCALAPPDATA) candidates.unshift(path.join(env.LOCALAPPDATA, 'Programs', 'Ollama', filename));
    if (env.ProgramFiles) candidates.push(path.join(env.ProgramFiles, 'Ollama', filename));
  } else candidates.push('/usr/local/bin/ollama', '/usr/bin/ollama', '/Applications/Ollama.app/Contents/Resources/ollama');
  for (const candidate of candidates) {
    try { await exists(candidate); return candidate; } catch { /* Check the next installed location. */ }
  }
  return null;
}

// Whether Ollama runs a model on the graphics chip, the processor or both; '' while it is not loaded.
export function whereItRuns(loaded, name) {
  const model = Array.isArray(loaded?.models) && name ? loaded.models.find(item => (item.name || item.model) === name) : null;
  if (!model || !(model.size > 0)) return '';
  return !model.size_vram ? 'processor' : model.size_vram >= model.size * 0.98 ? 'graphics' : 'both';
}

// Embedding models, best first: nomic-embed-text is the default (plan 4.6), qwen3-embedding reads more languages.
const EMBEDDING_ORDER = [/^nomic-embed-text(?::|$)/i, /^qwen3-embedding/i, /^mxbai-embed-large/i, /^bge-m3/i, /^snowflake-arctic-embed/i, /^all-minilm/i, /embed/i];

/** Provider contract: inspect(), generate({model,messages,schema,signal}), download().
 * A future Bedrock provider must implement this contract; no implicit cloud fallback. */
export class OllamaProvider {
  constructor({ fetchImpl = fetch, memory = () => ({ total: os.totalmem(), free: os.freemem() }), find = findOllama, spawnImpl = spawn, endTree = endProcessTree, giveWay = letOthersGoFirst } = {}) {
    this.fetch = fetchImpl;
    this.memory = memory;
    this.find = find;
    this.spawn = spawnImpl;
    this.endTree = endTree;
    this.giveWay = giveWay;
    // Whether an Ollama started here may use a graphics chip that is built into the processor.
    this.builtInGraphics = true;
    this.base = 'http://127.0.0.1:11434';
    this.starting = null;
    this.child = null;
  }

  async request(endpoint, body, { signal, timeout = 5000 } = {}) {
    const combined = AbortSignal.any([AbortSignal.timeout(timeout), ...(signal ? [signal] : [])]);
    try {
      const response = await this.fetch(this.base + endpoint, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body), signal: combined,
        redirect: 'error',
      });
      if (!response.ok) throw new AppError('OLLAMA_ERROR', 'Ollama could not use this model. Check that it is still installed in Model & setup, then try again.', 502);
      return response;
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (signal?.aborted) throw new AppError('CANCELLED', 'Request cancelled.', 499);
      if (combined.aborted) throw new AppError('TIMEOUT', 'Your AI model took too long. Close other large apps, or choose a smaller model.', 504);
      throw new AppError('OLLAMA_OFFLINE', 'Ollama is not running. Start it in Model & setup, then try again.', 503);
    }
  }

  async inspect(preferred) {
    const memory = this.memory();
    const executable = await this.find();
    const hardware = { totalGiB: +(memory.total / GIB).toFixed(1), freeGiB: +(memory.free / GIB).toFixed(1) };
    try {
      const [version, tags, loaded] = await Promise.all([
        this.request('/api/version').then(r => r.json()), this.request('/api/tags').then(r => r.json()),
        this.request('/api/ps').then(r => r.json()).catch(() => null),
      ]);
      if (!Array.isArray(tags.models)) throw new AppError('INVALID_RUNTIME', 'Ollama did not list your models. Update Ollama, then select Check again.', 502);
      const enriched = await Promise.all(tags.models.map(async model => {
        if (model.capabilities || model.remote_host || model.remote_model) return model;
        try {
          const detail = await (await this.request('/api/show', { model: model.name || model.model })).json();
          return { ...model, details: detail.details || model.details, capabilities: detail.capabilities || [], remote_host: detail.remote_host, remote_model: detail.remote_model };
        } catch { return { ...model, capabilities: [] }; }
      }));
      const models = enriched.map(model => classifyModel(model, memory));
      const selected = chooseModel(models, preferred);
      return { state: selected ? 'ready' : preferred ? 'model_unavailable' : 'model_missing', installed: true, running: true, version: version.version, models, selected: selected?.name || null, hardware, runsOn: whereItRuns(loaded, selected?.name) };
    } catch (error) {
      return { state: executable ? 'stopped' : 'not_installed', installed: !!executable, running: false, models: [], selected: null, hardware, error: error.message };
    }
  }

  async start() {
    if (this.starting) return this.starting;
    this.starting = this.startInternal();
    try { return await this.starting; } finally { this.starting = null; }
  }

  async startInternal() {
    const initial = await this.inspect();
    if (initial.running) return initial;
    const executable = await this.find();
    if (!executable) throw new AppError('NOT_INSTALLED', 'Install Ollama, then select Check again. Your existing models will be detected automatically.');
    // Never edit the user's Ollama settings or expose the service on the network.
    // Ollama and its model runners keep the folder they start in for as long as they run. Started in InboxPilot's
    // own folder, they would keep it in use and Windows could not replace it during an update.
    const child = this.spawn(executable, ['serve'], {
      cwd: os.homedir(), windowsHide: true, stdio: 'ignore',
      // Ollama uses graphics cards by itself, but leaves most built-in graphics chips alone unless told otherwise. A choice
      // the person made in Windows is kept.
      env: { OLLAMA_IGPU_ENABLE: '1', ...process.env, ...(this.builtInGraphics ? {} : { OLLAMA_IGPU_ENABLE: '0' }), OLLAMA_HOST: '127.0.0.1:11434', OLLAMA_NO_CLOUD: '1' },
    });
    this.child = child;
    this.giveWay(child);
    let failed = false;
    child.on('error', () => { failed = true; });
    child.on('exit', () => { failed = true; if (this.child === child) this.child = null; });
    for (let attempt = 0; attempt < 30; attempt++) {
      await pause(500);
      const state = await this.inspect();
      if (state.running) return state;
      if (failed) break;
    }
    throw new AppError('START_FAILED', 'Ollama could not start. Open the Ollama app yourself, then select Check again.', 503);
  }

  // A scan asks the model dozens of times in a row; checking every installed model before each call cost about a dozen
  // requests to Ollama. A model that passed stays trusted for a minute, or until a call to it fails.
  async validateModel(name) {
    const cached = this.validated?.get(name);
    if (cached && cached.until > Date.now()) return cached.value;
    const value = await this.checkModel(name);
    (this.validated ??= new Map()).set(name, { value, until: Date.now() + 60_000 });
    return value;
  }

  async checkModel(name) {
    const state = await this.inspect(name);
    if (!state.running) throw new AppError('OLLAMA_OFFLINE', state.error, 503);
    const selected = state.models.find(model => model.name === name);
    if (!selected?.eligible) throw new AppError('MODEL_UNAVAILABLE', selected?.reason || 'That model is no longer installed. Choose another one in Model & setup.');
    const details = await (await this.request('/api/show', { model: name })).json();
    if (details.remote_host || details.remote_model || !details.capabilities?.includes('completion')) {
      throw new AppError('MODEL_UNSUPPORTED', 'This model cannot write text. Choose another one in Model & setup.');
    }
    return { ...selected, capabilities: details.capabilities, family: details.details?.family || selected.family };
  }

  // Long structured outputs (such as a whole resume profile) pass a larger context and output budget.
  async generate({ model, messages, schema, signal, numCtx = 4096, numPredict = 700, timeoutMs = 180_000 }) {
    const selected = await this.validateModel(model);
    try { return await this.chat({ model, messages, schema, signal, numCtx, numPredict, timeoutMs, selected }); }
    catch (error) {
      this.validated?.delete(model);
      // A graphics chip or its driver that cannot run the model must not stop InboxPilot: an Ollama it started itself is
      // started once more without the built-in graphics chip.
      if (error.code !== 'OLLAMA_ERROR' || !this.child || !this.builtInGraphics || signal?.aborted) throw error;
      this.builtInGraphics = false;
      const ended = new Promise(resolve => { this.child.once('exit', resolve); setTimeout(resolve, 3000).unref?.(); });
      this.stopOwnedRuntime(); await ended; await this.start();
      return this.chat({ model, messages, schema, signal, numCtx, numPredict, timeoutMs, selected });
    }
  }

  async chat({ model, messages, schema, signal, numCtx, numPredict, timeoutMs, selected }) {
    const thinking = selected.capabilities.includes('thinking');
    const effortOnly = selected.family === 'gpt-oss';
    const response = await this.request('/api/chat', {
      model, stream: false, keep_alive: '5m', format: schema,
      ...(thinking ? { think: effortOnly ? 'low' : false } : {}),
      // gpt-oss always reasons first, so its budget also covers the reasoning tokens.
      messages, options: { temperature: 0, num_ctx: numCtx, num_predict: thinking && effortOnly ? Math.max(2048, numPredict * 2) : numPredict },
    }, { signal, timeout: timeoutMs });
    const result = await response.json();
    if (result.error) throw new AppError('GENERATION_FAILED', 'Ollama could not generate a response. Try a smaller model.', 502);
    if (!result.done || result.done_reason === 'length') throw new AppError('INCOMPLETE_RESPONSE', 'The AI model stopped before it finished. Try again with a shorter email.', 502);
    if (typeof result.message?.content !== 'string') throw new AppError('INVALID_RESPONSE', 'The AI model gave no answer. Try again.', 502);
    return { text: result.message.content, model, durationMs: Math.round((result.total_duration || 0) / 1e6) };
  }

  // The installed model for the knowledge base's search by meaning, the first found in this order; null when none is.
  async embeddingModel() {
    const tags = await (await this.request('/api/tags', undefined, { timeout: 5000 })).json();
    const names = (Array.isArray(tags.models) ? tags.models : []).map(model => model.name || model.model || '').filter(name => name && !/(?:[:\-]cloud)(?:$|[:\-])/i.test(name));
    for (const pattern of EMBEDDING_ORDER) { const found = names.find(name => pattern.test(name)); if (found) return found; }
    return null;
  }

  // Vectors for each text, from a local embedding model. Texts longer than the model's context are shortened by Ollama.
  async embed({ model, input, signal, timeoutMs = 120_000 }) {
    const response = await this.request('/api/embed', { model, input, truncate: true, keep_alive: '10m' }, { signal, timeout: timeoutMs });
    const result = await response.json();
    if (!Array.isArray(result.embeddings) || result.embeddings.length !== input.length || result.embeddings.some(vector => !Array.isArray(vector) || !vector.length)) throw new AppError('EMBED_FAILED', 'Better matching is not working right now. InboxPilot matches by shared words instead.', 502);
    return result.embeddings;
  }

  async download(model, onProgress, signal) {
    if (!validDownloadName(model)) throw new AppError('INVALID_MODEL', 'Enter a model name from the Ollama library, such as qwen3:8b.');
    const response = await this.request('/api/pull', { model, stream: true }, { signal, timeout: 60 * 60 * 1000 });
    const decoder = new TextDecoder();
    let buffer = '', succeeded = false;
    const handle = line => {
      if (!line.trim()) return;
      let event;
      try { event = JSON.parse(line); } catch { throw new AppError('DOWNLOAD_FAILED', 'The download was interrupted. Select Download to continue it.', 502); }
      if (event.error) throw new AppError('DOWNLOAD_FAILED', 'Model download failed. Check your internet connection and disk space, then retry.', 502);
      succeeded ||= event.status === 'success';
      onProgress({ status: event.status || 'Downloading', completed: event.completed || 0, total: event.total || 0 });
    };
    for await (const chunk of response.body) {
      buffer += decoder.decode(chunk, { stream: true });
      let newline;
      while ((newline = buffer.indexOf('\n')) >= 0) { handle(buffer.slice(0, newline)); buffer = buffer.slice(newline + 1); }
      if (buffer.length > 64_000) throw new AppError('DOWNLOAD_FAILED', 'The download was interrupted. Select Download to continue it.', 502);
    }
    buffer += decoder.decode();
    handle(buffer);
    if (!succeeded) throw new AppError('DOWNLOAD_FAILED', 'The download ended before completion. Select Download to resume.', 502);
    // Downloads can include embedding models; discovery will classify their capability.
    const state = await this.inspect();
    if (!state.models.some(item => item.name === model || (!model.includes(':') && item.name === model + ':latest'))) throw new AppError('DOWNLOAD_FAILED', 'The model is downloaded but not ready yet. Select Check again in a moment.', 502);
  }

  stopOwnedRuntime() {
    const child = this.child;
    this.child = null;
    if (child) this.endTree(child);
  }
}
