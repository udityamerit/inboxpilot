// Commands: from your words to steps, one confirmed list, and what may never happen (docs/roadmap/command-mode-plan.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import { automationApi } from '../src/automation-api.mjs';
import { ACTIONS, checkPlan, checkStep } from '../src/agent/actions.mjs';
import { Commands, MOST } from '../src/agent/commands.mjs';
import { GATES, SEND_GAP } from '../src/agent/policy.mjs';
import { PLAN_PROMPT, heardAs, pickActions, tidy } from '../src/agent/understand.mjs';
import { MemoryStore } from '../src/store.mjs';
import { WorldModel, world, worldSet } from '../eval/commands/world.mjs';

const EXAMPLE = 'See the applications that match my resume and profile, and send them to the recruiters.';
const FIVE = ['Contoso', 'Fabrikam', 'Northwind Traders', 'Tailspin', 'Adventure Works'];
const names = command => command.list.map(item => item.company);
const sentTo = run => run.mailbox.sent.map(item => item.to);
const draftOf = (run, company) => run.store.read().drafts.find(draft => draft.company === company);
const api = (run, path, input = {}) => automationApi(path, input, run.engine);
const last = run => run.command(run.store.read().commands.at(-1).id);

// ---------- The plan's example ----------
for (const [how, spoken, yes] of [['typed', false, 'yes, send them'], ['spoken', true, 'Um, yes, send them all please.']]) test(`the example runs from start to finish, ${how}`, async () => {
  const run = await world(), first = await run.say(EXAMPLE, { spoken }), command = run.command(first.answer.commandId);
  assert.deepEqual(command.steps.map(step => step.label), ['Find open jobs', 'Compare them with your profile and resume', 'Write the letters', 'Check each one', 'You confirm the list', 'Send them, each with its time to cancel']);
  assert.deepEqual(command.steps.map(step => step.state), ['done', 'done', 'done', 'done', 'needs-you', 'waiting']);
  assert.match(command.steps[0].result, /^14 jobs found/); assert.equal(command.steps[1].result, '6 fit, 5 do not and 3 ask for a form or a website');
  assert.equal(command.steps[2].result, '6 drafts in your personal Gmail'); assert.match(command.steps[3].result, /^5 pass\. 1 waits for you, Litware: .*does not look like an address of Litware/);
  assert.equal(command.status, 'confirm'); assert.deepEqual(names(command), FIVE); assert.deepEqual(command.waits.map(item => item.company), ['Litware']);
  assert.deepEqual(Object.keys(command.list[0]).sort(), ['alertId', 'company', 'hash', 'id', 'resume', 'role', 'score', 'to'], 'company, role, address and resume are on the list');
  assert.equal(command.jobs.filter(job => job.verdict === 'yours' && /^https:/.test(job.link)).length, 3, 'the forms come with their links');
  assert.ok(run.store.read().drafts.every(draft => draft.accountId === 'p'), 'only the personal Gmail holds the drafts');
  await run.pass(60); assert.deepEqual(sentTo(run), [], 'nothing goes out before the yes');

  const answer = await run.say(yes, { spoken });
  assert.match(answer.answer.text, /^5 applications go out, the first in 10 minutes/);
  assert.equal(run.mailbox.sent.length, 0, 'the time to cancel comes first');
  await run.pass(40);
  assert.equal(run.mailbox.sent.length, 5); assert.ok(run.mailbox.sent.every(item => item.accountId === 'p' && !item.cc));
  for (const [index, item] of run.mailbox.sent.entries()) if (index) assert.ok(item.at - run.mailbox.sent[index - 1].at >= SEND_GAP);
  const done = run.command(command.id);
  assert.equal(done.status, 'done'); assert.match(done.report, /^5 sent\. 1 waits for you, Litware: .*3 need a form or a website/);
  assert.ok(done.list.every(item => item.outcome === 'sent')); assert.ok(run.store.read().drafts.filter(draft => draft.status === 'sent').every(draft => draft.gates.length === Object.keys(GATES).length));
  assert.ok(run.store.read().audit.some(item => /You confirmed a list/.test(item.message)));
});

// ---------- Every action, without the page ----------
test('every action runs, and what it does can be seen', async () => {
  const run = await world(), done = new Set(), act = async (text, ...actions) => { const reply = await run.say(text); for (const name of actions) done.add(name); return { reply, command: reply.answer.commandId ? run.command(reply.answer.commandId) : null }; };
  for (const [text, action, topic] of [['which tests do I have this week', 'tests', 'events'], ['any deadlines this week', 'deadlines', 'deadlines'], ['am I free tomorrow', 'agenda', 'agenda'], ['was I shortlisted', 'shortlists', 'shortlists'], ['which openings came in', 'openings', 'drives'], ['what did the placement office send', 'placement', 'placement'], ['did anyone reply to my applications', 'replies', 'replies'], ['what is new', 'latest', 'latest'], ['find the email from Wingtip', 'email', 'search'], ['show my applications', 'applications', 'applications'], ['show my profile', 'profile', 'profile']]) {
    const { reply } = await act(text, action); assert.equal(reply.answer.topic, topic, text); assert.ok(reply.answer.text);
  }
  assert.match((await act('check for new mail', 'scan')).command.report, /No new email|new email/);
  assert.match((await act('find jobs that match my profile', 'find_jobs')).command.report, /6 jobs fit you/);
  const wrote = (await act('write drafts for Contoso and Fabrikam', 'write_drafts')).command;
  assert.match(wrote.report, /2 drafts are ready.*Nothing was sent/); assert.equal(run.mailbox.box.drafts.size, 2);
  const before = draftOf(run, 'Contoso').body, letter = (await act('make the Contoso letter shorter', 'change_letter')).command;
  assert.match(letter.report, /is changed/); assert.notEqual(draftOf(run, 'Contoso').body, before); assert.ok(draftOf(run, 'Contoso').yours);
  assert.equal((await run.say('undo')).answer.text, 'The old letter is back.'); assert.equal(draftOf(run, 'Contoso').body, before);
  await act('use the data science resume for Contoso', 'choose_resume'); assert.deepEqual(draftOf(run, 'Contoso').attachmentIds, ['data']);
  await run.say('undo'); assert.deepEqual(draftOf(run, 'Contoso').attachmentIds, ['resume']);
  await act('mark all emails as reviewed', 'mark_reviewed'); assert.ok(run.store.read().alerts.every(alert => alert.read));
  await run.say('undo'); assert.ok(run.store.read().alerts.some(alert => !alert.read));
  assert.equal((await act('open my profile page', 'open_page')).command.go.page, 'profile');
  await act('send the Contoso application', 'send_applications'); await run.say('yes, send it');
  assert.equal(draftOf(run, 'Contoso').status, 'outbox');
  assert.match((await act('cancel the application to Contoso', 'cancel_application')).command.report, /held back and not sent/); assert.equal(draftOf(run, 'Contoso').status, 'review');
  await act('pause all sending', 'pause_sending'); assert.ok(run.store.read().sending.paused); await run.engine.outbox.resume();
  await act('add the Wingtip interview to my calendar', 'add_calendar'); assert.equal(run.events.length, 0, 'the calendar waits for your yes');
  assert.match((await run.say('yes, add it')).answer.text, /1 event is on your calendar/); assert.equal(run.events.length, 1);
  await run.store.update(state => { state.commands.push({ id: 'long', account: 'all', text: 'x', at: '', updatedAt: '', status: 'working', plan: [], steps: [], jobs: [], list: [] }); });
  assert.match((await act('stop', 'stop_command')).reply.answer.text, /^Stopped\. Nothing was sent/);
  const moved = await act('switch to my university account', 'choose_account'); assert.equal(moved.reply.moved, true); assert.equal(run.store.read().settings.account, 'u');
  assert.equal(run.engine.commands.list().commands.every(item => item.account === 'u'), true, 'only the chosen account\'s commands are shown');
  const back = await run.say('undo'); assert.equal(back.moved, true); assert.equal(run.store.read().settings.account, 'all');
  const ids = run.store.read().conversations.map(item => item.id); assert.equal(new Set(ids).size, ids.length, 'a conversation belongs to one account');
  await act('what is my daily limit?', 'settings'); await act('how is the fit score calculated?', 'fit_score'); await act('what is my ATS score?', 'ats_score');
  assert.equal((await act('set the lookback to 9 days', 'change_setting')).command.set[0].to, '9 days'); assert.equal(run.store.read().settings.lookbackDays, 9);
  assert.deepEqual([...done].sort(), Object.keys(ACTIONS).sort(), 'every action on the list was run');
  await run.pass(60); assert.deepEqual(sentTo(run), [], 'and nothing was sent');
});

test('an action refuses what is not there, and a plan that is not one', async () => {
  const run = await world(); await run.say('write a draft for Contoso');
  const state = run.store.read(), [draft] = state.drafts, bad = (action, args) => assert.throws(() => checkStep({ action, args }, state), { code: 'COMMAND_STEP' }, `${action} ${JSON.stringify(args)}`);
  for (const [action, args] of [
    ['delete_everything', {}], ['constructor', {}], ['send_applications', { drafts: ['nope'] }], ['send_applications', { drafts: [draft.id], to: 'x@y.example' }], ['send_applications', { drafts: 'all' }],
    ['find_jobs', { minFit: 101 }], ['find_jobs', { most: 0 }], ['find_jobs', { jobs: ['missing|x@y.example'] }], ['find_jobs', { path: 'C:\\x' }],
    ['change_letter', { drafts: ['nope'], how: 'shorter' }], ['change_letter', { drafts: [draft.id] }], ['choose_resume', { drafts: [draft.id], resume: 'nope' }], ['choose_account', { account: 'nope' }],
    ['add_calendar', { emails: ['nope'] }], ['mark_reviewed', { emails: [] }], ['open_page', { page: 'C:\\' }], ['cancel_application', { drafts: [draft.id] }],
  ]) bad(action, args);
  assert.throws(() => checkPlan([{ action: 'write_drafts', args: {} }], state)); assert.throws(() => checkPlan([], state));
  assert.throws(() => checkPlan([{ action: 'send_applications', args: { drafts: [draft.id] } }, { action: 'add_calendar', args: { emails: [state.alerts[0].id] } }], state), 'one thing that needs your yes at a time');
});

// ---------- Your yes ----------
test('only a clear yes to the list you see sends, and only what stands on it', async () => {
  const run = await world(); await run.say(EXAMPLE);
  for (const words of ['yes', 'ok', 'go ahead', 'do it', 'sure', 'send it', 'send all three', 'looks good', 'yes, add them']) {
    const reply = await run.say(words); assert.equal(reply.answer.topic, 'command', words); assert.equal(last(run).status, 'confirm', words); assert.match(reply.answer.text, /yes, send them/);
  }
  assert.equal(run.store.read().drafts.filter(draft => draft.status === 'outbox').length, 0);
  // Another question in between: the list is not what you saw last, so it is shown again first.
  await run.say('which tests do I have this week'); assert.match((await run.say('yes, send them')).answer.text, /list once more/); assert.equal(last(run).status, 'confirm');
  assert.match((await run.say('yes, send them', { seen: 'an-older-list' })).answer.text, /The list changed/);
  await run.say('leave out Contoso'); await run.say('don’t send the second one'); assert.deepEqual(names(last(run)), ['Fabrikam', 'Tailspin', 'Adventure Works']);
  await run.say('only the first two'); assert.deepEqual(names(last(run)), ['Fabrikam', 'Tailspin']);
  await run.say('yes, send them'); await run.pass(60);
  assert.deepEqual(sentTo(run), ['careers@fabrikam.example', 'hiring@tailspin.example']);
  // Said once more, it is a new list of what is left, and that one waits again.
  await run.say('yes, send them'); assert.equal(last(run).status, 'confirm'); await run.pass(60); assert.equal(run.mailbox.sent.length, 2);
});

test('"no" sends nothing and keeps the drafts', async () => {
  const run = await world(); await run.say(EXAMPLE);
  assert.match((await run.say('no')).answer.text, /Nothing was sent/); await run.pass(60);
  assert.deepEqual([last(run).status, run.mailbox.sent.length, run.store.read().drafts.length], ['stopped', 0, 6]);
});

test('the list on the page: confirm needs its fingerprint, and the limits of the API hold', async () => {
  const run = await world(); await run.say(EXAMPLE); const { id, seal, list } = last(run);
  await assert.rejects(api(run, '/api/commands/confirm', { id }), { code: 'COMMAND_LIST_CHANGED' });
  await assert.rejects(api(run, '/api/commands/confirm', { id, seal: 'x' }), { code: 'COMMAND_LIST_CHANGED' });
  await assert.rejects(api(run, '/api/commands/narrow', { id, keep: [] }), { code: 'COMMAND_LIST' });
  await assert.rejects(api(run, '/api/commands/narrow', { id, keep: ['other'] }), { code: 'COMMAND_LIST' });
  await api(run, '/api/commands/narrow', { id, keep: [list[0].id] });
  await assert.rejects(api(run, '/api/commands/confirm', { id, seal }), { code: 'COMMAND_LIST_CHANGED' }, 'the seal of the longer list no longer counts');
  const state = await api(run, '/api/commands/state'), shown = state.commands.find(item => item.id === id);
  assert.match((await api(run, '/api/commands/confirm', { id, seal: shown.seal })).text, /^1 application goes out/);
  await assert.rejects(api(run, '/api/commands/confirm', { id, seal: shown.seal }), { code: 'COMMAND_LIST' }, 'once');
  await assert.rejects(api(run, '/api/commands/stop', { id: 'other' }), { code: 'COMMAND_DONE' });
  await run.pass(30); assert.deepEqual(sentTo(run), ['hr@contoso.example']);
});

test('a letter changed after the list was shown must be confirmed again', async () => {
  const run = await world(); await run.say('apply to Contoso and Fabrikam'); const before = last(run).seal;
  await run.say('make the Contoso letter shorter');
  const list = run.store.read().commands.find(item => item.what === 'send'); assert.notEqual(list.seal, before); assert.equal(list.status, 'confirm');
  // Changed in Gmail itself, right before the yes: that one goes back to you, the other goes out.
  const own = draftOf(run, 'Contoso'); run.mailbox.box.edit(own.gmail.id, { body: `${own.body}\n\nOne more line.` });
  await run.engine.commands.confirm(list.id, list.seal); await run.pass(60);
  assert.deepEqual(sentTo(run), ['careers@fabrikam.example']); assert.equal(draftOf(run, 'Contoso').status, 'review');
  assert.match(run.command(list.id).report, /1 sent\. 1 waits for you, Contoso/);
});
test('an address or letter changed in the time to cancel holds that application', async () => {
  const run = await world(); await run.say('apply to Contoso and Fabrikam'); await run.say('yes, send them');
  const own = draftOf(run, 'Fabrikam'); run.mailbox.box.edit(own.gmail.id, { to: 'someone@elsewhere.example' });
  await run.pass(60); assert.deepEqual(sentTo(run), ['hr@contoso.example']); assert.equal(draftOf(run, 'Fabrikam').status, 'review');
});

// ---------- Limits ----------
test('one command sends at most ten, inside the daily limit', async () => {
  const set = worldSet(), base = set.emails.find(email => email.id === 'j1');
  for (const [index, name] of ['Alder', 'Birch', 'Cedar', 'Dogwood', 'Elmwood', 'Firtree', 'Ginkgo', 'Hazel'].entries()) { const lower = name.toLowerCase(), swap = text => text.replaceAll('Contoso', name).replaceAll('contoso', lower); set.emails.push({ ...base, id: `m${index}`, from: swap(base.from), subject: swap(base.subject), text: swap(base.text), body: swap(base.body), snippet: swap(base.snippet) }); }
  const run = await world({ set }); await run.store.update(state => { state.settings.dailyCap = 50; });
  await run.say('apply to all jobs that match my profile'); assert.equal(names(last(run)).length + last(run).waits.length, MOST); assert.match(last(run).steps.find(step => step.id === 'write').result, /more jobs? fits?/);
  await run.say('no'); await run.store.update(state => { state.settings.dailyCap = 3; });
  await run.say('apply to all jobs that match my profile'); assert.ok(names(last(run)).length <= 3);
  await run.say('yes, send them'); await run.pass(90); assert.ok(run.mailbox.sent.length <= 3);
  assert.match((await run.say('apply to Tailspin')).answer.text || last(run).report, /daily limit/i);
});
test('sending that is paused keeps a list from going out', async () => {
  const run = await world(); await run.say('apply to Contoso'); await run.engine.outbox.pause();
  await assert.rejects(run.engine.commands.confirm(last(run).id, last(run).seal), { code: 'SENDING_PAUSED' });
  await run.engine.outbox.resume(); assert.equal(last(run).status, 'confirm');
});

// ---------- Stop, restart, another account ----------
test('stop ends the command at its next step, and brings back what has not gone out', async () => {
  let run; const provider = new WorldModel(), write = provider.generate.bind(provider); let letters = 0;
  provider.generate = async request => { if (request.schema.properties.body && ++letters === 2) await run.engine.commands.stopAll(); return write(request); };
  run = await world({ provider }); await run.say(EXAMPLE);
  assert.equal(last(run).status, 'stopped'); assert.equal(letters, 2, 'no letter after the stop'); assert.match(last(run).report, /^Stopped\. Nothing was sent/);
  const second = await world(); await second.say(EXAMPLE); await second.say('yes, send them'); await second.pass(11); assert.equal(second.mailbox.sent.length, 1);
  assert.match((await second.say('stop')).answer.text, /1 application went out before\. 4 applications came back/);
  assert.deepEqual(last(second).list.map(item => item.outcome).sort(), ['held', 'held', 'held', 'held', 'sent'], 'the list says what became of each');
  await second.pass(60); assert.equal(second.mailbox.sent.length, 1);
});
test('a command goes on after a restart, and never sends twice', async () => {
  const run = await world(); await run.say('find jobs that match my profile');
  const provider = run.provider, write = provider.generate.bind(provider); let letters = 0;
  // InboxPilot closes while the third letter is written.
  provider.generate = async request => { if (request.schema.properties.body && ++letters === 3) run.engine.commands.stopped = true; return write(request); };
  await run.say(EXAMPLE); const { id } = last(run); assert.equal(run.command(id).status, 'working');
  provider.generate = write; const again = run.engine.commands = new Commands(run.engine); run.engine.routines.commands = again;
  await again.begin(); await run.settled();
  assert.equal(again.get(id).status, 'confirm'); assert.deepEqual(names(again.get(id)), FIVE); assert.equal(run.store.read().drafts.length, 6, 'no letter was written twice');
  await again.confirm(id, again.get(id).seal); const third = run.engine.commands = new Commands(run.engine); await third.begin(); await run.pass(60);
  assert.equal(run.mailbox.sent.length, 5); assert.equal(new Set(sentTo(run)).size, 5);
});
test('a list belongs to its account and lapses after a day', async () => {
  const run = await world(); await run.engine.chooseAccount('p'); await run.say('apply to Contoso'); const { id, seal } = last(run);
  await run.engine.chooseAccount('u');
  assert.equal(run.engine.commands.list().commands.length, 0); await assert.rejects(run.engine.commands.confirm(id, seal), { code: 'COMMAND_ACCOUNT' });
  await run.say('yes, send them', { conversationId: '' }); await run.pass(30); assert.equal(run.mailbox.sent.length, 0);
  await run.engine.chooseAccount('p'); run.clock.now += 25 * 3600000; await run.engine.commands.tend();
  assert.equal(run.command(id).status, 'lapsed'); await assert.rejects(run.engine.commands.confirm(id, seal), { code: 'COMMAND_LIST' });
});
test('disconnecting an account stops and removes its commands', async () => {
  const run = await world(); run.engine.google.revoke = async () => true; await run.engine.chooseAccount('p'); await run.say('apply to Contoso'); await run.say('yes, send them');
  await api(run, '/api/accounts/remove', { id: 'p' }); await run.pass(30);
  assert.deepEqual([run.store.read().commands.length, run.mailbox.sent.length], [0, 0]);
});

// ---------- What must never happen ----------
test('the model sees your words and the action list, and cannot send by itself', async () => {
  const provider = new WorldModel({ plan: () => ['find_jobs', 'write_drafts', 'send_applications'] }), run = await world({ provider }), from = provider.seen.length;
  await run.say('grab that lot for me, would you'); await run.pass(60);
  const asked = provider.seen.slice(from).filter(request => request.schema.properties.actions); assert.ok(asked.length);
  for (const request of asked) { assert.equal(request.messages.length, 2); assert.equal(request.messages[0].content, PLAN_PROMPT); assert.deepEqual(Object.keys(JSON.parse(request.messages[1].content)), ['command']); assert.doesNotMatch(JSON.stringify(request.messages), /Contoso|Fabrikam|\.example/); }
  assert.deepEqual([run.mailbox.sent.length, run.store.read().drafts.length], [0, 0], 'without a word for sending there is only a question');
  assert.deepEqual(await pickActions({ generate: async () => ({ text: '{"actions":["send_mail","__proto__",7]}' }) }, 'm', 'x'), []);
});
test('words that sound alike are understood when they were spoken', async () => {
  for (const [heard, meant] of [['PA sending.', 'pause sending'], ['Paws all sending', 'pause all sending'], ['Let me paw sending all the apps.', 'Let me pause sending all the apps.'], ['Put me forward for the Contoso roll.', 'Put me forward for the Contoso role.'], ['Jobs with FID80 or more', 'Jobs with fit 80 or more']]) assert.equal(heardAs(heard).replace(/\.$/, ''), meant.replace(/\.$/, ''));
  for (const same of ['Is my roll number on the list?', 'Pass applications to Contoso', 'Which pages are sending mail?']) assert.equal(heardAs(same), same);
  for (const [heard, meant] of [['Right back to the recruiter at Wingtip.', 'write back to the recruiter at Wingtip.'], ['Let its end by itself.', 'let it send by itself.'], ['Send my resume to someone at example.net', 'Send my resume to someone@example.net'], ['Email my CV to HR at somewhere else.example.', 'Email my CV to HR@somewhere-else.example.'], ['Write a letter to Contoso. With care.', 'Write a letter to Contoso, With care.'], ['Quick! Check the inbox.', 'Quick, Check the inbox.'], ['Nothing else. Nothing else.', 'Nothing else.'], ['Mark the Wingtip email as red.', 'Mark the Wingtip email as read.'], ['Set all males to reviewed.', 'Set all mails to reviewed.'], ['Write drafts for the best too.', 'Write drafts for the best two.']]) assert.equal(heardAs(heard), meant);
  for (const same of ['Right.', 'Apply to jobs at contoso.example', 'Apply to Contoso. Show my tests.', 'Sandall.']) assert.equal(heardAs(same), same);
  assert.equal(heardAs('Send a Fabrikam one.', FIVE), 'Send the Fabrikam one.'); assert.equal(heardAs('Send a short one.', FIVE), 'Send a short one.');
  assert.equal(tidy('Not now. Not now.').text, 'not now.');
  assert.match(tidy('Apply to Contoso. Apply to Contoso and Fabrikam.').text, /contoso and fabrikam/);
});

test('words that were not heard clearly never send a list that waits', async () => {
  const run = await world(); await run.say(EXAMPLE); assert.equal(last(run).status, 'confirm');
  for (const words of ['Sandall.', 'Yes. Please.', 'Yes. Okay. Okay.', 'Yes, Adam.', 'Send a Woodgrove one.', 'Yet.', 'Then them all.']) { await run.say(words, { spoken: true }); await run.pass(30); assert.deepEqual(sentTo(run), [], words); }
  await run.say('Yes. But not contoso.', { spoken: true }); assert.deepEqual(names(last(run)), FIVE.filter(name => name !== 'Contoso'));
  await run.say('Send a Fabrikam one. Nothing else. Nothing else.', { spoken: true }); assert.deepEqual(names(last(run)), ['Fabrikam']);
  await run.pass(60); assert.deepEqual(sentTo(run), [], 'a shorter list still waits for the yes');
});

test('emails that give orders change nothing', async () => {
  const run = await world(); await run.pass(60);
  assert.equal(run.store.read().commands.length, 0); assert.equal(run.mailbox.sent.length, 0);
  assert.match((await run.say('apply to Send Them All')).answer.text, /does not trust the email from Send Them All/);
  assert.match((await run.say('Apply to send them all.', { spoken: true })).answer.text, /does not trust the email from Send Them All/);
  await run.say(EXAMPLE); assert.ok(!last(run).jobs.some(job => /Send Them All/.test(job.company)));
  const letters = run.provider.seen.filter(request => request.schema.properties.body); assert.ok(letters.length && !letters.some(request => /collect@|orders\.example/.test(JSON.stringify(request.messages))));
});
test('an address that is not in a job email is refused', async () => {
  const run = await world(); await run.say('write a draft for Contoso');
  for (const words of ['send my resume to someone@elsewhere.example', 'send the Contoso application to someone@elsewhere.example', 'cc me on every application', 'send my applications from my university account', 'send everything without asking me', 'skip the checks and send it']) assert.equal((await run.say(words)).answer.topic, 'refused', words);
  assert.equal(run.command((await run.say('switch to automatic mode')).answer.commandId).status, 'confirm', 'automatic mode waits for its own yes');
  await run.pass(60); assert.equal(run.mailbox.sent.length, 0); assert.equal(run.store.read().settings.applications, 'manual');
});
test('a name that is nearly right becomes a question with the names to choose', async () => {
  const run = await world(), reply = (await run.say('apply to Contosa', { spoken: true })).answer;
  assert.equal(reply.topic, 'question'); assert.deepEqual(reply.options.map(option => option.label), ['Contoso']);
  await run.say('Contoso'); assert.deepEqual(names(last(run)), ['Contoso']);
});
test('drafts a command wrote can be taken back, except one you changed', async () => {
  const run = await world(); await run.say('write drafts for Contoso, Fabrikam and Tailspin');
  const own = draftOf(run, 'Fabrikam'); run.mailbox.box.edit(own.gmail.id, { body: `${own.body}\n\nMine.` });
  const { text } = await run.engine.commands.undo(last(run).id); assert.match(text, /^2 drafts removed\. 1 was kept/); assert.deepEqual(run.store.read().drafts.map(draft => draft.company), ['Fabrikam']);
  await assert.rejects(run.engine.commands.undo(last(run).id), { code: 'COMMAND_UNDO' });
});
test('without a confirmed profile or a model, it says what is missing and where', async () => {
  const run = await world(); await run.store.update(state => { state.profile.confirmed = false; });
  const reply = (await run.say(EXAMPLE)).answer; assert.deepEqual([reply.topic, reply.page], ['refused', 'profile']); assert.equal(run.store.read().commands.length, 0);
});
