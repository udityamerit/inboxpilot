import test from 'node:test';
import assert from 'node:assert/strict';
import { Automation } from '../src/automation.mjs';
import { MemoryStore } from '../src/store.mjs';
import { automationApi } from '../src/automation-api.mjs';
import { CLOUD_PROVIDERS } from '../src/cloud.mjs';
import { listText, settingsChanges } from '../src/activity.mjs';

function engine(state = {}) {
  const store = new MemoryStore();
  store.data = { ...store.data, ...state };
  return { __proto__: Automation.prototype, store, running: false, google: { revoke: async () => false }, cloud: { models: async () => [{ id: 'model-a' }], cache: new Map(), cooldown: new Map(), configured: () => [] } };
}
const activity = engine => engine.store.read().audit.map(entry => [entry.type, entry.message]);

test('activity names the settings that decide what InboxPilot may do by itself, and nothing else', async () => {
  assert.equal(listText(['a']), 'a');
  assert.equal(listText(['a', 'b', 'c']), 'a, b and c');
  const app = engine();
  await automationApi('/api/settings', { enabled: true, model: 'qwen3:8b' }, app);
  await automationApi('/api/settings', { scanMode: 'all', lookbackDays: 3 }, app);
  assert.deepEqual(activity(app), [['settings', 'Settings saved: scheduled scanning turned on and scanning model changed to qwen3:8b.']]);
  const quiet = { on: true, from: '23:00', to: '07:00' };
  assert.deepEqual(settingsChanges({ applications: 'manual', onlyTo: [], quietHours: quiet, undoMinutes: 10 }, { applications: 'automatic', onlyTo: ['hr@acme.example'], quietHours: { ...quiet, on: false }, undoMinutes: 5 }),
    ['applications set to Automatic', 'automatic applications limited to 1 address or company', 'time to cancel an application set to 5 minutes', 'quiet hours turned off']);
});

test('keys, OAuth clients and disconnected accounts are recorded without the secrets themselves', async () => {
  const id = 'openrouter', provider = CLOUD_PROVIDERS[id];
  const app = engine({ accounts: [{ id: 'a1', email: 'alex@example.com', tokens: { refresh_token: '1//secret-refresh' } }], alerts: [{ id: 'al1', accountId: 'a1' }] });
  await automationApi('/api/cloud/save', { provider: id, apiKey: 'key-0123456789abcdefghijklmnop', consent: true }, app);
  await automationApi('/api/cloud/remove', { provider: id }, app);
  await automationApi('/api/cloud/remove', { provider: id }, app);
  await automationApi('/api/accounts/remove', { id: 'a1' }, app);
  await automationApi('/api/oauth/config', { clientId: 'client.apps.googleusercontent.com', clientSecret: 'GOCSPX-secret' }, app);
  assert.deepEqual(activity(app), [
    ['security', `An ${provider.label} API key was saved. You allowed InboxPilot to send email and resume text to ${provider.label}.`],
    ['security', `The ${provider.label} API key was removed.`],
    ['account', 'An account was disconnected, and everything InboxPilot had made from its mail was removed from this PC. Google could not be reached to cancel InboxPilot\'s access; remove it at myaccount.google.com/permissions.'],
    ['security', 'A Google OAuth client was saved for connecting Gmail.'],
  ]);
  const text = JSON.stringify(app.store.read().audit);
  for (const secret of ['key-0123456789', '1//secret-refresh', 'GOCSPX-secret']) assert.equal(text.includes(secret), false);
  const groq = engine();
  await automationApi('/api/cloud/save', { provider: 'groq', apiKey: 'key-0123456789abcdefghijklmnop', consent: true }, groq);
  await automationApi('/api/cloud/save', { provider: 'groq', apiKey: 'key-9876543210abcdefghijklmnop', consent: true }, groq);
  assert.deepEqual(activity(groq).map(([, message]) => message.split('.')[0]), ['A Groq API key was saved', 'A new Groq API key was saved']);
});
