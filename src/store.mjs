import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import { spawn } from 'node:child_process';
import { AppError } from './errors.mjs';

export const initialState = () => ({
  version: 2, oauth: {}, cloud: {}, voice: { provider: 'local', groqConsent: false, runSpoken: true, readAloud: true }, style: { examples: [], signature: '', learnedAt: '' }, accounts: [], attachments: [], alerts: [], drafts: [], suggestions: [], filtered: [], conversations: [], profileSources: [], knowledge: [], processed: {}, slots: {}, audit: [],
  // Pausing (by you, or by InboxPilot itself) and notices kept for after quiet hours; jobs you turned down, by key.
  sending: { paused: false, pausedAt: '', auto: null, notices: [] }, declined: {},
  // Applications you asked for that are still to be written (agent/requests.mjs).
  requests: [],
  // What you asked InboxPilot to do, step by step (agent/commands.mjs), and the commands you saved to run by themselves.
  commands: [], routines: [],
  profile: { name: '', email: '', identity: '', persona: 'student', skills: '', projects: '', interests: '', confirmed: false },
  settings: { enabled: false, sync: 'live', intervalMinutes: 30, jobPortals: [], times: ['07:00', '09:00', '12:00'], timezone: 'Asia/Calcutta', query: 'in:inbox', account: 'all', scanMode: 'important', theme: 'light', lookbackDays: 7, keepDays: 30, model: '', calendar: false, notifications: true, reminderMinutes: 30, name: '', resumeFacts: '', resumeId: '', autoDraft: true, applications: 'manual', sources: { recruiter: 'same', placement: 'same' }, undoMinutes: 10, dailyCap: 15, quietHours: { on: true, from: '23:00', to: '07:00' }, onlyTo: [], blocked: [], automaticCloud: false, signature: '', template: 'Hello,\n\nI am interested in the {role} opportunity at {company}. Please find my resume attached for your review.\n\nThank you,\n{name}' },
});

export function powershell(script, input = '') {
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile','-NonInteractive','-Command', script], { windowsHide: true, stdio: ['pipe','pipe','pipe'] });
    let output = ''; const timer = setTimeout(() => { child.kill(); reject(new AppError('WINDOWS_TIMEOUT', 'The Windows operation timed out.', 503)); }, 20000);
    child.stdout.on('data', data => { output += data; });
    child.stderr.resume();
    child.on('error', () => { clearTimeout(timer); reject(new AppError('WINDOWS_ERROR', 'Windows integration could not start.', 503)); });
    child.on('close', code => { clearTimeout(timer); code === 0 ? resolve(output.trim()) : reject(new AppError('WINDOWS_ERROR', 'Windows could not complete the requested operation.', 503)); });
    child.stdin.end(input);
  });
}

// Windows data protection (DPAPI) for the current Windows account: only this account on this computer can decrypt.
export async function protect(value, decrypt = false) {
  if (process.platform !== 'win32') throw new AppError('WINDOWS_REQUIRED', 'Persistent automation currently requires Windows secure storage.', 503);
  const method = decrypt ? 'Unprotect' : 'Protect';
  return Buffer.from(await powershell(`$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd()); $r=[Security.Cryptography.ProtectedData]::${method}($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser); [Console]::Out.Write([Convert]::ToBase64String($r))`, value.toString('base64')), 'base64');
}
export const protectText = async text => (await protect(Buffer.from(text, 'utf8'))).toString('base64');
export const unprotectText = async base64 => (await protect(Buffer.from(base64, 'base64'), true)).toString('utf8');

export class MemoryStore {
  constructor(state = initialState()) { this.data = structuredClone(state); this.queue = Promise.resolve(); }
  read() { return structuredClone(this.data); }
  // A quick look without copying everything. `fn` must not change what it is given.
  peek(fn) { return fn(this.data); }
  async persist() {}
  update(fn) {
    const next = this.queue.then(async () => {
      const draft = structuredClone(this.data); const result = await fn(draft);
      await this.persist(draft); this.data = draft; return result;
    });
    this.queue = next.catch(() => {}); return next;
  }
}

export class EncryptedStore extends MemoryStore {
  static async open(directory, protector = protect) {
    await mkdir(directory, { recursive: true });
    let key;
    try { key = await protector(await readFile(join(directory, 'key.dpapi')), true); }
    catch (error) {
      if (error.code !== 'ENOENT') throw new AppError('VAULT_LOCKED', 'Cannot unlock local data. Use the same Windows account; do not delete your data folder.', 503);
      key = randomBytes(32); await writeFile(join(directory, 'key.dpapi'), await protector(key), { flag: 'wx' });
    }
    if (key.length !== 32) throw new Error('Invalid vault key');
    const store = new EncryptedStore(); store.directory = directory; store.key = key;
    try {
      const bytes = await readFile(join(directory, 'state.enc'));
      const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12)); decipher.setAuthTag(bytes.subarray(12, 28));
      const saved = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8'));
      store.data = { ...initialState(), ...saved, settings: { ...initialState().settings, ...saved.settings } };
    } catch (error) { if (error.code !== 'ENOENT') throw new AppError('VAULT_CORRUPT', 'Local encrypted data could not be read. It has not been reset or overwritten.', 503); }
    return store;
  }
  async persist(state) {
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(state)), cipher.final()]);
    const temporary = join(this.directory, 'state.tmp');
    await writeFile(temporary, Buffer.concat([iv, cipher.getAuthTag(), ciphertext]));
    await rename(temporary, join(this.directory, 'state.enc'));
  }
}
