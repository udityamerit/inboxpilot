import { randomBytes, timingSafeEqual } from 'node:crypto';

// The secret that lets InboxPilot's own page use the local API. Any program on the computer, including those of other
// Windows users, can reach 127.0.0.1, so the secret is never served over HTTP:
// - the desktop app reads it from the service's private output pipe and gives it only to its own window;
// - a browser page gets it once, in exchange for a one-time link that expires after two minutes.
export const CLAIM_TTL_MS = 2 * 60_000;
const MAX_OPEN_CLAIMS = 20;

export class Session {
  constructor({ token = randomBytes(32).toString('hex'), now = Date.now } = {}) {
    this.token = token;
    this.now = now;
    this.claims = new Map();
  }

  check(supplied) {
    const given = Buffer.from(typeof supplied === 'string' ? supplied : ''), expected = Buffer.from(this.token);
    return given.length === expected.length && timingSafeEqual(given, expected);
  }

  // A one-time code for a link such as http://127.0.0.1:3210/#claim=<code>.
  claim() {
    this.prune();
    while (this.claims.size >= MAX_OPEN_CLAIMS) this.claims.delete(this.claims.keys().next().value);
    const code = randomBytes(24).toString('base64url');
    this.claims.set(code, this.now() + CLAIM_TTL_MS);
    return code;
  }

  // Returns the secret for a valid code and uses the code up; null for an unknown, used or expired code.
  redeem(code) {
    this.prune();
    if (typeof code !== 'string' || !this.claims.has(code)) return null;
    this.claims.delete(code);
    return this.token;
  }

  prune() {
    const now = this.now();
    for (const [code, until] of this.claims) if (until <= now) this.claims.delete(code);
  }
}
