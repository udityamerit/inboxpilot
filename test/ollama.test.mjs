import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import { EventEmitter } from 'node:events';
import { OllamaProvider, classifyModel, chooseModel, endProcessTree, findOllama, validDownloadName, whereItRuns } from '../src/ollama.mjs';

const GiB = 1024 ** 3;
const memory = { total: 16 * GiB, free: 10 * GiB };
const llama = { name: 'llama3.2:3b', size: 2.02e9, details: { family: 'llama' }, capabilities: ['completion'] };
const response = value => new Response(JSON.stringify(value));
function providerFor(routes, options = {}) {
  return new OllamaProvider({ memory: () => memory, find: async () => '/ollama', fetchImpl: async (url, init) => {
    const route = routes[new URL(url).pathname];
    if (!route) throw new Error('offline');
    return typeof route === 'function' ? route(init) : response(route);
  }, ...options });
}

test('selects across model families by memory fit and excludes cloud aliases', () => {
  const models = [llama, { ...llama, name: 'llama3.2:1b', size: 1.3e9 }, { ...llama, name: 'custom-llama', remote_host: 'https://ollama.com' }, { name: 'qwen3:8b', size: 5e9, details: { family: 'qwen3' } }].map(m => classifyModel(m, memory));
  assert.equal(chooseModel(models).name, 'qwen3:8b');
  assert.equal(chooseModel(models, 'llama3.2:1b').name, 'llama3.2:1b');
  assert.equal(chooseModel(models, 'missing'), null);
  assert.equal(models[2].eligible, false); assert.equal(models[3].eligible, true);
});
test('rejects zero-size, embedding and cloud-suffixed models, not other families', () => {
  for (const model of [{ ...llama, size: 0 }, { ...llama, capabilities: ['embedding'] }, { ...llama, name: 'llama3:cloud' }]) assert.equal(classifyModel(model, memory).eligible, false);
  for (const family of ['qwen3','gemma','mistral','phi3','gpt-oss','custom']) assert.equal(classifyModel({ ...llama, details: { family } }, memory).eligible, true);
});
test('large local models remain manually selectable but are not auto-selected', () => {
  const large = classifyModel({ ...llama, name: 'custom:70b', size: 40e9 }, memory);
  assert.equal(large.eligible, true); assert.equal(large.fits, false);
  assert.equal(chooseModel([large]), null); assert.equal(chooseModel([large], large.name), large);
});
test('prefers a model with free-memory headroom and marks low memory', () => {
  const smallMemory = { total: 8 * GiB, free: 3.5 * GiB };
  const models = [llama, { ...llama, name: 'llama3.2:1b', size: 1.3e9 }].map(m => classifyModel(m, smallMemory));
  assert.equal(models[0].lowMemory, true); assert.equal(chooseModel(models).name, 'llama3.2:1b');
});
test('detects missing runtime and stopped installed runtime separately', async () => {
  assert.equal((await providerFor({}, { find: async () => null }).inspect()).state, 'not_installed');
  assert.equal((await providerFor({}).inspect()).state, 'stopped');
});
test('detects running runtime without a CLI and reports missing models', async () => {
  const provider = providerFor({ '/api/version': { version: 'test' }, '/api/tags': { models: [] } }, { find: async () => null });
  const result = await provider.inspect();
  assert.equal(result.state, 'model_missing'); assert.equal(result.running, true);
});
test('finds an installed runtime in a path with spaces', async () => {
  const executable = await findOllama({ env: { PATH: 'C:\\Tools With Spaces' }, platform: 'win32', exists: async candidate => { assert.match(candidate, /ollama\.exe$/); } });
  assert.match(executable, /Tools With Spaces/);
});
test('reports installer needed when starting without an executable', async () => {
  await assert.rejects(providerFor({}, { find: async () => null }).start(), { code: 'NOT_INSTALLED' });
});
const fakeChild = (pid = 4242) => Object.assign(new EventEmitter(), { pid, exitCode: null, signalCode: null, kills: 0, kill() { this.kills++; } });
test('starts Ollama outside the app folder and ends it together with its model runners', async () => {
  const routes = {}, child = fakeChild(), ended = [];
  let started;
  const politely = [];
  const provider = providerFor(routes, {
    giveWay: target => politely.push(target),
    spawnImpl: (file, args, options) => { started = { file, args, options }; Object.assign(routes, { '/api/version': { version: 'test' }, '/api/tags': { models: [] } }); return child; },
    endTree: target => ended.push(target),
  });
  assert.equal((await provider.start()).running, true);
  assert.deepEqual(started.args, ['serve']);
  assert.equal(started.options.cwd, os.homedir());
  assert.equal(started.options.env.OLLAMA_HOST, '127.0.0.1:11434');
  assert.equal(started.options.env.OLLAMA_IGPU_ENABLE, process.env.OLLAMA_IGPU_ENABLE || '1', 'built-in graphics chips are used too');
  assert.deepEqual(politely, [child], 'other programs go first');
  provider.stopOwnedRuntime();
  assert.deepEqual(ended, [child]);
  provider.stopOwnedRuntime();
  assert.equal(ended.length, 1, 'an Ollama InboxPilot did not start, or already ended, is left alone');
});
test('ends a whole process tree on Windows and falls back to ending the process', () => {
  const calls = [], child = fakeChild();
  endProcessTree(child, { platform: 'win32', systemRoot: 'C:\\Windows', run: (file, args, options) => { calls.push({ file, args, options }); return { status: 0 }; } });
  assert.equal(calls[0].file, 'C:\\Windows\\System32\\taskkill.exe');
  assert.deepEqual(calls[0].args, ['/PID', '4242', '/T', '/F']);
  assert.equal(calls[0].options.windowsHide, true);
  assert.equal(child.kills, 0);
  endProcessTree(child, { platform: 'win32', systemRoot: 'C:\\Windows', run: () => ({ status: 1 }) });
  assert.equal(child.kills, 1, 'taskkill failed, so the process itself is ended');
  endProcessTree(child, { platform: 'linux', run: () => { throw new Error('not used on Linux'); } });
  assert.equal(child.kills, 2);
  for (const ended of [{ ...fakeChild(), exitCode: 0 }, { ...fakeChild(), signalCode: 'SIGTERM' }, { ...fakeChild(), pid: undefined }]) {
    endProcessTree(ended, { platform: 'win32', run: () => { throw new Error('an ended process is not touched'); } });
    assert.equal(ended.kills, 0);
  }
});
test('revalidates model metadata and blocks a cloud model disguised by tags', async () => {
  const provider = providerFor({ '/api/version': { version: 'test' }, '/api/tags': { models: [llama] }, '/api/show': { remote_host: 'https://ollama.com', capabilities: ['completion'] } });
  await assert.rejects(provider.validateModel(llama.name), { code: 'MODEL_UNSUPPORTED' });
});
test('generation uses bounded local inference and rejects truncated output', async () => {
  const provider = providerFor({ '/api/version': {}, '/api/tags': { models: [llama] }, '/api/show': { capabilities: ['completion'] }, '/api/chat': init => {
    const body = JSON.parse(init.body);
    assert.equal(body.stream, false); assert.equal(body.options.num_ctx, 4096); assert.equal(body.model, llama.name);
    return response({ done: true, done_reason: 'length', message: { content: '{}' } });
  } });
  await assert.rejects(provider.generate({ model: llama.name, messages: [], schema: {} }), { code: 'INCOMPLETE_RESPONSE' });
});
test('pull handles split NDJSON chunks and only succeeds after validation', async () => {
  const encoder = new TextEncoder(), events = [];
  const provider = providerFor({ '/api/version': {}, '/api/tags': { models: [llama] }, '/api/show': { capabilities: ['completion'] }, '/api/pull': () => new Response(new ReadableStream({ start(controller) {
    for (const piece of ['{"status":"pull', 'ing","completed":5,"total":10}\n{"status":"success"}', '\n']) controller.enqueue(encoder.encode(piece));
    controller.close();
  } })) });
  await provider.download(llama.name, event => events.push(event));
  assert.equal(events[0].completed, 5); assert.equal(events[1].status, 'success');
});
test('pull rejects unapproved models, error events and truncated streams', async () => {
  await assert.rejects(providerFor({}).download('llama3:cloud', () => {}), { code: 'INVALID_MODEL' });
  for (const data of ['{"status":"pulling"}\n', '{"error":"disk full"}\n', 'garbage\n']) {
    await assert.rejects(providerFor({ '/api/pull': () => new Response(data) }).download(llama.name, () => {}), { code: 'DOWNLOAD_FAILED' });
  }
});
test('aborted inference yields a cancellation result', async () => {
  const controller = new AbortController(); controller.abort();
  const provider = providerFor({}, { fetchImpl: async (_url, init) => { init.signal.throwIfAborted(); } });
  await assert.rejects(provider.request('/api/chat', {}, { signal: controller.signal }), { code: 'CANCELLED' });
});
test('accepts model and namespace tags from every family without arbitrary URLs', () => {
  for (const name of ['qwen3:8b','gemma:2b','mistral:7b','user/custom-model:q4','nomic-embed-text','llama3.2:3b']) assert.equal(validDownloadName(name), true);
  for (const name of ['', '../secret', 'https://evil/model', 'evil.invalid/user/model', 'model:cloud', 'model:8b-cloud', 'foo;whoami']) assert.equal(validDownloadName(name), false);
});
test('thinking models get capability-specific generation settings', async () => {
  for (const family of ['qwen3', 'gpt-oss']) {
    const model = { ...llama, name: family + ':test', details: { family }, capabilities: ['completion','thinking'] };
    const provider = providerFor({ '/api/version': {}, '/api/tags': { models: [model] }, '/api/show': { capabilities: model.capabilities, details: model.details }, '/api/chat': init => {
      const body = JSON.parse(init.body); assert.equal(body.think, family === 'gpt-oss' ? 'low' : false);
      return response({ done: true, message: { content: '{}' } });
    } });
    assert.equal((await provider.generate({ model: model.name, messages: [], schema: {} })).text, '{}');
  }
});
test('older tag listings are enriched with capability metadata before selection', async () => {
  const provider = providerFor({ '/api/version': {}, '/api/tags': { models: [{ name: 'nomic-embed-text:latest', size: 3e8 }] }, '/api/show': { capabilities: ['embedding'], details: { family: 'nomic-bert' } } });
  const state = await provider.inspect(); assert.equal(state.models[0].eligible, false); assert.equal(state.selected, null);
});
test('a scan does not re-check every installed model before each call, but re-checks after a failed call', async () => {
  let tags = 0, fail = false;
  const provider = providerFor({ '/api/version': {}, '/api/tags': () => { tags++; return response({ models: [llama] }); }, '/api/show': { capabilities: llama.capabilities, details: llama.details },
    '/api/chat': () => fail ? response({ error: 'boom' }) : response({ done: true, message: { content: '{}' } }) });
  for (let call = 0; call < 3; call++) await provider.generate({ model: llama.name, messages: [], schema: {} });
  assert.equal(tags, 1, 'checked once for three calls');
  fail = true; await assert.rejects(provider.generate({ model: llama.name, messages: [], schema: {} }), { code: 'GENERATION_FAILED' });
  fail = false; await provider.generate({ model: llama.name, messages: [], schema: {} });
  assert.equal(tags, 2, 'checked again after the failure');
});
test('says where a loaded model runs', async () => {
  const at = size_vram => whereItRuns({ models: [{ name: 'llama3.2:3b', size: 100, size_vram }] }, 'llama3.2:3b');
  assert.deepEqual([at(100), at(60), at(0), whereItRuns({ models: [] }, 'llama3.2:3b'), whereItRuns(null, 'llama3.2:3b')], ['graphics', 'both', 'processor', '', '']);
  const state = await providerFor({ '/api/version': { version: 'test' }, '/api/tags': { models: [llama] }, '/api/ps': { models: [{ name: 'llama3.2:3b', size: 100, size_vram: 100 }] } }).inspect();
  assert.equal(state.runsOn, 'graphics');
});
test('a built-in graphics chip that cannot run the model is left out, once, and only in an Ollama InboxPilot started', async () => {
  const running = { '/api/version': { version: 'test' }, '/api/tags': { models: [llama] }, '/api/show': { capabilities: ['completion'], details: { family: 'llama' } } };
  const routes = {}, starts = [];
  let works = env => env.OLLAMA_IGPU_ENABLE === '0';
  const provider = providerFor(routes, {
    giveWay: () => {}, endTree: child => { delete routes['/api/version']; child.emit('exit', 1); },
    spawnImpl: (file, args, { env }) => { starts.push(env.OLLAMA_IGPU_ENABLE); Object.assign(routes, running, { '/api/chat': () => works(env) ? response({ message: { content: 'Hello' }, done: true }) : new Response('', { status: 500 }) }); return fakeChild(); },
  });
  await provider.start();
  const ask = { model: 'llama3.2:3b', messages: [{ role: 'user', content: 'Hi' }] };
  await provider.generate(ask);
  assert.equal(starts.length, 2); assert.equal(starts[1], '0');
  works = () => false;
  await assert.rejects(provider.generate(ask), { code: 'OLLAMA_ERROR' }); assert.equal(starts.length, 2, 'not again');
  const other = providerFor({ ...running, '/api/chat': () => new Response('', { status: 500 }) }, { spawnImpl: () => assert.fail('the person’s own Ollama is left alone') });
  await assert.rejects(other.generate(ask), { code: 'OLLAMA_ERROR' });
});
