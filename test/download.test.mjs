import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { downloadFile } from '../src/download.mjs';

const FILE = Buffer.from('InboxPilot download '.repeat(500)), url = 'https://files.example/setup.exe';
async function target(t) { const folder = await mkdtemp(join(tmpdir(), 'inboxpilot-download-')); t.after(() => rm(folder, { recursive: true, force: true })); return join(folder, 'file.partial'); }
// Serves FILE; each entry of `drops` is how many bytes one request sends before its connection breaks (null: all of it).
function server(drops, { ranges = true, stall = false } = {}) {
  const asked = [];
  const fetchImpl = async (_url, { headers, signal }) => {
    const from = ranges ? Number(headers.Range?.match(/\d+/)?.[0] || 0) : 0, drop = drops.length ? drops.shift() : null; asked.push(headers.Range || '');
    if (drop === 'offline') throw new TypeError('fetch failed');
    // The connection breaks once what it sent has been read, however busy the computer is.
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(FILE.subarray(from, drop === null ? undefined : from + drop));
        if (drop === null) controller.close(); else if (stall) signal.addEventListener('abort', () => controller.error(signal.reason));
      },
      pull(controller) { if (drop !== null && !stall) controller.error(new TypeError('terminated')); },
    });
    return new Response(body, { status: from ? 206 : 200 });
  };
  return { fetchImpl, asked };
}

test('a dropped connection carries on where it stopped', async t => {
  const file = await target(t), { fetchImpl, asked } = server([3000, 'offline', 2000]), seen = [];
  assert.equal(await downloadFile({ fetchImpl, url, file, size: FILE.length, waitMs: 1, onProgress: bytes => seen.push(bytes) }), FILE.length);
  assert.deepEqual(asked, ['', 'bytes=3000-', 'bytes=3000-', 'bytes=5000-']);
  assert.deepEqual(await readFile(file), FILE); assert.equal(seen.at(-1), FILE.length);
});

test('a connection that goes quiet counts as dropped', async t => {
  const file = await target(t), { fetchImpl, asked } = server([4000], { stall: true });
  await downloadFile({ fetchImpl, url, file, size: FILE.length, waitMs: 1, stallMs: 400 });
  assert.equal(asked[1], 'bytes=4000-'); assert.deepEqual(await readFile(file), FILE);
});

test('a server that cannot continue sends the file again from the start', async t => {
  const file = await target(t), { fetchImpl } = server([3000], { ranges: false });
  await downloadFile({ fetchImpl, url, file, size: FILE.length, waitMs: 1 });
  assert.deepEqual(await readFile(file), FILE);
});

test('without internet it gives up, keeps what arrived and continues next time', async t => {
  const file = await target(t), broken = server([1000, 'offline', 'offline', 'offline', 'offline']);
  await assert.rejects(downloadFile({ fetchImpl: broken.fetchImpl, url, file, size: FILE.length, waitMs: 1 }));
  assert.equal(broken.asked.length, 5); assert.equal((await stat(file)).size, 1000);
  const again = server([]); await downloadFile({ fetchImpl: again.fetchImpl, url, file, size: FILE.length });
  assert.deepEqual(again.asked, ['bytes=1000-']); assert.deepEqual(await readFile(file), FILE);
});

test('a missing file, a file that is too large and Cancel stop at once', async t => {
  const file = await target(t); let calls = 0;
  await assert.rejects(downloadFile({ fetchImpl: async () => { calls++; return new Response('', { status: 404 }); }, url, file, waitMs: 1 })); assert.equal(calls, 1);
  await assert.rejects(downloadFile({ fetchImpl: server([]).fetchImpl, url, file, max: 100 }), { code: 'DOWNLOAD_SIZE' });
  await writeFile(file, ''); const cancel = new AbortController(), { fetchImpl, asked } = server([2000], { stall: true });
  setTimeout(() => cancel.abort(), 40);
  await assert.rejects(downloadFile({ fetchImpl, url, file, size: FILE.length, signal: cancel.signal, waitMs: 1 })); assert.equal(asked.length, 1);
});
