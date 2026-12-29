import { AppError } from '../errors.mjs';

// Keeps InboxPilot's data closed while it is locked. Locking needs a passphrase (see db/vault.mjs); without one,
// InboxPilot opens with Windows sign-in alone and never locks.
//
// While locked, the service holds no key: the database is closed and the scanner is stopped, so nothing reads, drafts
// or sends mail and the page can do nothing but unlock. Unlocking opens the database and starts the scanner again.
// Locking, by hand or after the chosen number of minutes without use of the window, stops them and forgets the key.
export const AUTO_LOCK_CHOICES = [0, 5, 15, 30, 60, 240];
export const DEFAULT_AUTO_LOCK = 15;

export class DataLock {
  // open(): opens the data and starts everything that uses it; resolves to { store, close }, where close() stops it all.
  // isBusy(): true while a scan, a model task or a request is using the data, which a lock must not cut off.
  constructor({ vault, open, isBusy = () => false, now = Date.now }) {
    Object.assign(this, { vault, openData: open, isBusy, now });
    this.data = null;
    this.failed = 0;
    this.lastUse = now();
    this.queue = Promise.resolve();
    this.timer = null;
  }

  get locked() { return !this.data; }
  get store() { return this.data?.store || null; }
  get protection() { return this.vault.protection; }
  autoLockMinutes() { return this.store?.read().settings.autoLockMinutes ?? DEFAULT_AUTO_LOCK; }

  // One change at a time: an unlock, a lock and a passphrase change never overlap.
  serial(work) {
    const next = this.queue.then(work);
    this.queue = next.catch(() => {});
    return next;
  }

  // With `audit`, also checks the whole audit log (see audit-log.mjs), which takes longer the more entries it has.
  status({ audit = false } = {}) {
    const wait = Math.max(0, this.vault.nextTry - this.now());
    if (this.locked) return { locked: true, passphrase: this.protection === 'passphrase', ...(wait ? { waitSeconds: Math.ceil(wait / 1000) } : {}) };
    return {
      locked: false,
      passphrase: this.protection === 'passphrase',
      autoLockMinutes: this.protection === 'passphrase' ? this.autoLockMinutes() : 0,
      ...(audit ? { audit: this.store.auditLog.verify() } : {}),
    };
  }

  // Opens the data at start when no passphrase is needed. With a passphrase it stays locked until unlock().
  async start() {
    if (!this.vault.locked) await this.serial(() => this.open());
    this.timer = setInterval(() => this.autoLock().catch(() => {}), 30_000);
    this.timer.unref?.();
  }

  stop() { clearInterval(this.timer); this.timer = null; }

  async open() {
    this.data = await this.openData();
    this.lastUse = this.now();
  }

  touch() { this.lastUse = this.now(); }

  unlock(passphrase) {
    return this.serial(async () => {
      if (!this.locked) return this.status();
      try { await this.vault.unlock(passphrase); }
      catch (error) {
        if (error.code === 'PASSPHRASE_WRONG') this.failed++;
        throw error;
      }
      try { await this.open(); }
      catch (error) { this.vault.lock(); throw error; }
      // Wrong tries cannot be written down while the data is closed, so they are counted and recorded here.
      const failed = this.failed;
      this.failed = 0;
      await this.store.record('security', failed ? `InboxPilot was unlocked after ${failed} wrong passphrase ${failed === 1 ? 'try' : 'tries'}.` : 'InboxPilot was unlocked.');
      return this.status();
    });
  }

  lock({ auto = false } = {}) {
    return this.serial(async () => {
      if (this.protection !== 'passphrase') throw new AppError('NO_PASSPHRASE', 'Set a passphrase first. Without one, InboxPilot opens with your Windows sign-in and cannot be locked.', 409);
      if (this.locked) return this.status();
      if (this.isBusy()) throw new AppError('BUSY', 'InboxPilot is scanning or saving right now. Lock it when that finishes.', 409);
      const minutes = this.autoLockMinutes();
      await this.store.record('security', auto ? `InboxPilot locked itself after ${minutes} minutes without use.` : 'InboxPilot was locked.');
      const data = this.data;
      this.data = null;
      await data.close();
      this.vault.lock();
      return this.status();
    });
  }

  async autoLock() {
    if (this.locked || this.protection !== 'passphrase' || this.isBusy()) return;
    const minutes = this.autoLockMinutes();
    if (minutes > 0 && this.now() - this.lastUse >= minutes * 60_000) await this.lock({ auto: true }).catch(error => { if (error.code !== 'BUSY') throw error; });
  }

  // Sets a passphrase, or changes it: changing needs the current one, so a page left open cannot change it unseen.
  setPassphrase({ passphrase, current }) {
    return this.serial(async () => {
      if (this.locked) throw new AppError('VAULT_LOCKED', 'Unlock InboxPilot first.', 423);
      const changing = this.protection === 'passphrase';
      if (changing) await this.vault.checkPassphrase(current);
      await this.vault.setPassphrase(passphrase);
      await this.store.record('security', changing ? 'The passphrase was changed.' : 'A passphrase was set. InboxPilot now asks for it to open your data.');
      this.touch();
      return this.status();
    });
  }

  removePassphrase(passphrase) {
    return this.serial(async () => {
      if (this.locked) throw new AppError('VAULT_LOCKED', 'Unlock InboxPilot first.', 423);
      if (this.protection !== 'passphrase') return this.status();
      await this.vault.removePassphrase(passphrase);
      await this.store.record('security', 'The passphrase was removed. InboxPilot opens with your Windows sign-in alone.');
      return this.status();
    });
  }

  setAutoLock(minutes) {
    return this.serial(async () => {
      if (this.locked) throw new AppError('VAULT_LOCKED', 'Unlock InboxPilot first.', 423);
      if (!AUTO_LOCK_CHOICES.includes(minutes)) throw new AppError('SETTINGS', 'Choose when InboxPilot locks itself from the list.');
      await this.store.update(state => { state.settings.autoLockMinutes = minutes; });
      await this.store.record('security', minutes ? `InboxPilot now locks itself after ${minutes} minutes without use.` : 'InboxPilot no longer locks itself; it locks only when you choose Lock now.');
      this.touch();
      return this.status();
    });
  }

  // Delete my data. `before(data)` ends what is going on and cancels the access to Google; `destroy()` removes the files and
  // gives a new, empty vault. InboxPilot then opens as on its first day.
  erase({ passphrase, before, destroy }) {
    return this.serial(async () => {
      if (this.locked) throw new AppError('VAULT_LOCKED', 'Unlock InboxPilot first.', 423);
      await this.vault.checkPassphrase(passphrase);
      const told = await before(this.data), data = this.data;
      this.data = null;
      await data.close();
      this.vault.forget();
      this.vault = await destroy();
      await this.open();
      return { ...this.status(), erased: true, ...told };
    });
  }

  // Closes everything when the service stops.
  async close() {
    this.stop();
    await this.serial(async () => {
      const data = this.data;
      this.data = null;
      await data?.close();
    });
  }
}
