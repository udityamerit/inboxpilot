// An update never takes anything away: a checked copy is made before a new version opens the data, and what an older
// version stored is the same afterwards.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { backupBeforeUpdate, updateCopies } from '../src/db/backup.mjs';
import { openStore, openVault } from '../src/db/open.mjs';
import { Vault } from '../src/db/vault.mjs';
import { completeness, hubOf } from '../src/profile/hub.mjs';
import { world } from '../eval/commands/world.mjs';

const protector = async bytes => Buffer.from(bytes).map(byte => byte ^ 90), kdf = { N: 2 ** 10, r: 8, p: 1 };
const JOB = (id, summary) => ({ id, role: 'Data Science Intern', organization: 'Contoso', dates: 'Jun 2026 – Present', summary, tools: [], source: 'resume.pdf' });
async function folder(t) { const directory = await mkdtemp(join(tmpdir(), 'inboxpilot-update-')); t.after(() => rm(directory, { recursive: true, force: true })); return directory; }
async function fill(directory) {
  const store = await openStore({ directory, vault: await openVault(directory, { protector, kdf }) });
  await store.update(state => {
    state.profile = { ...state.profile, name: 'Asha Verma', email: 'asha@example.com', skills: 'Python, SQL', confirmed: true, hub: { ...hubOf(state.profile), experience: [JOB('j1', 'Built a churn model.'), JOB('j2', 'Cut the report time.'), JOB('j3', 'Wrote the tests.'), { ...JOB('j4', 'Built the shop pages.'), organization: 'Fabrikam', role: 'Web Developer', dates: '2025' }], projects: [{ id: 'p1', name: 'Sales dashboard', role: '', summary: 'Charts.', link: '', stack: ['Python'], source: 'resume.pdf' }] } };
    state.settings.scanMode = 'all';
  });
  const before = structuredClone(store.read()); store.close(); return before;
}

test('the first start of a new version copies the data once, and everything is still there', async t => {
  const directory = await folder(t), before = await fill(directory); let now = Date.parse('2026-12-29T08:00:00Z');
  const made = await backupBeforeUpdate({ directory, version: '0.9.1', now: () => now }); assert.equal(made.error, undefined); assert.equal(made.from, 'earlier');
  assert.deepEqual((await readdir(made.folder)).sort(), ['README.txt', 'inboxpilot.db', 'vault.json']);
  assert.equal(await backupBeforeUpdate({ directory, version: '0.9.1', now: () => now }), null, 'not again for the same version');
  const store = await openStore({ directory, vault: await openVault(directory, { protector, kdf }) }); assert.deepEqual(structuredClone(store.read()), before, 'the data of the older version is untouched'); store.close();
  const copy = await openStore({ directory: made.folder, vault: await openVault(made.folder, { protector, kdf }) }); assert.deepEqual(structuredClone(copy.read()), before, 'and the copy opens with the same content'); copy.close();
  assert.ok(!(await readFile(join(made.folder, 'inboxpilot.db'))).includes('Asha'), 'the copy is as encrypted as the data');
  // Later updates: the last two copies stay, for thirty days.
  for (const version of ['0.9.2', '0.9.3', '0.9.4']) { now += 86400000; const next = await backupBeforeUpdate({ directory, version, now: () => now }); assert.equal(next.to, version); assert.equal(next.error, undefined); }
  assert.deepEqual((await updateCopies(directory)).map(name => name.split('-to-')[1].split('-')[0]), ['0.9.3', '0.9.4']);
  await mkdir(join(directory, 'backup', 'before-0.4-20260101-000000'), { recursive: true }); now += 31 * 86400000; await backupBeforeUpdate({ directory, version: '0.9.4', now: () => now });
  assert.deepEqual(await readdir(join(directory, 'backup')), ['before-0.4-20260101-000000'], 'only its own copies are removed');
});
test('a new install has nothing to copy, and a copy that fails does not stop the start', async t => {
  const directory = await folder(t); assert.equal(await backupBeforeUpdate({ directory, version: '0.9.1' }), null); assert.equal(JSON.parse(await readFile(join(directory, 'data-version.json'), 'utf8')).version, '0.9.1');
  await fill(directory); await writeFile(join(directory, 'backup'), 'in the way');
  const failed = await backupBeforeUpdate({ directory, version: '0.9.2' }); assert.ok(failed.error); assert.equal(JSON.parse(await readFile(join(directory, 'data-version.json'), 'utf8')).version, '0.9.1', 'so it is tried again next time');
});
test('a new passphrase protects the copies too', async t => {
  const directory = await folder(t); await fill(directory); const made = await backupBeforeUpdate({ directory, version: '0.9.1' }), other = join(directory, 'backup', 'update-0.8.0-to-0.9.0-20260101-000000'); await mkdir(other); await writeFile(join(other, 'vault.json'), 'a key of its own');
  const vault = await Vault.open(directory, { protector, kdf }); await vault.setPassphrase('four quiet green lamps');
  const copy = await Vault.open(made.folder, { protector, kdf }); assert.ok(copy.locked); await copy.unlock('four quiet green lamps'); assert.ok(!copy.locked);
  assert.equal(await readFile(join(other, 'vault.json'), 'utf8'), 'a key of its own', 'a copy with another key is left alone');
});
test('one job stored several times is shown once with its points, and none of its text is lost', async t => {
  const directory = await folder(t), before = await fill(directory), hub = hubOf(before.profile);
  assert.deepEqual(hub.experience.map(job => [job.id, job.organization, job.points]), [['j1', 'Contoso', ['Built a churn model.', 'Cut the report time.', 'Wrote the tests.']], ['j4', 'Fabrikam', []]]);
  assert.equal(before.profile.hub.experience.length, 4, 'nothing is removed from the stored data'); assert.deepEqual(hubOf({ ...before.profile, hub }).experience, hub.experience, 'the same after saving');
  assert.equal(completeness(before.profile, { chunks: 0, approvedResumes: 0 }).percent, completeness({ ...before.profile, hub }, { chunks: 0, approvedResumes: 0 }).percent);
  const two = hubOf({ hub: { experience: [JOB('a', 'One.'), { ...JOB('b', 'Two.'), dates: '2024' }, { ...JOB('c', 'Three.'), role: 'Trainee' }] } }); assert.equal(two.experience.length, 3, 'other dates or another role are another job');
});
test('one odd record in the data does not keep the pages empty', async () => {
  const run = await world({ scan: false }); await run.store.update(state => { state.attachments.push({ id: 'old', name: 'resume.pdf', mimeType: 'application/pdf', approved: true, data: '' }); });
  assert.equal(run.engine.publicState().attachments.at(-1).textPreview, '');
});
