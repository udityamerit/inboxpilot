import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const site = join(root, 'site');
const page = () => readFile(join(site, 'index.html'), 'utf8');

test('the download page uses the app\'s own logo and icon', async () => {
  for (const file of ['icon.svg', 'logo.svg']) {
    assert.equal(await readFile(join(site, file), 'utf8'), await readFile(join(root, 'public', file), 'utf8'), `site/${file} differs from public/${file}`);
  }
});

test('the download page works under its content security policy', async () => {
  const html = await page();
  assert.match(html, /http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'/);
  assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)[^>]*>/, 'inline script');
  assert.doesNotMatch(html, /<style[\s>]/, 'inline style element');
  assert.doesNotMatch(html, /\sstyle=/, 'style attribute');
  assert.doesNotMatch(html, /\son[a-z]+=/i, 'inline event handler');
});

test('every file the download page refers to exists, and downloads come from the releases repository', async () => {
  const html = await page();
  const local = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(match => match[1])
    .filter(url => !/^(https?:|inboxpilot:|#|\.\/$)/.test(url));
  assert.ok(local.length >= 4);
  for (const file of local) assert.ok(existsSync(join(site, file)), `missing site/${file}`);
  assert.match(html, /id="download" href="https:\/\/github\.com\/udityamerit\/inboxpilot-releases\/releases\/latest"/);
  assert.match(html, /id="open-app" href="inboxpilot:\/\/open"/);
  const script = await readFile(join(site, 'site.js'), 'utf8');
  for (const id of [...script.matchAll(/\$\('([a-z-]+)'\)/g)].map(match => match[1])) assert.match(html, new RegExp(`id="${id}"`), `site.js uses #${id}`);
});

test('the deployed page is tied to its own styles and script, so a browser never mixes two versions', async () => {
  const html = await page(), workflow = await readFile(join(root, '.github', 'workflows', 'pages.yml'), 'utf8');
  const loaded = [...html.matchAll(/<(?:link rel="stylesheet" href|script src)="([^"]+)"/g)].map(match => match[1]);
  assert.ok(loaded.length >= 2);
  const stamped = workflow.match(/for file in ([^;]+);/)[1].split(' ');
  assert.deepEqual(loaded.toSorted(), stamped.toSorted(), 'every style and script the page loads is stamped in pages.yml');
});
