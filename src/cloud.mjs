import { AppError, unreachable } from './errors.mjs';

// Free hosted models, used only after the person saves a key and agrees to send text to that service.
export const CLOUD_PROVIDERS = {
  openrouter: {
    label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', keyUrl: 'https://openrouter.ai/settings/keys',
    note: 'Uses only free (:free) models. Free limits: 20 requests a minute and 50 a day, or 1,000 a day once the account has bought $10 of credits. Some free providers may log prompts.',
  },
  groq: {
    label: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', keyUrl: 'https://console.groq.com/keys',
    note: 'Free plan, no card needed. Limits are per model (often about 30 requests a minute and 1,000 a day).',
  },
  gemini: {
    label: 'Google Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', keyUrl: 'https://aistudio.google.com/apikey',
    note: 'Free tier from Google AI Studio. Google may use free-tier prompts to improve its products.',
  },
};
export const CLOUD_PREFIX = 'cloud:', TOP_MODELS = 10;
// What went wrong at a provider, in words for the person who uses InboxPilot. The provider's own message stays in `detail`.
const providerProblem = (label, status) => status === 401 || status === 403 ? `${label} did not accept your key. Check it under Free cloud AI models.`
  : status === 402 || status === 429 ? `${label}'s free limit is used up for now.`
  : status === 400 || status === 404 || status === 422 ? `${label} no longer offers this model for free.`
  : `${label} is having trouble right now.`;
export const isCloudModel = model => typeof model === 'string' && model.startsWith(CLOUD_PREFIX);
// "cloud:<provider>" lets InboxPilot choose; "cloud:<provider>/<model id>" starts with that model.
export const cloudModelName = (providerId, modelId = '') => CLOUD_PREFIX + providerId + (modelId ? '/' + modelId : '');
export function parseCloudModel(name) {
  if (!isCloudModel(name) || name.length > 200) return null;
  const rest = name.slice(CLOUD_PREFIX.length), slash = rest.indexOf('/');
  const provider = slash < 0 ? rest : rest.slice(0, slash), model = slash < 0 ? '' : rest.slice(slash + 1);
  return Object.hasOwn(CLOUD_PROVIDERS, provider) && (slash < 0 || /^[\w.:/@+~-]{1,150}$/.test(model)) ? { provider, model } : null;
}
const modelLabel = model => `${String(model.name || model.id).replace(/\s*\(free\)\s*$/i, '')}${model.contextLength ? ` · ${Math.round(model.contextLength / 1024)}K context` : ''}`;

const MAX_ATTEMPTS = 8, MODEL_CACHE_MS = 30 * 60_000, ATTEMPT_TIMEOUT_MS = 120_000, LIST_TIMEOUT_MS = 10_000;
// Never useful for text-to-JSON work.
const EXCLUDE = /embed|whisper|tts|speech|audio|guard|moderation|playai|orpheus|compound|imagen|image|veo|lyria|music|live|aqa|learnlm|robotics|computer-use|search|rerank|router|^openrouter\//i;
// Strongest families first; unknown models fall back to size and recency.
const FAMILIES = [
  [/gemini-[3-9]/i, 96], [/deepseek.*(v3|v4|chat)/i, 95], [/gemini-2\.5-pro/i, 94], [/qwen3.*(235b|480b|max|next)/i, 93], [/kimi-k2|moonshot/i, 93],
  [/glm-4\.[5-9]|glm-[5-9]/i, 92], [/gpt-oss-120b/i, 92], [/deepseek.*r1(?!.*distill)/i, 88], [/llama-4-maverick/i, 86], [/gemini-2\.5-flash(?!-lite)/i, 85],
  [/llama-3\.1-405b|hermes-3.*405b/i, 85], [/llama-3\.3-70b|llama-3\.1-70b/i, 82], [/mistral-(large|medium)|magistral|devstral/i, 80], [/qwen3.*(30b|32b)/i, 80],
  [/llama-4-scout/i, 80], [/gemini-2\.0-flash(?!-lite)/i, 78], [/gpt-oss-20b/i, 78], [/flash-lite/i, 70], [/gemma-3-27b/i, 70],
];

export function modelScore(model, now = Date.now()) {
  const family = FAMILIES.find(([pattern]) => pattern.test(model.id))?.[1] ?? 60;
  const params = Number(model.id.match(/(\d+(?:\.\d+)?)b(?![a-z])/i)?.[1] || 0);
  let score = family + Math.min(12, Math.log2(params + 1) * 2);
  if (model.structured) score += 4;
  if (model.created && now - model.created * 1000 < 180 * 86_400_000) score += 3;
  // Small models (1–3B), but not "13b" or "23b".
  if (/distill|vl\b|vision|-mini|nano|tiny|(?<![\d.])[1-3](?:\.\d)?b\b/i.test(model.id)) score -= 12;
  if (model.contextLength && model.contextLength < 16_000) score -= 10;
  return Math.round(score * 10) / 10;
}

export function freeModels(providerId, data, now = Date.now()) {
  const list = Array.isArray(data?.data) ? data.data : Array.isArray(data?.models) ? data.models : [];
  return list.map(raw => {
    const id = String(raw.id || raw.name || '').replace(/^models\//, '');
    const params = raw.supported_parameters || [];
    return {
      id, name: raw.name || id, created: Number(raw.created) || 0, contextLength: Number(raw.context_length || raw.context_window || raw.top_provider?.context_length || 0),
      structured: providerId === 'openrouter' ? params.includes('structured_outputs') : true,
      jsonMode: providerId === 'openrouter' ? params.includes('response_format') || params.includes('structured_outputs') : true,
      free: providerId !== 'openrouter' || (raw.pricing?.prompt === '0' && raw.pricing?.completion === '0') || id.endsWith(':free'),
      text: !raw.architecture?.output_modalities || raw.architecture.output_modalities.includes('text'),
      active: raw.active !== false,
    };
  }).filter(model => model.id && model.free && model.text && model.active && !EXCLUDE.test(model.id) && (providerId !== 'gemini' || /gemini|gemma/i.test(model.id)) && (!model.contextLength || model.contextLength >= 8192))
    .map(model => ({ ...model, score: modelScore(model, now) }))
    .sort((a, b) => b.score - a.score || b.contextLength - a.contextLength || a.id.localeCompare(b.id));
}

// Pull the JSON object out of fenced, prefixed or reasoning-wrapped replies.
export function jsonText(content) {
  const body = String(content).replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/```(?:json)?/gi, '').trim();
  const start = body.indexOf('{'), end = body.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try { const text = body.slice(start, end + 1); JSON.parse(text); return text; } catch { return null; }
}

const nextUtcMidnight = now => { const date = new Date(now); return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1); };

export class CloudProvider {
  constructor({ store, fetchImpl = fetch, now = Date.now }) {
    this.store = store; this.fetch = fetchImpl; this.now = now;
    this.cache = new Map(); this.cooldown = new Map(); this.status = {};
  }

  key(providerId) { return this.store.read().cloud?.[providerId]?.apiKey || ''; }
  configured() { return Object.keys(CLOUD_PROVIDERS).filter(id => this.key(id) && this.store.read().cloud?.[id]?.consent === true); }

  async request(providerId, path, body, { signal, timeout = ATTEMPT_TIMEOUT_MS, apiKey = this.key(providerId) } = {}) {
    const provider = CLOUD_PROVIDERS[providerId];
    if (!provider) throw new AppError('CLOUD_PROVIDER', 'Unknown cloud provider.');
    if (!apiKey) throw new AppError('CLOUD_KEY', `Add a ${provider.label} API key in Model & setup first.`);
    const timer = AbortSignal.timeout(timeout), combined = signal ? AbortSignal.any([signal, timer]) : timer;
    const headers = { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' };
    if (providerId === 'openrouter') Object.assign(headers, { 'HTTP-Referer': 'http://127.0.0.1', 'X-Title': 'InboxPilot' });
    let response;
    try { response = await this.fetch(provider.baseUrl + path, { method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined, signal: combined }); }
    catch (error) {
      if (signal?.aborted) throw error;
      throw Object.assign(unreachable('CLOUD_NETWORK', `${provider.label} did not respond. Check your internet connection.`, error), { retryable: true });
    }
    const value = await response.json().catch(() => ({}));
    if (!response.ok) {
      const raw = Array.isArray(value) ? value[0] : value;
      const message = String(raw?.error?.message || raw?.message || '').replace(/\s+/g, ' ').slice(0, 240);
      throw Object.assign(new AppError('CLOUD_HTTP', providerProblem(provider.label, response.status), response.status === 401 || response.status === 403 ? 400 : 502),
        { status: response.status, retryAfter: Number(response.headers.get('retry-after')) || 0, detail: message });
    }
    return value;
  }

  // Speech to text with Groq's hosted Whisper, for a recording you chose to send there. Its strongest model is used.
  async transcribe(wav, { hints = '', signal } = {}) {
    const apiKey = this.key('groq');
    if (!apiKey) throw new AppError('CLOUD_KEY', 'Add your free Groq key in Model & setup first.');
    const form = new FormData();
    form.set('file', new Blob([wav], { type: 'audio/wav' }), 'speech.wav');
    for (const [key, value] of [['model', 'whisper-large-v3'], ['language', 'en'], ['response_format', 'json'], ['temperature', '0'], ['prompt', hints]]) form.set(key, value);
    let response;
    try { response = await this.fetch(CLOUD_PROVIDERS.groq.baseUrl + '/audio/transcriptions', { method: 'POST', headers: { Authorization: `Bearer ${apiKey}` }, body: form, signal: AbortSignal.any([AbortSignal.timeout(30_000), ...(signal ? [signal] : [])]) }); }
    catch (error) { if (signal?.aborted) throw error; throw unreachable('CLOUD_NETWORK', 'Groq did not respond. Check your internet connection, or choose This PC under Voice.', error); }
    if (!response.ok) throw new AppError('CLOUD_HTTP', response.status === 401 || response.status === 403 ? 'Groq did not accept your key. Check it in Model & setup.' : response.status === 429 ? 'Your free Groq limit is used up for now. Try again later, or choose This PC under Voice.' : 'Groq could not read your recording just now. Try again, or type your question.', 502);
    const value = await response.json().catch(() => null);
    if (typeof value?.text !== 'string') throw new AppError('CLOUD_HTTP', 'Groq could not read your recording just now. Try again, or type your question.', 502);
    return value.text;
  }

  async models(providerId, { refresh = false, apiKey, timeout = 30_000 } = {}) {
    const cached = this.cache.get(providerId);
    if (!refresh && !apiKey && cached && this.now() - cached.at < MODEL_CACHE_MS) return cached.models;
    const models = freeModels(providerId, await this.request(providerId, '/models', null, { apiKey, timeout }), this.now());
    if (!apiKey) this.cache.set(providerId, { at: this.now(), models });
    return models;
  }

  // The strongest free models of every connected provider, for the model pickers. An unreachable
  // provider still offers automatic choice and is not asked again for two minutes.
  async catalog() {
    return Promise.all(this.configured().map(async id => {
      const provider = CLOUD_PROVIDERS[id], listing = `list:${id}`;
      let models = this.cache.get(id)?.models || [], error = '';
      if (!this.cooling(listing)) {
        try { models = await this.models(id, { timeout: LIST_TIMEOUT_MS }); }
        catch (failure) { error = failure.message; this.cool(listing, 2 * 60_000); }
      }
      return {
        provider: id, label: provider.label, error,
        models: [{ name: cloudModelName(id), label: 'Automatic · strongest free model available' },
          ...models.slice(0, TOP_MODELS).map(model => ({ name: cloudModelName(id, model.id), id: model.id, label: modelLabel(model) }))],
      };
    }));
  }

  cool(key, ms) { this.cooldown.set(key, this.now() + ms); }
  cooling(key) { return (this.cooldown.get(key) || 0) > this.now(); }

  // Decide what a failure means: this model is busy, this provider is out of quota, or the key is wrong.
  penalize(providerId, model, error) {
    const status = error.status || 0, detail = error.detail || '';
    if (status === 401 || status === 403 && /key|auth|permission/i.test(detail)) { this.cool(providerId, 10 * 60_000); return 'key'; }
    if (status === 402 || status === 429 && /per[- ]?day|daily|quota|credits/i.test(detail) && providerId === 'openrouter') { this.cool(providerId, Math.max(nextUtcMidnight(this.now()) - this.now(), 60_000)); return 'provider'; }
    // OpenRouter's per-minute cap is shared by all free models; an upstream limit affects only that model.
    if (status === 429 && providerId === 'openrouter' && /per[- ]?min/i.test(detail)) { this.cool(providerId, Math.max(error.retryAfter * 1000, 60_000)); return 'provider'; }
    if (status === 429) { this.cool(`${providerId}/${model}`, Math.max(error.retryAfter * 1000, /day|quota/i.test(detail) ? 60 * 60_000 : 60_000)); return 'model'; }
    if (status === 400 || status === 404 || status === 422) { this.cool(`${providerId}/${model}`, 60 * 60_000); return 'model'; }
    this.cool(`${providerId}/${model}`, 2 * 60_000); return 'model';
  }

  async complete(providerId, model, { messages, schema, signal, numPredict }) {
    const instruction = schema ? `\nReturn only one JSON object (no markdown) matching this JSON schema:\n${JSON.stringify(schema)}` : '';
    const prompt = messages.map((message, index) => index === 0 && message.role === 'system' ? { ...message, content: message.content + instruction } : message);
    if (prompt[0]?.role !== 'system' && instruction) prompt.unshift({ role: 'system', content: instruction.trim() });
    const body = { model: model.id, messages: prompt, temperature: 0, max_tokens: numPredict + 1024 };
    if (schema && model.structured) body.response_format = { type: 'json_schema', json_schema: { name: 'result', strict: providerId !== 'gemini', schema } };
    else if (schema && model.jsonMode) body.response_format = { type: 'json_object' };
    let result;
    try { result = await this.request(providerId, '/chat/completions', body, { signal }); }
    catch (error) {
      // Some endpoints reject a schema they cannot enforce; the prompt still asks for JSON, so retry once without it.
      if (error.status !== 400 || !body.response_format || !/response_format|json_schema|schema|json mode/i.test(error.detail)) throw error;
      delete body.response_format; result = await this.request(providerId, '/chat/completions', body, { signal });
    }
    const choice = result.choices?.[0];
    if (choice?.finish_reason === 'length') throw Object.assign(new AppError('INCOMPLETE_RESPONSE', 'The model stopped before it finished its answer.', 502), { status: 0 });
    const content = choice?.message?.content;
    const text = schema ? jsonText(content || '') : typeof content === 'string' && content.trim() ? content : null;
    if (!text) throw Object.assign(new AppError('INVALID_RESPONSE', 'The model gave an answer InboxPilot could not use.', 502), { status: 0 });
    return { text, model: `${CLOUD_PROVIDERS[providerId].label} · ${result.model || model.id}` };
  }

  // The chosen model (or the strongest one) first, then the provider's next strongest free models,
  // then the free models of the person's other connected providers.
  async generate({ model, messages, schema, signal, numPredict = 700 }) {
    const chosen = parseCloudModel(model);
    if (!chosen) throw new AppError('CLOUD_PROVIDER', 'Unknown cloud model. Choose one from the model list.');
    const primary = chosen.provider;
    if (!this.configured().includes(primary)) throw new AppError('CLOUD_KEY', `Add a ${CLOUD_PROVIDERS[primary].label} API key and allow its use in Model & setup.`);
    const started = this.now(), failures = [];
    const order = [primary, ...this.configured().filter(id => id !== primary)];
    for (const providerId of order) {
      if (this.cooling(providerId)) { failures.push(`${CLOUD_PROVIDERS[providerId].label}: out of free quota for now`); continue; }
      let candidates;
      try { candidates = await this.models(providerId); }
      catch (error) { if (signal?.aborted) throw error; this.penalize(providerId, '', error); failures.push(error.message); continue; }
      if (providerId === primary && chosen.model) {
        // Only models still listed as free are tried, so a choice never turns into a paid request.
        const pick = candidates.find(candidate => candidate.id === chosen.model);
        if (pick) candidates = [pick, ...candidates.filter(candidate => candidate !== pick)];
        else failures.push(`${chosen.model}: no longer offered free by ${CLOUD_PROVIDERS[primary].label}`);
      }
      for (const candidate of candidates) {
        if (failures.length >= MAX_ATTEMPTS || this.cooling(providerId)) break;
        if (this.cooling(`${providerId}/${candidate.id}`)) continue;
        try {
          const result = await this.complete(providerId, candidate, { messages, schema, signal, numPredict });
          // Say why another model answered, including when the chosen one is resting after a recent failure.
          const switched = failures.at(-1) || (chosen.model && candidate.id !== chosen.model ? `${chosen.model} is paused for a while after a recent failure` : '');
          this.status[providerId] = { lastModel: candidate.id, lastError: '', switched, at: new Date(this.now()).toISOString() };
          return { ...result, durationMs: this.now() - started, fallbacks: failures.length };
        } catch (error) {
          if (signal?.aborted) throw error;
          const scope = this.penalize(providerId, candidate.id, error);
          failures.push(`${candidate.id}: ${error.message}`);
          this.status[providerId] = { lastModel: '', lastError: error.message, at: new Date(this.now()).toISOString() };
          if (scope !== 'model') break;
        }
      }
    }
    // When every connected provider is out of free quota, say so plainly and when it comes back.
    const resting = order.filter(id => this.cooling(id));
    if (resting.length === order.length) {
      const until = new Date(Math.min(...resting.map(id => this.cooldown.get(id))));
      throw new AppError('CLOUD_EXHAUSTED', `The free daily limit of ${resting.map(id => CLOUD_PROVIDERS[id].label).join(' and ')} is used up until ${until.toLocaleString()}. Choose a local model to keep working, add another provider's key, or try again then.`, 503);
    }
    throw new AppError('CLOUD_EXHAUSTED', `No free cloud model could answer right now (${failures.length} tried). Last error: ${failures.at(-1) || 'no free models available'}. Try again later, add another provider, or choose a local model.`, 503);
  }

  publicState() {
    const saved = this.store.read().cloud || {};
    return Object.entries(CLOUD_PROVIDERS).map(([id, provider]) => {
      const entry = saved[id] || {}, cached = this.cache.get(id)?.models || [];
      return {
        id, label: provider.label, keyUrl: provider.keyUrl, note: provider.note, model: cloudModelName(id),
        configured: !!entry.apiKey && entry.consent === true, keyHint: entry.apiKey ? `…${entry.apiKey.slice(-4)}` : '',
        freeModels: cached.length, best: cached.slice(0, TOP_MODELS).map(model => model.id),
        coolingUntil: this.cooling(id) ? new Date(this.cooldown.get(id)).toISOString() : '', ...this.status[id],
      };
    });
  }
}

// Routes "cloud:*" models to hosted providers and everything else to local Ollama.
export class ModelRouter {
  constructor({ local, cloud, timed = () => {} }) { this.local = local; this.cloud = cloud; this.timed = timed; }
  async inspect(preferred) {
    const [status, cloud] = await Promise.all([this.local.inspect(isCloudModel(preferred) ? undefined : preferred), this.cloud.catalog()]);
    return { ...status, cloud };
  }
  start() { return this.local.start(); }
  download(...args) { return this.local.download(...args); }
  stopOwnedRuntime() { return this.local.stopOwnedRuntime?.(); }
  async generate(options) {
    const from = Date.now(), result = await (isCloudModel(options.model) ? this.cloud.generate(options) : this.local.generate(options));
    this.timed(Date.now() - from); return result;
  }
  // The knowledge base always embeds on this computer, whichever model writes.
  embeddingModel() { return this.local.embeddingModel ? this.local.embeddingModel() : Promise.resolve(null); }
  embed(options) { return this.local.embed(options); }
}
