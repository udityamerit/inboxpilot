// Approve & send while sending is paused: the question itself offers to resume, so nothing is refused after your yes, and
// nothing goes out or is switched on without it.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { browser } from './page-stand-in.mjs';

const pausedError = { code: 'SENDING_PAUSED', message: 'All sending is paused.' };
// The page with one application open. `answers` are your clicks; `service` is what sending says.
async function desk({ sending = {}, answers = [true], drafts = [], elsewhere, send = () => ({ sent: true }) } = {}) {
  const tab = await browser(); for (const file of ['app.js', 'automation-ui.js']) await tab.run(file);
  const questions = [], calls = [], { page } = tab;
  vm.runInContext(`automationState = ${JSON.stringify({ sending, elsewhere, drafts, settings: {} })}`, page);
  page.askUser = async question => { questions.push(question); return answers[questions.length - 1] ?? false; };
  page.loadAutomation = async () => { calls.push('reload'); };
  page.api = async (path, body) => { calls.push(path.replace('/api/', '')); if (path === '/api/drafts/send') return send(body, calls); return {}; };
  const approve = () => page.approveAndSend({ id: 'd1', to: 'hr@contoso.example', resume: 'Asha_Verma.pdf', ready: async () => { calls.push('ready'); return 'seen'; } });
  return { page, questions, calls, approve };
}
const refuse = error => { throw Object.assign(new Error(error.message), error); };

test('while sending is on, the question names the address and the resume, and sends what you saw', async () => {
  const run = await desk({ send: body => body });
  assert.deepEqual({ ...await run.approve() }, { id: 'd1', hash: 'seen' });
  assert.deepEqual([run.questions.length, run.questions[0].title, run.questions[0].yes], [1, 'Send this application?', 'Send now']);
  assert.match(run.questions[0].text, /^It goes to hr@contoso\.example with Asha_Verma\.pdf, straight away, and cannot be taken back\.$/);
  assert.deepEqual(run.calls, ['ready', 'drafts/send']);
});

test('while sending is paused, one question resumes it and sends', async () => {
  const run = await desk({ sending: { paused: true } });
  assert.equal((await run.approve()).sent, true);
  assert.deepEqual([run.questions.length, run.questions[0].title, run.questions[0].yes, run.questions[0].no], [1, 'Resume sending and send this application?', 'Resume and send', 'Not yet']);
  assert.match(run.questions[0].text, /^All sending is paused\. If you resume it now, this application goes to hr@contoso\.example with Asha_Verma\.pdf, .* Your other applications still wait for your OK/);
  assert.deepEqual(run.calls, ['ready', 'sending/resume', 'drafts/send']);
});

test('Not yet changes nothing: sending stays paused and nothing goes out', async () => {
  const run = await desk({ sending: { paused: true }, answers: [false] });
  assert.equal(await run.approve(), null); assert.deepEqual(run.calls, []);
});

test('the question says what else goes out once sending is on again', async () => {
  const text = async options => { const run = await desk({ answers: [false], ...options, sending: { paused: true, ...options.sending } }); await run.approve(); return run.questions[0].text; };
  assert.match(await text({ drafts: [{ id: 'd2', status: 'outbox' }] }), /1 application that was about to go out goes out too\. You can still cancel it/);
  assert.match(await text({ drafts: [{ id: 'd2', status: 'outbox' }, { id: 'd3', status: 'review' }], elsewhere: { going: 2 } }), /3 applications that were about to go out go out too\. You can still cancel each one/);
  assert.match(await text({ sending: { automatic: true } }), /pass every check go out by themselves again/);
});

test('a pause this page has not seen yet asks again instead of only refusing', async () => {
  let paused = true;
  const run = await desk({ answers: [true, true], send: (_, calls) => { if (!calls.includes('sending/resume')) refuse(pausedError); paused = false; return { sent: true }; } });
  assert.equal((await run.approve()).sent, true); assert.equal(paused, false);
  assert.deepEqual(run.questions.map(question => question.yes), ['Send now', 'Resume and send']);
  const no = await desk({ answers: [true, false], send: () => refuse(pausedError) });
  assert.equal(await no.approve(), null); assert.ok(!no.calls.includes('sending/resume'));
});

test('another reason not to send is shown as it is, once', async () => {
  for (const sending of [{}, { paused: true }]) {
    const run = await desk({ sending, send: () => refuse({ code: 'DRAFT_CHANGED', message: 'The draft changed.' }) });
    await assert.rejects(run.approve(), { code: 'DRAFT_CHANGED' });
    assert.equal(run.questions.length, 1); assert.equal(run.calls.includes('reload'), !!sending.paused, 'the page shows that sending is on again');
  }
});

test('a list in Ask gets the same question, also when only automatic sending is paused', async () => {
  const on = await desk(); assert.equal(await on.page.resumeForList(2), true); assert.equal(on.questions.length, 0);
  const all = await desk({ sending: { paused: true } }); assert.equal(await all.page.resumeForList(2), true);
  assert.equal(all.questions[0].title, 'Resume sending and send this list?'); assert.deepEqual(all.calls, ['sending/resume', 'reload']);
  const auto = await desk({ sending: { auto: { code: 'X', reason: 'Several emails were not delivered.' } }, answers: [false] });
  assert.equal(await auto.page.resumeForList(1), false); assert.match(auto.questions[0].text, /^Automatic sending is paused\. Several emails were not delivered\. If you resume it now, this application goes out\./); assert.deepEqual(auto.calls, []);
});
