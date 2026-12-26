// One model job at a time, the most urgent first. Ollama on a laptop answers one request at a time anyway; the queue
// decides which goes next, so a question you ask while a scan runs is answered before the scan's next email, and a reply
// to one of your applications is read before a newsletter. Code work (Gmail, attachments, dates, linking) never waits here.

export const PRIORITY = { ask: 0, reply: 1, call: 2, 'placement-round': 3, notice: 3, mail: 4, letter: 5 };

export class ModelQueue {
  constructor() { this.waiting = []; this.busy = false; this.order = 0; }
  get length() { return this.waiting.length + (this.busy ? 1 : 0); }
  // Runs `job` when every more urgent job, and every equally urgent one queued before it, has finished.
  run(priority, job) {
    return new Promise((resolve, reject) => {
      this.waiting.push({ priority: Number.isFinite(priority) ? priority : PRIORITY.mail, order: this.order++, job, resolve, reject });
      this.waiting.sort((a, b) => a.priority - b.priority || a.order - b.order);
      this.next();
    });
  }
  async next() {
    if (this.busy) return;
    const item = this.waiting.shift();
    if (!item) return;
    this.busy = true;
    try { item.resolve(await item.job()); } catch (error) { item.reject(error); } finally { this.busy = false; this.next(); }
  }
}

// The model provider as seen by one kind of work: its generate() calls wait their turn in the queue; everything else
// (inspect, start, the model list) passes straight through.
export function queuedProvider(provider, queue, priority) {
  return new Proxy(provider, {
    get(target, key) {
      if (key === 'generate') return request => queue.run(priority, () => target.generate(request));
      const value = target[key];
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}
