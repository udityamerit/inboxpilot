import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

const page = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
const files = [...page.matchAll(/<script src="\/([\w-]+\.js)" defer><\/script>/g)].map(match => match[1]);
const pause = () => new Promise(resolve => setTimeout(resolve, 20));

// The page's own files in a stand-in for the browser: every element exists, and every request is written down.
async function browser(answer = () => ({})) {
  const asked = [], listeners = {}, elements = new Map();
  const anything = () => { const own = {}, self = new Proxy(function () {}, { get: (_, key) => key in own ? own[key] : key === Symbol.toPrimitive ? () => '' : key === Symbol.iterator ? function* () {} : key === 'then' ? undefined : (own[key] = anything()), set: (_, key, value) => { own[key] = value; return true; }, apply: () => anything(), construct: () => anything() }); return self; };
  const listen = (type, run) => { (listeners[type] ||= []).push(run); };
  const document = { addEventListener: listen, dispatchEvent: event => { for (const run of listeners[event.type] || []) run(event); }, getElementById: id => { if (!elements.has(id)) elements.set(id, anything()); return elements.get(id); }, createElement: anything, createTextNode: anything, querySelector: anything, querySelectorAll: () => [], body: anything(), documentElement: anything(), activeElement: null, hidden: false, readyState: 'interactive' };
  const store = { getItem: () => null, setItem() {}, removeItem() {} };
  const context = { document, addEventListener: listen, location: { hash: '', pathname: '/', search: '' }, history: { replaceState() {} }, sessionStorage: store, localStorage: store, navigator: anything(), matchMedia: anything(), inboxpilotSession: 'test', appTheme: anything(), performance, console, URL, URLSearchParams, AbortSignal, AbortController, Event, CustomEvent, Intl, Option: anything(), setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, requestAnimationFrame: () => 0, fetch: async path => { asked.push(path); return { ok: true, status: 200, json: async () => answer(path) }; } };
  context.window = context.self = context.globalThis = context; vm.createContext(context);
  const run = async file => vm.runInContext(await readFile(new URL(`../public/${file}`, import.meta.url), 'utf8'), context, { filename: file });
  return { asked, run, ready: () => document.dispatchEvent({ type: 'DOMContentLoaded' }), element: id => document.getElementById(id) };
}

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
