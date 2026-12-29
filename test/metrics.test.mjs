// Live numbers for App health: what is measured, where the model runs, and that nothing runs while the page is closed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Metrics } from '../src/metrics.mjs';

const GB = 1024 ** 3;
function helper() { const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), pid: 0, killed: false, kill() { this.killed = true; this.emit('exit'); } }); return child; }
const provider = (vram, size = 6 * GB) => ({ request: async path => ({ json: async () => path === '/api/ps' ? { models: vram === null ? [] : [{ name: 'qwen3:8b', model: 'qwen3:8b', size, size_vram: vram }] } : path === '/api/version' ? { version: '0.9.0' } : { models: [{ name: 'qwen3:8b', details: { family: 'qwen3', parameter_size: '8.2B', quantization_level: 'Q4_K_M' } }] } }) });

test('only the programs of InboxPilot and its model are measured, in two parts', async () => {
  const child = helper(); let started = 0, script = ''; const metrics = new Metrics({ provider: provider(6 * GB), platform: 'win32', spawnImpl: (file, args) => { started++; script = args.at(-1); return child; } });
  const first = await metrics.read('qwen3:8b'); assert.equal(first.cpu, null, 'one reading has no share yet'); assert.equal(first.waiting, true); assert.equal(first.gpu, null); assert.ok(first.memory.app > 0);
  child.stdout.emit('data', `${JSON.stringify({ cpu: { app: 1.26, model: 40 }, memory: { app: 100 * 1024 ** 2, model: 5 * GB }, gpu: { name: 'Example Graphics', size: 8 * GB, used: { app: 1, model: 62, both: 63.2 }, memory: { app: 0.1 * GB, model: 5 * GB, chip: 0, pc: 5.1 * GB } } })}\n{"half`);
  const next = await metrics.read('qwen3:8b'); assert.deepEqual(next.cpu, { used: 41.3, app: 1.3, model: 40 }); assert.equal(next.memory.used, 100 * 1024 ** 2 + 5 * GB); assert.equal(next.waiting, false);
  assert.deepEqual([next.gpu.used, next.gpu.app, next.gpu.model, next.video.shared], [63.2, 1, 62, true]); assert.ok(next.video.used > 5 * GB);
  assert.equal(next.model.runsOn, 'graphics'); assert.equal(next.ollama, '0.9.0'); assert.equal(started, 1, 'one helper for all readings');
  assert.match(script, new RegExp(`^\\$me=${process.pid};`, 'm')); assert.ok(!('total' in next.memory), 'nothing about the whole PC');
  metrics.close(); assert.ok(child.killed, 'and none once nobody looks');
});
test('where the model runs is told from what Ollama loaded', async () => {
  for (const [vram, where] of [[6 * GB, 'graphics'], [0, 'processor'], [3 * GB, 'both']]) { const metrics = new Metrics({ provider: provider(vram), platform: 'test' }); assert.equal((await metrics.read('qwen3:8b')).model.runsOn, where); metrics.close(); }
  const none = new Metrics({ provider: provider(null), platform: 'test' }); assert.ok(!['graphics', 'processor', 'both'].includes((await none.read('qwen3:8b')).model.runsOn));
  assert.deepEqual((await none.read('cloud:auto')).model, { online: true }); assert.equal((await none.read('')).model, null); none.close();
  const silent = new Metrics({ provider: { request: async () => { throw new Error('off'); } }, platform: 'win32', spawnImpl: () => { throw new Error('no'); } }), reading = await silent.read('qwen3:8b'); assert.ok(reading.memory.used > 0, 'a failing helper leaves the rest'); silent.close();
});
