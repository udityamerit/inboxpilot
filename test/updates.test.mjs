import test from 'node:test';
import assert from 'node:assert/strict';
import { isNewer, UpdateChecker, RELEASE_REPO } from '../src/updates.mjs';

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
