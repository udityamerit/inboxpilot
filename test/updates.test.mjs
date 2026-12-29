import test from 'node:test';
import assert from 'node:assert/strict';
import { isNewer, UpdateChecker, RELEASE_REPO, updateLine } from '../src/updates.mjs';

const release = (overrides = {}) => ({
  tag_name: 'v0.3.0', draft: false, prerelease: false, body: 'Fixes', published_at: '2026-12-10T00:00:00Z',
  html_url: `https://github.com/${RELEASE_REPO}/releases/tag/v0.3.0`,
  assets: [
    { name: 'InboxPilot-0.3.0-windows-x64.zip', size: 73_000_000, browser_download_url: `https://github.com/${RELEASE_REPO}/releases/download/v0.3.0/InboxPilot-0.3.0-windows-x64.zip` },
    { name: 'InboxPilot-0.3.0-windows-x64.zip.sha256', size: 90, browser_download_url: `https://github.com/${RELEASE_REPO}/releases/download/v0.3.0/InboxPilot-0.3.0-windows-x64.zip.sha256` },
  ],
  ...overrides,
});
const reply = (status, body = {}, headers = {}) => ({ status, ok: status >= 200 && status < 300, headers: new Headers(headers), json: async () => body });
const fakeFetch = (status, body) => async () => reply(status, body);
// Routes requests by URL, recording each one, for the release-page fallback.
const routedFetch = routes => { const calls = []; const fetchImpl = async (url, options = {}) => { calls.push({ url, method: options.method || 'GET', redirect: options.redirect }); const route = routes.find(([match]) => url.startsWith(match)); return route ? route[1] : reply(404); }; return { fetchImpl, calls }; };
const API = `https://api.github.com/repos/${RELEASE_REPO}/releases/latest`;
const PAGE = `https://github.com/${RELEASE_REPO}/releases/latest`;

test('isNewer compares dotted versions', () => {
  assert.equal(isNewer('0.3.0', '0.2.2'), true);
  assert.equal(isNewer('v0.2.10', '0.2.9'), true);
  assert.equal(isNewer('0.2.2', '0.2.2'), false);
  assert.equal(isNewer('0.2.1', '0.2.2'), false);
  assert.equal(isNewer('1.0', '0.9.9'), true);
});

test('a newer release with a matching Windows ZIP is offered once', async () => {
  const notes = [];
  const checker = new UpdateChecker({ fetchImpl: fakeFetch(200, release()), current: '0.2.2', arch: 'x64', notify: async (...args) => notes.push(args) });
  const state = await checker.check();
  assert.equal(state.available, true);
  assert.equal(state.latest, '0.3.0');
  assert.equal(state.fileName, 'InboxPilot-0.3.0-windows-x64.zip');
  assert.match(state.downloadUrl, /^https:\/\/github\.com\/udityamerit\/inboxpilot-releases\/releases\/download\//);
  assert.equal(state.size, 73_000_000);
  await checker.check();
  assert.equal(notes.length, 1);
});

test('the same or an older version is not offered', async () => {
  const checker = new UpdateChecker({ fetchImpl: fakeFetch(200, release({ tag_name: 'v0.2.2' })), current: '0.2.2', arch: 'x64' });
  const state = await checker.check();
  assert.equal(state.available, false);
  assert.equal(state.downloadUrl, '');
});

test('files from other sites, other processors, drafts and pre-releases are ignored', async () => {
  const foreign = release({ assets: [{ name: 'InboxPilot-0.3.0-windows-x64.zip', browser_download_url: 'https://example.com/InboxPilot-0.3.0-windows-x64.zip' }] });
  assert.equal((await new UpdateChecker({ fetchImpl: fakeFetch(200, foreign), current: '0.2.2', arch: 'x64' }).check()).available, false);
  assert.equal((await new UpdateChecker({ fetchImpl: fakeFetch(200, release()), current: '0.2.2', arch: 'arm64' }).check()).available, false);
  assert.equal((await new UpdateChecker({ fetchImpl: fakeFetch(200, release({ draft: true })), current: '0.2.2', arch: 'x64' }).check()).available, false);
  assert.equal((await new UpdateChecker({ fetchImpl: fakeFetch(200, release({ prerelease: true })), current: '0.2.2', arch: 'x64' }).check()).available, false);
  const badPage = await new UpdateChecker({ fetchImpl: fakeFetch(200, release({ html_url: 'https://example.com/page' })), current: '0.2.2', arch: 'x64' }).check();
  assert.equal(badPage.pageUrl, `https://github.com/${RELEASE_REPO}/releases/latest`);
});

test('no release yet and network failures do not offer an update', async () => {
  const none = await new UpdateChecker({ fetchImpl: fakeFetch(404, {}), current: '0.2.2' }).check();
  assert.equal(none.available, false);
  assert.equal(none.error, '');
  const offline = await new UpdateChecker({ fetchImpl: async () => { throw new TypeError('fetch failed'); }, current: '0.2.2' }).check();
  assert.equal(offline.available, false);
  assert.match(offline.error, /internet connection/);
  const refused = await new UpdateChecker({ fetchImpl: fakeFetch(401, {}), current: '0.2.2' }).check();
  assert.match(refused.error, /Could not check/);
});

test('when the GitHub API limit is reached, the release page is used instead', async () => {
  const zip = `https://github.com/${RELEASE_REPO}/releases/download/v0.3.0/InboxPilot-0.3.0-windows-x64.zip`;
  const { fetchImpl, calls } = routedFetch([
    [API, reply(403, { message: 'API rate limit exceeded' })],
    [PAGE, reply(302, {}, { location: `https://github.com/${RELEASE_REPO}/releases/tag/v0.3.0` })],
    [zip, reply(200, {}, { 'content-length': '73696622' })],
  ]);
  const state = await new UpdateChecker({ fetchImpl, current: '0.2.2', arch: 'x64' }).check();
  assert.equal(state.available, true);
  assert.equal(state.latest, '0.3.0');
  assert.equal(state.downloadUrl, zip);
  assert.equal(state.size, 73_696_622);
  assert.equal(state.pageUrl, `https://github.com/${RELEASE_REPO}/releases/tag/v0.3.0`);
  assert.equal(state.kind, 'zip');
  // The installer is looked for first; this release has only the ZIP.
  assert.deepEqual(calls.map(call => call.method), ['GET', 'HEAD', 'HEAD', 'HEAD']);
  assert.equal(calls[1].redirect, 'manual');
  assert.match(calls[2].url, /-windows-x64-setup\.exe$/);
});

test('the installer is offered before the ZIP when a release has both', async () => {
  const base = `https://github.com/${RELEASE_REPO}/releases/download/v0.3.0/`;
  const both = release({ assets: [...release().assets, { name: 'InboxPilot-0.3.0-windows-x64-setup.exe', size: 74_000_000, browser_download_url: `${base}InboxPilot-0.3.0-windows-x64-setup.exe` }] });
  const state = await new UpdateChecker({ fetchImpl: fakeFetch(200, both), current: '0.2.2', arch: 'x64' }).check();
  assert.equal(state.available, true);
  assert.equal(state.kind, 'installer');
  assert.equal(state.fileName, 'InboxPilot-0.3.0-windows-x64-setup.exe');
  assert.equal(state.size, 74_000_000);
  const zipOnly = await new UpdateChecker({ fetchImpl: fakeFetch(200, release()), current: '0.2.2', arch: 'x64' }).check();
  assert.equal(zipOnly.kind, 'zip');
  // Another processor's installer is not offered.
  const arm = release({ assets: [{ name: 'InboxPilot-0.3.0-windows-arm64-setup.exe', browser_download_url: `${base}InboxPilot-0.3.0-windows-arm64-setup.exe` }] });
  assert.equal((await new UpdateChecker({ fetchImpl: fakeFetch(200, arm), current: '0.2.2', arch: 'x64' }).check()).available, false);
  const fromPage = routedFetch([
    [API, reply(403)],
    [PAGE, reply(302, {}, { location: `https://github.com/${RELEASE_REPO}/releases/tag/v0.3.0` })],
    [`${base}InboxPilot-0.3.0-windows-x64-setup.exe`, reply(200, {}, { 'content-length': '74000000' })],
  ]);
  const page = await new UpdateChecker({ fetchImpl: fromPage.fetchImpl, current: '0.2.2', arch: 'x64' }).check();
  assert.equal(page.kind, 'installer');
  assert.equal(page.downloadUrl, `${base}InboxPilot-0.3.0-windows-x64-setup.exe`);
  assert.equal(fromPage.calls.length, 3);
});

test('the release-page fallback offers nothing without a release, a matching file or a safe redirect', async () => {
  const limited = [API, reply(429)];
  const noRelease = routedFetch([limited, [PAGE, reply(302, {}, { location: `https://github.com/${RELEASE_REPO}/releases` })]]);
  const none = await new UpdateChecker({ fetchImpl: noRelease.fetchImpl, current: '0.2.2', arch: 'x64' }).check();
  assert.equal(none.available, false); assert.equal(none.error, '');
  const missingZip = routedFetch([limited, [PAGE, reply(302, {}, { location: `https://github.com/${RELEASE_REPO}/releases/tag/v0.3.0` })]]);
  assert.equal((await new UpdateChecker({ fetchImpl: missingZip.fetchImpl, current: '0.2.2', arch: 'x64' }).check()).available, false);
  const elsewhere = routedFetch([limited, [PAGE, reply(302, {}, { location: 'https://example.com/releases/tag/v9.0.0' })]]);
  assert.equal((await new UpdateChecker({ fetchImpl: elsewhere.fetchImpl, current: '0.2.2', arch: 'x64' }).check()).available, false);
  const oddTag = routedFetch([limited, [PAGE, reply(302, {}, { location: `https://github.com/${RELEASE_REPO}/releases/tag/v1/../../x` })]]);
  assert.match((await new UpdateChecker({ fetchImpl: oddTag.fetchImpl, current: '0.2.2', arch: 'x64' }).check()).error, /Could not check/);
});

// ---- In-app updates ----
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { releaseMessage, verifyRelease, RELEASE_PUBLIC_KEY } from '../src/security/release-key.mjs';
import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SETUP = 'InboxPilot-0.4.0-windows-x64-setup.exe';
const SETUP_URL = `https://github.com/${RELEASE_REPO}/releases/download/v0.4.0/${SETUP}`;
const payload = Buffer.from('MZ pretend installer bytes '.repeat(400));
const digest = createHash('sha256').update(payload).digest('hex');
// A release key made for these tests; the real one never leaves the maintainer's computer.
const testKeys = generateKeyPairSync('ed25519');
const testPublicKey = testKeys.publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
const signFor = (name, sha256, privateKey = testKeys.privateKey) => sign(null, Buffer.from(releaseMessage(name, sha256)), privateKey).toString('base64');
const installerRelease = { tag_name: 'v0.4.0', draft: false, prerelease: false, body: '', html_url: `https://github.com/${RELEASE_REPO}/releases/tag/v0.4.0`, assets: [{ name: SETUP, size: payload.length, browser_download_url: SETUP_URL }] };
// Serves the release, its checksum and signature files and the installer; counts installer downloads.
function updateServer({ hash = `${digest}  ${SETUP}\n`, body = payload, hashStatus = 200, signature = signFor(SETUP, digest) + '\n', signatureStatus = 200 } = {}) {
  const served = { installer: 0 };
  const fetchImpl = async url => {
    if (url.startsWith('https://api.github.com/')) return new Response(JSON.stringify(installerRelease), { status: 200 });
    if (url === `${SETUP_URL}.sha256`) return new Response(hash, { status: hashStatus });
    if (url === `${SETUP_URL}.sig`) return new Response(signature, { status: signatureStatus });
    if (url === SETUP_URL) { served.installer++; return new Response(body, { status: 200 }); }
    return new Response('', { status: 404 });
  };
  return { fetchImpl, served };
}
// Records how setup would be started instead of starting it.
function fakeSpawn({ fail = false } = {}) {
  const runs = [];
  const spawnImpl = (file, args, options) => {
    runs.push({ file, args, options });
    const child = new EventEmitter(); child.unref = () => {};
    setImmediate(() => fail ? child.emit('error', new Error('blocked')) : child.emit('spawn'));
    return child;
  };
  return { spawnImpl, runs };
}
async function updater(t, options = {}) {
  const home = await mkdtemp(join(tmpdir(), 'inboxpilot-update-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const { fetchImpl, served } = updateServer(options.server);
  const { spawnImpl, runs } = fakeSpawn(options.spawn);
  const checker = new UpdateChecker({ fetchImpl, spawnImpl, current: '0.3.2', arch: 'x64', canInstall: true, folder: join(home, 'updates'), settingsFile: join(home, 'update-settings.json'), installDelay: 20, retryDelay: 20, publicKey: testPublicKey, ...options.checker });
  return { checker, served, runs, home };
}
const until = async (condition, ms = 2000) => { const end = Date.now() + ms; while (!condition()) { if (Date.now() > end) throw new Error('timed out'); await new Promise(resolve => setTimeout(resolve, 5)); } };

test('Update now downloads the installer, checks its checksum and starts a silent update', async t => {
  const { checker, runs, served, home } = await updater(t);
  const state = await checker.check();
  assert.equal(state.available, true); assert.equal(state.canInstall, true); assert.equal(state.auto, false);
  assert.equal(served.installer, 0, 'nothing is downloaded without automatic updates or a click');
  const started = await checker.requestInstall();
  assert.equal(started.installRequested, true);
  await until(() => checker.state.phase === 'installing');
  assert.equal(runs.length, 1);
  assert.equal(runs[0].file, join(home, 'updates', SETUP));
  assert.deepEqual(runs[0].args, ['/S', '/UPDATE', '/LAUNCH']);
  assert.equal(runs[0].options.detached, true);
  // Started outside the app folder, which setup replaces.
  assert.equal(runs[0].options.cwd, join(home, 'updates'));
  assert.deepEqual(await readFile(runs[0].file), payload);
  assert.equal(JSON.parse(await readFile(join(home, 'updates', 'pending.json'), 'utf8')).version, '0.4.0');
  assert.equal(checker.publicState().received, payload.length);
});

test('a download that does not match the published checksum is deleted and not installed', async t => {
  // A correctly signed checksum, but the file that arrives is not the one it describes.
  const { checker, runs, home } = await updater(t, { server: { hash: `${'0'.repeat(64)}  ${SETUP}`, signature: signFor(SETUP, '0'.repeat(64)) } });
  await checker.check();
  await assert.rejects(checker.download(), /did not arrive complete/);
  assert.equal(runs.length, 0);
  assert.deepEqual(await readdir(join(home, 'updates')), []);
  assert.equal(checker.state.phase, '');
  assert.match(checker.state.installError, /did not arrive complete/);
  const missing = await updater(t, { server: { hashStatus: 404 } });
  await missing.checker.check();
  await assert.rejects(missing.checker.download(), /could not be checked/);
  assert.equal(missing.served.installer, 0);
});

test('a source copy or a ZIP-only release keeps the download link instead of installing', async t => {
  const { checker } = await updater(t, { checker: { canInstall: false } });
  const state = await checker.check();
  assert.equal(state.available, true); assert.equal(state.canInstall, false);
  await assert.rejects(checker.requestInstall(), /No update can be installed from here/);
  const zip = new UpdateChecker({ fetchImpl: fakeFetch(200, release()), current: '0.2.2', arch: 'x64', canInstall: true });
  await zip.check();
  assert.equal(zip.installable(), false);
});

test('automatic updates download by themselves, wait for a running scan and then install', async t => {
  let busy = true;
  const { checker, runs, home } = await updater(t, { checker: { isBusy: () => busy } });
  await checker.setAuto(true);
  assert.deepEqual(JSON.parse(await readFile(join(home, 'update-settings.json'), 'utf8')), { auto: true });
  await checker.check();
  await until(() => checker.state.phase === 'ready' && checker.state.installAt);
  await new Promise(resolve => setTimeout(resolve, 60));
  assert.equal(runs.length, 0, 'a scan in progress delays the install');
  assert.ok(checker.state.installAt, 'the install is rescheduled');
  busy = false;
  await until(() => runs.length === 1);
  // Nobody looked at the window, so InboxPilot reopens in the notification area.
  assert.deepEqual(runs[0].args, ['/S', '/UPDATE', '/LAUNCH', '/BACKGROUND']);
});

test('Not now keeps an automatic update until the next start, and the window being open reopens it as a window', async t => {
  const { checker, runs } = await updater(t, { checker: { installDelay: 80 } });
  await checker.setAuto(true);
  await checker.check();
  await until(() => !!checker.state.installAt);
  const later = checker.postpone();
  assert.equal(later.postponed, true); assert.equal(later.installAt, '');
  await new Promise(resolve => setTimeout(resolve, 120));
  assert.equal(runs.length, 0);
  checker.seen(true);
  await checker.requestInstall();
  await until(() => runs.length === 1);
  assert.deepEqual(runs[0].args, ['/S', '/UPDATE', '/LAUNCH']);
});

test('Windows refusing to start setup is reported and nothing is marked as installing', async t => {
  const { checker, home } = await updater(t, { spawn: { fail: true } });
  await checker.check();
  await checker.download();
  await assert.rejects(checker.install(), /Windows did not start the update/);
  assert.equal(checker.state.phase, 'ready');
  assert.deepEqual((await readdir(join(home, 'updates'))).sort(), [SETUP]);
});

test('on start, the last update is reported, a failed one is not retried by itself and old installers are removed', async t => {
  const { checker, home } = await updater(t);
  const folder = join(home, 'updates');
  await checker.setAuto(true);
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, 'pending.json'), JSON.stringify({ version: '0.3.2' }));
  await writeFile(join(folder, 'InboxPilot-0.3.1-windows-x64-setup.exe'), 'old');
  await writeFile(join(folder, 'InboxPilot-0.3.2-windows-x64-setup.exe.partial'), 'old');
  await writeFile(join(folder, 'notes.txt'), 'kept');
  await checker.prepare();
  assert.equal(checker.state.updated, '0.3.2'); assert.equal(checker.state.auto, true);
  assert.deepEqual(await readdir(folder), ['notes.txt']);

  const failed = await updater(t);
  await failed.checker.setAuto(true);
  await mkdir(join(failed.home, 'updates'), { recursive: true });
  await writeFile(join(failed.home, 'updates', 'pending.json'), JSON.stringify({ version: '0.4.0' }));
  await failed.checker.prepare();
  assert.match(failed.checker.state.installError, /could not install version 0\.4\.0 and kept version 0\.3\.2/);
  await failed.checker.check();
  await new Promise(resolve => setTimeout(resolve, 60));
  assert.equal(failed.runs.length, 0, 'a failed update does not keep restarting the app');
  assert.equal(failed.served.installer, 0);
  assert.match(failed.checker.state.installError, /could not install/);
});

test('an update without a valid release signature is never downloaded or installed', async t => {
  const other = generateKeyPairSync('ed25519').privateKey;
  const cases = [
    ['no signature file', { signatureStatus: 404 }],
    ['signed with another key', { signature: signFor(SETUP, digest, other) }],
    ['signature for another file', { signature: signFor('InboxPilot-0.3.9-windows-x64-setup.exe', digest) }],
    ['signature for other contents', { signature: signFor(SETUP, '1'.repeat(64)) }],
    ['not a signature', { signature: 'hello' }],
  ];
  for (const [name, server] of cases) {
    const { checker, runs, served } = await updater(t, { server });
    await checker.check();
    await assert.rejects(checker.download(), { code: 'UPDATE_SIGNATURE' }, name);
    await assert.rejects(checker.install(), { code: 'UPDATE_SIGNATURE' }, name);
    assert.equal(served.installer, 0, `${name}: nothing downloaded`);
    assert.equal(runs.length, 0, `${name}: nothing installed`);
    assert.match(checker.state.installError, /could not confirm that this update is genuine/, name);
  }
});

test('the release key built into the app is a valid Ed25519 public key', () => {
  assert.match(RELEASE_PUBLIC_KEY, /^MCowBQYDK2VwAyEA[\w+/]{43}=$/);
  assert.equal(verifyRelease(SETUP, digest, 'A'.repeat(88)), false);
});

// ---- Closing InboxPilot while an update is on its way ----
// Serves the installer in two halves: the first arrives, the second only once the download carries on from there.
function slowServer() {
  const half = Math.floor(payload.length / 2), ranges = [], plain = updateServer().fetchImpl;
  const fetchImpl = async (url, options = {}) => {
    if (url !== SETUP_URL) return plain(url, options);
    const from = Number(/^bytes=(\d+)-$/.exec(options.headers?.Range || '')?.[1] || 0); ranges.push(from);
    if (from) return new Response(payload.subarray(from), { status: 206 });
    const body = new ReadableStream({ start(stream) { stream.enqueue(payload.subarray(0, half)); options.signal?.addEventListener('abort', () => stream.error(options.signal.reason)); } });
    return new Response(body, { status: 200 });
  };
  return { fetchImpl, half, ranges };
}

test('closing during a download tells the desktop app first, keeps what is here and goes on from there the next time', async t => {
  const { fetchImpl, half, ranges } = slowServer(), told = [];
  const { checker, runs, home } = await updater(t, { checker: { fetchImpl, onUnderway: (...words) => told.push(words) } });
  await checker.check();
  assert.deepEqual(told, [], 'an update that is only on offer is no reason to ask');
  await checker.requestInstall();
  assert.deepEqual(told, [['downloading', '0.4.0']]);
  await until(() => checker.state.received === half);
  checker.stop();
  await until(() => !checker.state.installRequested);
  assert.equal(told.length, 1, 'nothing is written to an app that is closing');
  assert.equal(runs.length, 0, 'setup does not open InboxPilot again after it was closed');
  assert.deepEqual(await readdir(join(home, 'updates')), [`${SETUP}.partial`]);

  const next = await updater(t, { checker: { fetchImpl, folder: join(home, 'updates') } });
  await next.checker.prepare();
  const opened = next.checker.publicState();
  assert.deepEqual([opened.unfinished, opened.received, opened.current, opened.available, opened.updated], ['0.4.0', half, '0.3.2', false, '']);
  await next.checker.check();
  assert.equal(next.checker.state.unfinished, '0.4.0', 'it stays unfinished until it goes on');
  assert.equal(next.runs.length, 0, 'nothing goes on without a click or automatic updates');
  const going = await next.checker.requestInstall();
  assert.deepEqual([going.phase, going.received, going.unfinished], ['downloading', half, ''], 'the bar goes on from where it was');
  await until(() => next.checker.state.phase === 'installing');
  assert.deepEqual(ranges, [0, half]);
  assert.deepEqual(await readFile(next.runs[0].file), payload);
});

test('Continue works before InboxPilot has looked for updates, and says when there is no connection', async t => {
  const { checker, runs, home } = await updater(t);
  await mkdir(join(home, 'updates'), { recursive: true });
  await writeFile(join(home, 'updates', `${SETUP}.partial`), payload.subarray(0, 100));
  await checker.prepare();
  const online = checker.fetchImpl;
  checker.fetchImpl = async () => { throw new TypeError('fetch failed'); };
  await assert.rejects(checker.requestInstall(), /could not go on\. Check your internet connection/);
  assert.equal(checker.state.unfinished, '0.4.0');
  checker.fetchImpl = online;
  await checker.requestInstall();
  await until(() => runs.length === 1);
});

test('a connection lost during a download leaves it unfinished, with the reason', async t => {
  let lost = false; const { fetchImpl, half } = slowServer();
  const { checker } = await updater(t, { checker: { downloadWait: 1, fetchImpl: async (url, options) => {
    if (url !== SETUP_URL) return fetchImpl(url, options);
    if (lost) throw new TypeError('fetch failed');
    lost = true; return new Response(payload.subarray(0, half), { status: 200 });
  } } });
  await checker.check(); await assert.rejects(checker.download());
  const { phase, unfinished, received, installError } = checker.publicState();
  assert.deepEqual([phase, unfinished, received], ['', '0.4.0', half]);
  assert.match(installError, /could not be downloaded/);
});

test('only a part of a newer version for this computer counts, and it is dropped when another version is out', async t => {
  const { checker, home } = await updater(t), folder = join(home, 'updates');
  await mkdir(folder, { recursive: true });
  const names = ['InboxPilot-0.3.2-windows-x64-setup.exe.partial', 'InboxPilot-0.3.9-windows-arm64-setup.exe.partial', 'InboxPilot-0.3.8-windows-x64-setup.exe.partial', 'InboxPilot-0.3.7-windows-x64-setup.exe.partial'];
  for (const name of names) await writeFile(join(folder, name), 'part');
  await writeFile(join(folder, 'InboxPilot-0.3.9-windows-x64-setup.exe.partial'), '');
  await checker.prepare();
  assert.deepEqual([checker.state.unfinished, checker.state.received], ['0.3.8', 4]);
  await checker.check();
  assert.deepEqual([checker.state.latest, checker.state.unfinished, checker.state.received], ['0.4.0', '', 0]);
  assert.ok(!(await readdir(folder)).includes(names[2]));
  // A copy that cannot update itself has nothing to continue.
  const source = await updater(t, { checker: { canInstall: false, folder } }); await source.checker.prepare();
  assert.equal(source.checker.state.unfinished, '');
});

test('automatic updates go on with an unfinished download by themselves', async t => {
  const { checker, runs, home } = await updater(t);
  await checker.setAuto(true); await mkdir(join(home, 'updates'), { recursive: true });
  await writeFile(join(home, 'updates', `${SETUP}.partial`), payload.subarray(0, 100));
  await checker.prepare(); assert.equal(checker.state.unfinished, '0.4.0');
  await checker.check();
  await until(() => runs.length === 1);
  assert.equal(checker.state.unfinished, '');
});

test('the desktop app is told once about each step, in a line that holds nothing but words of its own', async t => {
  const told = [], { checker } = await updater(t, { checker: { onUnderway: (...words) => told.push(words) } });
  await checker.check(); await checker.requestInstall(); await until(() => checker.state.phase === 'installing');
  await until(() => !checker.state.installRequested);
  assert.deepEqual(told, [['downloading', '0.4.0'], ['installing', '0.4.0']]);
  assert.equal(updateLine('downloading', '0.4.0'), 'update:downloading:MC40LjA=\n');
  assert.equal(updateLine('none'), 'update:none:\n');
  const refused = [], blocked = await updater(t, { spawn: { fail: true }, checker: { onUnderway: (...words) => refused.push(words[0]) } });
  await blocked.checker.check(); await blocked.checker.requestInstall(); await until(() => !blocked.checker.state.installRequested);
  assert.deepEqual(refused, ['downloading', 'none'], 'setup that did not start keeps nobody from closing');
});
