import { readFile, writeFile, rename, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { unprotectText } from './store.mjs';

// These requests only reach this computer's own InboxPilot service, so they use the plain fetch kept from before the
// service installs its egress gate (security/egress.mjs), which allows only the outside services InboxPilot needs.
const localFetch = globalThis.fetch;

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
    // Versions before 0.3.3 also handed out their session secret here; it is kept so the app can still attach to one.
    const legacyToken = typeof session?.token === 'string' ? session.token : '';
    if ((session?.app !== 'InboxPilot' && !legacyToken) || typeof session.version !== 'string') return null;
    // Versions before 0.3.0 do not report their data folder; they are taken as ours only when we use the default one.
    if (session.dataId === undefined ? !acceptLegacy : session.dataId !== dataId) return null;
    return { url, port, version: session.version, ...(legacyToken ? { legacyToken } : {}) };
  } catch { return null; }
}

// Returns the running service for this data folder, or null. `port` is also tried when service.json is missing,
// which finds services started by versions that did not write the file (accepted only with `acceptLegacy`).
export async function findRunning(directory, { port, acceptLegacy = false, fetchImpl = localFetch, timeoutMs = 1500 } = {}) {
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

// The running service's session secret: from service.json, where it is encrypted for this Windows account, or from a
// service older than 0.3.3. An empty string when it cannot be read.
export async function runningSession(directory, running, { unprotect = unprotectText } = {}) {
  if (running.legacyToken) return running.legacyToken;
  try {
    const saved = JSON.parse(await readFile(join(directory, SERVICE_FILE), 'utf8'));
    if (saved.port !== running.port || typeof saved.session !== 'string' || !saved.session) return '';
    const secret = await unprotect(saved.session);
    return /^[a-f0-9]{64}$/.test(secret) ? secret : '';
  } catch { return ''; }
}

// Asks the running service for a one-time link that opens it in the browser. Null when it cannot give one.
export async function requestLink(url, secret, { fetchImpl = localFetch, timeoutMs = 3000 } = {}) {
  try {
    const response = await fetchImpl(url + '/api/session/link', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-App-Token': secret }, body: '{}', signal: AbortSignal.timeout(timeoutMs), redirect: 'error' });
    if (!response.ok) return null;
    const link = (await response.json())?.url;
    return typeof link === 'string' && link.startsWith(url + '/#claim=') ? link : null;
  } catch { return null; }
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
