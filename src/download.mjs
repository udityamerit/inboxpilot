// Downloads a large file to disk and carries on after a dropped or stalled connection: up to `tries` drops in a row are
// tolerated, and any progress starts that count again. The caller checks the finished file's hash.
import { open, stat, rm } from 'node:fs/promises';
import { AppError } from './errors.mjs';

const pause = (ms, signal) => new Promise((resolve, reject) => {
  const stop = () => { clearTimeout(timer); reject(signal.reason); };
  const timer = setTimeout(() => { signal?.removeEventListener('abort', stop); resolve(); }, ms);
  signal?.addEventListener('abort', stop, { once: true });
});

export async function downloadFile({ fetchImpl = globalThis.fetch, url, headers = {}, file, size = 0, max = Infinity, signal, onProgress = () => {}, tries = 5, waitMs = 1000, stallMs = 30_000 }) {
  let failures = 0;
  for (;;) {
    signal?.throwIfAborted();
    let have = (await stat(file).catch(() => null))?.size || 0;
    if (size && have > size) { await rm(file, { force: true }); have = 0; }
    if (size && have === size) { onProgress(have); return have; }
    const from = have, stall = new AbortController();
    let timer; const alive = () => { clearTimeout(timer); timer = setTimeout(() => stall.abort(new Error('stalled')), stallMs); };
    let output = null;
    try {
      alive();
      const response = await fetchImpl(url, { headers: have ? { ...headers, Range: `bytes=${have}-` } : headers, signal: signal ? AbortSignal.any([signal, stall.signal]) : stall.signal });
      // What is on disk is no part of the file the server has now: start again.
      if (response.status === 416) { await rm(file, { force: true }); throw new Error('range'); }
      if (!response.ok || !response.body) throw Object.assign(new Error('refused'), { refused: response.status < 500 && response.status !== 429 && response.status !== 408 });
      if (have && response.status !== 206) have = 0;
      output = await open(file, have ? 'a' : 'w'); onProgress(have);
      for await (const chunk of response.body) {
        alive();
        have += chunk.length;
        if (have > max) throw new AppError('DOWNLOAD_SIZE', 'The download was larger than expected, so InboxPilot stopped it.', 502);
        await output.write(chunk); onProgress(have);
      }
      if (size && have < size) throw new Error('incomplete');
      return have;
    } catch (error) {
      if (signal?.aborted || error instanceof AppError || error?.refused || ['ENOSPC', 'EACCES', 'EPERM', 'EROFS'].includes(error?.code)) throw error;
      failures = have > from ? 1 : failures + 1;
      if (failures >= tries) throw error;
    } finally { clearTimeout(timer); await output?.close(); }
    await pause(waitMs * 2 ** (failures - 1), signal);
  }
}
