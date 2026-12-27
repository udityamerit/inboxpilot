import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MemoryStore, initialState } from '../src/store.mjs';
import { VoiceService, hintsFor, threadsFor, tidyTranscript, toWav, windowFor, onlyOneWord, withoutRepeats } from '../src/voice.mjs';
import { CloudProvider } from '../src/cloud.mjs';
import { allowVoiceEngine, destinationFor } from '../src/security/egress.mjs';

const MODEL = Buffer.from('synthetic voice model '.repeat(64));
const model = { file: 'model.bin', bytes: MODEL.length, sha256: createHash('sha256').update(MODEL).digest('hex'), url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/abc/model.bin' };
const second = Buffer.alloc(32_000);

// A stand-in engine: it answers after a moment, with the texts given.
async function voiceWith(t, { texts = ['Which jobs suit me?'], installed = true, engine = true, cloud = null, state = initialState(), fetchImpl, idleMs = 60_000, dies = false, graphics = '' } = {}) {
  const home = await mkdtemp(join(tmpdir(), 'voice-')), engineFolder = join(home, 'engine'), modelFolder = join(home, 'model');
  await mkdir(engineFolder); await mkdir(modelFolder);
  if (engine) for (const file of ['whisper-server.exe', 'ggml-silero-v6.2.0.bin']) await writeFile(join(engineFolder, file), 'x');
  if (graphics) await writeFile(join(engineFolder, 'ggml-vulkan.dll'), 'x');
  if (installed) await writeFile(join(modelFolder, model.file), MODEL);
  const started = [], asked = [], politely = [], answers = [...texts];
  const spawnImpl = (file, args) => { const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough(), pid: 1 }); started.push({ file, args, child }); if (dies) setImmediate(() => child.emit('exit', 1)); if (graphics === 'found' && !args.includes('-ng')) setImmediate(() => child.stderr.write('whisper_backend_init_gpu: found GPU device 0: Vulkan0\n')); return child; };
  let checks = 0;
  const voice = new VoiceService({ store: new MemoryStore(state), cloud, engineFolder, modelFolder, model, idleMs, spawnImpl, endTree: child => child.emit('exit', 0), giveWay: child => politely.push(child), answersAt: async () => !dies && ++checks > 1,
    fetchImpl: fetchImpl || (async (url, options) => { asked.push({ url: String(url), form: options.body }); return Response.json({ text: answers.length > 1 ? answers.shift() : answers[0] }); }) });
  t.after(async () => { await voice.stop(); await rm(home, { recursive: true, force: true }); });
  return { voice, started, asked, politely, modelFolder };
}

test('the text is cleaned of sound labels and of words Whisper repeats', () => {
  assert.equal(tidyTranscript(' [BLANK_AUDIO] Which jobs (music) suit me ? '), 'Which jobs suit me?');
  assert.deepEqual(withoutRepeats('Which lists name me? Which lists name me?'), { text: 'Which lists name me?', repeated: true });
  assert.deepEqual(withoutRepeats('which lists name me which lists name me'), { text: 'which lists name me', repeated: true });
  assert.deepEqual(withoutRepeats('Yes. Yes. Show the Contoso job.'), { text: 'Yes. Yes. Show the Contoso job.', repeated: false });
  assert.ok(onlyOneWord('CD CD CD CD')); assert.ok(!onlyOneWord('no, no, no')); assert.ok(!onlyOneWord('')); assert.ok(!onlyOneWord('Show the Contoso job'));
});

test('short speech gets a short window, never below the size that starts repeating', () => {
  assert.equal(windowFor(1), 448); assert.equal(windowFor(60), 1500); assert.ok(windowFor(12) > 448 && windowFor(12) < 1500); assert.equal(windowFor(12) % 64, 0);
  const wav = toWav(second); assert.equal(wav.length, 32_044); assert.equal(wav.toString('latin1', 0, 4), 'RIFF'); assert.equal(wav.readUInt32LE(24), 16_000);
});

test('names in your mail help the engine spell them, and nothing else from the mail is given to it', () => {
  const hints = hintsFor({ alerts: [{ company: 'Contoso', summary: 'private words' }, { openings: [{ company: 'Fabrikam' }] }] });
  assert.match(hints, /Contoso/); assert.match(hints, /Fabrikam/); assert.doesNotMatch(hints, /private words/);
});

test('speech is read on this PC, at an address only InboxPilot knows', async t => {
  const { voice, started, asked } = await voiceWith(t);
  assert.deepEqual(await voice.transcribe(second), { text: 'Which jobs suit me?', engine: 'local' });
  await voice.transcribe(second, { final: false });
  assert.equal(started.length, 1, 'the engine starts once');
  const secret = started[0].args[started[0].args.indexOf('--request-path') + 1];
  assert.match(secret, /^\/[0-9a-f]{48}$/); assert.equal(started[0].args[started[0].args.indexOf('--host') + 1], '127.0.0.1');
  assert.match(asked[0].url, new RegExp(`^http://127\\.0\\.0\\.1:\\d+${secret}/inference$`));
  assert.equal(destinationFor(new URL(asked[0].url))?.service, 'Voice');
  await voice.stopEngine();
  assert.notEqual(destinationFor(new URL(asked[0].url))?.service, 'Voice', 'the address closes with the engine');
  allowVoiceEngine(null);
});

test('a repeated sentence is read again with the full window; too little or too much sound is refused politely', async t => {
  const { voice, asked, started } = await voiceWith(t, { texts: ['Show my jobs today. Show my jobs today.', 'Show my jobs today.'] });
  assert.equal((await voice.transcribe(second)).text, 'Show my jobs today.');
  assert.deepEqual(asked.map(item => item.form.get('audio_ctx')), ['448', '0']);
  assert.equal((await voice.transcribe(Buffer.alloc(2000))).text, '', 'a tap on the button is not a question');
  await assert.rejects(voice.transcribe(Buffer.alloc(70 * 32_000)), /up to 60 seconds/);
  assert.equal(started.length, 1);
});

test('speech uses the graphics chip, which is made ready before the first words', async t => {
  const { voice, started, asked, politely } = await voiceWith(t, { graphics: 'found' });
  assert.deepEqual(await voice.prepare(), { ready: true, live: true });
  assert.equal(started[0].args.includes('-ng'), false); assert.equal(politely.length, 0);
  assert.equal(asked[0].form.get('vad'), 'false', 'a second of silence gets the chip ready');
  assert.equal((await voice.transcribe(second, { final: false })).text, 'Which jobs suit me?', 'the words appear while you speak');
  assert.equal(asked[1].form.get('vad'), null); assert.equal((await voice.publicState()).runsOn, 'graphics');
});

test('without a graphics chip, speech leaves the processor to your other programs', async t => {
  assert.deepEqual([2, 4, 8, 12, 32].map(threadsFor), [2, 2, 6, 6, 6]);
  for (const graphics of ['', 'none']) {
    const { voice, asked, politely } = await voiceWith(t, { graphics });
    assert.deepEqual(await voice.prepare(), { ready: true, live: false });
    assert.equal(politely.length, 1, 'other programs go first');
    assert.equal((await voice.transcribe(second, { final: false })).text, ''); assert.equal(asked.length, 0, 'nothing is read while you speak');
    assert.equal((await voice.transcribe(second)).text, 'Which jobs suit me?'); assert.equal((await voice.publicState()).runsOn, 'processor');
  }
});

test('a graphics chip that fails, at the start or later, is replaced by the processor', async t => {
  for (const good of [0, 1]) {
    let calls = 0;
    const { voice, started } = await voiceWith(t, { graphics: 'found', fetchImpl: async () => { if (calls++ === good) throw new TypeError('gone'); return Response.json({ text: 'Show my jobs.' }); } });
    assert.equal((await voice.transcribe(second)).text, 'Show my jobs.');
    assert.deepEqual(started.map(item => item.args.includes('-ng')), [false, true]);
    await voice.stopEngine(); await voice.transcribe(second);
    assert.equal(started.at(-1).args.includes('-ng'), true, 'it is not tried again and again');
  }
});

test('the graphics chip can be turned off, and on again', async t => {
  const { voice, started } = await voiceWith(t, { graphics: 'found' });
  assert.equal((await voice.publicState()).canUseGraphics, true);
  await voice.saveSettings({ graphics: false }); await voice.transcribe(second);
  await voice.saveSettings({ graphics: true }); await voice.transcribe(second);
  assert.deepEqual(started.map(item => item.args.includes('-ng')), [true, false]);
  await assert.rejects(voice.saveSettings({ graphics: 'yes' }), { code: 'VOICE_SETTINGS' });
});

test('the engine stops by itself when voice is not used, and starts again when it is', async t => {
  const { voice, started } = await voiceWith(t, { idleMs: 30 });
  await voice.transcribe(second); await new Promise(resolve => setTimeout(resolve, 90));
  assert.equal(voice.engine, null);
  await voice.transcribe(second); assert.equal(started.length, 2);
});

test('without the model or the engine, or when the engine stops at once, voice says what to do', async t => {
  await assert.rejects((await voiceWith(t, { dies: true })).voice.transcribe(second), { code: 'VOICE_START', message: /type your question/ });
  await assert.rejects((await voiceWith(t, { installed: false })).voice.transcribe(second), { code: 'VOICE_SETUP' });
  const { voice } = await voiceWith(t, { engine: false });
  assert.equal((await voice.publicState()).supported, false);
  await assert.rejects(voice.startDownload(), { code: 'VOICE_UNSUPPORTED' });
});

test('the voice model download continues where it stopped and is used only when it is the tested file', async t => {
  const ranges = [];
  const fetchImpl = async (url, { headers }) => { ranges.push(headers.Range || ''); const from = Number(headers.Range?.match(/\d+/)?.[0] || 0); return new Response(MODEL.subarray(from), { status: from ? 206 : 200 }); };
  const { voice, modelFolder } = await voiceWith(t, { installed: false, fetchImpl });
  await writeFile(join(modelFolder, 'model.bin.part'), MODEL.subarray(0, 500));
  await voice.startDownload(); await voice.download.done;
  assert.deepEqual(ranges, ['bytes=500-']); assert.equal((await voice.publicState()).installed, true);
  assert.deepEqual(await readFile(join(modelFolder, 'model.bin')), MODEL);
  await voice.removeModel(); assert.equal((await voice.publicState()).installed, false);
  const wrong = await voiceWith(t, { installed: false, fetchImpl: async () => new Response(Buffer.alloc(MODEL.length)) });
  await wrong.voice.startDownload(); await wrong.voice.download.done;
  const state = await wrong.voice.publicState();
  assert.equal(state.installed, false); assert.match(state.download.error, /did not arrive complete/);
  await assert.rejects(stat(join(wrong.modelFolder, 'model.bin.part')), { code: 'ENOENT' });
  assert.equal(destinationFor(new URL('https://huggingface.co/ggerganov/whisper.cpp/resolve/abc/model.bin'))?.service, 'Voice model');
  assert.equal(destinationFor(new URL('https://huggingface.co/someone/else')), null);
});

test('Groq hears a recording only after you add a key and agree, and going back to this PC takes the permission back', async t => {
  const state = initialState(), sent = []; state.cloud = { groq: { apiKey: 'gsk_0123456789abcdef0123456789', consent: true } };
  const store = new MemoryStore(state);
  const cloud = new CloudProvider({ store, fetchImpl: async (url, options) => { sent.push({ url: String(url), form: options.body }); return Response.json({ text: 'From Groq.' }); } });
  const { voice, started } = await voiceWith(t, { state, cloud }); voice.store = store;
  assert.equal((await voice.transcribe(second)).engine, 'local'); assert.equal(sent.length, 0);
  await assert.rejects(voice.saveSettings({ provider: 'groq' }), /Tick the box/);
  const chosen = await voice.saveSettings({ provider: 'groq', groqConsent: true }); assert.equal(chosen.engine, 'groq'); assert.equal(chosen.live, false);
  assert.deepEqual(await voice.transcribe(second, { final: false }), { text: '', engine: 'groq' }); assert.equal(sent.length, 0, 'unfinished speech is not sent');
  assert.deepEqual(await voice.transcribe(second), { text: 'From Groq.', engine: 'groq' });
  assert.match(sent[0].url, /^https:\/\/api\.groq\.com\/.*audio\/transcriptions$/);
  const back = await voice.saveSettings({ provider: 'local' }); assert.equal(back.groqConsent, false); assert.equal(back.engine, 'local');
  const none = await voiceWith(t); await assert.rejects(none.voice.saveSettings({ provider: 'groq', groqConsent: true }), /free Groq key/);
  assert.ok(started.length >= 1);
});

test('when Groq fails, your PC reads the recording instead', async t => {
  const state = initialState(); state.voice = { provider: 'groq', groqConsent: true, runSpoken: true };
  const { voice } = await voiceWith(t, { state, cloud: { key: () => 'x', transcribe: async () => { throw new Error('down'); } } });
  const result = await voice.transcribe(second);
  assert.equal(result.engine, 'local'); assert.equal(result.text, 'Which jobs suit me?'); assert.match(result.note, /done on your PC/);
});
