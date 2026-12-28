// How the fit score is explained, the lowest fit for Ask, and suggestions from your own questions.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FIT_BANDS, FIT_PARTS, explainFit, fitRules } from '../src/profile/explain.mjs';
import { fitScore } from '../src/profile/match.mjs';
import { SUGGESTIONS, suggestionsFrom } from '../src/ask.mjs';
import { world } from '../eval/commands/world.mjs';

test('the explanation says what the score really does', () => {
  for (const [label, [low, high]] of Object.entries(FIT_BANDS)) { assert.equal(fitScore({ label, coverage: 0, closeness: 0, role: 0 }), low, label); assert.equal(fitScore({ label, coverage: 1, closeness: 1, role: 1 }), high, label); }
  assert.equal(fitScore({ coverage: 1, closeness: 0, role: 0 }), FIT_PARTS.skills); assert.equal(fitScore({ coverage: 0, closeness: 1, role: 0 }), FIT_PARTS.work); assert.equal(fitScore({ coverage: 0, closeness: 0, role: 1 }), FIT_PARTS.role);
  assert.match(JSON.stringify(fitRules({ hub: { preferences: { minFit: 80, askMinFit: 75 } } })), /needs 80 or more.*below 75/);
});
test('Ask leaves out jobs below your lowest fit, says how many, and shows them when you ask', async () => {
  const run = await world(), openings = async words => (await run.say(words)).answer, all = await openings('openings in the last 7 days');
  await run.say('hide jobs with a fit below 75 in Ask');
  const few = await openings('openings in the last 7 days'), total = all.table.rows.length;
  assert.ok(few.table.rows.length < total && few.table.rows.length > 0); assert.match(few.text, /^Of \d+ openings .* reach(?:es)? your lowest fit of 75/);
  assert.equal(Number(few.text.match(/^Of (\d+)/)[1]), total); assert.ok(!JSON.stringify(few.table).includes('Proseware'));
  const left = await openings(few.options[0].say); assert.ok(JSON.stringify(left.table || left.cards).includes('Proseware'));
  assert.ok((await openings('which tests do I have this week')).table.rows.length, 'tests and interviews are always shown');
  assert.match(JSON.stringify(await openings('what did Proseware send?')), /Proseware/, 'a company you name is always shown');
  await run.say('turn off the fit filter'); assert.equal((await openings('openings in the last 7 days')).table.rows.length, total);
});
test('one job’s score is taken apart', async () => {
  const run = await world(), answer = (await run.say('why did Contoso get that score?')).answer;
  assert.equal(answer.topic, 'fit'); assert.match(answer.cards[0].title, /Contoso: \d+$/); assert.match(answer.cards[0].lines.join(' '), /Skills \(50%\): 100% covered.*Role \(25%\)/);
  assert.match(explainFit(run.store.read(), 'Nobody').text, /no scored job from Nobody/); assert.equal(explainFit(run.store.read()).cards.length, 4);
});
test('suggestions are your own questions, the frequent and recent first, and nothing personal or one-off', () => {
  const now = Date.parse('2026-12-07T06:00:00Z'), chat = (text, days, topic = 'events') => ({ updatedAt: new Date(now - days * 86400000).toISOString(), messages: [{ role: 'user', text, at: new Date(now - days * 86400000).toISOString() }, { role: 'assistant', topic }] });
  const list = suggestionsFrom([chat('did any recruiter reply?', 1), chat('Which tests do I have this week?', 2), chat('which tests do i have this week', 1), chat('mail me at asha@example.com', 0), chat('yes, send them', 0), chat('switch to automatic mode', 0, 'refused')], now);
  assert.deepEqual(list.slice(0, 2).map(item => item.say), ['which tests do i have this week', 'did any recruiter reply?']); assert.ok(list[0].yours && list[0].label.startsWith('Which'));
  assert.ok(!JSON.stringify(list).match(/example\.com|send them|automatic mode/)); assert.equal(list.length, 6);
  assert.deepEqual(suggestionsFrom([], now), SUGGESTIONS.slice(0, 6));
});
