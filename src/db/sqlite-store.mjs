import { MemoryStore, initialState } from '../store.mjs';
import { note } from '../activity.mjs';
import { Sealer, deriveKey } from './crypto.mjs';
import { transaction } from './database.mjs';
import { AuditLog } from '../security/audit-log.mjs';
import { JobQueue } from './jobs.mjs';

// The app's state, kept in SQLite. The rest of InboxPilot still reads and changes one state object (store.read() and
// store.update()); this store decides where each part of it lives and writes only what changed:
//   lists of records with an id (accounts, alerts, drafts...)  -> records, one encrypted row per record
//   maps (processed emails, schedule slots)                     -> entries, one encrypted row per key
//   everything else (profile, settings, style...)               -> sections, one encrypted row per part
//   refresh tokens, client secrets and cloud API keys           -> secrets, each with its own key
// Google access tokens are never written: they live only in memory and are fetched again after a restart.
const LISTS = new Set(['accounts', 'attachments', 'alerts', 'drafts', 'suggestions', 'filtered', 'conversations', 'audit', 'profileSources', 'knowledge', 'commands', 'routines']);
const MAPS = new Set(['processed', 'slots']);

// Takes the secrets out of a copy of the state. Returns the state without them and a map of secret name to value.
export function splitSecrets(state) {
  const plain = { ...state }, secrets = new Map();
  if (state.oauth && typeof state.oauth === 'object') {
    const { clientSecret, ...oauth } = state.oauth;
    if (clientSecret) secrets.set('oauth/clientSecret', clientSecret);
    plain.oauth = oauth;
  }
  if (state.cloud && typeof state.cloud === 'object') {
    plain.cloud = Object.fromEntries(Object.entries(state.cloud).map(([provider, entry]) => {
      if (!entry || typeof entry !== 'object') return [provider, entry];
      const { apiKey, ...rest } = entry;
      if (apiKey) secrets.set(`cloud/${provider}/apiKey`, apiKey);
      return [provider, rest];
    }));
  }
  if (Array.isArray(state.accounts)) {
    plain.accounts = state.accounts.map(account => {
      if (!account || typeof account !== 'object') return account;
      const { tokens, ...rest } = account;
      if (tokens?.refresh_token) secrets.set(`account/${account.id}/refresh_token`, tokens.refresh_token);
      // An account's own Personal-mode client keeps its secret apart, like the shared client's.
      if (rest.oauth && typeof rest.oauth === 'object') {
        const { clientSecret, ...oauth } = rest.oauth;
        if (clientSecret) secrets.set(`account/${account.id}/clientSecret`, clientSecret);
        rest.oauth = oauth;
      }
      return rest;
    });
  }
  return { plain, secrets };
}

// Puts the secrets back into a state read from the database.
export function joinSecrets(state, secrets) {
  if (secrets.has('oauth/clientSecret')) state.oauth = { ...state.oauth, clientSecret: secrets.get('oauth/clientSecret') };
  for (const [name, value] of secrets) {
    const cloud = /^cloud\/(.+)\/apiKey$/.exec(name);
    if (cloud && state.cloud?.[cloud[1]]) state.cloud[cloud[1]] = { ...state.cloud[cloud[1]], apiKey: value };
  }
  for (const account of state.accounts || []) {
    if (!account || typeof account !== 'object') continue;
    const refresh = secrets.get(`account/${account.id}/refresh_token`);
    account.tokens = refresh ? { refresh_token: refresh } : {};
    const clientSecret = secrets.get(`account/${account.id}/clientSecret`);
    if (clientSecret && account.oauth && typeof account.oauth === 'object') account.oauth = { ...account.oauth, clientSecret };
  }
  return state;
}

// What a state looks like after a round trip through the database: the same, without Google access tokens.
export function storedForm(state) {
  const { plain, secrets } = splitSecrets(state);
  return joinSecrets(structuredClone(plain), secrets);
}

function rowsOf(state) {
  const { plain, secrets } = splitSecrets(state), rows = new Map();
  for (const [name, value] of Object.entries(plain)) {
    if (value === undefined) continue;
    if (LISTS.has(name) && Array.isArray(value)) {
      const seen = new Set();
      value.forEach((record, position) => {
        let id = record && typeof record === 'object' && typeof record.id === 'string' && record.id ? record.id : `#${position}`;
        if (seen.has(id)) id = `${id}#${position}`;
        seen.add(id);
        rows.set(`r\u0000${name}\u0000${id}`, { table: 'records', collection: name, id, position, json: JSON.stringify(record) });
      });
    } else if (MAPS.has(name) && value && typeof value === 'object' && !Array.isArray(value)) {
      for (const [key, entry] of Object.entries(value)) {
        if (entry !== undefined) rows.set(`e\u0000${name}\u0000${key}`, { table: 'entries', collection: name, key, json: JSON.stringify(entry) });
      }
    } else rows.set(`s\u0000${name}`, { table: 'sections', name, json: JSON.stringify(value) });
  }
  for (const [name, value] of secrets) rows.set(`k\u0000${name}`, { table: 'secrets', name, json: JSON.stringify(value) });
  return rows;
}

export class SqliteStore extends MemoryStore {
  constructor(db, master) {
    super();
    this.db = db;
    this.data = initialState();
    this.sealer = new Sealer(deriveKey(master, 'data'));
    this.master = Buffer.from(master);
    this.secretSealers = new Map();
    this.auditLog = new AuditLog(db, master);
    this.jobs = new JobQueue(db, new Sealer(deriveKey(master, 'jobs')));
    this.rows = new Map();
    try { this.load(); }
    catch (error) { this.close(); throw error; }
  }

  secretSealer(name) {
    if (!this.secretSealers.has(name)) this.secretSealers.set(name, new Sealer(deriveKey(this.master, `secret:${name}`)));
    return this.secretSealers.get(name);
  }

  load() {
    const defaults = initialState(), state = initialState(), lists = new Map(), secrets = new Map();
    for (const row of this.db.prepare('SELECT name, value FROM sections').iterate()) {
      const value = this.sealer.openJson(row.value, `sections/${row.name}`);
      state[row.name] = value;
      this.rows.set(`s\u0000${row.name}`, { json: JSON.stringify(value) });
    }
    for (const row of this.db.prepare('SELECT collection, id, position, value FROM records ORDER BY collection, position').iterate()) {
      const value = this.sealer.openJson(row.value, `records/${row.collection}/${row.id}`);
      if (!lists.has(row.collection)) lists.set(row.collection, []);
      lists.get(row.collection).push(value);
      this.rows.set(`r\u0000${row.collection}\u0000${row.id}`, { json: JSON.stringify(value), position: row.position });
    }
    for (const name of LISTS) state[name] = lists.get(name) || [];
    for (const [name, records] of lists) if (!LISTS.has(name)) state[name] = records;
    for (const name of MAPS) state[name] = {};
    for (const row of this.db.prepare('SELECT collection, key, value FROM entries').iterate()) {
      const value = this.sealer.openJson(row.value, `entries/${row.collection}/${row.key}`);
      (state[row.collection] ||= {})[row.key] = value;
      this.rows.set(`e\u0000${row.collection}\u0000${row.key}`, { json: JSON.stringify(value) });
    }
    for (const row of this.db.prepare('SELECT name, value FROM secrets').iterate()) {
      const value = JSON.parse(this.secretSealer(row.name).open(row.value, `secrets/${row.name}`).toString('utf8'));
      secrets.set(row.name, value);
      this.rows.set(`k\u0000${row.name}`, { json: JSON.stringify(value) });
    }
    joinSecrets(state, secrets);
    state.settings = { ...defaults.settings, ...state.settings };
    this.data = state;
  }

  // Writes the rows that changed since the last write, and records new activity entries in the audit log, in one
  // transaction: either all of it is saved or none of it.
  async persist(state) {
    const next = rowsOf(state), now = new Date().toISOString();
    const known = new Set(this.rows.keys());
    const fresh = [];
    transaction(this.db, () => {
      for (const [key, row] of next) {
        const previous = this.rows.get(key);
        known.delete(key);
        if (previous && previous.json === row.json) {
          if (row.table === 'records' && previous.position !== row.position) {
            this.db.prepare('UPDATE records SET position = ? WHERE collection = ? AND id = ?').run(row.position, row.collection, row.id);
          }
          continue;
        }
        if (row.table === 'sections') {
          this.db.prepare('INSERT INTO sections (name, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
            .run(row.name, this.sealer.seal(row.json, `sections/${row.name}`), now);
        } else if (row.table === 'records') {
          this.db.prepare('INSERT INTO records (collection, id, position, value, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(collection, id) DO UPDATE SET position = excluded.position, value = excluded.value, updated_at = excluded.updated_at')
            .run(row.collection, row.id, row.position, this.sealer.seal(row.json, `records/${row.collection}/${row.id}`), now);
          if (row.collection === 'audit' && !previous) fresh.push(JSON.parse(row.json));
        } else if (row.table === 'entries') {
          this.db.prepare('INSERT INTO entries (collection, key, value) VALUES (?, ?, ?) ON CONFLICT(collection, key) DO UPDATE SET value = excluded.value')
            .run(row.collection, row.key, this.sealer.seal(row.json, `entries/${row.collection}/${row.key}`));
        } else {
          this.db.prepare('INSERT INTO secrets (name, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
            .run(row.name, this.secretSealer(row.name).seal(row.json, `secrets/${row.name}`), now);
        }
      }
      for (const key of known) {
        const [kind, first, second] = key.split('\u0000');
        if (kind === 's') this.db.prepare('DELETE FROM sections WHERE name = ?').run(first);
        else if (kind === 'r') this.db.prepare('DELETE FROM records WHERE collection = ? AND id = ?').run(first, second);
        else if (kind === 'e') this.db.prepare('DELETE FROM entries WHERE collection = ? AND key = ?').run(first, second);
        else this.db.prepare('DELETE FROM secrets WHERE name = ?').run(first);
      }
      // The Activity list keeps the newest 500 entries; the audit log keeps more (retention.mjs says for how long).
      for (const entry of fresh) this.auditLog.append({ type: entry?.type || 'activity', message: entry?.message || '', at: entry?.at || now, accounts: entry?.accounts }, { inTransaction: true });
    });
    this.rows = new Map([...next].map(([key, row]) => [key, row.table === 'records' ? { json: row.json, position: row.position } : { json: row.json }]));
  }

  // Records a security event or a change made outside the scanner (passphrase set, account removed...). It shows in
  // Activity like every other entry and goes into the audit log with it.
  record(type, message) {
    return this.update(state => note(state, type, message));
  }

  meta(key, value) {
    if (value === undefined) return this.db.prepare('SELECT value FROM meta WHERE key = ?').get(key)?.value ?? null;
    this.db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, String(value));
    return String(value);
  }

  // Removed rows are overwritten (database.mjs); this also empties the write-ahead log, where they would otherwise wait.
  compact() { try { this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch { /* It empties by itself later. */ } }

  close() {
    try { this.db.close(); } catch {}
    this.master.fill(0);
    for (const sealer of [this.sealer, this.auditLog.sealer, this.jobs.sealer, ...this.secretSealers.values()]) sealer.key.fill(0);
    this.auditLog.key.fill(0);
  }
}
