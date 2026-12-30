// The last check before a message reaches a person: one that still carries an address, a port, a status code, a file
// path or a system error code gives way to a plain sentence. The original goes to the log.
const TECHNICAL = /\b(?:127\.0\.0\.1|0\.0\.0\.0|localhost|\[::1\])|\bHTTP\s*\d{3}\b|\bstatus(?: code)? \d{3}\b|\bE(?:CONN|ADDR|NOENT|ACCES|PERM|TIMEDOUT|PIPE|BUSY|HOST|NOTFOUND)[A-Z]*\b|\b[A-Z]:[\\/]|\bat \S+:\d+:\d+|^(?:Type|Reference|Syntax|Range)Error\b/;
export const plainMessage = (message, fallback = 'Something went wrong. Try again. If it keeps happening, close InboxPilot and open it again.') => {
  const text = String(message || '').trim();
  return text && !TECHNICAL.test(text) ? text : fallback;
};

export class AppError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

// A service gave no answer at all. `cause` keeps why, so that App health can tell a PC without internet from a service that
// is down.
export const unreachable = (code, message, error) => Object.assign(new AppError(code, message, 503), { cause: error?.cause || error });
