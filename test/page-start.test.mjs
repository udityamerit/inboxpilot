import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { browser } from './page-stand-in.mjs';

const page = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
const files = [...page.matchAll(/<script src="\/([\w-]+\.js)" defer><\/script>/g)].map(match => match[1]);
const pause = () => new Promise(resolve => setTimeout(resolve, 20));

test('nothing is asked for before every file of the page has run, so no part is left empty', async () => {
  assert.equal(files[0], 'app.js'); assert.ok(files.includes('profile-ui.js') && files.length > 5);
  const tab = await browser();
  // The last files arrive late, as they do right after an update.
  for (const file of files) { await tab.run(file); await pause(); assert.deepEqual(tab.asked, [], `asked for data after ${file}`); }
  tab.ready(); await pause();
  assert.ok(tab.asked.includes('/api/session'), 'the page starts once all files have run');
});

test('a form that was not filled yet cannot be saved over your details', async () => {
  const tab = await browser(); for (const file of files) await tab.run(file);
  for (const id of ['save-profile', 'hub-save', 'save-schedule']) assert.equal(tab.element(id).disabled, true, id);
});
