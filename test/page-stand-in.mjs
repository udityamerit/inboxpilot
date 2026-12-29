import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

// The page's own files in a stand-in for the browser: every element exists, and every request is written down.
// `saved` is what the page kept on this PC (localStorage).
export async function browser(answer = () => ({}), saved = {}) {
  const asked = [], listeners = {}, elements = new Map();
  const anything = () => { const own = {}, self = new Proxy(function () {}, { get: (_, key) => key in own ? own[key] : key === Symbol.toPrimitive ? () => '' : key === Symbol.iterator ? function* () {} : key === 'then' ? undefined : (own[key] = anything()), set: (_, key, value) => { own[key] = value; return true; }, apply: () => anything(), construct: () => anything() }); return self; };
  const listen = (type, run) => { (listeners[type] ||= []).push(run); };
  const document = { addEventListener: listen, dispatchEvent: event => { for (const run of listeners[event.type] || []) run(event); }, getElementById: id => { if (!elements.has(id)) elements.set(id, anything()); return elements.get(id); }, createElement: anything, createTextNode: anything, querySelector: anything, querySelectorAll: () => [], body: anything(), documentElement: anything(), activeElement: null, hidden: false, readyState: 'interactive' };
  const store = { getItem: key => saved[key] ?? null, setItem: (key, value) => { saved[key] = String(value); }, removeItem: key => { delete saved[key]; } };
  const context = { document, addEventListener: listen, location: { hash: '', pathname: '/', search: '' }, history: { replaceState() {} }, sessionStorage: store, localStorage: store, navigator: anything(), matchMedia: anything(), inboxpilotSession: 'test', appTheme: anything(), performance, console, URL, URLSearchParams, AbortSignal, AbortController, Event, CustomEvent, Intl, Option: anything(), setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, requestAnimationFrame: () => 0, fetch: async path => { asked.push(path); return { ok: true, status: 200, json: async () => answer(path) }; } };
  context.window = context.self = context.globalThis = context; vm.createContext(context);
  const run = async file => vm.runInContext(await readFile(new URL(`../public/${file}`, import.meta.url), 'utf8'), context, { filename: file });
  return { asked, run, saved, page: context, ready: () => document.dispatchEvent({ type: 'DOMContentLoaded' }), element: id => document.getElementById(id) };
}
