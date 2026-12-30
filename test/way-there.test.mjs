// What you click takes you to its result, also when that stands somewhere else on the page or on another one.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { browser } from './page-stand-in.mjs';
import { PAGES } from '../src/agent/actions.mjs';
import { SETTINGS } from '../src/agent/settings.mjs';
import { noticeLine } from '../src/server.mjs';

const root = fileURLToPath(new URL('..', import.meta.url)), html = readFileSync(join(root, 'public/index.html'), 'utf8');
// Every id with the page it stands on.
const pageOf = new Map(); { let view = ''; for (const [, section, id] of html.matchAll(/<section id="(\w+)-view"|\bid="([^"]+)"/g)) { if (section) view = section; else pageOf.set(id, view); } }
const value = (tab, code) => vm.runInContext(code, tab.page);
const pause = () => new Promise(resolve => setTimeout(resolve, 5));

// The page with real positions: `top` says where a part stands in a window 800 high, and `went` lists where you were taken.
async function page({ files = ['app.js'], answer = () => ({}), view = 'automation', tops = {} } = {}) {
  const tab = await browser(answer), went = [], shown = [];
  tab.page.innerHeight = 800;
  for (const file of files) await tab.run(file);
  for (const id of new Set([...Object.values(value(tab, 'PAGE_NAMES')), 'ask', 'ats', 'health'])) tab.element(`${id}-view`).hidden = id !== view;
  const place = (id, top = 0, height = 100) => { const part = tab.element(id); part.hidden = false; part.matches = () => false; part.contains = () => false; part.focus = () => went.push(id); part.getBoundingClientRect = () => ({ top, bottom: top + height, height }); part.scrollIntoView = () => went.push(`${id} scrolled`); return part; };
  for (const [id, top] of Object.entries(tops)) place(id, top);
  const show = tab.page.showView; tab.page.showView = next => { shown.push(next); show(next); };
  const toast = () => ({ text: tab.element('notification-text').textContent, button: tab.element('notification-go').hidden ? '' : tab.element('notification-go').textContent });
  return { ...tab, tab, went, shown, place, toast, press: () => tab.element('notification-go').onclick() };
}
const offer = (changes = {}) => ({ current: '0.4.1', latest: '0.4.2', available: true, canInstall: true, kind: 'installer', size: 94 * 1024 ** 2, received: 0, phase: '', installAt: '', installError: '', installRequested: false, auto: false, updated: '', unfinished: '', downloadUrl: '', pageUrl: '', ...changes });

test('Check for updates closes the menu and takes you to the update, whatever it is doing', async () => {
  for (const [state, title] of [[{}, 'InboxPilot 0.4.2 is available.'], [{ phase: 'downloading', received: 1 }, 'Downloading InboxPilot 0.4.2.'], [{ phase: 'ready' }, 'InboxPilot 0.4.2 is ready to install.'], [{ phase: 'installing' }, 'Installing InboxPilot 0.4.2.'], [{ unfinished: '0.4.2', received: 1 }, 'The update was not finished.'], [{ canInstall: false, kind: 'zip' }, 'InboxPilot 0.4.2 is available.']]) {
    const run = await page({ answer: () => offer(state), tops: { 'update-bar': -2000 } });
    run.element('settings-menu').hidden = false;
    await run.element('check-updates').onclick.call(run.element('check-updates'));
    assert.deepEqual([run.went.slice(0, 2), run.element('settings-menu').hidden, run.toast().text], [['update-bar', 'update-bar scrolled'], true, title]);
  }
});

test('with nothing to update you stay where you are, and are told so', async () => {
  const run = await page({ answer: () => offer({ latest: '0.4.1', available: false }), tops: { 'update-bar': -2000 } });
  run.element('settings-menu').hidden = false;
  await run.element('check-updates').onclick.call(run.element('check-updates'));
  assert.deepEqual([run.went, run.element('settings-menu').hidden, run.toast()], [[], false, { text: 'You have the latest version (0.4.1).', button: '' }]);
  const failed = await page({ answer: () => offer({ latest: '', available: false, error: 'Could not check for updates.' }), tops: { 'update-bar': -2000 } });
  await failed.element('check-updates').onclick.call(failed.element('check-updates'));
  assert.deepEqual([failed.went, failed.toast().text], [[], 'Could not check for updates.']);
});

test('turning on automatic updates shows the download that starts', async () => {
  const run = await page({ answer: () => offer({ auto: true, phase: 'downloading' }), tops: { 'update-bar': -2000 } });
  await run.page.setAutoUpdate(true); assert.ok(run.went.includes('update-bar scrolled'));
  const off = await page({ answer: () => offer(), tops: { 'update-bar': -2000 } });
  await off.page.setAutoUpdate(false); assert.deepEqual(off.went, []);
});

test('a step the update takes by itself never moves the page: it is told once, with a button', async () => {
  const run = await page({ tops: { 'update-bar': -2000 } }), step = state => { run.element('notification-text').textContent = ''; run.page.renderUpdate(offer(state)); return run.toast().text; };
  assert.equal(step({}), '', 'nothing is said when InboxPilot opens');
  assert.equal(step({ phase: 'downloading', auto: true }), 'Downloading InboxPilot 0.4.2.');
  assert.equal(step({ phase: 'downloading', auto: true, received: 5 * 1024 ** 2 }), '', 'once for each step');
  assert.match(step({ phase: 'ready', auto: true, installAt: new Date(Date.now() + 60000).toISOString() }), /^InboxPilot 0\.4\.2 installs in /);
  assert.deepEqual([run.went, run.toast().button], [[], 'Show it']);
  run.press(); assert.deepEqual(run.went, ['update-bar', 'update-bar scrolled']);
  run.place('update-bar', 90); assert.equal(step({ phase: 'installing' }), '', 'the bar in front of you says it already');
});

test('a page opens at its beginning, and a part that is in front of you is not moved', async () => {
  const run = await page({ tops: { seen: 200, below: 2500 } });
  run.page.document.documentElement.scrollTop = 1800; run.page.showView('profile');
  assert.equal(run.page.document.documentElement.scrollTop, 0);
  run.page.bringIntoView('seen'); run.page.bringIntoView('below');
  assert.deepEqual(run.went, ['seen', 'below', 'below scrolled']);
});

test('a message that names another page has a button that opens it on the right part', async () => {
  const run = await page({ tops: { 'accounts-list': 1500, 'schedule-model': 1500 } });
  run.page.notify('Google did not allow this. Choose Connect again under Accounts & schedules and tick every permission.', true);
  assert.equal(run.toast().button, 'Open Accounts & schedules'); run.press();
  assert.deepEqual([run.shown, run.went], [['accounts'], ['accounts-list', 'accounts-list scrolled']]);
  // On that page already: only the way to the part.
  run.page.notify('Choose a model for scanning under Accounts & schedules first.', true); assert.equal(run.toast().button, 'Show it'); run.press();
  assert.deepEqual([run.shown, run.went.at(-1)], [['accounts'], 'schedule-model scrolled']);
  for (const text of ['Saved.', 'Applications are now manual. Each one waits for you.', 'The lowest fit shown in Ask is a whole number from 0 to 100.', 'Your profile is confirmed.']) { run.page.notify(text); assert.equal(run.toast().button, '', text); }
});

test('every message of the service that sends you to a page leads to that page', async () => {
  const run = await page({ view: 'health' }), sources = readdirSync(join(root, 'src'), { recursive: true }).map(String).filter(name => name.endsWith('.mjs')).map(name => readFileSync(join(root, 'src', name), 'utf8')).join('\n');
  let count = 0;
  for (const [, text] of sources.matchAll(/new AppError\('[A-Z_]+', ?(?:[^'`]{0,60}\? ?)?['`]([^'`]+)['`]/g)) {
    const named = Object.entries(PAGES).filter(([page]) => page !== 'ask').find(([, name]) => new RegExp(`\\b(?:under|in|on) ${name}`).test(text)); if (!named) continue;
    count++; assert.equal(run.page.wayFrom(text)?.label, `Open ${named[1]}`, text);
  }
  assert.ok(count > 8, `${count} messages lead somewhere`);
});

test('every place a message or a setting leads to exists, on the page it names', async () => {
  const run = await page({ files: ['app.js', 'automation-ui.js', 'commands-ui.js'] });
  assert.deepEqual({ ...value(run.tab, 'PAGE_NAMES') }, Object.fromEntries(Object.entries(PAGES).filter(([id]) => Object.values(value(run.tab, 'PAGE_NAMES')).includes(id)).map(([id, name]) => [name, id])));
  for (const [view, parts] of Object.entries(value(run.tab, 'PAGE_PARTS'))) for (const [, id] of parts) assert.equal(pageOf.get(id), view, id);
  // The voice switch and Pause all sending are the only ones that do not stand in a page of their own name.
  const fields = run.page.settingFields; for (const { key, page: view } of SETTINGS) if (view) { assert.ok(pageOf.has(fields[key]), `no field for ${key}`); if (key !== 'sending') assert.equal(pageOf.get(fields[key]), view, key); }
});

test('a Windows notification opens what it is about, once your data is there', async () => {
  const opened = [], listeners = {}, tab = await browser();
  tab.page.chrome = { webview: { postMessage() {}, addEventListener: (_, run) => { listeners.message = run; } } };
  await tab.run('app.js'); for (const type of ['open-place', 'open-application', 'app-activated']) tab.page.document.addEventListener(type, event => opened.push([type, event.detail]));
  const id = 'a'.repeat(32), application = '12345678-1234-1234-1234-123456789abc';
  for (const data of [`show:email-${id}`, `application:${application}`, 'show:update', 'show:../x', 'show:email-<b>', 'application:x']) listeners.message({ data });
  await pause(); assert.deepEqual(opened, [], 'it waits for your data');
  tab.page.document.dispatchEvent({ type: 'session-ready' }); await pause();
  assert.deepEqual(opened, [['open-place', `email-${id}`], ['open-application', application], ['open-place', 'update']]);
});

test('the line for the desktop app says what a notification is about, and nothing that could break it', () => {
  const parts = about => noticeLine('A title', 'Some text', about).trimEnd().split(':').slice(3);
  assert.deepEqual(parts(), []); assert.deepEqual(parts({ place: 'update' }), ['update']); assert.deepEqual(parts({ place: `email-${'a'.repeat(32)}` }), [`email-${'a'.repeat(32)}`]);
  assert.deepEqual(parts({ draftId: 'd1', cancel: true, place: 'update' }), ['d1', 'cancel']);
  assert.deepEqual(parts({ place: 'a:b\n' }), []);
});

test('when GitHub allows no more requests, your click still counts: the projects are read by themselves later', async () => {
  const again = Date.now() + 20 * 60000, limit = { error: { code: 'GITHUB_LIMIT', message: 'x', again } }, found = { source: { name: 'x' }, notes: [], sections: [], changes: [{ id: '1', kind: 'add', label: 'Projects', field: 'skills', proposed: 'x' }] };
  let answer = limit; const timers = [], tab = await browser();
  tab.page.setTimeout = (run, ms) => { timers.push({ run, ms }); return timers.length; };
  const asked = []; tab.page.fetch = async path => { asked.push(path); return { ok: !answer.error, status: answer.error ? 429 : 200, json: async () => answer }; };
  for (const file of ['app.js', 'automation-ui.js', 'profile-ui.js']) await tab.run(file);
  tab.page.loadAutomation = async () => {}; tab.element('profile-view').hidden = true; tab.element('hub-github').value = 'asha-synthetic';
  const reads = () => asked.filter(path => path === '/api/profile/import/github').length, wait = () => timers.filter(timer => timer.ms > 60000).at(-1), text = () => tab.element('notification-text').textContent;
  tab.element('hub-github-read').onclick.call(tab.element('hub-github-read')); await pause();
  assert.equal(reads(), 1); assert.match(text(), /InboxPilot reads your projects by itself then/); assert.ok(Math.abs(wait().ms - 20 * 60000) < 10000);
  // Still used up when the time has come: it waits again, without another message.
  tab.element('notification-text').textContent = ''; answer = { error: { ...limit.error, again: Date.now() + 40 * 60000 } }; const first = wait(); first.run(); await pause();
  assert.equal(reads(), 2); assert.notEqual(wait(), first); assert.equal(text(), '');
  answer = found; wait().run(); await pause();
  assert.equal(reads(), 3); assert.match(text(), /Your projects from GitHub are here/); assert.equal(tab.element('notification-go').textContent, 'Open Profile & resumes'); assert.equal(tab.element('hub-review-panel').hidden, false);
});
