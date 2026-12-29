// The end of a letter: a closing line and your signature, exactly once. A signature may begin with your name and hold no
// closing of its own, so what a letter ends with is recognised by its lines, not by "Best regards," alone.
const CLOSE = /^(?:(?:with )?(?:best |kind |warm |warmest )?regards|best wishes|sincerely|(?:many )?thanks(?: (?:and|&) regards)?|thank you|yours (?:sincerely|faithfully|truly)|respectfully),?$/i;
const CONTACT = /^(?:(?:phone|mobile|mob|tel|contact|e-?mail|github|linkedin|portfolio|website|web|site|kaggle|leetcode|medium|twitter|x)\s*[:–-]\s*\S.{0,140}|\+?\d[\d\s()-]{7,20}|[^\s@]+@[^\s@]+\.[a-z]{2,}|https?:\/\/\S+)$/i;
// Sites that answer the same without "www.". Another address keeps it: some portfolio pages exist only with it.
const NO_WWW = /^www\.(?=(?:linkedin|github|gitlab|kaggle|leetcode|medium|behance|dribbble|youtube|instagram|facebook|codechef|codeforces|hackerrank)\.com\b)/i;
// Sites and hosts that answer every address over https, so a link typed as http:// opens the same page. Any other http:// link
// stays as it is: its site may not have https at all.
const SECURE = /(?:^|\.)(?:(?:linkedin|github|gitlab|kaggle|leetcode|medium|behance|dribbble|youtube|instagram|facebook|codechef|codeforces|hackerrank|herokuapp|onrender|netlify|wixsite|wordpress|blogspot)\.com|(?:github|gitlab)\.io|vercel\.app|netlify\.app|pages\.dev|web\.app|firebaseapp\.com|streamlit\.app|hf\.space|huggingface\.co|notion\.site|lovable\.app|framer\.website|bit\.ly|x\.com|twitter\.com|youtu\.be)$/i;
// What a site adds to a link to follow who opened it; the page is the same without it.
const TRACKING = /^(?:utm_\w+|trk|trkinfo|originalsubdomain|lipi|igsh|igshid|ref_src|fbclid|gclid|mibextid)$/i;

// A link copied out of an email or a page often leads through the service it was copied from, such as
// google.com/url?q=https://github.com/asha&source=gmail&ust=…: [site, path, the part that holds the real address].
const THROUGH = [[/^(?:www\.)?google\.[a-z.]{2,6}$/i, /^\/url$/, ['q', 'url']], [/^(?:www\.)?linkedin\.com$/i, /^\/(?:redir\/redirect|safety\/go)\/?$/, ['url']], [/^lm?\.facebook\.com$/i, /^\/l\.php$/, ['u']], [/\.safelinks\.protection\.outlook\.com$/i, /^\//, ['url']], [/^(?:www\.)?youtube\.com$/i, /^\/redirect$/, ['q']]];
export function directLink(link) {
  for (let turn = 0; turn < 3; turn++) {
    let url; try { url = new URL(link); } catch { return link; }
    const [, , keys] = THROUGH.find(([host, path]) => host.test(url.hostname) && path.test(url.pathname)) || [], next = keys?.map(key => url.searchParams.get(key)).find(Boolean) || '';
    if (!/^https?:\/\/[^/\s]+\.[^/\s]+/i.test(next)) return link;
    link = next;
  }
  return link;
}

// The same address, written short: https://www.linkedin.com/in/asha-verma/?trk=… becomes linkedin.com/in/asha-verma. No
// shortening service is used: the reader sees where the link goes.
export function shortLink(link) {
  link = directLink(link);
  let url; try { url = new URL(link); } catch { return link; }
  if (!(url.protocol === 'https:' || (url.protocol === 'http:' && SECURE.test(url.hostname))) || url.username || url.port) return link;
  for (const key of [...url.searchParams.keys()]) if (TRACKING.test(key)) url.searchParams.delete(key);
  return url.href.replace(/^https?:\/\//, '').replace(NO_WWW, '').replace(/\/(?=$|[?#])/, '').replace(/\/+$/, '');
}
export const shortLinks = text => String(text || '').replace(/https?:\/\/[^\s<>"'|)\]]+/gi, link => { const end = link.match(/[.,;]+$/)?.[0] || ''; return shortLink(end ? link.slice(0, -end.length) : link) + end; });

const plain = line => shortLinks(line).replace(/\s+/g, ' ').trim().toLowerCase();
const linesOf = text => String(text || '').replace(/\r/g, '').split('\n').map(line => line.trim()).filter(Boolean);
const isClosing = line => CLOSE.test(line);

// Your signature as it ends a letter. One without a closing line of its own gets one.
export function signOff(signature, name = '', closing = 'Best regards,') {
  const text = String(signature || name || '').replace(/\r/g, '').trim();
  return !text ? closing : isClosing(linesOf(text)[0]) ? text : `${closing}\n${text}`;
}

// Takes the closing and the signature off the end of a letter, however many times they stand there.
// Returns { main, closing, times }: the letter without them, the closing it used, and how often your name closed it.
export function splitSignature(body, { signature = '', name = '' } = {}) {
  const lines = String(body || '').replace(/\r/g, '').split('\n'), own = new Set(linesOf(signature).map(plain)), who = plain(name), first = plain(linesOf(signature).find(line => !isClosing(line)) || '');
  const named = line => { const text = plain(line).replace(/[,.]$/, ''); return !!text && (text === who || text === first); };
  // "Best regards, Asha Verma" on one line.
  const together = line => { const [close, ...rest] = line.split(','); return rest.length === 1 && isClosing(`${close},`) && named(rest[0]); };
  let start = lines.length, closing = '', times = 0;
  for (let at = lines.length - 1; at >= 0; at--) {
    const line = lines[at].trim();
    if (!line) continue;
    if (isClosing(line)) { closing ||= line; start = at; }
    else if (together(line)) { closing ||= `${line.split(',')[0]},`; start = at; times++; }
    else if (named(line)) { start = at; times++; }
    else if (own.has(plain(line))) start = at;
    else if (CONTACT.test(line) || CONTACT.test(shortLinks(line))) continue; // part of a signature only when your name or a closing stands above it
    else {
      // One line of its own under your name, such as a title written a little differently.
      const above = lines.slice(0, at).findLast(item => item.trim())?.trim() || '';
      if (line.length > 90 || /[.?!]$/.test(line) || !named(above)) break;
    }
  }
  // A name that stands twice in the signature itself is not a second signature.
  times = Math.ceil(times / Math.max(1, linesOf(signature).filter(named).length));
  return { main: lines.slice(0, start).join('\n').trimEnd(), closing: closing && !/[,.]$/.test(closing) ? `${closing},` : closing, times, found: start < lines.length, end: lines.slice(start).filter(line => line.trim()).join('\n') };
}

// The letter with your signature at its end, exactly once.
export function signLetter(body, { signature = '', name = '' } = {}) {
  const { main, closing } = splitSignature(body, { signature, name });
  return `${main.trim()}\n\n${shortLinks(signOff(signature, name, closing || undefined))}`;
}

// A letter that waits already: signed again when its signature is missing, incomplete or there twice, and otherwise left as
// it is. In a letter you changed yourself, a signature you took out stays out.
export function renewSignature(body, { signature = '', name = '', yours = false } = {}) {
  const { main, closing, times, found, end } = splitSignature(body, { signature, name });
  if (!main.trim() || (!found && (yours || !signature)) || (!signature && times < 2)) return body;
  const wanted = signOff(signature, name, closing || undefined), same = text => linesOf(text).map(plain).join('\n');
  return same(end) === same(wanted) ? body : `${main.trim()}\n\n${shortLinks(wanted)}`;
}

// What is wrong with the end of a letter, in words, or ''.
export function signatureProblem(body, { signature = '', name = '' } = {}) {
  const { times, found } = splitSignature(body, { signature, name });
  return times > 1 ? 'Your signature is in the letter more than once.' : !found ? 'Your signature is missing at the end of the letter.' : '';
}

// ---------- Each link once ----------
// Your signature ends every letter and carries your links, so the letter above it does not write them a second time.
const LINK = /https?:\/\/[^\s<>"'|)\]]+|(?<![\w@./-])(?:[\w-]+\.)+(?:com|app|io|dev|in|me|org|net|ai|co|page|site|tech|xyz)\b(?![\w@.-]*@)(?:\/[^\s<>"'|)\]]*)?/gi;
const linksOf = text => [...String(text || '').matchAll(LINK)].map(found => { const link = found[0].replace(/[.,;:!?]+$/, ''); return { link, at: found.index, end: found.index + link.length }; });
const sameLink = link => shortLink(/^https?:/i.test(link) ? link : `https://${link}`).replace(/^https?:\/\//, '').replace(/^www\./i, '').replace(/\/+$/, '').toLowerCase();
// A name such as "socket.io" may stand in a letter twice; an address may not.
const seenIn = signature => { const seen = new Set(linksOf(signature).map(item => sameLink(item.link))); return link => { const key = sameLink(link), twice = seen.has(key); if (/^(?:https?:|www\.)|\//i.test(link)) seen.add(key); return twice; }; };
// The links of a letter's own text that stand in the signature, or that it writes for the second time.
export function linksTwice(main, signature = '') {
  const twice = seenIn(signature);
  return linksOf(main).filter(({ link }) => twice(link)).map(item => item.link);
}
export const repeatsLinks = (body, { signature = '', name = '' } = {}) => linksTwice(splitSignature(body, { signature, name }).main, signature).length > 0;
// A sentence that only points to your pages: "You may also visit my GitHub at …", "My work can be seen at …".
const POINTER = /^(?:you (?:may|can|could|will|are)|my (?:work|projects?|code|portfolio|github|linkedin|profiles?|links?)|please|kindly|for (?:more|further|additional)|more|further|additional(?:ly)?|(?:here are )?the (?:following )?links?|the (?:source |full )?(?:code|repository|repositories|demo)|feel free|i (?:also )?(?:invite|maintain|share|have (?:also )?(?:included|shared|provided|listed))|(?:github|linkedin|portfolio|website|links?|profiles?)\b)/i;
const MADE = /\b(?:built|build|developed|created|designed|implemented|published|trained|wrote|deployed|engineered|led|improved|reduced)\b/i;
// One named link in a row of them: "my GitHub at <link>", "<link> (Portfolio)", "GitHub: <link>".
const NAMED = /(?:(?:my|the)\s+(?:[\w&/’'-]+\s+){0,4}(?:at|on|via|is)\s+|[A-Z][\w&/’'-]*(?: [\w&/’'-]+){0,2}:\s*)?$/, LABEL = /^\s*\([^()]{1,40}\)/, BETWEEN = /^\s*(?:,|;|and|or|,\s*(?:and|or)|as well as)\s*$/i;
// "My resume is attached, and my work can be seen at …": the second half is the pointer.
const HALF = /^(.*?[^\s,]),?\s+and\s+(?=(?:you (?:may|can|could)|my (?:work|code|projects?|github|linkedin|portfolio|profiles?))\b)/i, UNFINISHED = /\b(?:is|are|be|can|may|was|were|at|on|in|via|and|the|my|a|to|of|visit|see|view|find|explore)[.?!]$/i;
const listed = items => items.length < 3 ? items.join(' and ') : `${items.slice(0, -1).join(', ')}, and ${items.at(-1)}`;
function sentenceOnce(sentence, twice) {
  const links = linksOf(sentence), again = links.map(item => twice(item.link));
  if (!again.includes(true)) return sentence;
  const bare = links.reduceRight((text, item) => text.slice(0, item.at) + text.slice(item.end), sentence);
  if (!again.includes(false)) {
    if (POINTER.test(sentence.trim()) && !MADE.test(bare)) return '';
    const half = sentence.match(HALF)?.[1] || '';
    if (half && half.length < links[0].at && !MADE.test(sentence.slice(half.length))) return `${half}.`;
    // A sentence that says more keeps the rest: "TextTidy, available at <link>, cleans tables."
    let text = sentence;
    for (const item of links.reverse()) {
      const before = text.slice(0, item.at), after = text.slice(item.end), bracket = before.match(/\s*\((?:[\w:’'-]+\s+){0,4}$/), way = before.match(/(,)?\s+(?:(?:which|that) (?:is|are|can be) )?(?:(?:also |publicly |freely |openly )?(?:available|hosted|shared|found|live|accessible|visible|seen|shown|documented) )?(?:(?:on|in|through|via) (?:my |the )?(?:[\w-]+ ){0,3})?(?:at|on|via|through|under|:)\s+$/i);
      const closed = !!bracket && /^\s*\)/.test(after), cut = closed ? bracket.index : way ? way.index : -1;
      if (cut < 0) return sentence;
      text = before.slice(0, cut) + (closed ? after.replace(/^\s*\)/, '') : after);
      // Nothing is cut out right after "is" or "can be".
      if (UNFINISHED.test(`${text.slice(0, cut).trim()}.`)) return sentence;
    }
    return /[.?!]$/.test(text.trim()) && !UNFINISHED.test(text.trim()) && text.trim().split(/\s+/).length > 2 ? text : sentence;
  }
  // Some of a row of links are new: those stay.
  const items = links.map((item, index) => { const from = index ? links[index - 1].end : 0, start = item.at - sentence.slice(from, item.at).match(NAMED)[0].length, end = item.end + (sentence.slice(item.end).match(LABEL)?.[0].length || 0); return { start, end, text: sentence.slice(start, end), again: again[index] }; });
  if (items.some((item, index) => index && !BETWEEN.test(sentence.slice(items[index - 1].end, item.start)))) return sentence;
  return `${sentence.slice(0, items[0].start)}${listed(items.filter(item => !item.again).map(item => item.text.trim()))}${sentence.slice(items.at(-1).end)}`;
}
// The letter's own text with each link once. A sentence that cannot be shortened safely stays: the letter's check names it.
export function linksOnce(main, signature = '') {
  if (!linksTwice(main, signature).length) return String(main || '');
  const twice = seenIn(signature);
  return String(main).split('\n\n').map(paragraph => paragraph.split('\n').map(line => line.split(/(?<=[.?!])\s+(?=[A-Z])/).map(sentence => sentenceOnce(sentence, twice)).filter(Boolean).join(' ')).filter((line, at, all) => line.trim() || !all[at])).map(lines => lines.filter(line => line.trim()).join('\n')).filter(Boolean).join('\n\n');
}
