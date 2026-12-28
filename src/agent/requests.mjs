// Applications you asked for with Draft application. Each one joins a line and is written in turn, while scans, questions
// and everything else carry on: a click is never refused because the model is at work. The model queue puts the letter you
// asked for ahead of the scan's next email (pipeline/model-queue.mjs). The line is kept with your data, so what was asked
// for before InboxPilot closed is written after it opens again.
import { randomUUID } from 'node:crypto';
import { AppError } from '../errors.mjs';

const MOST = 50;
const own = (request, alertId, recruiterEmail) => request.alertId === alertId && request.recruiterEmail === recruiterEmail;
export const requestsOf = state => state.requests || [];

export class Requests {
  // write(alertId, recruiterEmail) writes one application and returns its draft. ready(state) throws what must be put right first.
  // may(state, request) is false while its email belongs to an account you have not chosen: it waits until you do.
  constructor({ store, now = Date.now, write, ready = () => {}, may = () => true, health = null }) { Object.assign(this, { store, now, write, ready, may, health }); this.stopped = false; this.working = null; }

  async add(alertId, recruiterEmail = '') {
    const state = this.store.read(), alert = state.alerts.find(item => item.id === alertId);
    if (!alert) throw new AppError('ALERT_MISSING', 'Email not found.');
    this.ready(state);
    const opening = recruiterEmail ? (alert.openings || []).find(item => item.recruiterEmail === recruiterEmail) : null;
    if (recruiterEmail && !opening) throw new AppError('OPENING_MISSING', 'That opening is no longer listed. Refresh and try again.');
    const { role = '', company = '' } = opening || alert, id = randomUUID();
    const place = await this.store.update(data => {
      const list = requestsOf(data).filter(item => !(own(item, alertId, recruiterEmail) && item.status === 'failed'));
      if (!list.some(item => own(item, alertId, recruiterEmail))) {
        if (list.filter(item => item.status !== 'failed').length >= MOST) throw new AppError('QUEUE_FULL', `${MOST} applications are already waiting to be written. Add more when some are done.`);
        list.push({ id, alertId, recruiterEmail, role: String(role || ''), company: String(company || ''), subject: alert.subject, at: new Date(this.now()).toISOString(), status: 'waiting', error: '' });
      }
      data.requests = list;
      return list.filter(item => item.status !== 'failed').findIndex(item => own(item, alertId, recruiterEmail)) + 1;
    });
    this.pump();
    return { queued: true, place };
  }
  // Takes one out of the line. One that is being written is finished, then thrown away with the line's entry gone.
  async remove(id) {
    await this.store.update(data => {
      const found = requestsOf(data).find(item => item.id === id);
      if (found?.status === 'writing') throw new AppError('REQUEST_WRITING', 'This one is being written now. You can discard it when it is ready.');
      data.requests = requestsOf(data).filter(item => item.id !== id);
    });
    return { removed: true };
  }

  // After a restart, one that was half written starts again.
  async begin() {
    if (this.store.peek(state => requestsOf(state).some(item => item.status === 'writing'))) await this.store.update(data => { for (const item of requestsOf(data)) if (item.status === 'writing') item.status = 'waiting'; });
    this.pump();
  }
  pump() {
    if (this.stopped || this.working) return this.working;
    this.working = this.work().catch(() => {}).finally(() => { this.working = null; if (!this.stopped && this.store.peek(state => requestsOf(state).some(item => item.status === 'waiting' && this.may(state, item)))) this.pump(); });
    return this.working;
  }
  async work() {
    while (!this.stopped) {
      const next = await this.store.update(data => { const found = requestsOf(data).find(item => item.status === 'waiting' && this.may(data, item)); if (found) found.status = 'writing'; return found && structuredClone(found); });
      if (!next) return;
      let error = '';
      try { await this.write(next.alertId, next.recruiterEmail); }
      catch (failure) { this.health?.()?.problem('letters', 'write an application', failure); error = failure instanceof AppError ? failure.message : 'InboxPilot could not write this application. Try again.'; }
      await this.store.update(data => {
        if (error) Object.assign(requestsOf(data).find(item => item.id === next.id) || {}, { status: 'failed', error });
        else data.requests = requestsOf(data).filter(item => item.id !== next.id);
      });
    }
  }
  get busy() { return !!this.working; }
  async stop() { this.stopped = true; await this.working; }
}
