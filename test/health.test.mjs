// The health report: which part fails and why, and nothing about the person. Personal data is planted wherever an error or
// a setting could carry it, and then looked for in every file of the ZIP.
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import JSZip from 'jszip';
import { AppError, unreachable } from '../src/errors.mjs';
import { HealthLog, areaOf, cleanSettings, usageOf } from '../src/health.mjs';
import { Metrics } from '../src/metrics.mjs';
import { Session } from '../src/security/session.mjs';
import { createApp } from '../src/server.mjs';
import { world } from '../eval/commands/world.mjs';
import { browser } from './page-stand-in.mjs';

const SECRETS = ['asha.verma', 'Asha', 'Verma', 'contoso', 'fabrikam', 'gsk_0123456789abcdef', '1//refresh-token', 'GOCSPX-secret', 'C:\\Users\\asha', '/home/asha', 'Which tests do I have', 'hunter2', 'My Secret Model', 'univ.test', '90000 00000'];
const clean = (text, where) => { for (const secret of SECRETS) assert.ok(!text.toLowerCase().includes(secret.toLowerCase()), `${where} holds “${secret}”`); assert.doesNotMatch(text, /[\w.+-]+@[\w-]+\.\w+/, `${where} holds an address`); };
const open = async zip => { const files = await JSZip.loadAsync(zip), out = {}; for (const name of Object.keys(files.files)) out[name] = await files.file(name).async('string'); return out; };
const dirty = () => Object.assign(new Error('Could not read asha.verma@example.com from C:\\Users\\asha\\mail with key gsk_0123456789abcdef'), { code: 'asha.verma@example.com', httpStatus: 'hunter2', cause: { code: 'GOCSPX-secret' }, stack: 'TypeError: hunter2 Asha Verma\n    at read (C:\\Users\\asha\\InboxPilot\\src\\ask.mjs:42:7)\n    at Contoso (C:\\Users\\asha\\private\\contoso.mjs:1:1)\n    at file:///home/asha/app/node_modules/unpdf/dist/index.mjs:9:9' });

test('no name, address, key, folder or question ever reaches the report', async () => {
  const run = await world(), log = new HealthLog({ version: '1.2.3' }); run.engine.health = log;
  await run.say('Which tests do I have this week?');
  for (const [area, action] of [['scan', 'scan'], ['asha.verma@example.com', 'Asha Verma'], ['google', '/api/accounts/asha.verma@example.com'], ['ask', '/api/ask?text=hunter2']]) log.problem(area, action, dirty(), { place: 'C:\\Users\\asha\\x.js:1' });
  log.problem('letters', 'letter', new AppError('LETTER_FAILED', 'The letter to hr@contoso.example failed'));
  log.page({ file: 'asha-verma-hunter2.js?x', line: 'Asha', kind: 'Asha Verma', view: 'contoso' }); log.page({ file: 'app.js', line: 12, kind: 'TypeError', view: 'ask' });
  log.time('Asha', 5); log.time('answer', 4200);
  const settings = { ...run.store.read().settings, model: 'cloud:openrouter/My Secret Model', signature: 'Asha Verma, 90000 00000', query: 'from:contoso', timezone: 'Asia/Calcutta' };
  const live = { cpu: { used: 20, app: 3, model: 17 }, memory: { used: 8e9, app: 1e9, model: 7e9 }, gpu: { name: 'Example Graphics 100', size: 4e9, used: 50, app: 1, model: 49 }, video: { used: 1e9, app: 0, model: 1e9, shared: false }, model: { online: false, runsOn: 'graphics', family: 'My Secret Model', parameterSize: '8B', quantization: 'hunter2' }, ollama: 'hunter2' };
  const files = await open(log.zip({ settings, usage: { ...usageOf(run.store.read()), Asha: 5 }, live }));
  assert.deepEqual(Object.keys(files), ['summary.txt', 'report.json', 'problems.csv', 'performance.csv', 'timeline.csv']);
  for (const [name, text] of Object.entries(files)) clean(text, name);
  clean(JSON.stringify(log.publicState()), 'the page'); clean(JSON.stringify(log.data), 'the log');
  const report = JSON.parse(files['report.json']);
  assert.ok(report.problems.some(item => item.places.some(place => /src[\\/]ask\.mjs:42/.test(place))), 'the place in the app’s own code is there');
  assert.equal(report.version, '1.2.3'); assert.equal(report.settings.modelKind, 'online (openrouter)'); assert.ok(report.usage.emails > 0); assert.match(files['summary.txt'], /applications: manual/); assert.ok(report.lookFirst.length); assert.match(files['summary.txt'], /processor used by InboxPilot: 3%, its model 17%/); assert.doesNotMatch(files['summary.txt'], /in use/);
});
test('the same problem is counted, the worst comes first, and what you did yourself is not an error', () => {
  let now = Date.parse('2026-12-07T06:00:00Z'); const log = new HealthLog({ version: '1.0.0', now: () => now });
  for (let index = 0; index < 5; index++) { now += 86400000; log.problem('model', 'answer', new AppError('OLLAMA_OFFLINE', 'x')); }
  log.problem('window', 'ask', new TypeError('x')); for (const code of ['CANCELLED', 'PASSPHRASE_WRONG', 'LOCKED']) log.problem('service', 'x', new AppError(code, 'x'));
  const { problems, bugs } = log.publicState(); assert.equal(problems.length, 2); assert.equal(problems.find(item => item.code === 'OLLAMA_OFFLINE').count, 5); assert.equal(bugs, 1);
  assert.ok(problems.every(item => item.why && item.areaName)); assert.equal(areaOf('/api/ask'), 'ask');
  assert.equal(log.clear().problems.length, 0);
});
test('the log survives a restart and a damaged file, and tells when InboxPilot stopped suddenly', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'inboxpilot-health-')), file = join(folder, 'health.json');
  try {
    const first = new HealthLog({ file, version: '1.0.0' }); first.started(900); first.crash(new RangeError('Asha')); clean(await readFile(file, 'utf8'), 'the file');
    const second = new HealthLog({ file, version: '1.0.0' }); second.started(); assert.ok(second.publicState().problems.some(item => item.code === 'STOPPED_UNEXPECTEDLY')); second.stopped();
    const third = new HealthLog({ file, version: '1.0.0' }); third.started(); assert.equal(third.publicState().problems.find(item => item.code === 'STOPPED_UNEXPECTEDLY').count, 1); third.stopped();
    await writeFile(file, '{ not'); assert.equal(new HealthLog({ file }).publicState().problems.length, 0);
  } finally { await rm(folder, { recursive: true, force: true }); }
});
test('the page gets the state and the ZIP, while locked too, and only with this window’s key', async t => {
  const run = await world({ scan: false }), session = new Session(), health = new HealthLog({ version: '1.0.0' }), metrics = new Metrics({ platform: 'test' }), lock = { locked: true, touch() {}, stop() {}, status: () => ({ locked: true }) };
  const server = createApp({ provider: run.provider, automation: run.engine, session, health, metrics, lock }); server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { metrics.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  const base = `http://127.0.0.1:${server.address().port}`, headers = { 'Content-Type': 'application/json', 'X-App-Token': session.token }, post = (path, body = {}) => fetch(base + path, { method: 'POST', headers, body: JSON.stringify(body) });
  assert.ok([401, 403].includes((await fetch(`${base}/api/health`)).status));
  await post('/api/health/page', { file: 'ask-ui.js', line: 7, kind: 'TypeError', view: 'ask' }); assert.equal((await post('/api/ask', { text: 'x' })).status, 423);
  const state = await (await fetch(`${base}/api/health`, { headers })).json(); assert.equal(state.problems.length, 1); assert.equal(state.problems[0].areaName, 'The window');
  const live = await (await fetch(`${base}/api/health/live`, { headers })).json(); assert.ok(live.memory.used > 0 && !('total' in live.memory)); assert.equal(live.waiting, false);
  const report = await (await post('/api/health/report')).json(); assert.match(report.name, /^InboxPilot-health-\d{4}-\d\d-\d\d\.zip$/); assert.match((await open(Buffer.from(report.data, 'base64')))['summary.txt'], /ask-ui\.js:7/);
  assert.equal((await (await post('/api/health/clear')).json()).problems.length, 0);
  assert.deepEqual(cleanSettings({ theme: 'Asha', model: '' }), { modelKind: 'none' });
});
test('what fails in the version of now comes first; a problem of an earlier version is named as one', async () => {
  let now = Date.parse('2026-12-29T06:00:00Z'); const log = new HealthLog({ version: '1.0.0', now: () => now });
  for (let index = 0; index < 9; index++) { now += 300000; log.problem('scan', 'scan', new AppError('GOOGLE_OFFLINE', 'x')); }
  log.problem('google', 'new way message', new AppError('GOOGLE_API', 'x')); log.problem('google', 'new way message summary', new AppError('GOOGLE_API', 'x'));
  log.version = '1.1.0'; assert.deepEqual(log.report().lookFirst, ['Only in earlier versions, not in 1.1.0 so far: Reading your mail, GOOGLE_OFFLINE (9 times, last in 1.0.0); Google accounts, GOOGLE_API (2 times, last in 1.0.0).']);
  now += 60000; log.problem('google', 'new way message', new AppError('GOOGLE_API', 'x')); log.problem('letters', '/api/drafts/preview', new AppError('ATTACHMENT_MISSING', 'x')); log.problem('letters', '/api/drafts/update', new AppError('ATTACHMENT_MISSING', 'x'));
  const { lookFirst, problems } = log.report(); assert.equal(lookFirst.length, 3); assert.match(lookFirst[0], /^(?:Google accounts|Writing applications): /); assert.equal(lookFirst.filter(line => /resume of an application was no longer/.test(line)).length, 1, 'one line for one problem');
  assert.match(lookFirst[2], /^Only in earlier versions, not in 1\.1\.0 so far: Reading your mail, GOOGLE_OFFLINE/); assert.doesNotMatch(lookFirst[2], /GOOGLE_API/);
  assert.deepEqual(problems.map(item => item.version), ['1.1.0', '1.1.0', '1.1.0', '1.0.0', '1.0.0', '1.0.0']);
});

test('each problem that was ever reported from a PC says in plain words what happened and what to do next', () => {
  const log = new HealthLog({ version: '1.0.0' });
  for (const code of ['MAIL_CONFIRMATION', 'READ_CONFIRMATION', 'GOOGLE_OFFLINE', 'ATTACHMENT_MISSING', 'GITHUB_LIMIT', 'PORTFOLIO_EMPTY', 'SENDING_PAUSED']) log.problem('google', 'scan', new AppError(code, 'x'));
  const { problems, lookFirst } = log.report(); assert.equal(problems.length, 7);
  for (const item of problems) { assert.doesNotMatch(`${item.why} ${item.look}`, /could not finish this step|something else than|Look up this code/, item.code); }
  assert.ok(!lookFirst.some(line => /READ_CONFIRMATION|before it shows some emails|GitHub/.test(line)), 'a question of Google\'s or a used-up limit is not a fault');
});

// What a user saw on 30 December 2026: 15 kinds of problems, of which none was left in the version in use.
test('solved problems of earlier versions no longer look like problems of now, and one that comes back does', () => {
  let now = Date.parse('2026-12-29T04:00:00Z'); const log = new HealthLog({ version: '0.10.0', now: () => now });
  const old = [['0.10.0', 'profile', '/api/profile/import/github', 'GITHUB_LIMIT'], ['0.10.0', 'profile', '/api/profile/import/portfolio', 'PORTFOLIO_EMPTY'], ['0.11.0', 'letters', '/api/drafts/preview', 'ATTACHMENT_MISSING'], ['0.11.1', 'profile', '/api/profile/import/github', 'GITHUB_LIMIT'], ['0.11.1', 'sending', '/api/drafts/send', 'SENDING_PAUSED'], ['0.11.2', 'scan', 'scan', 'GOOGLE_OFFLINE'], ...['0.11.2', '0.11.4', '0.11.5', '0.11.6', '0.11.7', '0.11.8'].map(version => [version, 'google', 'new way message', 'MAIL_CONFIRMATION'])];
  for (const [version, area, action, code] of old) { now += 60000; log.version = version; log.problem(area, action, new AppError(code, 'x')); }
  for (const item of log.data.problems) if (item.code === 'GITHUB_LIMIT') item.weight = 'failure';   // as older versions noted it
  log.version = '0.11.10'; const state = log.publicState();
  assert.deepEqual([state.problems, state.outside, state.version], [[], [], '0.11.10']);
  assert.deepEqual(state.earlier.map(item => [item.code, item.count, item.solved]).sort(), [['ATTACHMENT_MISSING', 1, '0.11.1'], ['GITHUB_LIMIT', 2, '0.11.10'], ['GOOGLE_OFFLINE', 1, '0.11.10'], ['MAIL_CONFIRMATION', 6, '0.11.9'], ['PORTFOLIO_EMPTY', 1, '0.10.3']]);
  assert.ok(state.earlier.every(item => item.fix)); assert.equal(log.report().lookFirst.length, 1); assert.match(log.report().lookFirst[0], /^Solved, and not seen since: /);
  // Nothing is thrown away: the report still holds every entry.
  assert.equal(log.report().problems.length, old.length);
  now += 60000; log.problem('letters', '/api/drafts/preview', new AppError('ATTACHMENT_MISSING', 'x'));
  const again = log.publicState(); assert.deepEqual(again.problems.map(item => [item.code, item.solved]), [['ATTACHMENT_MISSING', '']]); assert.ok(!again.earlier.some(item => item.code === 'ATTACHMENT_MISSING'));
  // Seen in a version that should have been free of it: not called solved later either.
  log.version = '0.12.0'; assert.equal(log.publicState().earlier.find(item => item.code === 'ATTACHMENT_MISSING').solved, '');
});
test('a PC without internet and a used-up limit stand apart from what InboxPilot did wrong', () => {
  const log = new HealthLog({ version: '1.0.0' }), lost = code => new TypeError('fetch failed', { cause: Object.assign(new Error('x'), { code }) });
  log.problem('scan', '/api/scan', unreachable('GOOGLE_OFFLINE', 'x', lost('ENOTFOUND'))); log.problem('ask', '/api/ask', unreachable('CLOUD_NETWORK', 'x', lost('ENETUNREACH'))); log.problem('profile', '/api/profile/import/github', new AppError('GITHUB_LIMIT', 'x'));
  log.problem('scan', 'scan', unreachable('GOOGLE_OFFLINE', 'x', lost('ECONNRESET')));
  const { problems, outside, failures } = log.publicState(); assert.deepEqual(problems.map(item => item.code), ['GOOGLE_OFFLINE']); assert.equal(failures, 1);
  assert.deepEqual(outside.map(item => item.code).sort(), ['GITHUB_LIMIT', 'NO_CONNECTION', 'NO_CONNECTION']);
  assert.ok(!log.report().lookFirst.some(line => /internet connection|GitHub/.test(line)));
});
test('the page says that nothing went wrong now, and folds away what is solved', async () => {
  const at = '2026-12-29T09:54:12.033Z', solved = { id: 'a', areaName: 'Google accounts', code: 'MAIL_CONFIRMATION', why: 'Why.', count: 9, last: at, weight: 'failure', solved: '0.11.9', fix: 'Fixed.' };
  const show = async state => {
    const tab = await browser(path => path === '/api/health' ? { since: at, version: '0.11.10', problems: [], outside: [], earlier: [], times: {}, ...state } : {}); for (const file of ['app.js', 'health-ui.js']) await tab.run(file);
    let folded = []; tab.element('health-past').replaceChildren = (...parts) => { folded = parts; }; tab.page.document.dispatchEvent({ type: 'view-shown', detail: 'health' }); await new Promise(resolve => setTimeout(resolve, 10));
    return [tab.element('health-summary').textContent, folded.length];
  };
  assert.deepEqual(await show({ earlier: [solved] }), ['Nothing went wrong in the version you use now, 0.11.10.', 1]);
  assert.deepEqual(await show({}), ['Nothing went wrong in the version you use now, 0.11.10.', 0]);
  assert.deepEqual(await show({ problems: [{ ...solved, solved: '', fix: '' }], outside: [solved], earlier: [solved] }), ['1 kind of problem in the version you use now, 0.11.10, the most important first.', 2]);
});
test('many reports become one list, the problem most people have first', async () => {
  const { asText, readReports } = await import('../scripts/read-health-reports.mjs'), folder = await mkdtemp(join(tmpdir(), 'inboxpilot-reports-'));
  try {
    for (let person = 0; person < 3; person++) { const log = new HealthLog({ version: '1.0.0' }); if (person) log.problem('google', 'scan', new AppError('GOOGLE_OFFLINE', 'x')); else for (let index = 0; index < 20; index++) log.problem('calendar', 'event', new AppError('GOOGLE_TIMEOUT', 'x')); log.time('answer', 1000 * (person + 1)); await writeFile(join(folder, `${person}.zip`), log.zip({})); }
    await writeFile(join(folder, 'other.zip'), 'no zip');
    const text = asText(await readReports(folder)), rows = text.split('\n').filter(line => /\d of 3/.test(line));
    assert.match(text, /^# 3 health reports/); assert.match(text, /Not read: other\.zip/); assert.equal(rows.length, 2); assert.match(rows[0], /2 of 3/); assert.match(text, /An answer of the model \| 3 \| 2\.0 s \| 3\.0 s/);
  } finally { await rm(folder, { recursive: true, force: true }); }
});
test('the report is a file to share yourself: no page sends you to another site for it', async () => {
  const { readFile } = await import('node:fs/promises'), page = await readFile(new URL('../public/index.html', import.meta.url), 'utf8'), health = page.slice(page.indexOf('id="health-view"'));
  assert.doesNotMatch(health, /href=|GitHub/i); assert.match(health, /Downloads folder/); assert.match(health, /Save health report/);
});
