import { createHash } from 'node:crypto';
import { Sealer, deriveKey, mac } from '../db/crypto.mjs';
import { transaction } from '../db/database.mjs';

// The audit log: an append-only record of sends, settings changes and security events.
//
// Each entry carries a MAC over the previous entry's MAC, its own number, time, type and encrypted text. The MAC key
// comes from the vault, so an entry cannot be changed, removed or inserted without the chain breaking, and a program
// without the key cannot repair it. The newest entry's number and MAC are also kept, encrypted, as the head, so cutting
// entries off the end shows too. Restoring a whole older copy of the database is not detectable from inside it.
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
  }

  link(previous, seq, at, type, body) {
    return mac(this.key, [previous, seq, at, type, createHash('sha256').update(body).digest('hex')].join('|'));
  }

  // Appends inside the caller's transaction when there is one (the store writes the entry with the change it records).
  append({ type, message, at = new Date().toISOString() }, { inTransaction = false } = {}) {
    const write = () => {
      const seq = this.seq + 1;
      const body = this.sealer.sealJson({ message: String(message) }, `audit/${seq}`);
      const value = this.link(this.last, seq, at, String(type), body);
      this.db.prepare('INSERT INTO audit_log (seq, at, type, body, mac) VALUES (?, ?, ?, ?, ?)').run(seq, at, String(type), body, value);
      this.db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
        .run(HEAD, this.sealer.sealJson({ seq, mac: value }, HEAD).toString('base64'));
      this.seq = seq;
      this.last = value;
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
    return { ok: true, count };
  }

  // The newest entries, newest first, for the Activity list.
  recent(limit = 100) {
    return this.db.prepare('SELECT seq, at, type, body FROM audit_log ORDER BY seq DESC LIMIT ?').all(limit).map(row => ({
      seq: row.seq, at: row.at, type: row.type, message: this.sealer.openJson(row.body, `audit/${row.seq}`).message,
    }));
  }
}
