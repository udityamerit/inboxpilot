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

test('the menu stays in view while the page scrolls, and each of its links leads to a section', async () => {
  const html = await page(), style = await readFile(join(site, 'style.css'), 'utf8');
  assert.match(style, /\.site-header \{[^}]*position: sticky; top: 0;/);
  assert.match(style, /main :is\(section, [^)]*\) \{ scroll-margin-top: calc\(var\(--header\) \+ 1px\); \}/, 'a section does not start behind the header');
  const menu = html.match(/<nav id="menu" aria-label="Site" popover>([\s\S]*?)<\/nav>/)[1];
  const sections = [...menu.matchAll(/href="#([^"]+)"/g)].map(match => match[1]);
  assert.ok(sections.length >= 5);
  for (const id of sections) assert.match(html, new RegExp(`<section id="${id}"`), `the menu leads to #${id}`);
});

test('on a narrow screen a menu button opens every link', async () => {
  const html = await page(), style = await readFile(join(site, 'style.css'), 'utf8'), script = await readFile(join(site, 'site.js'), 'utf8');
  assert.match(html, /<button class="menu-button" type="button" popovertarget="menu" aria-label="Menu">/);
  assert.match(style, /@media \(max-width: 900px\) \{\s+\.menu-button \{ display: grid; \}/);
  assert.match(script, /matchMedia\('\(max-width: 900px\)'\)/, 'site.js and style.css switch at the same width');
  assert.doesNotMatch(style, /nav a[^{,]*\{ display: none/, 'no link is left out of the menu');
});

test('the demo video plays on the page, and its parts and links lead to a moment in it', async () => {
  const html = await page();
  const [, file, poster] = html.match(/<video id="demo-video" src="([^"]+)" poster="([^"]+)"[^>]* controls preload="none"/);
  assert.match(html, /media-src 'self'/, 'the content security policy blocks the video');
  assert.ok(existsSync(join(site, poster)), `missing site/${poster}`);
  const video = await readFile(join(site, file));
  assert.ok(video.indexOf('moov') < video.indexOf('mdat'), 'the video starts only after all of it has loaded');
  // The length is in the mvhd box: its time scale and duration follow the version, the flags and two dates.
  const header = video.indexOf('mvhd') + 4, length = video.readUInt32BE(header + 16) / video.readUInt32BE(header + 12);
  const parts = [...html.matchAll(/data-at="([\d.]+)">[^<]+ <small>(\d+):(\d\d)<\/small>/g)];
  assert.ok(parts.length >= 5);
  let before = -1;
  for (const [, at, minutes, seconds] of parts) {
    assert.equal(Math.floor(at), minutes * 60 + Number(seconds), 'the time shown is the time it goes to');
    assert.ok(Number(at) > before && Number(at) < length, `${at} is in order and within the video`);
    before = Number(at);
  }
  const moments = parts.map(part => part[1]), links = [...html.matchAll(/href="#demo" data-demo="([\d.]+)"/g)];
  assert.ok(links.length >= 2);
  for (const [, at] of links) assert.ok(moments.includes(at), `a link goes to ${at}, where no part begins`);
});

test('the deployed page is tied to its own styles and script, so a browser never mixes two versions', async () => {
  const html = await page(), workflow = await readFile(join(root, '.github', 'workflows', 'pages.yml'), 'utf8');
  const loaded = [...html.matchAll(/<(?:link rel="stylesheet" href|script src)="([^"]+)"/g)].map(match => match[1]);
  assert.ok(loaded.length >= 2);
  const stamped = workflow.match(/for file in ([^;]+);/)[1].split(' ');
  assert.deepEqual(loaded.toSorted(), stamped.toSorted(), 'every style and script the page loads is stamped in pages.yml');
});
