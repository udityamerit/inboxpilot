import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { sandboxFlags, spawnSandboxed } from '../src/security/sandbox.mjs';

const SANDBOX = pathToFileURL(fileURLToPath(new URL('../src/security/sandbox.mjs', import.meta.url))).href;
const OWN_CODE = fileURLToPath(new URL('../src/documents.mjs', import.meta.url));

// Runs code in a sandboxed reader, as a document library bent on harm would, and returns what each attempt gave:
// 'allowed', or the error code that stopped it.
function probe(attempts, { render = false, lockDown = false, folder } = {}) {
  const code = `
    import { readFileSync, writeFileSync } from 'node:fs';
    import { spawnSync } from 'node:child_process';
    import { Worker } from 'node:worker_threads';
    import { createRequire } from 'node:module';
    const folder = ${JSON.stringify(folder || '')}, ownCode = ${JSON.stringify(OWN_CODE)};
    ${lockDown ? `(await import(${JSON.stringify(SANDBOX)})).lockDown({ render: ${render} });` : ''}
    const attempts = {
      readYourFile: () => readFileSync(folder + '/state.txt'),
      readOwnCode: () => readFileSync(ownCode),
      writeFile: () => writeFileSync(folder + '/planted.txt', 'x'),
      startProgram: () => { const result = spawnSync('cmd.exe', ['/c', 'echo hi']); if (result.error) throw result.error; },
      startThread: () => new Worker('setTimeout(() => {}, 10)', { eval: true }),
      loadNativeCode: () => process.dlopen({ exports: {} }, folder + '/missing.node'),
      evalCode: () => eval('1 + 1'),
      newFunction: () => new Function('return 1')(),
      readEnvironment: () => { if (process.env.INBOXPILOT_SANDBOX_CANARY === undefined) throw Object.assign(new Error(), { code: 'NOT_SET' }); },
      importNet: async () => { await import('node:net'); },
      requireHttps: () => createRequire(ownCode)('https'),
      builtinHttp: () => process.getBuiltinModule('http'),
      fetch: () => { if (typeof fetch !== 'function') throw Object.assign(new Error(), { code: 'NO_FETCH' }); },
    };
    const results = {};
    for (const name of ${JSON.stringify(attempts)}) {
      try { await attempts[name](); results[name] = 'allowed'; }
      catch (error) { results[name] = error.code || error.name; }
    }
    process.stdout.write('\\nRESULT:' + JSON.stringify(results));
  `;
  return new Promise((resolve, reject) => {
    const child = spawnSandboxed(['--input-type=module', '-e', code], { render });
    let output = '', errors = '';
    child.stdout.on('data', chunk => output += chunk);
    child.stderr.on('data', chunk => errors += chunk);
    child.stdin.end();
    child.on('close', () => {
      const marker = output.lastIndexOf('\nRESULT:');
      marker < 0 ? reject(new Error(errors || 'The probe printed nothing.')) : resolve(JSON.parse(output.slice(marker + 8)));
    });
  });
}

async function folderWithYourFile(t) {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'inboxpilot-sandbox-test-'));
  await writeFile(path.join(folder, 'state.txt'), 'private');
  t.after(() => rm(folder, { recursive: true, force: true }));
  return folder;
}

test('the document reader cannot read your files, write, start programs or threads, load native code or run strings as code', async t => {
  const folder = await folderWithYourFile(t);
  process.env.INBOXPILOT_SANDBOX_CANARY = 'cloud-api-key';
  t.after(() => { delete process.env.INBOXPILOT_SANDBOX_CANARY; });
  const results = await probe(['readYourFile', 'readOwnCode', 'writeFile', 'startProgram', 'startThread', 'loadNativeCode', 'evalCode', 'newFunction', 'readEnvironment'], { folder });
  assert.deepEqual(results, {
    readYourFile: 'ERR_ACCESS_DENIED',
    readOwnCode: 'allowed',
    writeFile: 'ERR_ACCESS_DENIED',
    startProgram: 'ERR_ACCESS_DENIED',
    startThread: 'ERR_ACCESS_DENIED',
    loadNativeCode: 'ERR_DLOPEN_DISABLED',
    evalCode: 'EvalError',
    newFunction: 'EvalError',
    readEnvironment: 'NOT_SET',
  });
});

test('the document reader has no network once it locks itself down', async t => {
  const attempts = ['importNet', 'requireHttps', 'builtinHttp', 'fetch'];
  const open = await probe(attempts);
  assert.equal(open.fetch, 'allowed', 'the probe can tell when fetch is there');
  assert.deepEqual(await probe(attempts, { lockDown: true }), { importNet: 'ERR_ACCESS_DENIED', requireHttps: 'ERR_ACCESS_DENIED', builtinHttp: 'ERR_ACCESS_DENIED', fetch: 'NO_FETCH' });
});

test('only the reader that draws scanned pages may load native code, and it is otherwise as closed', async t => {
  const folder = await folderWithYourFile(t);
  assert.equal(sandboxFlags().includes('--allow-addons'), false);
  assert.equal(sandboxFlags({ render: true }).includes('--allow-addons'), true);
  const results = await probe(['readYourFile', 'writeFile', 'startProgram', 'evalCode', 'importNet'], { folder, render: true, lockDown: true });
  assert.deepEqual(results, { readYourFile: 'ERR_ACCESS_DENIED', writeFile: 'ERR_ACCESS_DENIED', startProgram: 'ERR_ACCESS_DENIED', evalCode: 'EvalError', importNet: 'ERR_ACCESS_DENIED' });
});
