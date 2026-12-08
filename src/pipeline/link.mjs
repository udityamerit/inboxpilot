// Links a change to the event it changes. When an email moves or cancels an interview or test, the earlier email about it
// is found by code: the same company, the same kind of event, and the time or day the change names (or, if it names none,
// the company's upcoming event). One match is updated; several are a question for the person; none leaves the email as it is.

// Words that name a company's legal form or line of business, not the company: "Acme Labs Pvt. Ltd." is "acme".
const FORM = new Set(['pvt', 'private', 'ltd', 'limited', 'inc', 'incorporated', 'llp', 'llc', 'plc', 'gmbh', 'corp', 'corporation', 'co', 'company', 'technologies', 'technology', 'tech', 'systems', 'solutions', 'labs', 'lab', 'software', 'services', 'india', 'global', 'group', 'the']);
export function companyKey(name) {
  const words = String(name || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean);
  const kept = words.filter(word => !FORM.has(word));
  return (kept.length ? kept : words).join(' ');
}
// "acme" and "acme foods" are the same company when one name starts the other.
export function sameCompany(a, b) {
  const [x, y] = [companyKey(a), companyKey(b)];
  if (!x || !y) return false;
  if (x === y) return true;
  const [short, long] = x.length < y.length ? [x, y] : [y, x];
  return long.startsWith(short + ' ');
}

const dayIn = (iso, timeZone) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
const dayOf = parts => parts ? `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}` : '';
// A cancellation of the whole drive or process covers every event of that company, not one.
const WHOLE = /\b(?:drive|hiring (?:freeze|process)|recruitment (?:process|drive)|campus (?:visit|recruitment)|placement process)\b/i;

export const active = alert => alert?.event?.start && !['moved', 'cancelled'].includes(alert.event.status);

// The earlier alerts a change refers to. `alert` carries company and change: { status, kind, previousStart, previousDate }.
export function earlierEvents(alerts, alert, { timeZone = 'Asia/Kolkata' } = {}) {
  const change = alert?.change;
  if (!change || !alert.company) return { targets: [], whole: false };
  const sentAt = +new Date(alert.receivedAt) || Date.now();
  const whole = change.status === 'cancelled' && WHOLE.test(`${alert.subject || ''}\n${alert.summary || ''}`);
  const kindFits = other => whole || !change.kind || !other.event.kind || other.event.kind === change.kind;
  const pool = alerts.filter(other => other.id !== alert.id && active(other) && !other.genuine && sameCompany(other.company, alert.company)
    && (+new Date(other.receivedAt) || 0) <= sentAt && kindFits(other));
  let targets;
  if (change.previousStart) {
    const at = +new Date(change.previousStart);
    targets = pool.filter(other => Math.abs(+new Date(other.event.start) - at) <= 90 * 60000);
    if (!targets.length) targets = pool.filter(other => dayIn(other.event.start, timeZone) === dayIn(change.previousStart, timeZone));
  } else if (change.previousDate) {
    targets = pool.filter(other => dayIn(other.event.start, timeZone) === dayOf(change.previousDate));
  } else {
    // No earlier time is named: the company's events that had not ended when the change was sent.
    targets = pool.filter(other => +new Date(other.event.end || other.event.start) > sentAt);
  }
  // The newest email about each event is the one that counts; two alerts at the same start are the same event.
  const unique = [...new Map(targets.sort((a, b) => +new Date(b.receivedAt) - +new Date(a.receivedAt)).map(other => [other.event.start, other])).values()];
  return { targets: unique, whole };
}
