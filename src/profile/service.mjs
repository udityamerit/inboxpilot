import { randomUUID } from 'node:crypto';
import { AppError } from '../errors.mjs';
import { address, hash } from '../mail.mjs';
import { note } from '../activity.mjs';
import { MIME, chooseResume as byKeywords, readDocument } from '../documents.mjs';
import { extractProfile, cleanResumeText, resumeFacts as readByCode } from '../profile-extract.mjs';
import { allowPage } from '../security/egress.mjs';
import { hubOf, proposeChanges, applyChanges, completeness } from './hub.mjs';
import { CATEGORY_LABELS, readMarkdownProfile, reviewSections, latexToMarkdown, resumeToMarkdown, looksLikeLinkedIn, linkedinToMarkdown, readGitHub, portfolioUrl, readPortfolio, resumeFacts } from './importers.mjs';
import { Knowledge, chunkSections, letterPassage, MAX_CHUNKS, similarity } from './knowledge.mjs';
import { suggestRoles, jobTypesFor } from './roles.mjs';
import { eligibilityCriteria, checkEligibility, skillCoverage, roleMatch, fitScore, citedWork, projectsBySkills, fitReason } from './match.mjs';

// Imports and the merge review, the knowledge base, and the matching that reads them. One instance runs with the app.

const PROPOSAL_TTL = 60 * 60 * 1000;
// Passages used to judge fit, and the smaller set a letter may draw on.
const FIT_USE = new Set(['experience', 'projects', 'achievements', 'skills', 'summary', 'evidence', 'academics']);
const LETTER_USE = new Set(['experience', 'projects', 'achievements', 'summary', 'evidence']);
const clamp = value => Math.max(0, Math.min(1, value));
const KINDS = { markdown: 'Profile notes', resume: 'Resume', linkedin: 'LinkedIn profile', latex: 'LaTeX resume', github: 'GitHub', portfolio: 'Portfolio page' };

export class ProfileService {
  // `generator()` gives the model provider for reading a resume; `model()` the model chosen in Settings.
  constructor({ store, provider, runtime = provider, generator = () => provider, model = () => store.read().settings.model, now = () => Date.now() }) {
    Object.assign(this, { store, runtime, generator, model, now });
    this.filling = null;
    this.knowledge = new Knowledge(provider);
    this.proposals = new Map();
    this.resumeVectors = new Map();
  }

  // ---------- What the Profile page shows ----------
  async publicState(state = this.store.read()) {
    // Your profile never waits for Ollama. What Ollama has is added when it answers.
    const chunks = state.knowledge || [], known = this.knowledge.knownModel(), model = known || null;
    const embedded = model ? chunks.filter(chunk => chunk.embedModel === model && chunk.vector).length : 0;
    return {
      hub: hubOf(state.profile), reviewPending: !!state.profile.reviewPending,
      completeness: completeness(state.profile, { chunks: chunks.length, approvedResumes: state.attachments.filter(file => file.approved).length }),
      sources: (state.profileSources || []).map(({ id, kind, name, importedAt, passages, facts }) => ({ id, kind, label: KINDS[kind] || kind, name, importedAt, passages, facts })),
      knowledge: { passages: chunks.length, embedded, model, mode: model && embedded ? 'meaning' : 'words', offline: !!this.knowledge.offline, checking: known === undefined },
    };
  }

  // ---------- Imports ----------
  remember(proposal) {
    for (const [id, item] of this.proposals) if (this.now() - item.createdAt > PROPOSAL_TTL) this.proposals.delete(id);
    this.proposals.set(proposal.id, proposal);
    while (this.proposals.size > 5) this.proposals.delete(this.proposals.keys().next().value);
    return this.reviewOf(proposal);
  }
  reviewOf(proposal) {
    const { sections, ...rest } = proposal;
    return { ...rest, sections: sections.map(({ text, ...section }) => ({ ...section, label: CATEGORY_LABELS[section.category] || section.category, preview: text.slice(0, 220) })) };
  }
  proposal({ kind, name, bytes, markdown, facts, sections, notes = [], projectChecked }) {
    const state = this.store.read(), sourceId = hash(`${kind}|${name}`).slice(0, 16), source = name.slice(0, 200);
    if (projectChecked) for (const project of facts.projects) project.checked = projectChecked(project);
    const changes = proposeChanges(state.profile, facts, `${KINDS[kind]}: ${source}`);
    const review = reviewSections(sections, { source: sourceId });
    const skipped = review.filter(section => !section.use), privateCount = review.filter(section => section.locked).length;
    const byCategory = skipped.filter(section => !section.locked).reduce((out, section) => out.set(section.category, (out.get(section.category) || 0) + 1), new Map());
    if (byCategory.size) notes.push(`Left out unless you tick them below: ${[...byCategory].map(([category, count]) => `${count} ${count === 1 ? 'section' : 'sections'} of ${CATEGORY_LABELS[category].toLowerCase()}`).join(', ')}.`);
    if (privateCount) notes.push(`${privateCount} ${privateCount === 1 ? 'section holds' : 'sections hold'} personal details such as your date of birth, address or salary. InboxPilot never stores or uses them.`);
    if (!changes.length) notes.push('Everything in this file is already in your profile.');
    return this.remember({ id: randomUUID(), createdAt: this.now(), source: { id: sourceId, kind, name: source, sha256: bytes ? hash(bytes) : hash(markdown || ''), size: bytes?.length || (markdown || '').length }, changes, sections: review, notes });
  }

  // Checks a chosen file and reads its text.
  async readFile(input) {
    const name = String(input?.name || '').replace(/[\\/\r\n]/g, '_').slice(0, 150), extension = name.split('.').pop().toLowerCase();
    if (!['md', 'markdown', 'txt', 'pdf', 'docx', 'tex'].includes(extension)) throw new AppError('FILE_TYPE', 'Choose your resume as a PDF or Word file.');
    if (typeof input.data !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(input.data)) throw new AppError('FILE_DATA', 'This file could not be read. Choose it again.');
    const bytes = Buffer.from(input.data, 'base64');
    if (!bytes.length || bytes.length > 8 * 1024 ** 2) throw new AppError('FILE_SIZE', 'Choose a file smaller than 8 MB.');
    // Markdown and plain text are read here: they are text, with nothing to run. Documents go to the sandboxed reader.
    const parsed = ['md', 'markdown', 'txt', 'tex'].includes(extension) ? { text: bytes.toString('utf8').replace(/\0/g, '') } : await readDocument(name, input.data, { images: false });
    let text = parsed.text || '';
    // An address behind the word "Email" or an icon, when the page itself shows none.
    if (text.trim() && parsed.emails?.length && !/[\w.+-]+@[\w-]+\.\w/.test(text)) text = text.replace(/(\n\nDocument links\n|$)/, `\nEmail: ${parsed.emails[0]}$1`);
    if (!text.trim()) throw new AppError('NO_TEXT', 'This file has no text InboxPilot can read. If it is a scan or a picture, export your resume as a PDF from Word, Google Docs or Overleaf and upload that.');
    return { name, extension, bytes, text };
  }

  async importFile(input) {
    const file = await this.readFile(input), read = this.readStructured(file) || { kind: 'resume', ...await this.readResume(file.text) };
    return this.proposal({ kind: read.kind, name: file.name, bytes: file.bytes, facts: read.facts, sections: read.sections, notes: read.notes });
  }

  // Files with headings of their own, read by code: LaTeX, a LinkedIn PDF, notes in Markdown. Null for any other resume.
  readStructured({ extension, text }) {
    const as = (kind, markdown) => { const { facts, sections } = readMarkdownProfile(markdown); return { kind, facts, sections, model: '', notes: [] }; };
    if (['md', 'markdown'].includes(extension) || (extension === 'txt' && /^#{1,3}\s+\S/m.test(text))) return as('markdown', text);
    if (extension === 'tex') return as('latex', latexToMarkdown(text));
    if (looksLikeLinkedIn(text)) return as('linkedin', linkedinToMarkdown(text));
    return null;
  }

  // The model that reads a resume: the one chosen for scanning, else an installed one that suits this PC, else a free
  // cloud model you have connected. Empty when there is none.
  async resumeModel() {
    const chosen = this.model();
    if (chosen) return chosen;
    if (!this.runtime?.inspect) return '';
    let status = await this.runtime.inspect().catch(() => null);
    if (status?.installed && !status.running) status = await this.runtime.start().then(() => this.runtime.inspect()).catch(() => status);
    // Large enough to read a resume well, small enough to answer in a minute or two.
    const fits = (status?.models || []).filter(model => model.eligible && model.fits), suited = fits.filter(model => model.size <= 10e9);
    return (suited.sort((a, b) => b.size - a.size)[0] || fits.sort((a, b) => a.size - b.size)[0])?.name || status?.cloud?.find(group => group.models?.length)?.models[0].name || '';
  }

  // A resume without headings of its own: the model reads it, and code keeps only what the resume contains. Without a
  // working model, code alone reads the contact details, links, education and skills.
  async readResume(text) {
    const sectionsFor = name => readMarkdownProfile(resumeToMarkdown(text, name)).sections, model = await this.resumeModel();
    let extracted = null;
    if (model) {
      try { extracted = await extractProfile({ provider: this.generator(), model, resume: text }); }
      catch (error) { if (!(error instanceof AppError) || error.code === 'CANCELLED') throw error; }
    }
    if (extracted) return { facts: resumeFacts(extracted, text), sections: sectionsFor(extracted.profile.name), model, notes: extracted.notes };
    const plain = readByCode(cleanResumeText(text.split(/\n+Document links\n/)[0]));
    const facts = resumeFacts({ profile: { name: plain.name, email: plain.emails[0] || '', identity: plain.identity, skills: plain.skills.map(skill => skill.replace(/,/g, ';')).join(', ') } }, text);
    return { facts, sections: sectionsFor(plain.name), model: '', notes: [model ? 'Your AI model did not answer, so your projects and work experience were not read. Upload your resume again in a few minutes to add them.' : 'InboxPilot has no AI model yet, so your projects and work experience were not read. Set one up under Model & setup, then upload your resume again.'] };
  }

  // Your resume fills your profile: every empty field and every new skill, project and job is added at once. A detail that
  // differs from one you already have is left for you to choose. Nothing from it is sent automatically until you confirm.
  async fillFromResume(input) {
    if (this.filling) throw new AppError('BUSY', 'InboxPilot is already reading a resume. Wait until it finishes.', 409);
    this.filling = { step: 'reading' };
    try {
      const file = await this.readFile(input), before = this.store.read().profile, hub = hubOf(before);
      const structured = this.readStructured(file), read = structured || { kind: 'resume', ...await this.readResume(file.text) }, { facts } = read;
      this.filling = { step: 'roles' };
      const model = read.model || (structured ? await this.resumeModel() : '');
      const { roles, industries } = await suggestRoles({ provider: model ? this.generator() : null, model, facts });
      facts.preferences.targetRoles = roles.map(role => role.title);
      if (!facts.preferences.jobTypes.length) facts.preferences.jobTypes = jobTypesFor(facts, this.now());
      facts.preferences.domains = [...new Set([...facts.preferences.domains, ...industries])];
      this.filling = { step: 'saving' };
      const review = this.proposal({ kind: read.kind, name: file.name, bytes: file.bytes, facts, sections: read.sections, notes: [...read.notes] });
      const saved = this.proposals.get(review.id), wanted = change => {
        // Roles, job types and industries are suggestions, so they never add to a list you made yourself.
        if (['targetRoles', 'jobTypes', 'domains'].includes(change.field) && hub.preferences[change.field].length) return false;
        if (change.field === 'persona') return change.checked || !before.confirmed;
        if (change.field === 'academics.cgpaScale') return !hub.academics.cgpa;
        if (change.current && change.kind === 'add') return change.checked && !change.current.summary;
        return change.checked;
      };
      const chosen = saved.changes.filter(wanted), rest = saved.changes.filter(change => !chosen.includes(change)).map(change => ({ ...change, checked: false }));
      const use = saved.sections.filter(section => section.use && !section.locked).map(section => section.id);
      const applied = await this.applyProposal({ id: review.id, accept: chosen.map(change => change.id), sections: use, confirmed: true, pending: true });
      const groups = new Map();
      for (const change of chosen) { const label = change.kind === 'set' ? 'Details' : change.label; groups.set(label, (groups.get(label) || 0) + 1); }
      const state = this.store.read(), missing = completeness(state.profile, { chunks: 1, approvedResumes: 1 }).items.filter(item => !item.done).map(item => item.label);
      return {
        kind: read.kind, filled: chosen.length, found: [...groups].map(([label, count]) => ({ label, count })), missing, roles: roles.filter(role => chosen.some(change => change.field === 'targetRoles' && change.proposed === role.title)),
        notes: [...review.notes.filter(note => !/^Left out|^No student or employee ID/.test(note)), ...applied.notes.filter(note => !/Confirm your details/.test(note))], jobTypes: chosen.filter(change => change.field === 'jobTypes').map(change => change.proposed), complete: !!structured || !!read.model,
        review: rest.length ? this.remember({ ...saved, id: randomUUID(), createdAt: this.now(), changes: rest, notes: ['These differ from what you already have. Tick the ones you want to use instead.'] }) : null,
      };
    } finally { this.filling = null; }
  }

  async importGitHub(input) {
    if (input?.consent !== true) throw new AppError('GITHUB_CONSENT', 'Choose Read my GitHub to let InboxPilot open your public projects.');
    const read = await readGitHub(input.username);
    const parsed = readMarkdownProfile(read.markdown);
    // Repositories are offered unticked: you choose which are projects you would name in an application.
    return this.proposal({ kind: 'github', name: read.name, markdown: read.markdown, facts: parsed.facts, sections: parsed.sections, projectChecked: () => false, notes: [`Found ${read.repositories} public projects. Tick the ones you want named in your applications.`] });
  }

  async importPortfolio(input) {
    if (input?.consent !== true) throw new AppError('PORTFOLIO_CONSENT', 'Choose Read my page to let InboxPilot open it once.');
    const url = portfolioUrl(input.url);
    // The network gate lets this one site through for a minute, for this read only.
    allowPage(url);
    const read = await readPortfolio(url);
    const parsed = readMarkdownProfile(read.markdown);
    return this.proposal({ kind: 'portfolio', name: url.href, markdown: read.markdown, facts: parsed.facts, sections: parsed.sections, notes: [] });
  }

  discard(id) { this.proposals.delete(String(id || '')); return { discarded: true }; }

  // Applies the facts you accepted and adds the sections you chose to the knowledge base.
  async applyProposal(input) {
    const proposal = this.proposals.get(String(input?.id || ''));
    if (!proposal) throw new AppError('PROPOSAL_MISSING', 'This list has expired. Upload the file again.');
    if (input.confirmed !== true) throw new AppError('PROFILE', 'Tick “I checked these details” first.');
    const accepted = new Set((Array.isArray(input.accept) ? input.accept : []).filter(id => typeof id === 'string'));
    const chosen = new Set((Array.isArray(input.sections) ? input.sections : []).filter(id => typeof id === 'string'));
    const sections = proposal.sections.map(section => ({ ...section, use: !section.locked && chosen.has(section.id) }));
    let chunks = chunkSections(sections, { sourceId: proposal.source.id }), mode = 'words', embedNote = '';
    // An import is worth a fresh look for the embedding model, in case it was installed or Ollama started since.
    await this.knowledge.embeddingModel({ refresh: true });
    try { const embedded = await this.knowledge.embedChunks(chunks); if (embedded.model) { const byId = new Map(embedded.changed.map(chunk => [chunk.id, chunk])); chunks = chunks.map(chunk => byId.get(chunk.id) || chunk); mode = 'meaning'; } }
    catch { embedNote = 'Matching works by shared words for now, because Ollama is not running. Start Ollama, then choose Update matching.'; }
    let result;
    await this.store.update(state => {
      const { profile, skipped } = applyChanges(state.profile, proposal.changes, accepted);
      if (!profile.name?.trim() || !address(profile.email)) profile.confirmed = false;
      // Filled in from a resume, but not checked by you yet: automatic sending waits until you confirm.
      else if (input.pending === true) { if (accepted.size) profile.reviewPending = true; }
      else { profile.confirmed = true; delete profile.reviewPending; }
      state.profile = profile;
      const facts = proposal.changes.filter(change => accepted.has(change.id)).length;
      state.profileSources = [...(state.profileSources || []).filter(source => source.id !== proposal.source.id), { ...proposal.source, importedAt: new Date(this.now()).toISOString(), passages: chunks.length, facts }];
      state.knowledge = [...(state.knowledge || []).filter(chunk => chunk.sourceId !== proposal.source.id), ...chunks].slice(-MAX_CHUNKS);
      note(state, 'profile', `Profile updated from ${KINDS[proposal.source.kind]} ${proposal.source.name}: ${facts} ${facts === 1 ? 'detail' : 'details'} added.`);
      result = { applied: facts, passages: chunks.length, mode, skipped, confirmed: profile.confirmed, notes: [embedNote, skipped.length ? `The skills field is full, so these were not added: ${skipped.slice(0, 8).join(', ')}.` : '', profile.confirmed ? '' : 'Add your name and a valid email under Confirm your details, then save, before scanning.'].filter(Boolean) };
    });
    this.proposals.delete(proposal.id);
    return result;
  }

  async removeSource(id) {
    let removed = null;
    await this.store.update(state => {
      removed = (state.profileSources || []).find(source => source.id === id);
      if (!removed) throw new AppError('SOURCE_MISSING', 'That file was already removed.');
      state.profileSources = state.profileSources.filter(source => source.id !== id);
      state.knowledge = (state.knowledge || []).filter(chunk => chunk.sourceId !== id);
      note(state, 'profile', `${KINDS[removed.kind]} ${removed.name} was removed. The details already in your profile stay.`);
    });
    return { removed: true };
  }

  // Adds vectors to passages that lack them, once an embedding model is installed. Returns how many were added.
  async rebuild({ refresh = true } = {}) {
    const model = await this.knowledge.embeddingModel({ refresh });
    if (!model) return { embedded: 0, model: null };
    const { changed } = await this.knowledge.embedChunks(this.store.read().knowledge || []);
    if (changed.length) await this.store.update(state => { const byId = new Map(changed.map(chunk => [chunk.id, chunk])); state.knowledge = (state.knowledge || []).map(chunk => byId.get(chunk.id) || chunk); });
    return { embedded: changed.length, model };
  }

  async search(query) {
    const text = String(query || '').trim().slice(0, 500);
    if (text.length < 2) throw new AppError('SEARCH', 'Type a few words to search for.');
    const found = await this.knowledge.search(this.store.read().knowledge || [], text, { k: 6 });
    return { mode: found.mode, model: found.model || null, results: found.results.map(({ chunk, score, meaning }) => ({ path: chunk.path, category: CATEGORY_LABELS[chunk.category] || chunk.category, text: chunk.text.slice(chunk.path.length + 1, chunk.path.length + 601), score: Math.round(score * 100) / 100, byMeaning: meaning !== null })) };
  }

  // ---------- Matching ----------
  eligibility(text, profile = this.store.read().profile) { return checkEligibility(eligibilityCriteria(text), profile); }

  // Fit for several posts at once: one embedding call for all of them, then a search per post.
  async fitMany(items, state = this.store.read()) {
    const profile = state.profile, pool = (state.knowledge || []).filter(chunk => FIT_USE.has(chunk.category));
    const queries = items.map(item => [item.role, item.company && `at ${item.company}`, (item.skills || []).join(', '), String(item.text || '').slice(0, 1500)].filter(Boolean).join('\n'));
    let vectors = null;
    if (pool.length) { const model = await this.knowledge.embeddingModel(); if (model && pool.some(chunk => chunk.embedModel === model)) { try { vectors = { model, list: await this.knowledge.vectors(queries, 'query', model) }; } catch { vectors = null; } } }
    const out = [];
    for (const [index, item] of items.entries()) {
      const coverage = skillCoverage(item.skills || [], profile);
      const found = pool.length ? await this.knowledge.search(pool, queries[index], { k: 8, vector: vectors ? { model: vectors.model, vector: vectors.list[index] } : null }) : { results: [] };
      const top = found.results[0];
      // Closeness to your own work: cosine 0.40 to 0.70 when searched by meaning, a word share of 0 to 0.35 otherwise.
      const closeness = top ? top.meaning !== null ? clamp((top.meaning - 0.4) / 0.3) : clamp(top.words / 0.35) : null;
      const cited = found.results.length ? citedWork(found.results, profile) : [];
      const role = roleMatch(item.role, profile), score = fitScore({ label: item.label || '', coverage: coverage.share, closeness, role, importance: item.importance || '' }), share = value => value === null ? null : Math.round(value * 100);
      out.push(fitReason({ score, matched: coverage.matched, missing: coverage.missing, cited: cited.length ? cited : projectsBySkills(coverage.matched, profile), parts: { label: item.label || '', skills: share(coverage.share), work: share(closeness), role: share(role) } }));
    }
    return out;
  }
  async fit(item, state) { return (await this.fitMany([item], state))[0]; }

  // The passages of your own work closest to a job, cleaned for a letter: at most four.
  async evidence(jobText, state = this.store.read()) {
    const pool = (state.knowledge || []).filter(chunk => LETTER_USE.has(chunk.category));
    if (!pool.length) return [];
    const found = await this.knowledge.search(pool, String(jobText || '').slice(0, 2000), { k: 10 });
    const best = found.results[0]?.score || 0;
    // Only passages close to the job: by meaning when there are vectors, by a share of its words otherwise.
    const close = result => result.score >= best * 0.75 && (result.meaning !== null ? result.meaning >= 0.5 || result.words >= 0.25 : result.words >= 0.15);
    return found.results.filter(close).map(result => letterPassage(result.chunk)).filter(passage => passage.body.split(/\s+/).length >= 15).map(passage => passage.text.slice(0, 900)).slice(0, 4);
  }

  // Every passage of your own work a letter may draw on: what a letter you changed yourself is checked against.
  ownWork(state = this.store.read()) { return (state.knowledge || []).filter(chunk => LETTER_USE.has(chunk.category)).map(chunk => letterPassage(chunk).text.slice(0, 900)).filter(Boolean); }

  // The approved resume closest to the job by meaning, or by the job's skills without an embedding model. Your default
  // resume wins a near tie.
  async chooseResume(files, job, preferred = '') {
    const approved = files.filter(file => file.approved && file.mimeType !== MIME.tex);
    if (approved.length <= 1) return { file: approved[0] || null, reason: '' };
    const fallback = { file: byKeywords(files, job.skills || [], preferred), reason: '' };
    const query = [job.role, job.company, (job.skills || []).join(', '), String(job.text || '').slice(0, 2000)].filter(Boolean).join('\n');
    const model = await this.knowledge.embeddingModel();
    const reason = file => `${file.name} was attached because it is the closest of your ${approved.length} approved resumes to this job.`;
    if (!model) {
      // Without an embedding model: the resume that shares the most of the job's distinctive words, if clearly ahead.
      const found = await this.knowledge.search(approved.map(file => ({ id: file.id, text: file.text || '' })), query, { k: approved.length, vector: null }).catch(() => null);
      const top = found?.results[0], own = found?.results.find(item => item.chunk.id === preferred);
      if (!top || top.words < 0.05 || (own && (top.words < own.words * 1.2 || top.words - own.words < 0.015))) return fallback;
      const file = approved.find(item => item.id === top.chunk.id);
      return { file, reason: file.id === preferred ? '' : reason(file) };
    }
    try {
      const missing = approved.filter(file => !this.resumeVectors.has(`${model}|${file.sha256}`));
      if (missing.length) { const vectors = await this.knowledge.vectors(missing.map(file => file.text), 'doc', model); missing.forEach((file, index) => this.resumeVectors.set(`${model}|${file.sha256}`, vectors[index])); }
      const [wanted] = await this.knowledge.vectors([query], 'query', model);
      const scored = approved.map(file => ({ file, score: similarity(this.resumeVectors.get(`${model}|${file.sha256}`), wanted) })).sort((a, b) => b.score - a.score);
      const own = scored.find(item => item.file.id === preferred), pick = own && scored[0].score - own.score <= 0.02 ? own : scored[0];
      return { file: pick.file, reason: reason(pick.file) };
    } catch { return fallback; }
  }
}
