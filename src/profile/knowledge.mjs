import { hash } from '../mail.mjs';
import { LOGISTICS } from '../application-writer.mjs';
import { META } from './importers.mjs';

// The knowledge base: your confirmed sources, split into passages of about 300 to 400 tokens, each with the path of
// headings it came from. Matching, letters and the knowledge search read from it. With a local embedding model
// (nomic-embed-text by default) passages are found by meaning; without one, by the words they share with the job.
// The corpus is small (a few hundred passages), so an exact search in memory takes a few milliseconds.

export const CHUNK_CHARS = 1500;
export const MAX_CHUNKS = 2000;

// Splits text into blocks at blank lines and top-level bullets, then packs blocks into passages.
function blocks(text) {
  const out = [];
  for (const line of String(text || '').split('\n')) {
    if (!line.trim()) { if (out.at(-1)?.length) out.push(''); continue; }
    const topLevel = /^(?:[-*+•]|\d+[.)])\s+/.test(line);
    if (!out.length || topLevel || !out.at(-1)) out.push(line); else out[out.length - 1] += '\n' + line;
  }
  return out.filter(Boolean).flatMap(block => block.length <= CHUNK_CHARS ? [block] : block.split(/(?<=[.!?])\s+/).reduce((parts, sentence) => { if (!parts.length || parts.at(-1).length + sentence.length > CHUNK_CHARS) parts.push(sentence); else parts[parts.length - 1] += ' ' + sentence; return parts; }, []));
}

// The passages of one source's chosen sections.
export function chunkSections(sections, { sourceId }) {
  const out = [];
  for (const section of sections) {
    if (!section.use || section.locked) continue;
    const parts = [];
    for (const block of blocks(section.text)) {
      if (!parts.length || parts.at(-1).length + block.length + 1 > CHUNK_CHARS) parts.push(block); else parts[parts.length - 1] += '\n' + block;
    }
    parts.forEach((part, index) => out.push({
      id: hash(`${sourceId}|${section.id}|${index}`).slice(0, 24), sourceId, path: section.path, category: section.category,
      ...(section.project ? { ref: { kind: 'project', name: section.project } } : section.category === 'experience' ? { ref: { kind: 'experience', name: section.heading.split(/\s+—\s+|:\s+/)[0] } } : {}),
      text: `${section.path}\n${part}`.slice(0, CHUNK_CHARS + 300),
    }));
  }
  return out;
}

// What a letter may draw on: no pay, dates of joining, location, contact or personal details, and none of the notes
// about how a fact was checked (with the lines indented under them).
const PRIVATE_LINE = /\b(?:date of birth|dob|born on|gender|marital|home ?town|address|pin ?code|aadhaar|passport|passwords?|otp|phone|mobile|whatsapp|salary|stipend|ctc|lpa|expected pay|notice period|nda)\b|\+91|\b\d{6}\b/i;
// Lines about producing your resumes and profiles (rebuilds, page layout, uploads) describe the record, not your work.
const RECORD_LINE = /\b(?:resumes?|cvs?) (?:overhaul|order|layout|versions?|variants?|header|tagline|rebuil\w*|updated?|now|pdfs?|pages?)\b|\bboth resumes\b|\b(?:on|in|to|from) (?:the|both|my|your|each) (?:resumes?|cvs?)\b|\boverleaf\b|\brecompiled\b|\bpage (?:one|two|break)\b|\btwo pages\b|\bfont size\b|\bheadshot\b|\bre-?uploaded\b|\bsynchroni[sz]ed\b|\bwording\b|\bbullets?\b|\bsummar(?:y|ies) now\b|\b(?:added|removed|reordered|renamed)\b[^.]*\b(?:skills? (?:line|section)|section|bullets?|header)\b|\bclassification:|\bsnapshots?\b|\bfuture (?:resumes?|applications?)\b|\bshould priorit\w*|\bself-reports?\b|\bretained under\b|\blinkedin (?:posts?|explicitly)\b|\b(?:explicitly )?describes\b|\bsurfaced\b|\bunconfirmed\b|\bkeep (?:it |this |them )?off\b|\b[A-Za-z]:\\|\b[\w-]+\.(?:md|pdf|py|svg|png|tex|zip|xlsx|json|docx)\b/i;
const BULLET = /^\s*(?:[-*+•]|\d+[.)])\s+/;
export function forLetters(text) {
  const out = []; let drop = -1, list = false;
  for (const line of String(text || '').split('\n')) {
    const indent = line.match(/^\s*/)[0].length, bullet = BULLET.test(line);
    if (!line.trim()) { list = false; drop = -1; out.push(line); continue; }
    // A dropped line takes what hangs under it: deeper lines, and the list a dropped paragraph introduces.
    if ((drop >= 0 && indent > drop) || (list && bullet)) continue;
    drop = -1; list = false;
    if (LOGISTICS.test(line) || PRIVATE_LINE.test(line) || META.test(line) || RECORD_LINE.test(line)) { drop = indent; list = !bullet; continue; }
    out.push(line);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// ---------- Vectors ----------
const unit = vector => { const length = Math.hypot(...vector) || 1; return vector.map(value => value / length); };
// A passage as a letter may use it: its own heading without notes in brackets or after a dash, and its cleaned text.
export function letterPassage(chunk) {
  const body = forLetters(String(chunk.text || '').slice(String(chunk.path || '').length + 1));
  const title = String(chunk.path || '').split(' › ').at(-1).replace(/\s*\([^)]*\)/g, '').replace(/\s+[—–]\s+.*$/, '').trim();
  return { title, body, text: body ? `${title}\n${body}` : '' };
}

export const pack = vector => Buffer.from(Float32Array.from(unit(vector)).buffer).toString('base64');
export const unpack = text => { const bytes = Buffer.from(text, 'base64'); return new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)); };
const dot = (a, b) => { let sum = 0; for (let i = 0; i < a.length && i < b.length; i++) sum += a[i] * b[i]; return sum; };
// nomic-embed-text and mxbai-embed-large are trained with a task prefix on each text.
const prefix = (model, kind) => /nomic/i.test(model) ? (kind === 'query' ? 'search_query: ' : 'search_document: ') : /mxbai/i.test(model) && kind === 'query' ? 'Represent this sentence for searching relevant passages: ' : '';

// ---------- Words ----------
const STOP = new Set('a an and or the of to in on for with at by from as is are was were be been this that these those it its into using use used your you our we they their them his her he she i me my not no but if then than so such also can will would should may per via about over under after before more most other any all each both only own same very just'.split(' '));
const words = text => String(text || '').toLowerCase().replace(/[^a-z0-9+#.\s-]+/g, ' ').split(/\s+/).map(word => word.replace(/^[.-]+|[.-]+$/g, '')).filter(word => word.length >= 2 && !STOP.has(word) && !/^\d+$/.test(word));

export class Knowledge {
  constructor(provider) { this.provider = provider; this.model = undefined; this.checkedAt = 0; this.queries = new Map(); }
  // The installed embedding model, checked at most every five minutes; null when Ollama or the model is missing, which
  // is checked again after half a minute, since Ollama may just be busy or starting.
  async embeddingModel({ refresh = false } = {}) {
    if (!refresh && this.model !== undefined && Date.now() - this.checkedAt < (this.model ? 300_000 : 30_000)) return this.model;
    // `offline` tells "Ollama is not running" apart from "no embedding model is installed".
    try { this.model = typeof this.provider?.embeddingModel === 'function' ? await this.provider.embeddingModel() : null; this.offline = false; } catch { this.model = null; this.offline = true; }
    this.checkedAt = Date.now();
    return this.model;
  }
  // What is known right now, without waiting: Ollama can take seconds to answer after a start. `undefined` means not asked
  // yet; the question goes out in the background.
  knownModel() {
    const known = this.model, fresh = known !== undefined && Date.now() - this.checkedAt < (known ? 300_000 : 30_000);
    if (!fresh && !this.asking) this.asking = this.embeddingModel({ refresh: true }).catch(() => null).finally(() => { this.asking = null; });
    return known;
  }
  async vectors(texts, kind, model) {
    const out = [];
    for (let start = 0; start < texts.length; start += 16) {
      const batch = texts.slice(start, start + 16).map(text => prefix(model, kind) + String(text).slice(0, 6000));
      out.push(...(await this.provider.embed({ model, input: batch })).map(pack));
    }
    return out;
  }
  // Adds vectors to the passages that lack one for the current model. Returns the passages it changed.
  async embedChunks(chunks) {
    const model = await this.embeddingModel();
    if (!model) return { model: null, changed: [] };
    const missing = chunks.filter(chunk => chunk.embedModel !== model || !chunk.vector);
    if (!missing.length) return { model, changed: [] };
    const vectors = await this.vectors(missing.map(chunk => chunk.text), 'doc', model);
    return { model, changed: missing.map((chunk, index) => ({ ...chunk, vector: vectors[index], embedModel: model })) };
  }
  // One text's vector, for a search; the last hundred are kept.
  async queryVector(text) {
    const model = await this.embeddingModel();
    if (!model) return null;
    const key = hash(`${model}|${text}`);
    if (this.queries.has(key)) return { model, vector: this.queries.get(key) };
    try {
      const [vector] = await this.vectors([text], 'query', model);
      this.queries.set(key, vector); if (this.queries.size > 100) this.queries.delete(this.queries.keys().next().value);
      return { model, vector };
    } catch { return null; }
  }
  async documentVectors(texts) { const model = await this.embeddingModel(); if (!model) return null; try { return { model, vectors: await this.vectors(texts, 'doc', model) }; } catch { return null; } }

  // The passages closest to a query. `meaning` is the cosine similarity when vectors exist; `words` is the weighted
  // share of the query's words the passage contains, which also works without a model.
  async search(chunks, query, { k = 5, filter = () => true, vector = undefined } = {}) {
    const pool = chunks.filter(filter);
    if (!pool.length) return { mode: 'none', results: [] };
    const asked = [...new Set(words(query))].slice(0, 120);
    const df = new Map();
    const sets = pool.map(chunk => new Set(words(chunk.text)));
    for (const set of sets) for (const word of asked) if (set.has(word)) df.set(word, (df.get(word) || 0) + 1);
    const idf = word => Math.log(1 + pool.length / (1 + (df.get(word) || 0)));
    const total = asked.reduce((sum, word) => sum + idf(word), 0) || 1;
    const wanted = vector === undefined ? await this.queryVector(query) : vector;
    const usable = wanted && pool.some(chunk => chunk.embedModel === wanted.model && chunk.vector);
    const scored = pool.map((chunk, index) => {
      const lexical = asked.filter(word => sets[index].has(word)).reduce((sum, word) => sum + idf(word), 0) / total;
      const meaning = usable && chunk.embedModel === wanted.model && chunk.vector ? dot(unpack(chunk.vector), unpack(wanted.vector)) : null;
      return { chunk, words: lexical, meaning, score: meaning === null ? lexical : 0.85 * meaning + 0.15 * lexical };
    }).sort((a, b) => b.score - a.score);
    return { mode: usable ? 'meaning' : 'words', model: usable ? wanted.model : null, results: scored.slice(0, k) };
  }
}

// How close two texts' vectors are (both packed).
export const similarity = (a, b) => a && b ? dot(unpack(a), unpack(b)) : null;
