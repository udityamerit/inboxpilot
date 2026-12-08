import { createPublicKey, verify } from 'node:crypto';

// InboxPilot's release signing key (Ed25519, public part). Each release file has "<file>.sig" next to it, made by
// scripts/sign-release.mjs with the private key, which never leaves the maintainer's computer. The app installs an update
// only when the signature matches this key, so a changed file, or a file put up by someone else, is refused.
export const RELEASE_PUBLIC_KEY = 'MCowBQYDK2VwAyEA1ExHIuG6kWCdB3E9hzHJxgmEgokBZ5Ju2z5QqVJDb4I=';

// What is signed: the file's name and SHA-256, so a signature cannot be reused for another file or version.
export const releaseMessage = (fileName, sha256) => `InboxPilot release v1\n${fileName}\n${String(sha256).toLowerCase()}\n`;

export function verifyRelease(fileName, sha256, signature, publicKey = RELEASE_PUBLIC_KEY) {
  try {
    const bytes = Buffer.from(String(signature).trim(), 'base64');
    if (bytes.length !== 64) return false;
    const key = createPublicKey({ key: Buffer.from(publicKey, 'base64'), format: 'der', type: 'spki' });
    return verify(null, Buffer.from(releaseMessage(fileName, sha256)), key, bytes);
  } catch { return false; }
}
