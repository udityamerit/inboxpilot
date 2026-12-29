import { randomUUID } from 'node:crypto';
import { transaction } from './database.mjs';

// Work that must still happen after InboxPilot closes or while the network is down, kept in the database: for now,
// cancelling Google's access for an account you disconnected while Google could not be reached.
//
// A job is queued, then claimed for a while (a lease) while it runs. If it fails it waits longer each time and runs
// again, up to its number of attempts. A job whose run was cut off (InboxPilot closed or crashed) is taken up again once
// its lease ends. Payloads are encrypted like all other data; when a job ends, its payload is wiped.
export const BACKOFF = { first: 60_000, max: 6 * 3600_000 };
export const backoff = attempts => Math.min(BACKOFF.max, BACKOFF.first * 2 ** Math.max(0, attempts - 1));

export class JobQueue {
  constructor(db, sealer, { now = Date.now } = {}) {
    Object.assign(this, { db, sealer, now });
  }

  // Queues a job. With `dedupe`, a job with the same key that has not ended yet is kept and no new one is added.
  add({ kind, payload, dedupe = null, runAt = this.now(), maxAttempts = 12 }) {
    const id = randomUUID(), at = new Date(this.now()).toISOString();
    const result = this.db.prepare(`INSERT INTO jobs (id, kind, dedupe, payload, state, run_at, max_attempts, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'queued', ?, ?, ?, ?) ON CONFLICT(dedupe) DO NOTHING`)
      .run(id, kind, dedupe, this.sealer.sealJson(payload, `jobs/${id}`), runAt, maxAttempts, at, at);
    return result.changes ? id : null;
  }

  // Takes the next due job and leases it, or returns null.
  claim({ lease = 120_000 } = {}) {
    return transaction(this.db, () => {
      const now = this.now();
      const row = this.db.prepare(`SELECT id, kind, payload, attempts, max_attempts FROM jobs
        WHERE (state IN ('queued', 'retry') AND run_at <= ?) OR (state = 'running' AND lease_until < ?)
        ORDER BY run_at LIMIT 1`).get(now, now);
      if (!row) return null;
      this.db.prepare(`UPDATE jobs SET state = 'running', lease_until = ?, attempts = attempts + 1, updated_at = ? WHERE id = ?`)
        .run(now + lease, new Date(now).toISOString(), row.id);
      return { id: row.id, kind: row.kind, payload: this.sealer.openJson(row.payload, `jobs/${row.id}`), attempt: row.attempts + 1, maxAttempts: row.max_attempts };
    });
  }

  end(id, state, error = '') {
    this.db.prepare(`UPDATE jobs SET state = ?, payload = x'', dedupe = NULL, lease_until = NULL, last_error = ?, updated_at = ? WHERE id = ?`)
      .run(state, String(error).slice(0, 300), new Date(this.now()).toISOString(), id);
  }

  complete(id) { this.end(id, 'done'); }

  // Schedules another try, or ends the job when it has no tries left (or the error says trying again cannot help).
  // Returns true when the job will run again.
  fail(job, error, { retry = true } = {}) {
    const message = String(error?.message || error || 'failed');
    if (!retry || job.attempt >= job.maxAttempts) { this.end(job.id, 'failed', message); return false; }
    this.db.prepare(`UPDATE jobs SET state = 'retry', run_at = ?, lease_until = NULL, last_error = ?, updated_at = ? WHERE id = ?`)
      .run(this.now() + backoff(job.attempt), message.slice(0, 300), new Date(this.now()).toISOString(), job.id);
    return true;
  }

  // What the unfinished jobs of one kind hold, for work that must be tried now instead of later.
  payloads(kind) {
    return this.db.prepare("SELECT id, payload FROM jobs WHERE state IN ('queued', 'retry', 'running') AND kind = ?").all(kind).map(row => this.sealer.openJson(row.payload, `jobs/${row.id}`));
  }

  pending(kind = null) {
    return this.db.prepare(`SELECT COUNT(*) AS count FROM jobs WHERE state IN ('queued', 'retry', 'running')${kind ? ' AND kind = ?' : ''}`).get(...(kind ? [kind] : [])).count;
  }
}

// Runs due jobs one at a time, every `interval`. Each handler gets the job's payload and its attempt number; it throws to
// fail. An error with `retry: false` ends the job at once. `ended(job, ok, error)` hears about every job that ends.
export class JobRunner {
  constructor(queue, handlers, { interval = 30_000, ended = async () => {} } = {}) {
    Object.assign(this, { queue, handlers, interval, ended });
    this.timer = null;
    this.running = null;
  }

  start() {
    this.stopping = false;
    this.timer = setInterval(() => this.run(), this.interval);
    this.timer.unref?.();
    this.run();
  }

  // Waits for the job under way and takes no other, so the database is never closed in the middle of one.
  async stop() {
    this.stopping = true;
    clearInterval(this.timer);
    this.timer = null;
    await this.running;
  }

  run() {
    if (!this.running && !this.stopping) this.running = this.drain().catch(error => console.error(`Background job error: ${error.code || error.message}`)).finally(() => { this.running = null; });
    return this.running;
  }

  async drain() {
    while (!this.stopping) {
      const job = this.queue.claim();
      if (!job) return;
      const handler = this.handlers[job.kind];
      try {
        if (!handler) throw Object.assign(new Error(`No handler for ${job.kind}`), { retry: false });
        await handler(job.payload, job);
        this.queue.complete(job.id);
        await this.ended(job, true);
      } catch (error) {
        this.onProblem?.(error);
        if (!this.queue.fail(job, error, { retry: error.retry !== false })) await this.ended(job, false, error);
      }
    }
  }
}
