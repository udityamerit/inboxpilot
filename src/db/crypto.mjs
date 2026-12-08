import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto';
import { AppError } from '../errors.mjs';

// Field encryption for the database. One 256-bit master key, kept by the vault (vault.mjs), never touches the disk
// unwrapped. Each purpose (records, each secret, the audit log, jobs) gets its own key derived from it with HKDF, so a
// key used for one purpose can never open another's data.
export const deriveKey = (master, purpose) => Buffer.from(hkdfSync('sha256', master, Buffer.alloc(0), `inboxpilot:${purpose}`, 32));

const FORMAT = 1;

// AES-256-GCM. Every value is sealed with the place it belongs to (its table, collection and id) as associated data,
// so a value copied to another row, or a row swapped with another, fails to open instead of being read as something else.
export class Sealer {
  constructor(key) {
    if (!Buffer.isBuffer(key) || key.length !== 32) throw new Error('A 32-byte key is required.');
    this.key = key;
  }

  seal(value, place) {
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', this.key, iv);
    cipher.setAAD(Buffer.from(place, 'utf8'));
    const body = Buffer.concat([cipher.update(Buffer.isBuffer(value) ? value : Buffer.from(String(value), 'utf8')), cipher.final()]);
    return Buffer.concat([Buffer.from([FORMAT]), iv, cipher.getAuthTag(), body]);
  }

  open(blob, place) {
    const bytes = Buffer.from(blob);
    try {
      if (bytes[0] !== FORMAT || bytes.length < 29) throw new Error('format');
      const decipher = createDecipheriv('aes-256-gcm', this.key, bytes.subarray(1, 13));
      decipher.setAAD(Buffer.from(place, 'utf8'));
      decipher.setAuthTag(bytes.subarray(13, 29));
      return Buffer.concat([decipher.update(bytes.subarray(29)), decipher.final()]);
    } catch {
      throw new AppError('VAULT_CORRUPT', 'Part of your InboxPilot data could not be read. Nothing was changed or reset.', 503);
    }
  }

  sealJson(value, place) { return this.seal(JSON.stringify(value), place); }
  openJson(blob, place) { return JSON.parse(this.open(blob, place).toString('utf8')); }
}

export const mac = (key, text) => createHmac('sha256', key).update(text, 'utf8').digest('hex');
