// After an update, setup keeps the version before on the PC until the new one has shown that it works, and puts it back
// if it does not (scripts/installer/Setup.cs, Trial). This is the new version's side: it looks at its own parts once,
// waits for its page to open and writes its answer. On every start that setup did not ask about, it does nothing.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import vm from 'node:vm';
import { automationApi } from './automation-api.mjs';
import { DB_FILE, MIGRATIONS } from './db/database.mjs';
import { UPDATE_FOLDER, VERSION } from './updates.mjs';

export const QUESTION = 'start-check.json', ANSWER = 'start-result.json';
// What must be there after an update exactly as before it.
const KEPT = { accounts: 'Gmail accounts', attachments: 'resumes' };
// Requests that only read. Each one works through a part of the app: state, resumes, applications, skills.
const READS = ['/api/automation/state', '/api/ats/jobs', '/api/profile/fit-rules', '/api/profile/resume/progress', '/api/ask/list', '/api/commands/state'];

// A request that failed while the page waited for it, such as a connection that broke, says nothing about the version. These
// kinds are always mistakes in the page's own code.
const MISTAKES = new Set(['TypeError', 'ReferenceError', 'RangeError', 'SyntaxError']);

export class StartCheck {
  // `seen` says whether the version before had the same problem on this PC (HealthLog.had). Such a problem is no reason to
  // go back: it would be there again, and the person would never get the version that solves it.
  constructor({ folder = UPDATE_FOLDER, version = VERSION, pageWait = 120_000, noPage = 20_000, onFailure = () => {}, seen = () => false } = {}) {
    Object.assign(this, { folder, version, pageWait, noPage, onFailure, seen, from: '', on: false, works: false, page: false, answer: null, restore: '', writing: Promise.resolve() });
  }

  async begin() {
    try { const asked = JSON.parse(await readFile(join(this.folder, QUESTION), 'utf8')); this.on = asked.version === this.version; this.window = asked.window === true; } catch { this.on = false; }
    return this.on;
  }
  write(value) {
    if (!this.on) return this.writing;
    this.writing = this.writing.then(async () => {
      const file = join(this.folder, ANSWER);
      await mkdir(this.folder, { recursive: true }); await writeFile(`${file}.tmp`, JSON.stringify({ version: this.version, ...(this.restore ? { restore: this.restore } : {}), ...value })); await rename(`${file}.tmp`, file);
    }).catch(() => {});
    return this.writing;
  }

  // The data is about to be opened. When this version stores it in another way, the version before could not read it any
  // more, so setup is told which copy belongs to that version.
  async opening(updated) {
    if (!this.on) return;
    this.from = updated?.from || '';
    if (!updated?.folder) return;
    this.copy = join(updated.folder, DB_FILE);
    let schema = MIGRATIONS.length;
    try { const db = new DatabaseSync(this.copy, { readOnly: true }); try { schema = db.prepare('SELECT MAX(version) AS version FROM schema_migrations').get().version || 0; } finally { db.close(); } } catch { return; }
    if (schema < MIGRATIONS.length) { this.restore = updated.folder.split(/[\\/]/).at(-1); await this.write({}); }
  }

  // Looks at the parts of the app. `data` is null while a passphrase keeps the data locked.
  async parts({ data, pageFolder }) {
    if (!this.on || this.answer) return;
    try {
      await checkPage(pageFolder);
      if (data) await checkData(data.automation, this.copy, action => this.before({ action }));
      this.works = true;
    } catch (error) { return this.fail(error.message || error.code || 'a part of the app', error); }
    if (this.page) return this.pass();
    // Opened in the notification area there is no page to wait for.
    this.timer = setTimeout(() => this.window || this.served ? this.fail('the window did not open') : this.pass(), this.window ? this.pageWait : this.noPage);
    this.timer.unref?.();
  }
  handedOut() { if (!this.on || this.served) return; this.served = true; if (this.timer && !this.window) { clearTimeout(this.timer); this.timer = setTimeout(() => this.fail('the window did not open'), this.pageWait); this.timer.unref?.(); } }
  // The page has loaded and shows your data, or asks for the passphrase.
  ready() { this.page = true; if (this.on && this.works) return this.pass(); }
  problem(file, kind, thrown = true) { if (this.on && !this.page && !this.answer && (thrown || MISTAKES.has(kind)) && !this.before({ file, kind })) return this.fail(`the page (${file || 'unknown part'})`); }
  before(problem) { return !!this.from && this.seen(this.from, problem); }
  // You quit InboxPilot before the window had answered: its parts work, so this version stays.
  closing() { if (this.on && this.works && !this.answer) return this.pass(); return this.writing; }

  pass() { return this.decide({ ok: true }); }
  fail(reason, error) { if (this.on && !this.answer) this.onFailure(error || Object.assign(new Error(reason), { code: 'START_CHECK' })); return this.decide({ ok: false, reason: String(reason).replace(/["\\\r\n]/g, ' ').slice(0, 200) }); }
  decide(answer) { if (!this.on || this.answer) return this.writing; this.answer = answer; clearTimeout(this.timer); return this.write(answer); }
}

// Every file of the page is there, and its scripts can be read.
export async function checkPage(folder) {
  const read = async name => { try { return await readFile(new URL(name, folder), 'utf8'); } catch { throw new Error(`a missing file (${name})`); } };
  const html = await read('index.html'), files = [...html.matchAll(/(?:src|href)="\/([\w.-]+\.(?:js|css|svg))"/g)].map(match => match[1]);
  if (!files.includes('app.js')) throw new Error('an incomplete page');
  for (const name of new Set(files)) { const text = await read(name); if (name.endsWith('.js')) try { new vm.Script(text, { filename: name }); } catch { throw new Error(`a broken file (${name})`); } }
}

const count = (db, name) => db.prepare('SELECT COUNT(*) AS n FROM records WHERE collection = ?').get(name).n;
export async function checkData(automation, copy = '', before = () => false) {
  if (copy) {
    const before = new DatabaseSync(copy, { readOnly: true });
    try { for (const [name, words] of Object.entries(KEPT)) if (count(automation.store.db, name) < count(before, name)) throw new Error(`missing ${words}`); } finally { before.close(); }
  }
  for (const path of READS) {
    try { JSON.stringify(await automationApi(path, {}, automation)); } catch (error) { if (!before(path)) throw Object.assign(new Error(`a request (${path})`), { code: error.code, cause: error }); }
  }
}
