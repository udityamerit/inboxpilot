// For the developer: many health reports, one list of what to fix first.
//
//   node scripts/read-health-reports.mjs <folder with the ZIP files> [--out summary.md]
//
// A problem that many people have comes before one that a single person has often. Reports are data from others: only
// their numbers, codes and places are read, nothing in them is run.
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import JSZip from 'jszip';

const WORTH = { bug: 5, failure: 3, guidance: 1 }, short = (value, most = 160) => String(value ?? '').replace(/[|\r\n<>`]/g, ' ').slice(0, most), middle = list => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
export async function readReports(folder) {
  const reports = [], unread = [];
  for (const name of (await readdir(folder)).filter(file => /\.zip$/i.test(file)).sort()) try {
    const entry = (await JSZip.loadAsync(await readFile(join(folder, name)))).file('report.json'), report = JSON.parse(await entry.async('string'));
    if (report.report !== 'InboxPilot health report' || !Array.isArray(report.problems)) throw new Error('not a report');
    reports.push(report);
  } catch { unread.push(name); }
  return { reports, unread };
}
export function together(reports) {
  const problems = new Map(), times = new Map();
  for (const [person, report] of reports.entries()) {
    for (const item of report.problems) {
      const place = item.places?.[0] || '', key = [item.areaName, item.code, item.kind, place.replace(/:\d+$/, '')].join('|'), known = problems.get(key) || { area: short(item.areaName, 60), code: short(item.code, 60), why: short(item.why), look: short(item.look), weight: item.weight, place: short(place, 80), people: new Set(), count: 0, versions: new Set() };
      known.people.add(person); known.count += Number(item.count) || 0; known.versions.add(short(item.version, 20)); problems.set(key, known);
    }
    for (const item of Object.values(report.times || {})) if (item.median >= 0) times.set(item.label, [...(times.get(item.label) || []), { median: item.median, processor: report.system?.processor, runsOn: report.system?.['model runs on'] }]);
  }
  const ranked = [...problems.values()].map(item => ({ ...item, people: item.people.size, versions: [...item.versions].sort(), score: item.people.size * (WORTH[item.weight] || 1) * (1 + Math.log10(Math.max(1, item.count))) })).sort((a, b) => b.score - a.score);
  return { ranked, times: [...times].map(([label, list]) => ({ label: short(label, 60), people: list.length, usual: middle(list.map(item => item.median)), slowest: Math.max(...list.map(item => item.median)) })) };
}
export function asText({ reports, unread }) {
  const { ranked, times } = together(reports), count = (list, read) => Object.entries(list.reduce((sum, item) => { const key = short(read(item) || 'not known', 80); sum[key] = (sum[key] || 0) + 1; return sum; }, {})).sort((a, b) => b[1] - a[1]).map(([name, total]) => `${name} (${total})`).join(', '), seconds = ms => `${(ms / 1000).toFixed(1)} s`;
  return [`# ${reports.length} health ${reports.length === 1 ? 'report' : 'reports'}`, '', `Versions: ${count(reports, item => item.version)}`, '', `Graphics: ${count(reports, item => item.system?.graphics)}`, '', `Model runs on: ${count(reports, item => item.system?.['model runs on'])}`, ...(unread.length ? ['', `Not read: ${unread.map(name => short(name)).join(', ')}`] : []),
    '', '## What to fix first', '', '| Part | Why | People | Times | Place | Versions | Look at |', '|---|---|---|---|---|---|---|', ...ranked.slice(0, 40).map(item => `| ${item.area} | ${item.why} (${item.code}) | ${item.people} of ${reports.length} | ${item.count} | ${item.place} | ${item.versions.join(', ')} | ${item.look} |`),
    '', '## How long things take', '', '| Task | People | Usual | Slowest PC |', '|---|---|---|---|', ...times.map(item => `| ${item.label} | ${item.people} | ${seconds(item.usual)} | ${seconds(item.slowest)} |`), ''].join('\n');
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [folder, flag, out] = process.argv.slice(2);
  if (!folder) { console.error('Name the folder with the health reports.'); process.exit(1); }
  const text = asText(await readReports(folder)); if (flag === '--out' && out) await writeFile(out, text); console.log(text);
}
