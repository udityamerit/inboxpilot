// Signs InboxPilot release files with the release key (Ed25519), next to each file as "<file>.sig".
// The app installs an update only when its signature matches the public key built into the app (src/security/release-key.mjs).
//
//   node scripts/sign-release.mjs <file> [<file> ...]   sign files (writes <file>.sig)
//   node scripts/sign-release.mjs --init                create the key once; prints the public key to build into the app
//
// The private key never enters the repository. It is kept outside it, encrypted for this Windows account:
// %USERPROFILE%\.inboxpilot\release-signing-key.dpapi, or the path in INBOXPILOT_SIGNING_KEY.
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { protectText, unprotectText } from '../src/store.mjs';
import { releaseMessage, verifyRelease, RELEASE_PUBLIC_KEY } from '../src/security/release-key.mjs';

const keyFile = process.env.INBOXPILOT_SIGNING_KEY || join(homedir(), '.inboxpilot', 'release-signing-key.dpapi');

async function sha256(file) {
  const hash = createHash('sha256');
  await pipeline(createReadStream(file), hash);
  return hash.digest('hex');
}

async function init() {
  if (existsSync(keyFile)) throw new Error(`A release key already exists at ${keyFile}. Remove it first only if you mean to replace it; every installed copy would then refuse updates signed with the new key until it is updated by hand.`);
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  await mkdir(dirname(keyFile), { recursive: true });
  await writeFile(keyFile, await protectText(privateKey.export({ format: 'pem', type: 'pkcs8' })), { flag: 'wx' });
  console.log(`Release key saved, encrypted for this Windows account: ${keyFile}`);
  console.log('Back it up somewhere safe (it only works for this Windows account). Public key for src/security/release-key.mjs:');
  console.log(publicKey.export({ format: 'der', type: 'spki' }).toString('base64'));
}

async function signFiles(files) {
  if (!files.length) throw new Error('Name the files to sign.');
  if (!existsSync(keyFile)) throw new Error(`No release key at ${keyFile}. Create one with --init.`);
  const privateKey = createPrivateKey(await unprotectText(await readFile(keyFile, 'utf8')));
  const derived = createPublicKey(privateKey).export({ format: 'der', type: 'spki' }).toString('base64');
  if (derived !== RELEASE_PUBLIC_KEY) throw new Error('This release key does not match the public key built into the app (src/security/release-key.mjs).');
  for (const file of files) {
    const name = basename(file), digest = await sha256(file);
    const signature = sign(null, Buffer.from(releaseMessage(name, digest)), privateKey).toString('base64');
    if (!verifyRelease(name, digest, signature)) throw new Error(`The signature for ${name} did not verify.`);
    await writeFile(`${file}.sig`, signature + '\n');
    console.log(`Signed ${name}`);
  }
}

const args = process.argv.slice(2);
(args[0] === '--init' ? init() : signFiles(args)).catch(error => { console.error(error.message); process.exitCode = 1; });
