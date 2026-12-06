import { spawn } from 'node:child_process';
import { resolve, join } from 'node:path';
import assert from 'node:assert/strict';
import {access} from 'node:fs/promises';

const directory = resolve(process.argv[2] || '');
await access(join(directory,'Start InboxPilot.cmd'));
const child = spawn(join(directory, 'runtime', 'node.exe'), [join(directory, 'src', 'server.mjs')], {
  cwd: directory, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, PORT: '3211', OLLAMA_MAIL_DATA_DIR: join(directory,'smoke-data'), PATH: `${process.env.SystemRoot}\\System32;${process.env.SystemRoot}\\System32\\WindowsPowerShell\\v1.0` },
});
try {
  const base = await new Promise((resolveReady, reject) => {
    const timer = setTimeout(() => reject(new Error('Packaged app did not start within 15 seconds.')), 15000);
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', code => { clearTimeout(timer); reject(new Error(`Packaged app exited (${code}).`)); });
    child.stdout.on('data', chunk => {
      const match = chunk.toString().match(/http:\/\/127\.0\.0\.1:\d+/);
      if (match) { clearTimeout(timer); resolveReady(match[0]); }
    });
    child.stderr.on('data', chunk => process.stderr.write(chunk));
  });
  assert.match(await (await fetch(base)).text(), /InboxPilot/);
  for(const asset of ['/icon.svg','/logo.svg','/logo-dark.svg']){
    const response=await fetch(base+asset);assert.equal(response.status,200,asset);
    assert.match(response.headers.get('content-type'),/image\/svg\+xml/);
    assert.match(await response.text(),/viewBox=/);
  }
  const { token } = await (await fetch(base + '/api/session')).json();
  const headers = { 'X-App-Token': token, 'Content-Type': 'application/json' };
  const state = await (await fetch(base + '/api/status', { headers })).json();
  assert.equal(state.running, true);
  assert.ok(state.models.some(model => model.name === 'qwen3:8b' && model.eligible));
  assert.ok(state.models.some(model => model.name === 'gemma:2b' && model.eligible));
  assert.ok(state.models.some(model => model.name.startsWith('nomic-embed-text') && !model.eligible));
  const response = await fetch(base + '/api/run', { method: 'POST', headers, body: JSON.stringify({ model: 'qwen3:8b', task: 'extract', email: 'Acme Labs is hiring a Python Developer. Required skills: Python and SQL.' }), signal: AbortSignal.timeout(180000) });
  const output = await response.json();
  assert.equal(response.status, 200, JSON.stringify(output)); assert.equal(output.result.company, 'Acme Labs');
  console.log('PASS InboxPilot portable ZIP: renamed launcher, logo/favicon routes, bundled Node, path with spaces, Node absent from PATH, UI, model discovery, and real Qwen extraction.');
} finally { child.kill(); }
