// Reads a Markdown profile into sections by heading. Code reads the structure; nothing here calls a model.
//   # Name             -> the title
//   ## Section         -> a section, with its text
//   ### Subsection     -> a section whose path includes its parent's heading

// Plain text from one Markdown line: links keep their address, emphasis and code marks go, table cells are joined.
export function plainLine(line) {
  let text = String(line)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (_, label, url) => label.trim() === url ? url : `${label} (${url})`)
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[\s(])[*_]([^*_\n]+)[*_](?=[\s).,;:!?]|$)/g, '$1$2')
    .replace(/<!--.*?-->/g, '')
    .replace(/<[^>\n]+>/g, '');
  // A table row reads as its cells; a separator row (| --- | --- |) reads as nothing.
  if (/^\s*\|.*\|\s*$/.test(text)) text = /^\s*\|[\s:|-]+\|\s*$/.test(text) ? '' : text.trim().replace(/^\||\|$/g, '').split('|').map(cell => cell.trim()).filter(Boolean).join(' · ');
  return text.replace(/[ \t]+$/g, '');
}

// One line's value after its label: "- Degree: B.Tech in CSE." gives "B.Tech in CSE".
export function labelled(line) {
  const match = plainLine(line).match(/^\s*(?:[-*+]\s+|\d+[.)]\s+)?([^:]{2,60}?):\s+(.+)$/);
  if (!match) return null;
  // A label names a field; a clause with a verb ("a parser that reads: PDFs") is a sentence.
  const words = match[1].replace(/\([^)]*\)|\s[—–-]\s.*$/g, ' ');
  if (/\b(?:that|which|who|is|are|was|were|has|have|had|will|can|could|should|would|reads?|uses?)\b/.test(words)) return null;
  return { label: match[1].trim(), value: match[2].trim() };
}

// Splits a document into its title and sections. Headings inside fenced code are text, not headings.
export function sections(markdown) {
  const lines = String(markdown || '').replace(/\r/g, '').replace(/^\uFEFF/, '').split('\n');
  const out = [], stack = [];
  let title = '', current = null, fenced = false, comment = false;
  for (const raw of lines) {
    if (/^\s*(```|~~~)/.test(raw)) fenced = !fenced;
    // HTML comments in a template are guidance for the person filling it in, not profile content.
    if (!fenced && raw.includes('<!--') && !raw.includes('-->')) { comment = true; continue; }
    if (comment) { if (raw.includes('-->')) comment = false; continue; }
    const heading = !fenced && raw.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (heading) {
      const level = heading[1].length, text = plainLine(heading[2]).trim();
      if (level === 1 && !title) { title = text; current = null; continue; }
      while (stack.length && stack.at(-1).level >= level) stack.pop();
      current = { level, heading: text, path: [...stack.map(item => item.heading), text], parent: stack.at(-1)?.index ?? -1, index: out.length, lines: [] };
      stack.push({ level, heading: text, index: current.index });
      out.push(current);
      continue;
    }
    if (current) current.lines.push(raw);
    else if (raw.trim()) {
      // Text before the first section belongs to an introduction.
      current = { level: 2, heading: 'Introduction', path: ['Introduction'], parent: -1, index: out.length, lines: [raw] };
      stack.length = 0; stack.push({ level: 2, heading: 'Introduction', index: current.index });
      out.push(current);
    }
  }
  return { title, sections: out.map(section => ({ ...section, text: section.lines.join('\n').trim() })) };
}

// The section's text as plain lines, keeping bullets' nesting by their leading spaces.
export function plainText(text) {
  return String(text || '').split('\n').map(plainLine).filter((line, index, list) => line.trim() || (index > 0 && list[index - 1].trim())).join('\n').trim();
}

// Splits "a, b (c, d), e" at commas, semicolons and line ends, but not inside brackets. A bracket that is never closed
// does not swallow the rest: then every comma counts.
export function splitTop(value) {
  const items = []; let depth = 0, current = '';
  for (const char of String(value || '')) {
    if (char === '(' || char === '[') depth++;
    if ((char === ')' || char === ']') && depth) depth--;
    if (char === '\n' || ((char === ',' || char === ';') && !depth)) { items.push(...(depth ? current.split(/[,;]/) : [current])); current = ''; depth = 0; } else current += char;
  }
  return [...items, ...(depth ? current.split(/[,;]/) : [current])];
}

// The items of a written list, where "B and C" at its end are two items.
export function splitList(value) {
  const items = splitTop(value), current = items.pop();
  // A list that ends "…, B and C" has C as an item of its own (outside brackets).
  const last = items.length ? current.match(/^(.*?\S)\s+(?:and|&)\s+([^()\[\]]+)$/) : null;
  const all = last && !/[([]/.test(last[2]) ? [...items, last[1], last[2]] : [...items, current];
  return all.map(item => item.replace(/\s+/g, ' ').replace(/^\s*(?:and|or)\s+/i, '').replace(/[.\s]+$/, '').trim()).filter(Boolean);
}
