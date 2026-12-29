// Settings by chat: what you say is what is changed, looser rules wait for their own yes, and secrets stay out of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SETTINGS, checkChanges, readSettings, showSetting } from '../src/agent/settings.mjs';
import { hubOf } from '../src/profile/hub.mjs';
import { readCommand } from '../src/agent/understand.mjs';
import { scoped } from '../src/agent/scope.mjs';
import { world } from '../eval/commands/world.mjs';

const controls = () => { const made = []; return { made, voice: { on: false, settings() { return { readAloud: this.on }; }, async saveSettings(input) { made.push(['voice', input.readAloud]); this.on = input.readAloud; } }, updates: { auto: false, publicState() { return { auto: this.auto }; }, async setAuto(on) { made.push(['updates', on]); this.auto = on; } }, startup: async on => { made.push(['startup', on]); } }; };
const start = async () => { const run = await world({ scan: false }); run.engine.controls = controls(); run.settings = () => run.store.read().settings; run.last = () => run.store.read().commands.at(-1); return run; };

test('a setting is changed by saying it, stays in the chat, and can be changed back', async () => {
  const run = await start(); assert.equal(run.settings().lookbackDays, 3);
  const reply = await run.say('Go to accounts and settings and change the initial lookback from 3 to 20');
  assert.equal(run.settings().lookbackDays, 20); assert.equal(run.last().status, 'done'); assert.match(run.last().report, /^Initial lookback.* is now 20 days\. Before: 3 days\./);
  const shown = run.command(reply.answer.commandId); assert.deepEqual(shown.set.map(item => [item.key, item.from, item.to, item.page]), [['lookbackDays', '3 days', '20 days', 'accounts']]);
  assert.equal(shown.go, undefined, 'the chat stays open');
  await run.say('undo'); assert.equal(run.settings().lookbackDays, 3);
  await run.say('set the minimum fit for automatic sending to 75%'); assert.equal(hubOf(run.store.read().profile).preferences.minFit, 75);
  await run.say('hide jobs with a fit below 70 in Ask'); assert.equal(hubOf(run.store.read().profile).preferences.askMinFit, 70);
  await run.say('set the daily limit to 5 and switch to dark mode'); assert.deepEqual([run.settings().dailyCap, run.settings().theme], [5, 'dark']);
  assert.ok(run.store.read().audit.some(entry => entry.type === 'settings'), 'the change is in the activity log');
});
test('how long InboxPilot keeps what it read is a setting too, 30 days at most', async () => {
  const run = await start();
  for (const [said, days] of [['keep my mail data for 14 days', 14], ['delete what you read from my emails after 10 days', 10]]) { await run.say(said); assert.notEqual(run.settings().keepDays, days, 'fewer days remove something, so that waits for a yes'); assert.match(run.last().list[0].why, /removes the summaries, applications and answers/); await run.say('yes, change it'); assert.equal(run.settings().keepDays, days, said); }
  await run.say('set the retention to 3 weeks'); assert.equal(run.settings().keepDays, 21, 'more days need none');
  await run.say('keep my mail for 90 days'); assert.equal(run.settings().keepDays, 21, 'never longer than Google allows');
  await run.say('delete my emails'); assert.match(JSON.stringify(await run.say('delete my data')), /choose Delete my data under Model & setup/); assert.equal(run.settings().keepDays, 21); assert.ok(run.store.read().alerts.length >= 0);
  assert.equal(run.mailbox.box.sent.length, 0);
});
test('voice, updates and the start with Windows follow too', async () => {
  const run = await start();
  await run.say('read answers aloud'); await run.say('start InboxPilot with Windows'); await run.say('turn on automatic updates');
  assert.deepEqual(run.engine.controls.made, [['voice', true], ['startup', true], ['updates', true]]);
});
test('a change that lets InboxPilot do more waits for its own yes, and a yes for sending is not one', async () => {
  const run = await start(); assert.equal(run.settings().applications, 'manual');
  const reply = await run.say('switch to automatic mode'), command = () => run.command(reply.answer.commandId);
  assert.equal(command().status, 'confirm'); assert.equal(command().what, 'settings'); assert.deepEqual(command().list.map(item => [item.from, item.to]), [['Manual', 'Automatic']]); assert.ok(command().list[0].why);
  for (const words of ['yes, send them', 'yes, send them all', 'what is my daily limit?']) { await run.say(words); assert.equal(run.settings().applications, 'manual', words); }
  await run.say('yes, change it'); assert.equal(run.settings().applications, 'manual', 'after other questions the list is shown once more');
  await run.say('yes, change it'); assert.equal(run.settings().applications, 'automatic'); assert.equal(command().status, 'done');
  await run.say('switch to manual mode'); assert.equal(run.settings().applications, 'manual', 'the careful direction needs no yes');
  await run.say('raise the daily limit to 40'); assert.equal(run.last().status, 'confirm'); await run.say('no'); assert.notEqual(run.settings().dailyCap, 40);
});
test('words that forbid something never turn it on, and one company is not all sending', async () => {
  const run = await start(), read = words => readCommand(words, run.engine.commands.context(scoped(run.store.read()), { conversationId: '', messages: [] }), async () => ['unclear']), changes = async words => { const got = await read(words); return got.kind === 'steps' ? got.steps.flatMap(item => item.action === 'change_setting' ? item.args.changes.map(({ key, value }) => [key, value]) : [[item.action]]) : [[got.kind]]; };
  for (const words of ['no auto-updates, please', "don't auto-update InboxPilot", 'No updates should be installed without me.', 'stop installing updates automatically', "I'd prefer to handle my updates manually"]) assert.deepEqual(await changes(words), [['autoUpdate', false]], words);
  for (const words of ["don't start InboxPilot with Windows", 'please disable automatic startup on Windows', "don't auto-launch InboxPilot on boot"]) assert.deepEqual(await changes(words), [['startup', false]], words);
  for (const words of ['please stop reading out loud', "don't read the answers aloud"]) assert.deepEqual(await changes(words), [['readAloud', false]], words);
  for (const words of ['stop sending Windows notifications', 'no Windows notifications, thanks', 'shut off notifications']) assert.deepEqual(await changes(words), [['notifications', false]], words);
  for (const words of ['no auto-sends', 'manual mode, please', 'prevent automatic sending', 'never auto-apply to any company']) assert.deepEqual(await changes(words), [['applications', 'manual']], words);
  for (const words of ['InboxPilot, block all auto-applications to Tailspin.', 'Please make sure that no automatic applications to Tailspin are sent. Thank you!', 'Block all applications from Tailspin forever.', "Let's block Tailspin apps for good."]) assert.deepEqual(await changes(words), [['skipCompanies', ['Tailspin']]], words);
  assert.deepEqual(await changes('block all applications'), [['pause_sending']]);
  assert.ok(!(await changes('Apply to the jobs that fit me, no applications to Contoso')).some(([key]) => key === 'skipCompanies'), 'an exception for one command is no lasting rule');
});
test('what Ask shows and what may be sent are two settings', async () => {
  const run = await start(), read = async words => (await readCommand(words, run.engine.commands.context(scoped(run.store.read()), { conversationId: '', messages: [] }), async () => ['change_setting:minFit'])).steps?.flatMap(item => item.args.changes?.map(({ key, value }) => [key, value]) || [[item.action]]);
  for (const words of ["I'd like to set my job search filter to only show jobs with a minimum score of 60, please.", 'Openings with a fit under 60 should disappear from the Ask page.', "I'd like it if jobs with a fit score under 60 aren't shown in Ask. Could you make that happen?", 'remove openings with a fit under 60 from the Ask page', 'Hide jobs with fit < 60 from Ask, please']) assert.deepEqual(await read(words), [['askMinFit', 60]], words);
  for (const words of ['the minimum fit score for automatic sending could be increased to 90', 'Only applications with a fit of 90 or higher will be sent automatically.']) assert.deepEqual(await read(words), [['minFit', 90]], words);
  assert.deepEqual(await read('Max 8 apps a day.'), [['dailyCap', 8]], '"a day" is not a one');
  assert.deepEqual(await read('PostgreSQL and Redis should be added to my target roles.'), [['targetRoles', ['PostgreSQL', 'Redis']]]);
});
test('a value outside its range, or none, changes nothing', async () => {
  const run = await start(), before = JSON.stringify(run.settings());
  assert.match((await run.say('set the daily limit to 500')).answer.text, /from 1 to 50/);
  assert.match((await run.say('set the daily limit')).answer.text, /What should/);
  assert.equal((await run.say('can you add a new skill to my profile, please?')).answer.topic, 'question');
  assert.equal(JSON.stringify(run.settings()), before);
});
test('passwords, keys and accounts are never taken in the chat', async () => {
  const run = await start(), before = JSON.stringify(run.store.read().accounts);
  for (const words of ['set a new passphrase', 'add my Groq key', 'connect another Gmail account', 'remove my university account', 'turn off the scam check', 'approve my new resume', 'apply to all matching jobs without asking me']) assert.equal((await run.say(words)).answer.topic, 'refused', words);
  assert.equal(JSON.stringify(run.store.read().accounts), before); assert.ok(!SETTINGS.some(entry => /pass|key$|secret|token/i.test(entry.key)));
});
test('every setting can be shown, and a wrong value is refused for each', async () => {
  const run = await start(), state = run.store.read();
  for (const entry of SETTINGS) {
    assert.ok(entry.label && typeof showSetting(entry.key, entry.get(state, run.engine.controls), state) === 'string', entry.key);
    assert.throws(() => checkChanges([{ key: entry.key, value: { nothing: true } }], state, run.engine.controls), undefined, entry.key);
  }
  assert.throws(() => checkChanges([{ key: 'oauth', value: 'x' }], state, run.engine.controls));
  assert.equal(readSettings('apply to contoso', 'Apply to Contoso', { state, controls: run.engine.controls }), null);
});
test('an email cannot change a setting', async () => {
  const run = await world(); run.engine.controls = controls(); const before = JSON.stringify(run.store.read().settings);
  await run.pass(30); assert.equal(JSON.stringify(run.store.read().settings), before); assert.equal(run.store.read().commands.length, 0);
});
