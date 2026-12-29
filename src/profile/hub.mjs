import { AppError } from '../errors.mjs';
import { hash } from '../mail.mjs';
import { splitTop } from './markdown.mjs';

// The profile hub: the structured part of your profile, next to the six text fields the rest of InboxPilot has always
// used (name, email, IDs, skills, projects and experience, interests). Imports propose facts; you accept or reject each
// one in the merge review, and only accepted facts change the profile.

export const HUB_LIMITS = { list: 60, item: 300, summary: 600, link: 300, point: 400, points: 20 };
export const MIN_FIT_DEFAULT = 75;

export const hubDefaults = () => ({
  phone: '',
  links: { github: '', linkedin: '', portfolio: '', leetcode: '', other: [] },
  academics: { degree: '', branch: '', university: '', startYear: '', graduationYear: '', cgpa: '', cgpaScale: '10', class10: '', class12: '', backlogs: '' },
  experience: [], projects: [], achievements: [],
  preferences: { targetRoles: [], jobTypes: [], domains: [], skipCompanies: [], minFit: MIN_FIT_DEFAULT, askMinFit: 0 },
  neverClaim: [],
  // Where each skill came from, by its lower-case name: the file or service that proves it.
  skillSources: {},
});

const text = (value, max = HUB_LIMITS.item) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : typeof value === 'number' ? String(value) : '';
const list = (value, max = HUB_LIMITS.list) => [...new Set((Array.isArray(value) ? value : []).map(item => text(item, 120)).filter(Boolean))].slice(0, max);
const itemId = (...parts) => hash(parts.map(part => String(part || '').toLowerCase()).join('|')).slice(0, 16);

// One job, one entry. A model reading a resume can name the same job once for each of its points; the points then belong
// together under one heading. Another role or other dates at the same company stay a job of their own.
const pointsOf = item => item.points?.length ? item.points : item.summary ? [item.summary] : [];
const near = (a, b) => !a || !b || nameKey(a) === nameKey(b);
const sameJob = (a, b) => near(a.role, b.role) && near(a.organization, b.organization) && near(a.dates, b.dates) && ((a.organization && b.organization) || (a.role && b.role && a.dates && b.dates));
const sameProject = (a, b) => nameKey(a.name) === nameKey(b.name);
// A project from another source is one you already have when its name, its name before the subtitle ("ResumeLens" and
// "ResumeLens – Resume Parser") or its repository is the same.
const shortKey = name => nameKey(String(name || '').split(/\s+[–—-]\s+|:\s+/)[0]);
const repository = link => String(link || '').toLowerCase().match(/^https:\/\/(?:www\.)?github\.com\/([\w-]+\/[\w.-]+?)(?:\.git)?\/?(?:[#?].*)?$/)?.[1] || '';
const ownProject = (own, project) => {
  const key = nameKey(project.name), brief = shortKey(project.name), repo = repository(project.link);
  return own.find(item => nameKey(item.name) === key || item.aliases.some(alias => nameKey(alias) === key))
    || own.find(item => (key.length >= 4 && shortKey(item.name) === key) || (brief.length >= 4 && nameKey(item.name) === brief))
    || (repo ? own.find(item => repository(item.link) === repo) : undefined);
};
// Your entry with what it lacks filled in, and nothing of it replaced.
function filled(own, more, lists) {
  const next = { ...more, ...own };
  for (const key of Object.keys(more)) if (lists.includes(key)) next[key] = [...(own[key] || []), ...(more[key] || []).filter(item => !(own[key] || []).some(kept => same(kept, item)))]; else if (!own[key]?.length) next[key] = more[key];
  return next;
}
function merged(entries, same) {
  const out = [];
  for (const item of entries) {
    const at = out.findIndex(own => same(own, item)); if (at < 0) { out.push(item); continue; }
    const own = out[at], points = [], keys = new Set();
    for (const point of [...pointsOf(own), ...pointsOf(item)]) { const key = nameKey(point); if (key && !keys.has(key)) { keys.add(key); points.push(point); } }
    const next = { ...own }; for (const key of ['role', 'organization', 'dates', 'link', 'source']) if (key in next && !next[key]) next[key] = item[key] || '';
    for (const key of ['tools', 'stack', 'aliases']) if (key in next) next[key] = [...new Set([...next[key], ...item[key]])].slice(0, 20);
    if (points.length > 1) { next.points = points.slice(0, HUB_LIMITS.points); next.summary = points.reduce((kept, point) => { const text = kept ? `${kept} ${point}` : point; return text.length <= HUB_LIMITS.summary ? text : kept; }, '').slice(0, HUB_LIMITS.summary) || points[0].slice(0, HUB_LIMITS.summary); }
    else if (!next.summary) next.summary = item.summary;
    out[at] = next;
  }
  return out;
}
const points = value => (Array.isArray(value) ? value : []).map(item => text(item, HUB_LIMITS.point)).filter(Boolean).slice(0, HUB_LIMITS.points);
export const mergeJobs = jobs => merged(jobs, sameJob);
export const mergeProjects = projects => merged(projects, sameProject);

// The hub as stored, with every field present, whatever an older version or an import left out.
export function hubOf(profile = {}) {
  const saved = profile?.hub && typeof profile.hub === 'object' ? profile.hub : {}, base = hubDefaults();
  const academics = { ...base.academics };
  for (const key of Object.keys(academics)) if (saved.academics?.[key] !== undefined) academics[key] = text(saved.academics[key], 200);
  const links = { ...base.links };
  for (const key of ['github', 'linkedin', 'portfolio', 'leetcode']) links[key] = text(saved.links?.[key], HUB_LIMITS.link);
  links.other = list(saved.links?.other, 10).map(item => item.slice(0, HUB_LIMITS.link));
  const preferences = { targetRoles: list(saved.preferences?.targetRoles, 20), jobTypes: list(saved.preferences?.jobTypes, 3), domains: list(saved.preferences?.domains, 20), skipCompanies: list(saved.preferences?.skipCompanies, 50), minFit: Number.isInteger(saved.preferences?.minFit) ? Math.min(100, Math.max(0, saved.preferences.minFit)) : MIN_FIT_DEFAULT, askMinFit: Number.isInteger(saved.preferences?.askMinFit) ? Math.min(100, Math.max(0, saved.preferences.askMinFit)) : 0 };
  const entries = (value, shape) => (Array.isArray(value) ? value : []).filter(item => item && typeof item === 'object').map(shape).filter(Boolean);
  return {
    phone: text(saved.phone, 40), links, academics, preferences,
    experience: mergeJobs(entries(saved.experience, item => { const role = text(item.role, 120), organization = text(item.organization, 120); return role || organization ? { id: text(item.id, 40) || itemId('experience', organization, role), role, organization, dates: text(item.dates, 80), summary: text(item.summary, HUB_LIMITS.summary), points: points(item.points), tools: list(item.tools, 20), source: text(item.source, 150) } : null; })).slice(0, HUB_LIMITS.list),
    projects: mergeProjects(entries(saved.projects, item => { const name = text(item.name, 120); return name ? { id: text(item.id, 40) || itemId('project', name), name, aliases: list(item.aliases, 6), role: text(item.role, 80), summary: text(item.summary, HUB_LIMITS.summary), points: points(item.points), link: text(item.link, HUB_LIMITS.link), stack: list(item.stack, 20), source: text(item.source, 150) } : null; })).slice(0, HUB_LIMITS.list),
    achievements: entries(saved.achievements, item => { const title = text(item.title, 200); return title ? { id: text(item.id, 40) || itemId('achievement', title), title, detail: text(item.detail, 300), source: text(item.source, 150) } : null; }).slice(0, HUB_LIMITS.list),
    neverClaim: list(saved.neverClaim, 40),
    skillSources: Object.fromEntries(Object.entries(saved.skillSources && typeof saved.skillSources === 'object' ? saved.skillSources : {}).slice(0, 300).map(([key, value]) => [key.slice(0, 80), text(value, 150)])),
  };
}

// The skills field as names; "Generative AI (LLMs, RAG)" is one of them.
export const skillNames = profile => splitTop(profile?.skills).map(item => item.trim()).filter(Boolean);

// Your skills as a list: the verified skills field, then the stacks of your projects and the tools of your experience.
export function skillList(profile, { evidence = true } = {}) {
  const hub = hubOf(profile), own = skillNames(profile);
  const all = evidence ? [...own, ...hub.projects.flatMap(item => item.stack), ...hub.experience.flatMap(item => item.tools)] : own;
  const never = new Set(hub.neverClaim.map(item => item.toLowerCase()));
  const seen = new Set();
  return all.filter(item => { const key = item.toLowerCase(); if (seen.has(key) || never.has(key)) return false; seen.add(key); return true; });
}

const YEAR = /^(?:19|20)\d\d$/;
const number = (value, min, max) => { if (value === '' || value === undefined || value === null) return ''; const parsed = Number(String(value).replace(/%$/, '').trim()); if (!Number.isFinite(parsed) || parsed < min || parsed > max) return null; return String(parsed); };
const httpsLink = value => { const raw = text(value, HUB_LIMITS.link); if (!raw) return ''; try { const url = new URL(raw); return url.protocol === 'https:' ? url.href : null; } catch { return null; } };

// The academics, links and preferences you edit on the Profile page. Lists of projects, experience and achievements come
// from imports and are removed one by one, so they are not part of this form.
export function validateHubForm(input, previous) {
  const hub = hubOf({ hub: previous });
  const fail = message => { throw new AppError('PROFILE', message); };
  if ('phone' in input) { const phone = text(input.phone, 40); if (phone && !/^\+?[\d\s()-]{7,20}$/.test(phone)) fail('Enter your phone number with digits only, such as +91 90000 00000.'); hub.phone = phone; }
  if (input.links && typeof input.links === 'object') for (const key of ['github', 'linkedin', 'portfolio', 'leetcode']) if (key in input.links) {
    const link = httpsLink(input.links[key]); if (link === null) fail(`Enter the ${key === 'github' ? 'GitHub' : key === 'linkedin' ? 'LinkedIn' : key === 'leetcode' ? 'LeetCode' : 'portfolio'} link as a full https:// address.`); hub.links[key] = link;
  }
  if (input.academics && typeof input.academics === 'object') {
    const a = input.academics, out = hub.academics;
    for (const key of ['degree', 'branch', 'university']) if (key in a) out[key] = text(a[key], 200);
    for (const key of ['startYear', 'graduationYear']) if (key in a) { const year = text(a[key], 4); if (year && !YEAR.test(year)) fail('Enter years with four digits, such as 2027.'); out[key] = year; }
    if ('cgpaScale' in a) { const scale = number(a.cgpaScale, 4, 10); if (!scale) fail('Your CGPA scale is usually 10 (or 4).'); out.cgpaScale = scale; }
    if ('cgpa' in a) { const cgpa = number(a.cgpa, 0, Number(out.cgpaScale) || 10); if (cgpa === null) fail(`Enter your CGPA as a number from 0 to ${out.cgpaScale || 10}.`); out.cgpa = cgpa; }
    for (const key of ['class10', 'class12']) if (key in a) { const marks = number(a[key], 0, 100); if (marks === null) fail(`Enter your Class ${key === 'class10' ? '10' : '12'} marks as a percentage from 0 to 100.`); out[key] = marks; }
    if ('backlogs' in a) { const backlogs = number(a.backlogs, 0, 60); if (backlogs === null || (backlogs && !Number.isInteger(Number(backlogs)))) fail('Enter the number of active backlogs, or 0 for none.'); out.backlogs = backlogs; }
  }
  if (input.preferences && typeof input.preferences === 'object') {
    const p = input.preferences;
    for (const [key, max] of [['targetRoles', 20], ['domains', 20], ['skipCompanies', 50]]) if (key in p) hub.preferences[key] = list(p[key], max);
    if ('jobTypes' in p) { const types = list(p.jobTypes, 3); if (types.some(type => !['Internship', 'Full-time'].includes(type))) fail('Choose Internship, Full-time or both.'); hub.preferences.jobTypes = types; }
    if ('minFit' in p) { if (!Number.isInteger(p.minFit) || p.minFit < 0 || p.minFit > 100) fail('The minimum fit for automatic sending is a whole number from 0 to 100.'); hub.preferences.minFit = p.minFit; }
    // Jobs below this fit are left out of the answers in Ask; 0 shows every job.
    if ('askMinFit' in p) { if (!Number.isInteger(p.askMinFit) || p.askMinFit < 0 || p.askMinFit > 100) fail('The lowest fit shown in Ask is a whole number from 0 to 100.'); hub.preferences.askMinFit = p.askMinFit; }
  }
  if ('neverClaim' in input) hub.neverClaim = list(input.neverClaim, 40);
  return hub;
}

// What the profile still lacks, and what each missing fact holds back.
export function completeness(profile, { chunks = 0, approvedResumes = 0 } = {}) {
  const hub = hubOf(profile), a = hub.academics, student = (profile?.persona || 'student') === 'student';
  const items = [
    ['contact', !profile?.name === !profile?.email ? 'Name and email' : profile.name ? 'Email address' : 'Your name', !!(profile?.name && profile?.email), 'Every application is signed with them.'],
    ['identity', 'Student or employee IDs', !!String(profile?.identity || '').trim(), 'Placement lists often name students only by ID; add yours so InboxPilot finds you in them.'],
    ['skills', 'Skills', skillList(profile, { evidence: false }).length >= 5, 'Fit scores compare your skills with what each post asks for.'],
    ['projects', 'Projects', hub.projects.length > 0, 'Fit reasons and letters name your own projects.'],
    ['roles', 'Target roles', hub.preferences.targetRoles.length > 0 || !!String(profile?.interests || '').trim(), 'Fit scores give credit when a role is one you aim for.'],
    ...(student ? [
      ['cgpa', 'CGPA', !!a.cgpa, 'Add your CGPA so InboxPilot can check your eligibility for campus drives.'],
      ['branch', 'Degree and branch', !!a.branch, 'Drives list the branches they accept.'],
      ['batch', 'Graduation year', !!a.graduationYear, 'Drives are for one batch, such as 2027.'],
      ['marks', 'Class 10 and 12 marks', !!(a.class10 && a.class12), 'Many drives ask for a minimum percentage in Class 10 and 12.'],
      ['backlogs', 'Active backlogs', a.backlogs !== '', 'Many drives accept only students with no active backlogs. Enter 0 if you have none.'],
    ] : []),
    ['knowledge', 'Your work', chunks > 0, 'Upload your resume so matching and letters can draw on your own work.'],
    ['resume', 'Approved resume', approvedResumes > 0, 'Applications need an approved resume to attach.'],
  ].map(([key, label, done, why]) => ({ key, label, done, why }));
  const done = items.filter(item => item.done).length;
  return { percent: Math.round(done / items.length * 100), items };
}

// ---------- Merge review ----------
// A change is one fact an import proposes: a field to set, or an item to add to a list. Each has a stable id, so the
// review can send back the ones you accepted.

const SET_FIELDS = {
  name: 'Name', email: 'Email', persona: 'You are a', phone: 'Phone',
  'links.github': 'GitHub', 'links.linkedin': 'LinkedIn', 'links.portfolio': 'Portfolio', 'links.leetcode': 'LeetCode',
  'academics.degree': 'Degree', 'academics.branch': 'Branch', 'academics.university': 'University', 'academics.startYear': 'Started in', 'academics.graduationYear': 'Graduation year',
  'academics.cgpa': 'CGPA', 'academics.cgpaScale': 'CGPA scale', 'academics.class10': 'Class 10 marks (%)', 'academics.class12': 'Class 12 marks (%)', 'academics.backlogs': 'Active backlogs',
};
const GROUPS = { identity: 'Student or employee IDs', skills: 'Skills', projects: 'Projects', experience: 'Experience', achievements: 'Achievements', targetRoles: 'Target roles', jobTypes: 'Job types', domains: 'Domains', skipCompanies: 'Companies to skip', neverClaim: 'Never claim' };

// The template's sample values, and words that mean nothing, are never proposed as facts.
const PLACEHOLDER = /\byour[ ._-]?(?:full name|name|username|profile|site|university|role)\b|\bexample\.(?:com|org)\b|organisation name|organization name|project name|project-name|\+91 90000 00000|^(?:none|n\/a|na|nil|-+)$/i;
const read = (profile, hub, field) => field.includes('.') ? field.split('.').reduce((value, key) => value?.[key], hub) : field === 'phone' ? hub.phone : profile?.[field];
const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const nameKey = value => String(value || '').toLowerCase().replace(/\([^)]*\)/g, '').replace(/[^a-z0-9+#]+/g, ' ').trim();

// facts: what an import found, in the hub's shape plus the six text fields:
//   { name, email, persona, identity:[...], skills:[{name, group}], phone, links:{...}, academics:{...},
//     projects:[...], experience:[...], achievements:[...], preferences:{targetRoles, jobTypes, domains, skipCompanies}, neverClaim:[...] }
export function proposeChanges(profile, facts, source = '') {
  const hub = hubOf(profile), changes = [];
  const set = (field, value) => {
    const proposed = text(value, 300), current = text(read(profile, hub, field), 300);
    if (!proposed || same(current, proposed) || PLACEHOLDER.test(proposed)) return;
    // A fact you have not filled in is ticked; one that would replace yours is left for you to choose.
    changes.push({ id: itemId('set', field, proposed), kind: 'set', field, label: SET_FIELDS[field] || field, current, proposed, checked: !current });
  };
  for (const field of ['name', 'email', 'persona', 'phone']) set(field, facts[field]);
  for (const key of ['github', 'linkedin', 'portfolio', 'leetcode']) set(`links.${key}`, facts.links?.[key]);
  for (const key of Object.keys(hubDefaults().academics)) if (key !== 'cgpaScale' || facts.academics?.cgpa) set(`academics.${key}`, facts.academics?.[key]);

  const add = (group, value, extra = {}) => PLACEHOLDER.test(typeof value === 'string' ? value : value.name || value.title || value.organization || '') || (value.link && PLACEHOLDER.test(value.link)) ? null : changes.push({ id: itemId('add', group, typeof value === 'string' ? value : JSON.stringify(value)), kind: 'add', field: group, label: GROUPS[group], proposed: value, checked: true, ...extra });
  const ids = String(profile?.identity || '').split(/[,;]/).map(item => item.trim().toLowerCase()).filter(Boolean);
  for (const id of list(facts.identity, 10)) if (!ids.includes(id.toLowerCase())) add('identity', id);
  const owned = new Set(skillList(profile, { evidence: false }).map(item => item.toLowerCase()));
  for (const skill of (facts.skills || []).slice(0, 120)) {
    const name = text(typeof skill === 'string' ? skill : skill?.name, 80);
    if (name && !owned.has(name.toLowerCase()) && !hub.neverClaim.some(item => same(item, name))) { owned.add(name.toLowerCase()); add('skills', name, { detail: text(skill?.group, 80) }); }
  }
  for (const project of mergeProjects(facts.projects || []).slice(0, HUB_LIMITS.list)) {
    const current = ownProject(hub.projects, project), gap = current && ['summary', 'link'].some(key => !current[key] && project[key]);
    if (current && ['summary', 'link', 'role'].every(key => !project[key] || same(current[key], project[key])) && !(project.stack || []).some(item => !current.stack.some(own => same(own, item)))) continue;
    // What a project of yours lacks is filled in. Other words for what it already says are used only if you tick them.
    add('projects', gap ? filled(current, project, ['stack', 'aliases']) : current ? { ...project, name: current.name } : project, { current: current || null, checked: project.checked ?? (!current || gap) });
  }
  for (const job of mergeJobs(facts.experience || []).slice(0, HUB_LIMITS.list)) {
    const current = hub.experience.find(item => nameKey(item.organization) === nameKey(job.organization) && (!item.role || !job.role || nameKey(item.role) === nameKey(job.role)));
    const own = new Set(current ? pointsOf(current).map(nameKey) : []), told = pointsOf(job).every(point => own.has(nameKey(point)));
    if (current && ['role', 'dates'].every(key => !job[key] || same(current[key], job[key])) && (told || same(current.summary, job.summary) && !job.points?.length)) continue;
    add('experience', job, { current: current || null, checked: job.checked ?? (!current || !current.summary) });
  }
  for (const item of (facts.achievements || []).slice(0, HUB_LIMITS.list)) if (!hub.achievements.some(own => nameKey(own.title) === nameKey(item.title))) add('achievements', item);
  for (const key of ['targetRoles', 'jobTypes', 'domains', 'skipCompanies']) for (const value of list(facts.preferences?.[key], 20)) if (!hub.preferences[key].some(own => same(own, value))) add(key, value);
  for (const value of list(facts.neverClaim, 40)) if (!hub.neverClaim.some(own => same(own, value))) add('neverClaim', value);
  // Where the facts came from, for the review and the skills' sources.
  return changes.map(change => ({ ...change, source }));
}

const PROJECT_LINE = project => `${project.name}${project.role ? ` (${project.role})` : ''}${project.summary ? `: ${project.summary}` : ''}`;
const EXPERIENCE_LINE = job => `${[job.role, job.organization].filter(Boolean).join(' – ')}${job.dates ? ` (${job.dates})` : ''}${job.summary ? `: ${job.summary}` : ''}`;
// Adds a line to a text field if it fits; the field keeps whole lines only.
const appendLine = (field, line, limit, separator = '\n') => { if (!line) return field; const next = field ? field + separator + line : line; return next.length <= limit ? next : field; };

// Applies the accepted changes. Returns the new profile and what could not be kept.
export function applyChanges(profile, changes, accepted) {
  const chosen = changes.filter(change => accepted.has(change.id)), next = structuredClone(profile), hub = hubOf(profile), skipped = [];
  for (const change of chosen) {
    if (change.kind === 'set') {
      if (['name', 'email', 'persona'].includes(change.field)) next[change.field] = change.proposed;
      else if (change.field === 'phone') hub.phone = change.proposed;
      else { const [group, key] = change.field.split('.'); hub[group][key] = change.proposed; }
      continue;
    }
    const value = change.proposed;
    if (change.field === 'identity') next.identity = String(next.identity || '').trim() ? `${next.identity}, ${value}` : value;
    else if (change.field === 'skills') {
      const before = next.skills || '';
      next.skills = appendLine(before, value, 2500, ', ');
      if (next.skills === before) skipped.push(value); else hub.skillSources[value.toLowerCase()] = change.source;
    } else if (change.field === 'projects') {
      const entry = hubOf({ hub: { projects: [{ ...value, source: change.source }] } }).projects[0];
      const index = hub.projects.findIndex(item => item.id === change.current?.id);
      if (index >= 0) hub.projects[index] = { ...filled(entry, hub.projects[index], ['stack', 'aliases']), id: hub.projects[index].id }; else hub.projects.push(entry);
      if (!String(next.projects || '').toLowerCase().includes(entry.name.toLowerCase())) next.projects = appendLine(next.projects || '', PROJECT_LINE(entry), 6000);
    } else if (change.field === 'experience') {
      const entry = hubOf({ hub: { experience: [{ ...value, source: change.source }] } }).experience[0];
      const index = hub.experience.findIndex(item => item.id === change.current?.id);
      if (index >= 0) hub.experience[index] = { ...filled(entry, hub.experience[index], ['tools']), id: hub.experience[index].id }; else hub.experience.push(entry);
      if (entry.organization && !String(next.projects || '').toLowerCase().includes(entry.organization.toLowerCase())) next.projects = appendLine(next.projects || '', EXPERIENCE_LINE(entry), 6000);
    } else if (change.field === 'achievements') hub.achievements.push(hubOf({ hub: { achievements: [{ ...value, source: change.source }] } }).achievements[0]);
    else if (change.field === 'neverClaim') hub.neverClaim.push(value);
    else if (change.field in hub.preferences) {
      hub.preferences[change.field].push(value);
      if (change.field === 'targetRoles' && !String(next.interests || '').toLowerCase().includes(value.toLowerCase())) next.interests = appendLine(next.interests || '', value, 2000);
    }
  }
  next.hub = hubOf({ hub });
  return { profile: next, skipped };
}

// Removes one project, experience or achievement from the hub.
export function removeHubItem(profile, kind, id) {
  if (!['projects', 'experience', 'achievements'].includes(kind)) throw new AppError('PROFILE', 'Choose a project, experience or achievement to remove.');
  const hub = hubOf(profile), removed = hub[kind].find(item => item.id === id);
  if (!removed) throw new AppError('PROFILE', 'That entry is no longer in your profile.');
  hub[kind] = hub[kind].filter(item => item.id !== id);
  // The line an import added for it to Projects and experience goes too, so letters stop using it; lines you wrote stay.
  const line = kind === 'projects' ? PROJECT_LINE(removed) : kind === 'experience' ? EXPERIENCE_LINE(removed) : '';
  const projects = line ? String(profile.projects || '').split('\n').filter(text => text.trim() !== line.trim()).join('\n') : profile.projects;
  return { ...profile, projects, hub };
}
