import { readFile, writeFile, rename, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';

// One InboxPilot service runs per data folder. It records its address in service.json, so a second start
// (another desktop window, the browser launcher or Start with Windows) reuses it instead of failing on a busy port
// or opening the same encrypted vault twice.
export const SERVICE_FILE = 'service.json';

// Identifies a data folder without revealing its path.
export const dataIdFor = directory => createHash('sha256').update(resolve(directory).toLowerCase()).digest('hex').slice(0, 16);

async function probe(port, dataId, acceptLegacy, fetchImpl, timeoutMs) {
  const url = `http://127.0.0.1:${port}`;
  try {
    const response = await fetchImpl(url + '/api/session', { signal: AbortSignal.timeout(timeoutMs), redirect: 'error' });
    if (!response.ok) return null;
    const session = await response.json();
    if (typeof session?.token !== 'string' || typeof session.version !== 'string') return null;
    // Versions before 0.3.0 do not report their data folder; they are taken as ours only when we use the default one.
    if (session.dataId === undefined ? !acceptLegacy : session.dataId !== dataId) return null;
    return { url, port, version: session.version };
  } catch { return null; }
}

// Returns the running service for this data folder, or null. `port` is also tried when service.json is missing,
// which finds services started by versions that did not write the file (accepted only with `acceptLegacy`).
export async function findRunning(directory, { port, acceptLegacy = false, fetchImpl = fetch, timeoutMs = 1500 } = {}) {
  const dataId = dataIdFor(directory), ports = [];
  try {
    const saved = JSON.parse(await readFile(join(directory, SERVICE_FILE), 'utf8'));
    if (Number.isInteger(saved.port) && saved.port > 0 && saved.port < 65536) ports.push(saved.port);
  } catch {}
  if (Number.isInteger(port) && !ports.includes(port)) ports.push(port);
  for (const candidate of ports) {
    const found = await probe(candidate, dataId, acceptLegacy, fetchImpl, timeoutMs);
    if (found) return found;
  }
  return null;
}

export async function writeServiceFile(directory, info) {
  const temporary = join(directory, SERVICE_FILE + '.tmp');
  await writeFile(temporary, JSON.stringify({ app: 'InboxPilot', ...info }, null, 2));
  await rename(temporary, join(directory, SERVICE_FILE));
}

// Removes service.json only when it still describes this process, so a newer service's file is never removed.
export async function removeServiceFile(directory, pid = process.pid) {
  try {
    const saved = JSON.parse(await readFile(join(directory, SERVICE_FILE), 'utf8'));
    if (saved.pid === pid) await rm(join(directory, SERVICE_FILE), { force: true });
  } catch {}
}
