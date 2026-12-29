// Many portfolio pages are built with React, Vue or similar. Without a browser such a page is an empty frame: its words are
// in the page's own script files, as plain data ({ title: "…", summary: "…", tech: […], github: "…" }). This reads that data
// as text. Nothing from the page is ever run.

const MAX_DEPTH = 8, MAX_ITEMS = 400, MAX_TEXT = 4000;
const ESCAPES = { n: '\n', t: ' ', r: '', b: '', f: '', v: ' ', 0: '' };
const NAME = /[A-Za-z_$][\w$]*/y, NUMBER = /-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/iy, REFERENCE = /[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*/y, SPACE = /(?:\s|\/\*[\s\S]*?\*\/)*/y;

// Reads one data value at a place in a script. Returns undefined for anything that is code and not data.
class Reader {
  constructor(text) { this.text = text; this.at = 0; }
  take(pattern) { pattern.lastIndex = this.at; const match = pattern.exec(this.text); if (!match) return null; this.at = pattern.lastIndex; return match[0]; }
  space() { this.take(SPACE); }
  string() {
    const { text } = this, quote = text[this.at]; let out = '', at = this.at + 1;
    for (; at < text.length; at++) {
      const letter = text[at];
      if (letter === quote) { this.at = at + 1; return out; }
      if (quote === '`' && letter === '$' && text[at + 1] === '{' || quote !== '`' && letter === '\n' || out.length > MAX_TEXT * 5) return undefined;
      if (letter !== '\\') { out += letter; continue; }
      const next = text[++at], code = next === 'u' ? text.slice(at + 1).match(/^(?:\{([\da-f]{1,6})\}|([\da-f]{4}))/i) : next === 'x' ? text.slice(at + 1, at + 3).match(/^()([\da-f]{2})$/i) : null;
      if (code) { const point = parseInt(code[1] || code[2], 16); if (point > 0x10ffff) return undefined; out += String.fromCodePoint(point); at += code[0].length; } else out += ESCAPES[next] ?? next;
    }
    return undefined;
  }
  value(depth = 0) {
    this.space(); const letter = this.text[this.at];
    if (depth > MAX_DEPTH) return undefined;
    if (letter === '"' || letter === "'" || letter === '`') return this.string();
    if (letter === '{') return this.object(depth);
    if (letter === '[') return this.array(depth);
    if (letter === '!') { const flag = this.text[this.at + 1]; if (flag !== '0' && flag !== '1') return undefined; this.at += 2; return flag === '0'; }
    if (this.take(NUMBER) !== null) return this.ends() ? null : undefined;
    // The name of something else in the script (icon: Rocket, href: links.blog): data all the same, only not known here.
    return this.take(REFERENCE) !== null && this.ends() ? null : undefined;
  }
  ends() { this.space(); return /[,}\]]/.test(this.text[this.at] || ''); }
  array(depth) {
    const items = []; this.at++;
    for (;;) {
      this.space(); if (this.text[this.at] === ']') { this.at++; return items; }
      const item = this.value(depth + 1); if (item === undefined || items.length > MAX_ITEMS) return undefined;
      items.push(item); this.space();
      if (this.text[this.at] === ',') this.at++; else if (this.text[this.at] !== ']') return undefined;
    }
  }
  object(depth) {
    const item = {}; this.at++;
    for (;;) {
      this.space(); if (this.text[this.at] === '}') { this.at++; return item; }
      const quoted = /["']/.test(this.text[this.at] || ''), key = quoted ? this.string() : this.take(NAME); if (!key) return undefined;
      this.space(); if (this.text[this.at] !== ':') return undefined;
      this.at++; const value = this.value(depth + 1); if (value === undefined) return undefined;
      Object.defineProperty(item, key, { value, enumerable: true, configurable: true, writable: true }); this.space();
      if (this.text[this.at] === ',') this.at++; else if (this.text[this.at] !== '}') return undefined;
    }
  }
}

// Every piece of data in a script, each once, the outermost first. A script made to waste time is left after a second.
export function dataIn(script) {
  const text = String(script || ''), found = [], until = Date.now() + 1000, start = /[[{]\s*(?=[{["'A-Za-z_$])/g;
  for (let match; Date.now() < until && (match = start.exec(text));) {
    const reader = new Reader(text); reader.at = match.index;
    const value = reader.value();
    if (value !== undefined && (Array.isArray(value) ? value.length : Object.keys(value).length > 1)) { found.push(value); start.lastIndex = reader.at; }
    else start.lastIndex = match.index + 1;
  }
  return found;
}

// Words written straight into the page's parts, in their order: jsx("h2", { className: "…", children: "Projects" }).
const PART = /\(\s*["'`](h[1-6]|p|li)["'`]\s*,\s*(?:null|\{)/g;
function writtenIn(script) {
  const text = String(script || ''), out = [], marks = { h1: '## ', h2: '## ', h3: '### ', h4: '### ', h5: '### ', h6: '### ', li: '- ', p: '' };
  for (const match of text.matchAll(PART)) {
    const reader = new Reader(text), rest = text.slice(match.index + match[0].length, match.index + match[0].length + 600), inside = rest.match(/^[^{}()]*?\bchildren\s*:\s*\[?\s*(?=["'`])/) || rest.match(/^[^{}()]*\}?\s*,\s*(?=["'`])/);
    if (!inside) continue;
    reader.at = match.index + match[0].length + inside[0].length;
    const words = clean(reader.string() || ''), heading = match[1][0] === 'h';
    if (heading ? named(words) : prose(words, match[1] === 'li' ? 1 : 4)) out.push('', marks[match[1]] + words);
  }
  return out.length > 3 ? out.join('\n').trim() : '';
}

// ---------- From data to a profile ----------
const words = value => value.split(/\s+/).filter(Boolean).length;
const clean = value => String(value).replace(/<[^>]{1,200}>/g, ' ').replace(/\s+/g, ' ').trim();
const CODE = /[{}=<>\\]|;\S|;$|\bfunction\s*\(|https?:\/\/\S+$/;
// Names of styles ("grid h-11 rounded-xl hover:bg-white") are mostly small words with a dash or a colon in them.
const styling = value => { const parts = value.trim().split(/\s+/); return !/^\p{Lu}/u.test(value.trim()) && parts.filter(part => /^[a-z0-9]+[-:][a-z0-9[(#]/.test(part)).length / parts.length > .34; };
const prose = (value, least = 5) => typeof value === 'string' && value.length <= MAX_TEXT && words(value) >= least && !CODE.test(value) && !styling(value) && (value.match(/[\p{L}\s]/gu) || []).length / value.length > .8;
const short = value => typeof value === 'string' && value.trim().length > 1 && value.length <= 120 && /\p{L}/u.test(value) && !CODE.test(value);
const named = value => short(value) && !styling(value);
const pick = (item, keys, fits) => { for (const key of keys) for (const own of Object.keys(item)) if (own.toLowerCase() === key && fits(item[own])) return item[own]; return ''; };
const link = value => typeof value === 'string' && /^https:\/\/[^\s"'<>]{4,300}$/.test(value);
const list = value => Array.isArray(value) && value.length > 0 && value.length <= 60 && value.every(item => short(item) && item.length <= 40 && words(item) <= 6);
const lines = value => Array.isArray(value) && value.some(item => prose(item, 4));

const TITLE = ['title', 'name', 'project', 'projectname', 'position', 'role', 'jobtitle', 'degree', 'heading', 'label', 'category', 'group'];
const TEXT = ['summary', 'description', 'desc', 'text', 'about', 'details', 'overview', 'tagline', 'subtitle', 'content', 'body', 'excerpt', 'bio', 'intro', 'blurb'];
const PLACE = ['org', 'organization', 'organisation', 'company', 'companyname', 'employer', 'institution', 'institute', 'school', 'college', 'university', 'issuer', 'provider', 'platform'];
const WHEN = ['period', 'dates', 'date', 'duration', 'timeline', 'years', 'year', 'time'];
const STACK = ['tech', 'technologies', 'techstack', 'stack', 'tools', 'builtwith', 'tags', 'skills', 'languages', 'keywords', 'items', 'list'];
const LINKS = ['github', 'githuburl', 'githublink', 'repo', 'repository', 'source', 'sourcecode', 'code', 'demo', 'live', 'liveurl', 'livelink', 'demourl', 'url', 'link', 'href', 'website', 'docs'];
const POINTS = ['points', 'highlights', 'bullets', 'responsibilities', 'achievements', 'details', 'description', 'features', 'paragraphs'];
const STUDY = /\b(?:b\.?\s?tech|m\.?\s?tech|b\.?e\b|b\.?sc|m\.?sc|bca|mca|mba|ph\.?d|bachelor|master(?:'?s)? (?:of|in|degree)|diploma|class (?:10|12)|higher secondary|senior secondary|intermediate)\b/i;
const HONOUR = /award|prize|certif|achiev|training|course|leader|volunteer|activit|communit|publication|hackathon/i;

// What one item of the page is: a project, a job, a place of study, something achieved, a group of skills or a plain text.
function sort(item) {
  const title = clean(pick(item, TITLE, named)), text = clean(pick(item, TEXT, value => prose(value, 4))), place = clean(pick(item, PLACE, short)), when = clean(pick(item, WHEN, value => typeof value === 'string' && value.length <= 60));
  const stack = pick(item, STACK, list) || [], links = Object.keys(item).filter(key => LINKS.includes(key.toLowerCase()) && link(item[key])).map(key => item[key]), points = (pick(item, POINTS, lines) || []).filter(point => prose(point, 4)).map(clean);
  const kind = clean(pick(item, ['type', 'kind', 'category'], short)), entry = { title, text, place, when, stack, links, points };
  if (!title) return points.length ? { ...entry, kind: 'text' } : null;
  if (/educat|degree|school/i.test(kind) || STUDY.test(title) && place) return { ...entry, kind: 'study' };
  if (HONOUR.test(kind) || pick(item, ['issuer', 'credential', 'credentialid', 'certificate'], value => typeof value === 'string' && !!value)) return { ...entry, kind: 'honour' };
  if (place && (when || /experience|work|job|intern/i.test(kind))) return { ...entry, kind: 'job' };
  if ((text || points.length || stack.length && links.length) && (stack.length || links.length) && !place) return { ...entry, kind: 'project' };
  if (stack.length > 1 && !text && !place && !links.length) return { ...entry, kind: 'skills' };
  return text ? { ...entry, kind: /\b(?:prize|award|winner|\d(?:st|nd|rd) place|certified)\b/i.test(title) ? 'honour' : 'text' } : null;
}
function collect(value, out, depth = 0) {
  if (depth > MAX_DEPTH || !value || typeof value !== 'object') return;
  if (Array.isArray(value)) { for (const item of value) collect(item, out, depth + 1); return; }
  const entry = sort(value); if (entry) out.push(entry);
  // An item that is understood is one entry; what is inside it is its own detail.
  if (!entry || entry.kind === 'text') for (const inner of Object.values(value)) collect(inner, out, depth + 1);
}

const field = (label, value) => value ? [`- ${label}: ${value}`] : [];
const PROFILE = { github: /^https:\/\/(?:www\.)?github\.com\/[\w-]+\/?$/i, linkedin: /^https:\/\/(?:www\.|in\.)?linkedin\.com\/in\/[\w%-]+\/?$/i, leetcode: /^https:\/\/(?:www\.)?leetcode\.com\/(?:u\/)?[\w-]+\/?$/i };
function profileLinks(value, out, depth = 0) {
  if (depth > MAX_DEPTH || !value) return;
  if (typeof value === 'string') { for (const [key, pattern] of Object.entries(PROFILE)) if (!out[key] && pattern.test(value)) out[key] = value; return; }
  if (typeof value === 'object') for (const inner of Object.values(value)) profileLinks(inner, out, depth + 1);
}

// The page's words from its scripts, in the Markdown shape every other import uses (importers.mjs).
export function scriptsToMarkdown(scripts) {
  const entries = [], links = {};
  for (const script of scripts) for (const value of dataIn(script)) { collect(value, entries); profileLinks(value, links); }
  // "First Prize, Contoso Expo" and "Contoso Expo: 1st Place" are one achievement.
  const honour = title => (title.toLowerCase().match(/[\p{L}\d]+/gu) || []).filter(word => !/^(?:first|1st|prize|place|winner|award|the|at|in)$/.test(word)).sort().join(' ');
  const seen = new Set(), of = kind => entries.filter(entry => { const key = kind === 'honour' && honour(entry.title) || `${kind}|${entry.title}|${entry.place}`.toLowerCase(); if (entry.kind !== kind || seen.has(key)) return false; seen.add(key); return true; }).slice(0, 60);
  const body = entry => [...field('Summary', entry.text), ...entry.points.slice(0, 12).map(point => `- ${point}`)], out = [];
  const part = (heading, items, draw) => { if (items.length) out.push('', `## ${heading}`, ...items.flatMap(draw)); };
  part('Summary', of('text'), entry => [...(entry.text ? ['', `${entry.title}: ${entry.text}`] : []), ...entry.points.flatMap(point => ['', point])]);
  part('Skills', of('skills'), entry => [`- ${entry.title}: ${entry.stack.map(clean).join(', ')}`]);
  part('Experience', of('job'), entry => ['', `### ${entry.title} — ${entry.place}`, ...field('Dates', entry.when), ...field('Stack', entry.stack.map(clean).join(', ')), ...body(entry)]);
  part('Projects', of('project'), entry => ['', `### ${entry.title}`, ...entry.links.slice(0, 4).map(url => `- Link: ${url}`), ...field('Stack', entry.stack.map(clean).join(', ')), ...body(entry)]);
  part('Education', of('study'), entry => ['', `### ${entry.title}`, `- Degree: ${entry.title}`, ...field('Degree period', entry.when), ...field('University', entry.place), ...body(entry)]);
  part('Certificates and achievements', of('honour'), entry => { const from = [entry.place, entry.when].filter(Boolean).join(', '); return ['', `### ${entry.title}`, ...body({ ...entry, text: !from ? entry.text : !entry.text ? from : /[.!?](?=\s|$)/.test(entry.text) ? entry.text.replace(/[.!?](?=\s|$)/, end => ` (${from})${end}`) : `${entry.text} (${from})` })]; });
  const data = out.join('\n').trim();
  return { markdown: data.length >= 400 ? data : [...scripts.map(writtenIn), data].filter(Boolean).join('\n\n'), links };
}

// The script files a page is made of, from the page's own site only.
export function scriptsOf(html, base) {
  const found = [...String(html).matchAll(/<(?:script\b[^>]*\bsrc|link\b(?=[^>]*\bmodulepreload\b)[^>]*\bhref)\s*=\s*["']([^"']+)["']/gi)].map(match => match[1]);
  return ownFiles(found, base);
}
// Parts of the page that its first script loads later: import("./About-1a2b.js").
export const laterScripts = (script, base) => ownFiles([...String(script).matchAll(/\bimport\(\s*["'`]([^"'`]+\.m?js)["'`]/g)].map(match => match[1]), base);
function ownFiles(paths, base) {
  const site = url => url.hostname.replace(/^www\./, ''), home = new URL(base), out = new Map();
  for (const path of paths) { let url; try { url = new URL(path, home); } catch { continue; } if (url.protocol === 'https:' && site(url) === site(home) && url.port === home.port && !url.username) out.set(url.href, url); }
  return [...out.values()];
}
// Data a page carries in its own HTML, as Next.js and others do.
export const inlineScripts = html => [...String(html).matchAll(/<script\b(?![^>]*\bsrc\s*=)[^>]*>([\s\S]*?)<\/script>/gi)].map(match => match[1]).filter(text => text.length > 200);
