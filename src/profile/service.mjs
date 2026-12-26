import { randomUUID } from 'node:crypto';
import { AppError } from '../errors.mjs';
import { address, hash } from '../mail.mjs';
import { note } from '../activity.mjs';
import { MIME, chooseResume as byKeywords, readDocument } from '../documents.mjs';
import { extractProfile } from '../profile-extract.mjs';
import { allowPage } from '../security/egress.mjs';
import { hubOf, proposeChanges, applyChanges, completeness } from './hub.mjs';
import { CATEGORY_LABELS, readMarkdownProfile, reviewSections, latexToMarkdown, resumeToMarkdown, looksLikeLinkedIn, linkedinToMarkdown, readGitHub, portfolioUrl, readPortfolio, resumeFacts } from './importers.mjs';
import { Knowledge, chunkSections, letterPassage, MAX_CHUNKS, similarity } from './knowledge.mjs';
import { eligibilityCriteria, checkEligibility, skillCoverage, roleMatch, fitScore, citedWork, projectsBySkills, fitReason } from './match.mjs';

// Imports and the merge review, the knowledge base, and the matching that reads them. One instance runs with the app.

const PROPOSAL_TTL = 60 * 60 * 1000;
// Passages used to judge fit, and the smaller set a letter may draw on.
const FIT_USE = new Set(['experience', 'projects', 'achievements', 'skills', 'summary', 'evidence', 'academics']);
const LETTER_USE = new Set(['experience', 'projects', 'achievements', 'summary', 'evidence']);
const clamp = value => Math.max(0, Math.min(1, value));
const KINDS = { markdown: 'Master profile', resume: 'Resume', linkedin: 'LinkedIn profile', latex: 'LaTeX resume', github: 'GitHub', portfolio: 'Portfolio page' };

export class ProfileService {
  // `generator()` gives the model provider for reading a resume; `model()` the model chosen in Settings.
  constructor({ store, provider, generator = () => provider, model = () => store.read().settings.model, now = () => Date.now() }) {
    Object.assign(this, { store, generator, model, now });
    this.knowledge = new Knowledge(provider);
    this.proposals = new Map();
    this.resumeVectors = new Map();
  }

  // ---------- What the Profile page shows ----------
  async publicState(state = this.store.read()) {
    const chunks = state.knowledge || [], model = await this.knowledge.embeddingModel().catch(() => null);
    const embedded = model ? chunks.filter(chunk => chunk.embedModel === model && chunk.vector).length : 0;
    return {
      hub: hubOf(state.profile),
      completeness: completeness(state.profile, { chunks: chunks.length, approvedResumes: state.attachments.filter(file => file.approved).length }),
      sources: (state.profileSources || []).map(({ id, kind, name, importedAt, passages, facts }) => ({ id, kind, label: KINDS[kind] || kind, name, importedAt, passages, facts })),
      knowledge: { passages: chunks.length, embedded, model, mode: model && embedded ? 'meaning' : 'words', offline: !!this.knowledge.offline },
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
    if (byCategory.size) notes.push(`Not added to your knowledge base unless you tick them: ${[...byCategory].map(([category, count]) => `${count} ${count === 1 ? 'section' : 'sections'} of ${CATEGORY_LABELS[category].toLowerCase()}`).join(', ')}.`);
    if (privateCount) notes.push(`${privateCount} ${privateCount === 1 ? 'section holds' : 'sections hold'} personal details such as your date of birth, address or salary. InboxPilot never stores or uses them.`);
    if (!changes.length) notes.push('Every fact in this source is already in your profile.');
    return this.remember({ id: randomUUID(), createdAt: this.now(), source: { id: sourceId, kind, name: source, sha256: bytes ? hash(bytes) : hash(markdown || ''), size: bytes?.length || (markdown || '').length }, changes, sections: review, notes });
  }

  async importFile(input) {
    const name = String(input?.name || '').replace(/[\\/\r\n]/g, '_').slice(0, 150), extension = name.split('.').pop().toLowerCase();
    if (!['md', 'markdown', 'txt', 'pdf', 'docx', 'tex'].includes(extension)) throw new AppError('FILE_TYPE', 'Import a master_profile.md, a resume (PDF, Word, TXT or LaTeX) or your LinkedIn PDF.');
    if (typeof input.data !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(input.data)) throw new AppError('FILE_DATA', 'Invalid file data.');
    const bytes = Buffer.from(input.data, 'base64');
    if (!bytes.length || bytes.length > 8 * 1024 ** 2) throw new AppError('FILE_SIZE', 'The file must be between 1 byte and 8 MB.');
    // Markdown and plain text are read here: they are text, with nothing to run. Documents go to the sandboxed reader.
    const text = ['md', 'markdown', 'txt', 'tex'].includes(extension) ? bytes.toString('utf8').replace(/\0/g, '') : (await readDocument(name, input.data, { images: false })).text || '';
    if (!text.trim()) throw new AppError('NO_TEXT', 'No readable text was found in this file. A scanned PDF needs a text version.');
    if (['md', 'markdown'].includes(extension) || (extension === 'txt' && /^#{1,3}\s+\S/m.test(text))) {
      const read = readMarkdownProfile(text);
      return this.proposal({ kind: 'markdown', name, bytes, facts: read.facts, sections: read.sections, notes: ['Read by code, section by section; no model was used.'] });
    }
    if (extension === 'tex') {
      const read = readMarkdownProfile(latexToMarkdown(text));
      return this.proposal({ kind: 'latex', name, bytes, facts: read.facts, sections: read.sections, notes: ['Read by code from the LaTeX source; no model was used.'] });
    }
    if (looksLikeLinkedIn(text)) {
      const read = readMarkdownProfile(linkedinToMarkdown(text));
      return this.proposal({ kind: 'linkedin', name, bytes, facts: read.facts, sections: read.sections, notes: ['Read by code from LinkedIn\'s Save to PDF layout; no model was used.'] });
    }
    // A resume without Markdown headings: the model fills the form, and code keeps only what the resume contains.
    const model = this.model();
    if (!model) throw new AppError('MODEL_REQUIRED', 'Choose a model in Accounts & schedules first, or import a master_profile.md, which needs no model.');
    const extracted = await extractProfile({ provider: this.generator(), model, resume: text });
    const read = readMarkdownProfile(resumeToMarkdown(text));
    return this.proposal({ kind: 'resume', name, bytes, facts: resumeFacts(extracted, text), sections: read.sections, notes: [`Read with ${extracted.model}; anything the resume does not contain was left out.`, ...extracted.notes] });
  }

  async importGitHub(input) {
    if (input?.consent !== true) throw new AppError('GITHUB_CONSENT', 'Tick the box to let InboxPilot read your public GitHub repositories.');
    const read = await readGitHub(input.username);
    const parsed = readMarkdownProfile(read.markdown);
    // Repositories are offered unticked: you choose which are projects you would name in an application.
    return this.proposal({ kind: 'github', name: read.name, markdown: read.markdown, facts: parsed.facts, sections: parsed.sections, projectChecked: () => false, notes: [`Read ${read.repositories} public repositories of ${read.name}, with the start of up to 15 READMEs. Tick the repositories that are projects you want named in applications.`] });
  }

  async importPortfolio(input) {
    if (input?.consent !== true) throw new AppError('PORTFOLIO_CONSENT', 'Tick the box to let InboxPilot read this page once.');
    const url = portfolioUrl(input.url);
    // The network gate lets this one site through for a minute, for this read only.
    allowPage(url);
    const read = await readPortfolio(url);
    const parsed = readMarkdownProfile(read.markdown);
    return this.proposal({ kind: 'portfolio', name: url.href, markdown: read.markdown, facts: parsed.facts, sections: parsed.sections, notes: [`Read ${url.host} once. No other page was opened.`] });
  }

  discard(id) { this.proposals.delete(String(id || '')); return { discarded: true }; }

  // Applies the facts you accepted and adds the sections you chose to the knowledge base.
  async applyProposal(input) {
    const proposal = this.proposals.get(String(input?.id || ''));
    if (!proposal) throw new AppError('PROPOSAL_MISSING', 'This review has expired. Import the file again.');
    if (input.confirmed !== true) throw new AppError('PROFILE', 'Tick “I checked the selected facts” to apply them.');
    const accepted = new Set((Array.isArray(input.accept) ? input.accept : []).filter(id => typeof id === 'string'));
    const chosen = new Set((Array.isArray(input.sections) ? input.sections : []).filter(id => typeof id === 'string'));
    const sections = proposal.sections.map(section => ({ ...section, use: !section.locked && chosen.has(section.id) }));
    let chunks = chunkSections(sections, { sourceId: proposal.source.id }), mode = 'words', embedNote = '';
    // An import is worth a fresh look for the embedding model, in case it was installed or Ollama started since.
    await this.knowledge.embeddingModel({ refresh: true });
    try { const embedded = await this.knowledge.embedChunks(chunks); if (embedded.model) { const byId = new Map(embedded.changed.map(chunk => [chunk.id, chunk])); chunks = chunks.map(chunk => byId.get(chunk.id) || chunk); mode = 'meaning'; } }
    catch { embedNote = 'The embedding model could not be reached, so the knowledge base searches by words for now. Choose Rebuild search index once Ollama runs.'; }
    let result;
    await this.store.update(state => {
      const { profile, skipped } = applyChanges(state.profile, proposal.changes, accepted);
      if (!profile.name?.trim() || !address(profile.email)) profile.confirmed = false;
      else profile.confirmed = true;
      state.profile = profile;
      const facts = proposal.changes.filter(change => accepted.has(change.id)).length;
      state.profileSources = [...(state.profileSources || []).filter(source => source.id !== proposal.source.id), { ...proposal.source, importedAt: new Date(this.now()).toISOString(), passages: chunks.length, facts }];
      state.knowledge = [...(state.knowledge || []).filter(chunk => chunk.sourceId !== proposal.source.id), ...chunks].slice(-MAX_CHUNKS);
      note(state, 'profile', `Profile updated from ${KINDS[proposal.source.kind]} ${proposal.source.name}: ${facts} ${facts === 1 ? 'fact' : 'facts'} accepted, ${chunks.length} ${chunks.length === 1 ? 'passage' : 'passages'} in the knowledge base.`);
      result = { applied: facts, passages: chunks.length, mode, skipped, confirmed: profile.confirmed, notes: [embedNote, skipped.length ? `The skills field is full, so these were not added: ${skipped.slice(0, 8).join(', ')}.` : '', profile.confirmed ? '' : 'Add your name and a valid email under Confirm your details, then save, before scanning.'].filter(Boolean) };
    });
    this.proposals.delete(proposal.id);
    return result;
  }

  async removeSource(id) {
    let removed = null;
    await this.store.update(state => {
      removed = (state.profileSources || []).find(source => source.id === id);
      if (!removed) throw new AppError('SOURCE_MISSING', 'That source is no longer in your knowledge base.');
      state.profileSources = state.profileSources.filter(source => source.id !== id);
      state.knowledge = (state.knowledge || []).filter(chunk => chunk.sourceId !== id);
      note(state, 'profile', `${KINDS[removed.kind]} ${removed.name} was removed from the knowledge base. Facts you accepted from it stay in your profile.`);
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
      const score = fitScore({ label: item.label || '', coverage: coverage.share, closeness, role: roleMatch(item.role, profile), importance: item.importance || '' });
      out.push(fitReason({ score, matched: coverage.matched, missing: coverage.missing, cited: cited.length ? cited : projectsBySkills(coverage.matched, profile) }));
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
