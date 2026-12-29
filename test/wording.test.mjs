import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Every message InboxPilot shows is written for the person who uses it: no address, port, status code or other technical
// detail, and never the browser's own pop-up. This test reads the source, so a later change cannot bring them back.
const root = fileURLToPath(new URL('..', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8');
const files = (folder, pattern) => readdirSync(join(root, folder), { recursive: true }).map(String).filter(name => pattern.test(name)).map(name => join(folder, name));

const TECHNICAL = /\b(?:HTTP\b(?!S?:\/\/)|JSON|localhost|127\.0\.0\.1|port \d+|checksums?|SHA-?256|integrity|embeddings?|vectors?|knowledge base|passages?|databases?|runtime|backend|endpoint|exception|stack trace|parser|schema|validation|output tokens?|unicode|bytes?|local service|launcher|library tag|model tag|invalid \w+|undefined|null)\b|\bmaster[ _]profile\b/i;
// A quoted text from `start`: '…', "…" or `…`, without its ${…} parts.
function quoted(source, start) {
  const mark = source[start]; if (!`'"\``.includes(mark)) return null;
  let end = start + 1; while (end < source.length && source[end] !== mark) end += source[end] === '\\' ? 2 : 1;
  return source.slice(start + 1, end);
}
function messages(source, opener) {
  const found = [];
  for (const match of source.matchAll(opener)) {
    // Both sides of a choice count: notify(done ? 'Saved.' : 'Nothing to save.').
    let depth = 1, at = match.index + match[0].length;
    while (at < source.length && depth > 0) {
      const char = source[at];
      if (`'"\``.includes(char)) { const text = quoted(source, at); if (/\s/.test(text)) found.push(text); at += text.length + 2; continue; }
      if (char === '(') depth++; else if (char === ')') depth--;
      at++;
    }
  }
  return found;
}
// What a message takes from the code is fine unless it is a status or an error code; the names used there are not shown.
const shown = text => { assert.doesNotMatch(text, /\$\{(?:\w+\.)*(?:status|statusCode|code|stack)\}/, `“${text}” shows a code`); let out = text; while (/\$\{[^{}]*\}/.test(out)) out = out.replace(/\$\{[^{}]*\}/g, '…'); return out; };
const plain = (texts, where) => { for (const text of texts) assert.doesNotMatch(shown(text), TECHNICAL, `${where}: “${text}”`); };

test('errors from the service are in plain words', () => {
  let count = 0;
  for (const file of files('src', /\.mjs$/)) { const found = messages(read(file), /new AppError\(/g); count += found.length; plain(found, file); }
  assert.ok(count > 100, `${count} messages read`);
});

test('notices, questions and Windows notifications are in plain words', () => {
  let count = 0;
  for (const file of files('public', /\.js$/)) { const found = messages(read(file), /\b(?:notify|askUser|new Error)\(/g); count += found.length; plain(found, file); }
  for (const file of files('src', /\.mjs$/)) { const found = messages(read(file), /\bnotify(?:Person|Windows)?\(/g); count += found.length; plain(found, file); }
  for (const file of files('src', /\.mjs$/)) { const found = messages(read(file), /\bthis\.tell\(/g); count += found.length; plain(found, file); }
  for (const file of ['scripts/desktop/InboxPilot.cs', 'scripts/installer/Setup.cs']) { const found = messages(read(file), /\bMessageWindow\.(?:Tell|Ask)\(|\bShowBalloonTip\(|\bdone\(/g); count += found.length; plain(found, file); }
  assert.ok(count > 40, `${count} messages read`);
});

test('the page itself is in plain words', () => {
  const text = read('public/index.html').replace(/<(script|style)\b[\s\S]*?<\/\1>/g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, '\n').split('\n').map(line => line.trim()).filter(Boolean);
  // “Download JSON” is the name on Google's own button, which has to be found there.
  plain(text.map(line => line.replace('Download JSON', 'Download')), 'public/index.html');
});

test('the browser’s own pop-ups, which show an address, are never used', () => {
  for (const file of files('public', /\.(?:js|html)$/)) assert.doesNotMatch(read(file), /(?<![\w.$])(?:window\.)?(?:alert|confirm|prompt)\(/, file);
  for (const file of ['scripts/desktop/InboxPilot.cs', 'scripts/desktop/NoticeWindow.cs', 'scripts/installer/Setup.cs']) assert.doesNotMatch(read(file), /\bMessageBox\.Show\(/, file);
});

test('a message that still carries a technical detail is replaced before it is shown', async () => {
  const { plainMessage } = await import('../src/errors.mjs');
  for (const text of ['connect ECONNREFUSED 127.0.0.1:11434', 'The service at localhost:3210 stopped.', 'Google returned HTTP 503.', 'ENOENT: no such file', 'Could not open C:\\Users\\asha\\data', 'Could not open D:/data/file', 'TypeError: x is not a function', ''])
    assert.match(plainMessage(text), /^Something went wrong\. Try again\./, text);
  for (const text of ['Ollama is not running. Start it in Model & setup, then try again.', 'Enter a model name from the Ollama library, such as qwen3:8b.', 'Meeting at 10:30 with Contoso.']) assert.equal(plainMessage(text), text);
});
