// What a card shows about where an email names you, and which notes about reading it matter. Mail headers, quoted
// messages and your own resume name you too, but say nothing: they are left out.

// Technical lines of a mail system: they are never about you.
const TECHNICAL = /\b(?:spf|dkim|dmarc|arc|smtp\.(?:mailfrom|helo)|header\.(?:from|i|d|s|b))\s*=|\bpermitted sender\b|\bdomain of \S+ designates\b|^\W*(?:return-path|received(?:-spf)?|authentication-results|arc-[\w-]+|dkim-signature|message-id|in-reply-to|references|delivered-to|envelope-(?:from|to)|x-[\w-]+|mime-version|content-[\w-]+|(?:original|final)-recipient|reporting-mta|list-[\w-]+|feedback-id)\s*:/i;
// The lines above a quoted or forwarded message, and quoted text.
const QUOTED = /^\W*(?:from|to|cc|bcc|sender|reply-to|subject|sent|date)\s*:|^\s*>|\bwrote:\s*$/i;
export const isTechnical = line => TECHNICAL.test(line);
export const isQuoted = line => QUOTED.test(line);

const SECTIONS = [/\beducation\b/i, /\bskills\b/i, /\bprojects?\b/i, /\b(?:experience|internships?)\b/i, /\b(?:certifications?|achievements?|awards)\b/i, /\b(?:summary|objective|profile)\b/i];
const same = text => String(text || '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
// Your own resume, attached to a thread: it starts with your name and has a resume's sections, or is one you uploaded.
export function ownResume(name, text, profile, files = []) {
  const read = same(text), you = same(profile.name);
  if (files.some(file => same(file.name) === same(name) || read.length > 200 && same(file.text) === read)) return true;
  return you.length > 3 && read.slice(0, 200).includes(you) && SECTIONS.filter(section => section.test(read)).length >= 4;
}

const STRENGTH = { 'exact-id': 3, 'possible-image-match': 2, 'exact-email': 1, 'possible-name': 0 };
const LISTS = ['shortlist', 'test', 'interview'], LIST_WORDS = /\b(?:selection list|selected|shortlist(?:ed)?|final (?:list|selects?)|candidate list|congratulations|schedule|slots?)\b/i;
const short = text => { const line = String(text || '').replace(/\s+/g, ' ').trim(); return line.length > 300 ? line.slice(0, 299) + '…' : line; };
// The lines worth showing: for each place, the strongest kind of match, each line once, two at most. Your name or address
// in the email's own text counts only where the email is about a list, a test or an interview.
export function tidyMatches(alert, files = []) {
  const listed = LISTS.includes(alert.category) || LIST_WORDS.test(alert.subject || ''), places = new Map();
  for (const match of alert.matches || []) {
    if (isTechnical(match.excerpt) || match.confidence !== 'exact-id' && !match.source && (!listed || isQuoted(match.excerpt)) || files.some(file => same(file.name) === same(match.source))) continue;
    places.set(match.source || '', [...(places.get(match.source || '') || []), { ...match, excerpt: short(match.excerpt) }]);
  }
  return [...places.values()].flatMap(list => {
    const top = Math.max(...list.map(match => STRENGTH[match.confidence] ?? 0)), seen = new Set();
    return list.filter(match => (STRENGTH[match.confidence] ?? 0) === top && !seen.has(same(match.excerpt)) && seen.add(same(match.excerpt))).slice(0, 2);
  });
}

const FILE_NOTE = /^(.+\.[a-z0-9]{2,5}): (.+)$/i, DOCUMENT = /\.(?:pdf|docx?|xlsx?|csv|txt|zip)$/i, UNREAD = /could not|no readable|exceeds|truncated|not supported|scanned|Install a local vision/i;
const ASIDE = /^(?:Other addresses in this email are not part of a post|This email contains text written to an AI assistant)/;
// Notes about reading an email. `show` changes what you should do, such as an attached list that could not be read;
// `aside` is about how it was read, and stays folded away.
export function sortNotes(alert) {
  const listed = LISTS.includes(alert.category) || LIST_WORDS.test(alert.subject || ''), show = [], aside = [], unread = new Set();
  for (const note of [...new Set(alert.attachmentNotes || [])]) {
    const [, file, what] = note.match(FILE_NOTE) || [];
    if (file && listed && DOCUMENT.test(file) && UNREAD.test(what)) unread.add(file);
    if (file || ASIDE.test(note)) aside.push(note); else show.push(note);
  }
  if (unread.size) show.push(`Not everything could be read in ${[...unread].join(', ')}. Check it in the original email.`);
  return { show, aside };
}
