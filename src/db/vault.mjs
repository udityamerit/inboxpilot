import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createCipheriv, createDecipheriv, randomBytes, scrypt } from 'node:crypto';
import { AppError } from '../errors.mjs';
import { protect } from '../store.mjs';
import { refreshCopies } from './backup.mjs';

// The vault keeps the master key that opens InboxPilot's database (crypto.mjs derives every other key from it).
//
// vault.json holds the master key wrapped for this Windows account with DPAPI, so only this account on this PC can open
// it. With a passphrase, the master key is first encrypted with a key derived from the passphrase (scrypt), and that is
// wrapped with DPAPI: opening the data then needs both this Windows account and the passphrase, which keeps it closed to
// a program that runs as you while InboxPilot is locked. A forgotten passphrase cannot be recovered by anyone.
export const VAULT_FILE = 'vault.json';
export const DEFAULT_KDF = { N: 2 ** 17, r: 8, p: 1 };
export const MIN_PASSPHRASE = 8;

const derive = (passphrase, salt, { N, r, p }) => new Promise((resolve, reject) => {
  scrypt(String(passphrase).normalize('NFC'), salt, 32, { N, r, p, maxmem: 256 * 1024 ** 2 }, (error, key) => error ? reject(error) : resolve(key));
});

async function seal(master, passphrase, kdf) {
  const salt = randomBytes(16), iv = randomBytes(12), key = await derive(passphrase, salt, kdf);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(master), cipher.final()]);
  key.fill(0);
  return { kdf: 'scrypt', ...kdf, salt: salt.toString('base64'), iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') };
}

async function unseal(envelope, passphrase) {
  const key = await derive(passphrase, Buffer.from(envelope.salt, 'base64'), envelope);
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(envelope.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(envelope.data, 'base64')), decipher.final()]);
  } catch { return null; }
  finally { key.fill(0); }
}

function requireStrong(passphrase) {
  if (typeof passphrase !== 'string' || [...passphrase].length < MIN_PASSPHRASE || passphrase.length > 1000) {
    throw new AppError('PASSPHRASE_WEAK', `Use a passphrase of at least ${MIN_PASSPHRASE} characters. A few unrelated words are easy to remember and hard to guess.`);
  }
}

export class Vault {
  constructor({ directory, protector, kdf, now }) {
    Object.assign(this, { directory, protector, kdf, now });
    this.master = null;
    this.envelope = null;
    this.protection = 'windows';
    this.failures = 0;
    this.nextTry = 0;
  }

  static exists(directory) { return readFile(join(directory, VAULT_FILE)).then(() => true, () => false); }

  // Opens the vault in `directory`, creating a new one with a fresh key when there is none. A vault with a passphrase
  // opens locked: call unlock() before reading data.
  static async open(directory, { protector = protect, kdf = DEFAULT_KDF, now = Date.now, create = true } = {}) {
    const vault = new Vault({ directory, protector, kdf, now });
    await mkdir(directory, { recursive: true });
    let saved;
    try { saved = JSON.parse(await readFile(join(directory, VAULT_FILE), 'utf8')); }
    catch (error) {
      if (error.code !== 'ENOENT') throw new AppError('VAULT_CORRUPT', 'InboxPilot could not unlock your data. Restart your PC, then open InboxPilot again. Nothing was changed.', 503);
      // A database without its key cannot be read; a new key would not help, so nothing is created.
      if (!create) throw new AppError('VAULT_MISSING', 'A file that unlocks your data is missing from the InboxPilot data folder. If you moved or restored that folder, copy all of its files back, then open InboxPilot again. Nothing was changed.', 503);
      vault.master = randomBytes(32);
      await vault.write({ create: true });
      return vault;
    }
    let inner;
    try { inner = await protector(Buffer.from(saved.wrapped, 'base64'), true); }
    catch { throw new AppError('VAULT_LOCKED', 'InboxPilot cannot open your data. Sign in with the same Windows account that set it up, and do not delete your data folder.', 503); }
    if (saved.protection === 'passphrase') {
      vault.protection = 'passphrase';
      vault.envelope = JSON.parse(inner.toString('utf8'));
    } else {
      if (inner.length !== 32) throw new AppError('VAULT_CORRUPT', 'The file that unlocks your data is damaged. If you have a copy of the InboxPilot data folder, put it back, then open InboxPilot again. Nothing was changed.', 503);
      vault.master = inner;
    }
    return vault;
  }

  get locked() { return !this.master; }

  async write({ create = false } = {}) {
    const inner = this.protection === 'passphrase' ? Buffer.from(JSON.stringify(this.envelope), 'utf8') : this.master;
    const wrapped = await this.protector(inner, false);
    const body = JSON.stringify({ format: 1, protection: this.protection, wrapped: wrapped.toString('base64') }, null, 2);
    const target = join(this.directory, VAULT_FILE);
    if (create) { await writeFile(target, body, { flag: 'wx' }); return; }
    const before = await readFile(target, 'utf8').catch(() => null);
    await writeFile(target + '.tmp', body);
    await rename(target + '.tmp', target);
    if (before) await refreshCopies(this.directory, before, body);
  }

  // Opens the passphrase envelope. Wrong passphrases wait longer each time (up to 30 seconds), so guessing is slow even
  // for a program on this PC.
  async attempt(passphrase) {
    const wait = this.nextTry - this.now();
    if (wait > 0) throw new AppError('PASSPHRASE_WAIT', `Wait ${Math.ceil(wait / 1000)} seconds before trying again.`, 429);
    const master = typeof passphrase === 'string' && passphrase ? await unseal(this.envelope, passphrase) : null;
    if (!master || master.length !== 32) {
      this.failures++;
      this.nextTry = this.now() + Math.min(30_000, 500 * 2 ** (this.failures - 1));
      throw new AppError('PASSPHRASE_WRONG', 'That passphrase is not correct.', 401);
    }
    this.failures = 0;
    this.nextTry = 0;
    return master;
  }

  async unlock(passphrase) {
    if (!this.locked) return this.master;
    this.master = await this.attempt(passphrase);
    return this.master;
  }

  // Checks the passphrase while unlocked, before a change that needs it.
  async checkPassphrase(passphrase) {
    if (this.protection !== 'passphrase') return;
    (await this.attempt(passphrase)).fill(0);
  }

  lock() {
    if (this.protection !== 'passphrase' || !this.master) return false;
    this.master.fill(0);
    this.master = null;
    return true;
  }

  // Wipes the key from memory, whatever protects it. Without its file the data can never be opened again.
  forget() { this.master?.fill(0); this.master = null; this.envelope = null; }

  async setPassphrase(passphrase) {
    if (this.locked) throw new AppError('VAULT_LOCKED', 'Unlock InboxPilot first.', 423);
    requireStrong(passphrase);
    const envelope = await seal(this.master, passphrase, this.kdf);
    const previous = { protection: this.protection, envelope: this.envelope };
    Object.assign(this, { protection: 'passphrase', envelope });
    try { await this.write(); }
    catch (error) { Object.assign(this, previous); throw error; }
  }

  async removePassphrase(passphrase) {
    if (this.protection !== 'passphrase') return;
    if (this.locked) throw new AppError('VAULT_LOCKED', 'Unlock InboxPilot first.', 423);
    await this.checkPassphrase(passphrase);
    const previous = { protection: this.protection, envelope: this.envelope };
    Object.assign(this, { protection: 'windows', envelope: null });
    try { await this.write(); }
    catch (error) { Object.assign(this, previous); throw error; }
  }
}
