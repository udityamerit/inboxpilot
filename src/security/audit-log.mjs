import { createHash } from 'node:crypto';
import { Sealer, deriveKey, mac } from '../db/crypto.mjs';
import { transaction } from '../db/database.mjs';

// The audit log: an append-only record of sends, settings changes and security events.
//
// Each entry carries a MAC over the previous entry's MAC, its own number, time, type and encrypted text. The MAC key
// comes from the vault, so an entry cannot be changed, removed or inserted without the chain breaking, and a program
// without the key cannot repair it. The newest entry's number and MAC are also kept, encrypted, as the head, so cutting
// entries off the end shows too. Restoring a whole older copy of the database is not detectable from inside it.
//
// Entries about your mail are removed after your limit (retention.mjs). The chain is then written again without them.
// If it did not add up before, that is remembered in the head and stays reported: a clean-up never hides a change.
const GENESIS = 'inboxpilot-audit-log-v1';
const HEAD = 'audit/head';

export class AuditLog {
  constructor(db, master) {
    this.db = db;
    this.sealer = new Sealer(deriveKey(master, 'audit'));
    this.key = deriveKey(master, 'audit-mac');
    const last = db.prepare('SELECT seq, mac FROM audit_log ORDER BY seq DESC LIMIT 1').get();
    this.seq = last?.seq || 0;
    this.last = last?.mac || GENESIS;
    const head = this.head();
    this.altered = !head ? Number(this.seq > 0) : head.altered || (head.seq !== this.seq || head.mac !== this.last ? Math.min(head.seq, this.seq) + 1 : 0);
  }

  // The newest entry's number and MAC as they were written, or null when they are missing or cannot be read.
  head() {
    const row = this.db.prepare('SELECT value FROM meta WHERE key = ?').get(HEAD);
    try { return row ? this.sealer.openJson(Buffer.from(row.value, 'base64'), HEAD) : null; } catch { return null; }
  }
  writeHead() {
    this.db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(HEAD, this.sealer.sealJson({ seq: this.seq, mac: this.last, ...(this.altered ? { altered: this.altered } : {}) }, HEAD).toString('base64'));
  }

  link(previous, seq, at, type, body) {
    return mac(this.key, [previous, seq, at, type, createHash('sha256').update(body).digest('hex')].join('|'));
  }

  // Appends inside the caller's transaction when there is one (the store writes the entry with the change it records).
  // `accounts` names whose mail the entry is about, so that it can go when that account is disconnected.
  append({ type, message, at = new Date().toISOString(), accounts = null }, { inTransaction = false } = {}) {
    const write = () => {
      const seq = this.seq + 1;
      const body = this.sealer.sealJson({ message: String(message), ...(accounts?.length ? { accounts } : {}) }, `audit/${seq}`);
      const value = this.link(this.last, seq, at, String(type), body);
      this.db.prepare('INSERT INTO audit_log (seq, at, type, body, mac) VALUES (?, ?, ?, ?, ?)').run(seq, at, String(type), body, value);
      this.seq = seq;
      this.last = value;
      this.writeHead();
      return seq;
    };
    return inTransaction ? write() : transaction(this.db, write);
  }

  // Checks the whole chain. `ok` is false with the first entry that does not fit, or when entries are missing.
  verify() {
    let previous = GENESIS, expected = 1;
    for (const row of this.db.prepare('SELECT seq, at, type, body, mac FROM audit_log ORDER BY seq').iterate()) {
      if (row.seq !== expected || this.link(previous, row.seq, row.at, row.type, row.body) !== row.mac) return { ok: false, count: expected - 1, brokenAt: expected };
      previous = row.mac;
      expected++;
    }
    const count = expected - 1;
    const headRow = this.db.prepare('SELECT value FROM meta WHERE key = ?').get(HEAD);
    if (!headRow) return count === 0 ? { ok: true, count } : { ok: false, count, brokenAt: 1 };
    let head;
    try { head = this.sealer.openJson(Buffer.from(headRow.value, 'base64'), HEAD); } catch { return { ok: false, count, brokenAt: count + 1 }; }
    if (head.seq !== count || head.mac !== previous) return { ok: false, count, brokenAt: Math.min(head.seq, count) + 1 };
    if (head.altered) return { ok: false, count, brokenAt: head.altered };
    return { ok: true, count };
  }

  // Removes the entries `keep` turns down and writes the chain again. Returns how many went.
  prune(keep) {
    const kept = [];
    let removed = 0;
    for (const row of this.db.prepare('SELECT seq, at, type, body FROM audit_log ORDER BY seq').iterate()) {
      let body;
      try { body = this.sealer.openJson(row.body, `audit/${row.seq}`); } catch { removed++; continue; }
      const entry = { at: row.at, type: row.type, message: body.message, accounts: body.accounts || null };
      if (keep(entry)) kept.push(entry); else removed++;
    }
    if (!removed) return 0;
    const before = { seq: this.seq, last: this.last, altered: this.altered }, checked = this.verify();
    if (!checked.ok) this.altered ||= checked.brokenAt;
    try {
      transaction(this.db, () => {
        this.db.exec('DELETE FROM audit_log');
        this.seq = 0;
        this.last = GENESIS;
        for (const entry of kept) this.append(entry, { inTransaction: true });
        this.writeHead();
      });
    } catch (error) { Object.assign(this, before); throw error; }
    return removed;
  }

  // The newest entries, newest first, for the Activity list.
  recent(limit = 100) {
    return this.db.prepare('SELECT seq, at, type, body FROM audit_log ORDER BY seq DESC LIMIT ?').all(limit).map(row => ({
      seq: row.seq, at: row.at, type: row.type, message: this.sealer.openJson(row.body, `audit/${row.seq}`).message,
    }));
  }
}
