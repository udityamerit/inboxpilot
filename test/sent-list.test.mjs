// An application that was sent is only in the Sent list, never among those still to send.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { browser } from './page-stand-in.mjs';

const page = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
const files = [...page.matchAll(/<script src="\/([\w-]+\.js)" defer><\/script>/g)].map(match => match[1]);
const draft = (id, status, more = {}) => ({ id, status, subject: id, to: 'hr@contoso.example', accountId: 'p', attachmentIds: [], sendAt: status === 'outbox' ? '2026-12-07T06:00:00Z' : '', reviewNotes: [], ...more });

// The page with these applications. `shown` gives what a list shows: the id of each card, or the text that stands there instead.
async function open(drafts) {
  const tab = await browser(), lists = {}, state = { drafts, requests: [], attachments: [], accounts: [], alerts: [], settings: {}, sending: {} };
  for (const file of files) await tab.run(file);
  Object.assign(tab.page, { given: state, draftCard: item => ({ dataset: { id: item.id } }), loadAutomation: async () => { vm.runInContext('renderDrafts()', tab.page); }, showView() {}, bringIntoView() {} });
  for (const id of ['applications-list', 'drafts-list']) { const list = tab.element(id); list.replaceChildren = (...items) => { lists[id] = items; list.children = items; }; list.append = (...items) => { lists[id].push(...items); }; list.querySelector = () => null; list.children = []; }
  vm.runInContext('automationState=given;renderDrafts()', tab.page);
  const shown = (id = 'applications-list') => lists[id].map(item => typeof item.dataset.id === 'string' ? item.dataset.id : item.textContent);
  return { shown, group: name => { vm.runInContext(`applicationsGroup='${name}';renderApplications()`, tab.page); return shown(); }, follow: async id => { tab.page.document.dispatchEvent({ type: 'open-application', detail: id }); await new Promise(resolve => setTimeout(resolve, 10)); return shown(); } };
}

test('what was sent stands in Sent and in no other list, under Applications and in Daily assistant', async () => {
  const view = await open([draft('waits', 'review'), draft('sent-1', 'sent'), draft('writing', 'review', { unwritten: { tries: 1 } }), draft('goes', 'outbox'), draft('unsure', 'uncertain'), draft('bounced', 'sent', { bounced: { why: 'x', next: 'y' } })]);
  assert.deepEqual(view.shown('drafts-list'), ['goes', 'unsure', 'writing', 'waits']);
  assert.deepEqual(view.group('all'), ['goes', 'unsure', 'writing', 'waits']); assert.deepEqual(view.group('review'), ['unsure', 'waits']); assert.deepEqual(view.group('outbox'), ['goes']); assert.deepEqual(view.group('writing'), ['writing']); assert.deepEqual(view.group('sent'), ['bounced', 'sent-1']);
});

test('a link to an application that was sent opens the Sent list, any other the list of those not sent yet', async () => {
  const view = await open([draft('waits', 'review'), draft('gone', 'sent')]);
  assert.deepEqual(await view.follow('gone'), ['gone']); assert.deepEqual(await view.follow('waits'), ['waits']);
});

test('when everything was sent, both lists say where it is', async () => {
  const view = await open([draft('gone', 'sent')]);
  for (const shown of [view.shown('drafts-list'), view.group('all')]) assert.match(shown.join(), /under Applications, in Sent/);
  assert.match((await open([])).group('all').join(), /No applications yet/);
});
