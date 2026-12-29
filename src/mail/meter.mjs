import { hash } from '../mail.mjs';

// Google answers 5,000 requests a day for one Google app through its Gmail MCP server, and counts a search (or a list of
// drafts) as ten. The day starts at midnight in California. This meter counts what InboxPilot asks, so that checking for new
// mail slows down in good time and enough is always left for what you do yourself: opening, approving and sending.
export const DAILY = 5000;
export const KEPT = 800;
const COST = { search_threads: 10, list_drafts: 10 };
export const costOf = tool => COST[tool] || 1;

const PACIFIC = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function pacific(now) {
  const part = Object.fromEntries(PACIFIC.formatToParts(new Date(now)).map(item => [item.type, item.value]));
  return { day: `${part.year}-${part.month}-${part.day}`, minute: Number(part.hour) * 60 + Number(part.minute) };
}

export class RequestMeter {
  // load() and save(text) keep the count through a restart; it holds no address and no mail, only a number per Google app.
  constructor({ load = () => null, save = () => {}, now = Date.now, daily = DAILY } = {}) {
    Object.assign(this, { save, now, daily });
    let kept = null;
    try { kept = JSON.parse(load() || 'null'); } catch { kept = null; }
    this.day = kept?.day || '';
    this.used = new Map(Object.entries(kept?.used || {}));
  }

  // Accounts that sign in with the same Google app share one allowance. The start of a client ID is its app's number.
  static app(clientId) { return hash(String(clientId || '').split('-')[0]).slice(0, 12); }

  today() { const { day } = pacific(this.now()); if (day !== this.day) { this.day = day; this.used.clear(); } return day; }
  left(app) { this.today(); return Math.max(0, this.daily - (this.used.get(app) || 0)); }
  add(app, cost) { this.today(); this.used.set(app, (this.used.get(app) || 0) + cost); try { this.save(JSON.stringify({ day: this.day, used: Object.fromEntries(this.used) })); } catch { /* The count goes on in memory. */ } }
  // Google says the day's requests are used up, whatever was counted here.
  empty(app) { this.today(); this.used.set(app, this.daily); this.add(app, 0); }
  minutesLeft() { return 1440 - pacific(this.now()).minute; }
  resetsAt() { return this.now() + this.minutesLeft() * 60000; }

  // How long to wait between two checks for new mail, so that the day's requests last: a search for each account of this
  // Google app, and half as much again for what it finds. Infinity when only the part kept for you is left.
  every(app, accounts = 1) {
    const free = this.left(app) - KEPT;
    if (free <= 0) return Infinity;
    const minutes = this.minutesLeft() * COST.search_threads * 1.5 * Math.max(1, accounts) / free;
    return Math.round(Math.min(60, Math.max(3, minutes)) * 60000);
  }
}
