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
