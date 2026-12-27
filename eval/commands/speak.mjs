// The command set, spoken: Windows voices read the commands aloud into files and InboxPilot's own voice engine writes down
// what it hears. The result, { command id: text }, goes into run.mjs --texts, which measures the spoken set. Everything
// stays on this PC. Usage (Windows only):
//   INBOXPILOT_VOICE_ENGINE=<folder> INBOXPILOT_VOICE_MODELS=<folder> node eval/commands/speak.mjs --out heard.json [--every 3] [--from 0] [--sound folder]
// With --from 1 or 2 the other commands are spoken, without the spoken-style ones.
import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs, promisify } from 'node:util';
import { MemoryStore } from '../../src/store.mjs';
import { VoiceService } from '../../src/voice.mjs';
import { commandSet } from './set.mjs';
import { world } from './world.mjs';

const { values } = parseArgs({ options: { out: { type: 'string', default: 'heard.json' }, every: { type: 'string', default: '3' }, from: { type: 'string', default: '0' }, sound: { type: 'string', default: join(tmpdir(), 'inboxpilot-spoken') } } });
// Every spoken-style command, and one in so many of the others. A name with a typing mistake cannot be spoken: the engine
// writes the name as it is, and then there is nothing to ask about.
const TYPED = /\b(?:fabricam|fabrikan|contosa|norwind)\b/i;
const every = Number(values.every), from = Number(values.from), chosen = commandSet().filter((command, index) => !TYPED.test(command.text) && ((from === 0 && command.spoken) || (index % every === from && !(from && command.spoken))));
await mkdir(values.sound, { recursive: true });
await writeFile(join(values.sound, 'say.json'), '\ufeff' + JSON.stringify(chosen.map((command, index) => ({ file: `${index}.wav`, voice: index % 2, rate: index % 4 - 1, text: command.text }))));
await writeFile(join(values.sound, 'say.ps1'), `param([string]$Folder)
Add-Type -AssemblyName System.Speech
$speaker = New-Object System.Speech.Synthesis.SpeechSynthesizer
$voices = @($speaker.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Culture.Name -like 'en*' } | ForEach-Object { $_.VoiceInfo.Name })
$format = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
foreach ($item in (Get-Content -Raw -Encoding UTF8 (Join-Path $Folder 'say.json') | ConvertFrom-Json)) {
  $speaker.SelectVoice($voices[$item.voice % $voices.Count]); $speaker.Rate = $item.rate
  $speaker.SetOutputToWaveFile((Join-Path $Folder $item.file), $format); $speaker.Speak($item.text)
}
$speaker.Dispose()
`);
await promisify(execFile)('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(values.sound, 'say.ps1'), '-Folder', values.sound], { windowsHide: true });
// The engine hears the names in the invented mailbox as hints, as it does in the app.
const run = await world(), voice = new VoiceService({ store: new MemoryStore(run.store.read()) }), heard = {}, times = [];
for (const [index, command] of chosen.entries()) {
  const sound = (await readFile(join(values.sound, `${index}.wav`))).subarray(44);
  // Every third recording has the hiss of a cheap microphone.
  if (index % 3 === 2) for (let at = 0; at + 1 < sound.length; at += 2) sound.writeInt16LE(Math.max(-32768, Math.min(32767, sound.readInt16LE(at) + Math.round((Math.random() - 0.5) * 900))), at);
  const began = performance.now(); heard[command.id] = (await voice.transcribe(Buffer.from(sound))).text; times.push(performance.now() - began);
}
await voice.stop();
await writeFile(values.out, JSON.stringify(heard, null, 1));
const plain = text => text.toLowerCase().replace(/[^a-z0-9' ]/g, '').replace(/\s+/g, ' ').trim(), same = chosen.filter(command => plain(command.text) === plain(heard[command.id])).length;
times.sort((a, b) => a - b);
console.log(`${chosen.length} commands spoken, ${same} written down word for word; reading one took ${Math.round(times[times.length >> 1])} ms (median).`);
