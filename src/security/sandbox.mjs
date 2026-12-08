import { spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Attachments come from unknown senders, so the libraries that read them run in a separate Node process under Node's
// permission model. That process may read InboxPilot's own code and nothing else: not your data, your documents or
// your user folder. It cannot write files, start programs or threads, or load native code. Code built from strings
// (eval, new Function) is refused too, which is how most PDF reader exploits run their code.
const ROOT = fileURLToPath(new URL('../..', import.meta.url));

// The folders the reader may read. While developing, node_modules can be a link to another folder, and Node checks
// both the link and the folder it leads to.
function readableFolders() {
  const folders = [path.join(ROOT, 'src'), path.join(ROOT, 'node_modules')];
  return [...new Set(folders.flatMap(folder => { try { return [folder, realpathSync(folder)]; } catch { return [folder]; } }))];
}

export function sandboxFlags({ render = false } = {}) {
  const flags = ['--permission', ...readableFolders().map(folder => `--allow-fs-read=${folder}`), '--disallow-code-generation-from-strings', '--max-old-space-size=256'];
  // Drawing a scanned PDF's pages needs the canvas library, which is native code. Only that step may load it.
  if (render) flags.push('--allow-addons');
  return flags;
}

// Starts a sandboxed Node process. Its environment is almost empty, so API keys kept in environment variables and
// NODE_OPTIONS never reach it.
export function spawnSandboxed(args, { render = false } = {}) {
  const env = process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {};
  return spawn(process.execPath, [...sandboxFlags({ render }), ...args], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env });
}

// Node 24's permission model has no switch for the network, so the reader takes it away from itself before it loads
// any library: the network modules cannot be imported or required, and fetch and WebSocket are gone. (Programs,
// threads and the inspector need no such step: the permission model refuses them.)
const NETWORK = ['net', 'http', 'https', 'http2', 'tls', 'dgram', 'dns'];

export function lockDown({ render = false } = {}) {
  const blocked = render ? NETWORK : [...NETWORK, '@napi-rs/canvas'];
  const refuse = specifier => {
    const name = String(specifier).replace(/^node:/, '');
    if (blocked.some(entry => name === entry || name.startsWith(`${entry}/`))) {
      throw Object.assign(new Error(`The document reader cannot use ${name}.`), { code: 'ERR_ACCESS_DENIED' });
    }
  };
  registerHooks({ resolve(specifier, context, next) { refuse(specifier); return next(specifier, context); } });
  const getBuiltinModule = process.getBuiltinModule.bind(process);
  process.getBuiltinModule = name => { refuse(name); return getBuiltinModule(name); };
  for (const name of ['fetch', 'WebSocket', 'EventSource']) delete globalThis[name];
  if (!render) {
    // Reading text draws nothing, so PDF.js gets stand-ins for the drawing classes it looks for when it loads, and
    // the canvas library is never loaded.
    globalThis.DOMMatrix ??= class DOMMatrix { a = 1; b = 0; c = 0; d = 1; e = 0; f = 0; };
    globalThis.ImageData ??= class ImageData {};
    globalThis.Path2D ??= class Path2D {};
  }
}
