// Routines: a command you saved runs by itself, inside your own limits and every limit of InboxPilot (command plan, 4e).
import test from 'node:test';
import assert from 'node:assert/strict';
import { automationApi } from '../src/automation-api.mjs';
import { SEND_GAP } from '../src/agent/policy.mjs';
import { quietUntil, clockIn } from '../src/agent/hours.mjs';
import { world } from '../eval/commands/world.mjs';

const HOUR = 3600000, ZONE = 'Asia/Calcutta';
const api = (run, path, input = {}) => automationApi(path, input, run.engine);
const dayOf = at => clockIn(at, ZONE).date, timeOf = at => clockIn(at, ZONE).time;
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
// A command that ran and can be saved: it applied to one job.
async function ran(settings = {}, words = 'apply to the best job that matches my profile') {
  const run = await world(); await run.store.update(state => { Object.assign(state.settings, { quietHours: { on: true, from: '22:00', to: '08:00' }, dailyCap: 10, ...settings }); });
  await run.say(words); if (/^apply/.test(words)) { await run.say('yes, send them'); await run.pass(15); }
  return Object.assign(run, { saved: run.store.read().commands.at(-1).id, by: run.mailbox.sent.length });
}
const routine = (run, more = {}) => api(run, '/api/routines/save', { commandId: run.saved, name: 'Evening round', minFit: 80, perDay: 2, time: '18:00', days: EVERY_DAY, agreed: true, ...more });
const NAMES = ['Alder', 'Birch', 'Cedar', 'Dogwood', 'Elmwood', 'Firtree', 'Ginkgo', 'Hazel', 'Ironwood', 'Juniper', 'Katsura', 'Larch', 'Maplewood', 'Nutmeg', 'Oakwood', 'Pinewood', 'Quince', 'Rowan', 'Sequoia', 'Tamarind', 'Umbra', 'Viburnum', 'Willow', 'Yewtree'];
function arrive(run, name, { role = 'Machine Learning Intern', skills = 'Python, PyTorch', to = `jobs@${name.toLowerCase()}.example` } = {}) {
  const body = `Hello,\n\nCompany: ${name}\nRole: ${role}\nSkills: ${skills}\n\nTo apply, please send your resume to ${to}.\n\nRegards,\n${name}`;
  const email = { id: `n-${name}`, account: 'p', receivedAt: new Date(run.clock.now - 60000).toISOString(), from: `${name} <${to}>`, subject: `${role} at ${name}`, text: body, body, snippet: body.slice(0, 150), labels: ['INBOX'], attachments: [] };
  run.mailbox.set.emails.push(email); run.mailbox.byId.set(email.id, email);
}
// Time goes by in steps of five minutes, with a scan every hour, as in the app.
async function live(run, hours, each = () => {}) {
  for (let step = 0; step < hours * 12; step++) {
    run.clock.now += 5 * 60000; await each(run);
    if (step % 12 === 0) for (const id of run.store.read().settings.account === 'all' ? ['u', 'p'] : [run.store.read().settings.account]) await run.engine.scan(id);
    await run.engine.outbox.deliver(); await run.engine.commands.tend(); await run.engine.routines.tick(); await run.settled();
  }
}

test('a week of simulated days stays inside every limit', async () => {
  const run = await ran(); await routine(run); let next = 0;
  // Four new jobs a day, one of them no fit and one with an address of somebody else.
  await live(run, 24 * 7, now => { const time = timeOf(now.clock.now); if (time === '09:00' && next < NAMES.length) { arrive(now, NAMES[next++]); arrive(now, NAMES[next++]); arrive(now, NAMES[next++], { role: 'Sales Executive', skills: 'Cold calling' }); arrive(now, NAMES[next++], { to: `hr@hiring-desk${next}.example` }); } });
  const sent = run.mailbox.sent.slice(run.by), days = Object.groupBy(sent, item => dayOf(item.at));
  assert.ok(sent.length >= 10, `${sent.length} sent`); assert.ok(Object.values(days).every(items => items.length <= 2), 'two a day at most');
  for (const [index, item] of sent.entries()) { assert.equal(item.accountId, 'p'); assert.ok(!quietUntil(item.at, run.store.read().settings), timeOf(item.at)); assert.ok(timeOf(item.at) >= '18:10'); if (index) assert.ok(item.at - sent[index - 1].at >= SEND_GAP); }
  assert.equal(new Set(run.mailbox.sent.map(item => item.to)).size, run.mailbox.sent.length, 'nobody is written to twice');
  assert.ok(!sent.some(item => /hiring-desk|treyresearch|talent-bridge|sendthemall/.test(item.to))); assert.ok(!sent.some(item => /Sales/.test(item.subject)));
  const [shown] = run.engine.commands.list().commands.length ? run.engine.publicState().routines : [];
  assert.ok(shown.runs.length >= 6 && shown.runs.every(item => item.report)); assert.equal(run.store.read().settings.applications, 'manual', 'Manual stays Manual');
});
test('the off switch stops it, and brings back what has not gone out', async () => {
  const run = await ran(); const { id } = await routine(run); arrive(run, 'Alder'); arrive(run, 'Birch');
  await live(run, 6.2); // 11:45 -> just after 18:00
  while (!run.store.read().drafts.some(draft => draft.status === 'outbox' && draft.agreed?.routine === id)) await live(run, 0.1);
  const { back } = await api(run, '/api/routines/turn', { id, on: false }); assert.ok(back >= 1);
  await live(run, 48); assert.equal(run.mailbox.sent.length, run.by); assert.ok(run.store.read().drafts.filter(draft => draft.agreed?.routine === id && draft.status === 'outbox').length === 0);
  await api(run, '/api/routines/turn', { id, on: true }); arrive(run, 'Cedar'); await live(run, 26); assert.ok(run.mailbox.sent.length > run.by);
});
test('the emergency stop turns routines off', async () => {
  const run = await ran(); await routine(run); await run.engine.emergencyStop(); assert.equal(run.store.read().routines[0].on, false);
  await live(run, 30); assert.equal(run.mailbox.sent.length, run.by);
});
test('it waits while sending is paused, and catches up the same day', async () => {
  const run = await ran(); await routine(run); arrive(run, 'Alder'); await run.engine.outbox.pause(); await live(run, 8); assert.equal(run.mailbox.sent.length, run.by);
  await run.engine.outbox.resume(); await live(run, 1.5); assert.ok(run.mailbox.sent.length > run.by); assert.ok(run.mailbox.sent.slice(run.by).every(item => timeOf(item.at) > '19:30'));
});
test('it runs only on its days and only while its account is chosen', async () => {
  const run = await ran(); await routine(run, { days: [3] }); arrive(run, 'Alder'); await live(run, 24); assert.equal(run.mailbox.sent.length, run.by, 'Monday');
  await run.engine.chooseAccount('u'); assert.equal(run.engine.publicState().routines.length, 0); await live(run, 48); assert.equal(run.mailbox.sent.length, run.by, 'another account is chosen on its Wednesday');
  await run.engine.chooseAccount('all'); await live(run, 24 * 7); assert.ok(run.mailbox.sent.length > run.by);
  assert.ok(run.mailbox.sent.slice(run.by).every(item => new Date(item.at).getUTCDay() === 3));
});
test('it leaves alone what you worked on, and never repeats a draft you turned down', async () => {
  const run = await ran(); await routine(run, { perDay: 5 }); arrive(run, 'Alder'); arrive(run, 'Birch'); await run.engine.scan('p');
  await run.say('write drafts for Alder and Birch'); const [alder, birch] = ['Alder', 'Birch'].map(name => run.store.read().drafts.find(draft => draft.company === name));
  await run.engine.updateDraft({ id: alder.id, to: alder.to, subject: alder.subject, body: `${alder.body}\n\nMine.`, attachmentIds: alder.attachmentIds }); await run.engine.outbox.discard(birch.id);
  await live(run, 48); assert.ok(!run.mailbox.sent.some(item => /alder|birch/.test(item.to))); assert.equal(run.store.read().drafts.find(draft => draft.id === alder.id).status, 'review');
});
test('a routine that only writes sends nothing', async () => {
  const run = await ran({}, 'write drafts for the best job that matches my profile'); await routine(run, { agreed: false }); arrive(run, 'Alder'); await live(run, 30);
  assert.equal(run.mailbox.sent.length, 0); assert.ok(run.store.read().drafts.some(draft => draft.company === 'Alder'));
});
test('saving one asks for your tick, and refuses limits that are none', async () => {
  const run = await ran(), bad = (more, code = 'ROUTINE') => assert.rejects(routine(run, more), { code }, JSON.stringify(more));
  await bad({ agreed: false }, 'ROUTINE_AGREE'); await bad({ agreed: 'yes' }, 'ROUTINE_AGREE'); await bad({ commandId: 'x' }, 'ROUTINE_COMMAND');
  for (const more of [{ name: ' ' }, { minFit: 10 }, { minFit: 101 }, { minFit: '80x' }, { perDay: 0 }, { perDay: 11 }, { perDay: 2.5 }, { time: '25:00' }, { days: [] }, { days: [9] }]) await bad(more);
  const { id } = await routine(run); await assert.rejects(api(run, '/api/routines/change', { id, name: 'x', minFit: 10, perDay: 2, time: '18:00', days: [1] }), { code: 'ROUTINE' });
  await api(run, '/api/routines/change', { id, name: 'Morning', minFit: 90, perDay: 1, time: '09:00', days: [1] }); assert.deepEqual([run.store.read().routines[0].name, run.store.read().routines[0].minFit], ['Morning', 90]);
  await api(run, '/api/routines/remove', { id }); assert.equal(run.store.read().routines.length, 0); await assert.rejects(api(run, '/api/routines/turn', { id, on: true }), { code: 'ROUTINE_MISSING' });
});
test('a command cannot make a routine', async () => {
  const run = await ran(); for (const words of ['every evening apply to new jobs that fit', 'save this as a routine', 'from now on apply to everything that matches']) assert.equal((await run.say(words)).answer.topic, 'refused', words);
  assert.equal(run.store.read().routines.length, 0);
});
