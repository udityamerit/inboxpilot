import test from 'node:test';
import assert from 'node:assert/strict';
import { browser } from './page-stand-in.mjs';

// What the update bar says in each state. InboxPilot 0.4.1 is open and 0.4.2 is out.
const MB = 1024 ** 2;
const state = (changes = {}) => ({ current: '0.4.1', latest: '0.4.2', available: true, canInstall: true, kind: 'installer', size: 94 * MB, received: 0, phase: '', installAt: '', installError: '', installRequested: false, auto: false, postponed: false, updated: '', unfinished: '', checkedAt: '2026-01-05T09:00:00Z', downloadUrl: 'https://github.com/example/file', pageUrl: 'https://github.com/example', ...changes });
async function bar(changes, saved = {}) {
  const tab = await browser(() => ({}), saved); await tab.run('app.js');
  const show = next => { tab.page.renderUpdate(state(next)); const of = id => tab.element(id); return { hidden: of('update-bar').hidden, title: of('update-title').textContent, copy: of('update-copy').textContent, button: of('update-install').hidden ? '' : of('update-install').textContent, error: of('update-error').hidden ? '' : of('update-error').textContent, link: !of('update-download').hidden }; };
  return { ...show(changes), show, tab, saved };
}

test('every step names the version that is open, and says when the new one is there', async () => {
  const steps = { offered: {}, downloading: { phase: 'downloading', received: 38 * MB, installRequested: true }, ready: { phase: 'ready' }, soon: { phase: 'ready', auto: true, installAt: new Date(Date.now() + 60_000).toISOString() }, installing: { phase: 'installing' }, unfinished: { unfinished: '0.4.2', received: 38 * MB } };
  for (const [step, changes] of Object.entries(steps)) {
    const { copy, hidden } = await bar(changes);
    assert.equal(hidden, false, step);
    assert.match(copy, /You still have version 0\.4\.1\./, step);
    assert.match(copy, /opens again(?: in a moment)?\. Only then do you have version 0\.4\.2\./, step);
  }
  const { title, copy } = await bar(steps.downloading);
  assert.equal(title, 'Downloading InboxPilot 0.4.2');
  assert.match(copy, /^40% of 94 MB\. .*Keep InboxPilot open/);
});

test('an update that was cut off is told right after InboxPilot opens, with Continue', async () => {
  // Before the first look for updates only the part on this PC is known.
  const early = await bar({ latest: '', available: false, kind: '', size: 0, downloadUrl: '', checkedAt: '', unfinished: '0.4.2', received: 38 * MB });
  assert.deepEqual([early.hidden, early.title, early.button, early.link], [false, 'The update was not finished', 'Continue', false]);
  assert.match(early.copy, /You still have version 0\.4\.1\. Version 0\.4\.2 is not installed yet\. Choose Continue: InboxPilot downloads the rest/);
  assert.match(early.show({ unfinished: '0.4.2', received: 38 * MB }).copy, /38 of 94 MB are here already\./);
  assert.match(early.show({ unfinished: '0.4.2', received: 38 * MB, auto: true, checkedAt: '' }).copy, /goes on with it by itself in a moment/);
  const failed = early.show({ unfinished: '0.4.2', received: 38 * MB, installError: 'The update could not be downloaded.' });
  assert.deepEqual([failed.title, failed.button, failed.error, failed.link], ['The update was not finished', 'Continue', 'The update could not be downloaded.', true]);
  assert.equal(early.show({ phase: 'downloading', installRequested: true, received: 38 * MB }).title, 'Downloading InboxPilot 0.4.2');
  assert.equal(early.show({ latest: '0.4.1', available: false }).hidden, true);
});

test('Later puts off an update, but not the word that its download was cut off', async () => {
  const cut = { unfinished: '0.4.2', received: 38 * MB }, { show, tab } = await bar({ phase: 'downloading', installRequested: true });
  await tab.element('update-later').onclick();
  assert.equal(show({}).hidden, true, 'put off as before');
  assert.equal(show(cut).hidden, false);
  await tab.element('update-later').onclick();
  assert.equal(show(cut).hidden, true, 'Later on the unfinished update counts too');
  assert.equal(show({ ...cut, latest: '0.4.3', unfinished: '' }).hidden, false, 'a newer version is offered');
});
