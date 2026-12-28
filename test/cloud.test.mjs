import test from 'node:test';
import assert from 'node:assert/strict';
import { CloudProvider, ModelRouter, freeModels, jsonText, parseCloudModel } from '../src/cloud.mjs';
import { MemoryStore, initialState } from '../src/store.mjs';
import { Automation } from '../src/automation.mjs';
import { automationApi } from '../src/automation-api.mjs';

const KEY = 'sk-or-v1-0123456789abcdef0123456789';
const openrouterModels = { data: [
  { id: 'meta-llama/llama-3.2-3b-instruct:free', pricing: { prompt: '0', completion: '0' }, context_length: 131072, supported_parameters: ['response_format'] },
  { id: 'deepseek/deepseek-chat-v3-0324:free', pricing: { prompt: '0', completion: '0' }, context_length: 163840, supported_parameters: ['structured_outputs', 'response_format'] },
  { id: 'meta-llama/llama-3.3-70b-instruct:free', pricing: { prompt: '0', completion: '0' }, context_length: 131072, supported_parameters: ['structured_outputs'] },
  { id: 'openai/gpt-5', pricing: { prompt: '0.00000125', completion: '0.00001' }, context_length: 400000 },
  { id: 'openrouter/auto', pricing: { prompt: '-1', completion: '-1' } },
  { id: 'black-forest-labs/flux:free', pricing: { prompt: '0', completion: '0' }, architecture: { output_modalities: ['image'] } },
] };
const groqModels = { data: [{ id: 'llama-3.3-70b-versatile', context_window: 131072 }, { id: 'whisper-large-v3', context_window: 448 }, { id: 'openai/gpt-oss-120b', context_window: 131072 }] };

function fakeFetch(plan) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    const body = options.body ? JSON.parse(options.body) : null; calls.push({ url, body, auth: options.headers.Authorization });
    const reply = plan(url, body);
    return { ok: reply.status === 200, status: reply.status, headers: new Headers(reply.headers || {}), json: async () => reply.json };
  };
  return { fetchImpl, calls };
}
const answer = content => ({ status: 200, json: { model: 'served', choices: [{ finish_reason: 'stop', message: { content } }] } });
const storeWith = cloud => new MemoryStore({ ...initialState(), cloud });

test('only free text models are kept, strongest first', () => {
  const ids = freeModels('openrouter', openrouterModels).map(model => model.id);
  assert.deepEqual(ids, ['deepseek/deepseek-chat-v3-0324:free', 'meta-llama/llama-3.3-70b-instruct:free', 'meta-llama/llama-3.2-3b-instruct:free']);
  assert.deepEqual(freeModels('groq', groqModels).map(model => model.id), ['openai/gpt-oss-120b', 'llama-3.3-70b-versatile']);
  assert.equal(jsonText('<think>x</think>```json\n{"a":1}\n```'), '{"a":1}');
  assert.equal(jsonText('no json here'), null);
});

test('a failing or rate-limited model hands over to the next free model', async () => {
  const { fetchImpl, calls } = fakeFetch((url, body) => {
    if (url.endsWith('/models')) return { status: 200, json: openrouterModels };
    if (body.model.startsWith('deepseek')) return { status: 429, json: { error: { message: 'deepseek is temporarily rate-limited upstream' } } };
    if (body.model.includes('70b')) return answer('Sure! ```json\n{"summary":"ok"}\n```');
    throw new Error('should not reach the weakest model');
  });
  const cloud = new CloudProvider({ store: storeWith({ openrouter: { apiKey: KEY, consent: true } }), fetchImpl });
  const result = await cloud.generate({ model: 'cloud:openrouter', messages: [{ role: 'system', content: 'Summarize.' }, { role: 'user', content: 'Mail' }], schema: { type: 'object', properties: { summary: { type: 'string' } }, required: ['summary'] } });
  assert.equal(result.text, '{"summary":"ok"}'); assert.equal(result.fallbacks, 1);
  const chat = calls.filter(call => call.url.endsWith('/chat/completions'));
  assert.equal(chat[0].auth, `Bearer ${KEY}`);
  assert.equal(chat[0].body.response_format.type, 'json_schema');
  assert.match(chat[0].body.messages[0].content, /JSON schema/);
  // The busy model is skipped on the next request instead of being retried at once.
  await cloud.generate({ model: 'cloud:openrouter', messages: [{ role: 'user', content: 'Mail' }], schema: { type: 'object' } });
  assert.equal(calls.filter(call => call.body?.model?.startsWith('deepseek')).length, 1);
});

test('a used-up daily quota switches to another connected provider', async () => {
  const { fetchImpl, calls } = fakeFetch((url, body) => {
    if (url.endsWith('/models')) return { status: 200, json: url.includes('groq') ? groqModels : openrouterModels };
    if (url.includes('openrouter')) return { status: 429, json: { error: { message: 'Rate limit exceeded: free-models-per-day' } } };
    return answer('{"summary":"from groq"}');
  });
  const cloud = new CloudProvider({ store: storeWith({ openrouter: { apiKey: KEY, consent: true }, groq: { apiKey: 'gsk_0123456789abcdef0123456789', consent: true } }), fetchImpl });
  const result = await cloud.generate({ model: 'cloud:openrouter', messages: [{ role: 'user', content: 'x' }], schema: { type: 'object' } });
  assert.match(result.model, /^Groq · /); assert.equal(JSON.parse(result.text).summary, 'from groq');
  assert.equal(calls.filter(call => call.url.includes('openrouter') && call.body).length, 1, 'no more attempts burn the exhausted daily quota');
  assert.ok(cloud.publicState().find(item => item.id === 'openrouter').coolingUntil);
});

test('when the only provider is out of daily quota the error says when it returns', async () => {
  const { fetchImpl } = fakeFetch(url => url.endsWith('/models') ? { status: 200, json: openrouterModels } : { status: 429, json: { error: { message: 'Rate limit exceeded: free-models-per-day' } } });
  const cloud = new CloudProvider({ store: storeWith({ openrouter: { apiKey: KEY, consent: true } }), fetchImpl });
  await assert.rejects(cloud.generate({ model: 'cloud:openrouter', messages: [{ role: 'user', content: 'x' }], schema: { type: 'object' } }), { code: 'CLOUD_EXHAUSTED', message: /free daily limit of OpenRouter is used up until .+Choose a local model/ });
});

test('when every free model fails the error says so', async () => {
  const { fetchImpl } = fakeFetch(url => url.endsWith('/models') ? { status: 200, json: openrouterModels } : answer('not json at all'));
  const cloud = new CloudProvider({ store: storeWith({ openrouter: { apiKey: KEY, consent: true } }), fetchImpl });
  await assert.rejects(cloud.generate({ model: 'cloud:openrouter', messages: [{ role: 'user', content: 'x' }], schema: { type: 'object' } }), { code: 'CLOUD_EXHAUSTED' });
  await assert.rejects(new CloudProvider({ store: storeWith({}), fetchImpl }).generate({ model: 'cloud:openrouter', messages: [] }), { code: 'CLOUD_KEY' });
});

test('router keeps local models local and cloud models in the cloud', async () => {
  const seen = [];
  const router = new ModelRouter({ local: { generate: async options => { seen.push('local:' + options.model); return { text: '{}' }; }, inspect: async () => ({ models: [] }) }, cloud: { generate: async options => { seen.push(options.model); return { text: '{}' }; }, catalog: async () => [{ provider: 'groq', models: [] }] } });
  await router.generate({ model: 'qwen3:8b' }); await router.generate({ model: 'cloud:groq' }); await router.generate({ model: 'cloud:groq/openai/gpt-oss-120b' });
  assert.deepEqual(seen, ['local:qwen3:8b', 'cloud:groq', 'cloud:groq/openai/gpt-oss-120b']);
  assert.deepEqual(await router.inspect(), { models: [], cloud: [{ provider: 'groq', models: [] }] });
});

test('keys need consent, are verified before saving and never leave the server', async () => {
  const { fetchImpl } = fakeFetch(url => url.endsWith('/models') ? (url.includes('groq') ? { status: 401, json: { error: { message: 'Invalid API Key' } } } : { status: 200, json: openrouterModels }) : answer('{}'));
  const store = storeWith({});
  const cloud = new CloudProvider({ store, fetchImpl });
  const engine = { __proto__: Automation.prototype, store, cloud };
  await assert.rejects(automationApi('/api/cloud/save', { provider: 'openrouter', apiKey: KEY, consent: false }, engine), { code: 'CLOUD_CONSENT' });
  await assert.rejects(automationApi('/api/cloud/save', { provider: 'groq', apiKey: 'gsk_0123456789abcdef0123456789', consent: true }, engine), /rejected this key/);
  const saved = await automationApi('/api/cloud/save', { provider: 'openrouter', apiKey: KEY, consent: true }, engine);
  assert.equal(saved.freeModels, 3); assert.equal(saved.best[0], 'deepseek/deepseek-chat-v3-0324:free');
  assert.equal(store.read().cloud.openrouter.apiKey, KEY);
  assert.doesNotMatch(JSON.stringify(cloud.publicState()), new RegExp(KEY.slice(0, 20)));
  await assert.rejects(automationApi('/api/settings', { model: 'cloud:groq' }, engine), { code: 'CLOUD_KEY' });
  await automationApi('/api/settings', { model: 'cloud:openrouter' }, engine);
  await assert.rejects(automationApi('/api/cloud/remove', { provider: 'openrouter' }, engine), { code: 'CLOUD_IN_USE' });
});

test('cloud model names name a provider and optionally one of its models', () => {
  assert.deepEqual(parseCloudModel('cloud:openrouter'), { provider: 'openrouter', model: '' });
  assert.deepEqual(parseCloudModel('cloud:openrouter/meta-llama/llama-3.3-70b-instruct:free'), { provider: 'openrouter', model: 'meta-llama/llama-3.3-70b-instruct:free' });
  assert.deepEqual(parseCloudModel('cloud:openrouter/~recursive/flint-latest:free'), { provider: 'openrouter', model: '~recursive/flint-latest:free' });
  for (const name of ['cloud:unknown', 'cloud:constructor', 'cloud:__proto__/x', 'cloud:groq/', 'cloud:groq/a b', 'qwen3:8b', 'cloud:groq/' + 'x'.repeat(190)]) assert.equal(parseCloudModel(name), null, name);
});

test('the pickers list automatic choice plus the ten strongest free models of each connected provider', async () => {
  const many = { data: Array.from({ length: 14 }, (_, index) => ({ id: `lab/model-${index}-${10 + index}b:free`, name: `Model ${index} (free)`, pricing: { prompt: '0', completion: '0' }, context_length: 131072 })) };
  let groqDown = true;
  const { fetchImpl, calls } = fakeFetch(url => url.includes('groq') ? (groqDown ? { status: 503, json: { error: { message: 'unavailable' } } } : { status: 200, json: groqModels }) : { status: 200, json: many });
  const cloud = new CloudProvider({ store: storeWith({ openrouter: { apiKey: KEY, consent: true }, groq: { apiKey: 'gsk_0123456789abcdef0123456789', consent: true }, gemini: { apiKey: 'AIza0123456789abcdef0123456789', consent: false } }), fetchImpl });
  const [openrouter, groq] = await cloud.catalog();
  assert.equal(openrouter.models.length, 11);
  assert.deepEqual(openrouter.models[0], { name: 'cloud:openrouter', label: 'Automatic · strongest free model available' });
  assert.deepEqual(openrouter.models[1], { name: 'cloud:openrouter/lab/model-13-23b:free', id: 'lab/model-13-23b:free', label: 'Model 13 · 128K context' });
  assert.equal(groq.error, 'Groq is having trouble right now.'); assert.deepEqual(groq.models.map(model => model.name), ['cloud:groq']);
  // A provider that just failed is not asked again on every page refresh, and only allowed providers are listed.
  groqDown = false; await cloud.catalog();
  assert.equal(calls.filter(call => call.url.includes('groq')).length, 1);
  assert.equal(calls.filter(call => call.url.includes('generativelanguage')).length, 0);
  assert.equal(cloud.publicState().find(item => item.id === 'openrouter').best.length, 10);
});

test('a chosen model is tried first and a failure moves on to the next strongest free model', async () => {
  const { fetchImpl, calls } = fakeFetch((url, body) => {
    if (url.endsWith('/models')) return { status: 200, json: openrouterModels };
    if (body.model.includes('3b')) return { status: 404, json: { error: { message: 'No endpoints found' } } };
    return answer(`{"summary":"${body.model}"}`);
  });
  const cloud = new CloudProvider({ store: storeWith({ openrouter: { apiKey: KEY, consent: true } }), fetchImpl });
  const request = model => cloud.generate({ model, messages: [{ role: 'user', content: 'x' }], schema: { type: 'object' } });
  const first = await request('cloud:openrouter/meta-llama/llama-3.3-70b-instruct:free');
  assert.equal(JSON.parse(first.text).summary, 'meta-llama/llama-3.3-70b-instruct:free'); assert.equal(first.fallbacks, 0);
  const second = await request('cloud:openrouter/meta-llama/llama-3.2-3b-instruct:free');
  assert.equal(JSON.parse(second.text).summary, 'deepseek/deepseek-chat-v3-0324:free'); assert.equal(second.fallbacks, 1);
  assert.match(cloud.publicState()[0].switched, /llama-3\.2-3b-instruct:free: OpenRouter no longer offers this model for free/);
  // The failed choice now rests, and the card still says why another model answered.
  await request('cloud:openrouter/meta-llama/llama-3.2-3b-instruct:free');
  assert.match(cloud.publicState()[0].switched, /paused for a while/);
  // A model that is no longer free is never requested, so a stale choice cannot cost money.
  const third = await request('cloud:openrouter/openai/gpt-5');
  assert.equal(JSON.parse(third.text).summary, 'deepseek/deepseek-chat-v3-0324:free');
  assert.equal(calls.filter(call => call.body?.model === 'openai/gpt-5').length, 0);
  await assert.rejects(request('cloud:nowhere/x'), { code: 'CLOUD_PROVIDER' });
});

test('a specific cloud model can be saved for scanning and keeps its provider key in use', async () => {
  const { fetchImpl } = fakeFetch(() => ({ status: 200, json: openrouterModels }));
  const store = storeWith({ openrouter: { apiKey: KEY, consent: true } });
  const engine = { __proto__: Automation.prototype, store, cloud: new CloudProvider({ store, fetchImpl }) };
  await automationApi('/api/settings', { model: 'cloud:openrouter/meta-llama/llama-3.3-70b-instruct:free' }, engine);
  assert.equal(store.read().settings.model, 'cloud:openrouter/meta-llama/llama-3.3-70b-instruct:free');
  await assert.rejects(automationApi('/api/settings', { model: 'cloud:openrouter/bad model' }, engine), { code: 'SETTINGS' });
  await assert.rejects(automationApi('/api/cloud/remove', { provider: 'openrouter' }, engine), { code: 'CLOUD_IN_USE' });
  await assert.rejects(automationApi('/api/cloud/remove', { provider: 'constructor' }, engine), { code: 'CLOUD_PROVIDER' });
  assert.equal((await automationApi('/api/cloud/refresh', { provider: 'openrouter' }, engine)).best.length, 3);
});
