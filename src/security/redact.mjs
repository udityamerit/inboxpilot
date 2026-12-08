// Keeps secrets and personal data out of what the service prints. In the desktop app that output is saved to
// %LOCALAPPDATA%\InboxPilot\logs\service.log, which people may attach to a problem report.
const HIDDEN = '[hidden]';
const RULES = [
  [/\bBearer\s+[\w.~+/-]+=*/gi, 'Bearer ' + HIDDEN],
  [/\bya29\.[\w.-]+/g, HIDDEN], // Google access tokens
  [/\b1\/\/[\w.-]{20,}/g, HIDDEN], // Google refresh tokens
  [/\bGOCSPX-[\w-]+/g, HIDDEN], // Google OAuth client secrets
  [/\bAIza[\w-]{30,}/g, HIDDEN], // Google API keys
  [/\bsk-[\w-]{20,}/g, HIDDEN], // OpenRouter and similar keys
  [/\bgsk_\w{20,}/g, HIDDEN], // Groq keys
  [/\bgh[pousr]_\w{20,}/g, HIDDEN], // GitHub tokens
  [/\b[a-f0-9]{64}\b/gi, HIDDEN], // The local session secret (and any other 256-bit hex value)
  [/([?&#](?:access_token|refresh_token|id_token|client_secret|code|key|token|claim)=)[^&\s"']+/gi, '$1' + HIDDEN],
  [/("(?:access_token|refresh_token|id_token|client_secret|clientSecret|apiKey|api_key|token|session|password)"\s*:\s*")(?:[^"\\]|\\.)*"/gi, '$1' + HIDDEN + '"'],
  // Email addresses keep their first letter and domain, which is enough to tell accounts apart in a report.
  [/\b([A-Za-z0-9])[A-Za-z0-9._%+-]*@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)/g, '$1***@$2'],
];

export function redact(value) {
  let text = String(value);
  for (const [pattern, replacement] of RULES) text = text.replace(pattern, replacement);
  return text;
}

const clean = value => value instanceof Error ? redact(value.stack || `${value.name}: ${value.message}`) : typeof value === 'string' ? redact(value) : value;

// Routes console output through redact(). Objects other than errors are printed as they are; the service logs only strings and errors.
export function installLogRedaction(target = console) {
  for (const method of ['log', 'info', 'warn', 'error']) {
    const original = target[method].bind(target);
    target[method] = (...args) => original(...args.map(clean));
  }
}
