// Invented data for try-update.ps1: node try-update-data.mjs <app folder> seed|count
import { pathToFileURL } from 'node:url';
const [, , app, what] = process.argv, base = pathToFileURL(app + '/src/');
const { dataFolders, openStore, openVault } = await import(new URL('db/open.mjs', base));
const directory = dataFolders().directory, store = await openStore({ directory, vault: await openVault(directory) });
if (what === 'seed') {
  const now = new Date().toISOString();
  await store.update(state => {
    state.settings.enabled = false;
    state.accounts = ['alex@example.com', 'sam@example.com'].map((email, index) => ({ id: `account-${index}`, email, enabled: false, scopes: [], tokens: { refresh_token: `sample-${index}` }, lastError: '', connectedAt: now }));
    state.attachments = [{ id: 'resume', name: 'Resume.pdf', mimeType: 'application/pdf', data: 'c2FtcGxl', approved: true, text: 'Sample' }];
    state.alerts = [{ id: 'mail', accountId: 'account-0', messageId: 'm', subject: 'Contoso interview', from: 'hr@contoso.example', summary: 'An invented email.', category: 'job', createdAt: now, receivedAt: now }];
  });
}
const state = store.read();
console.log(`accounts ${state.accounts.length}, resumes ${state.attachments.length}, emails ${state.alerts.length}, first ${state.accounts[0]?.tokens?.refresh_token}`);
store.close();
