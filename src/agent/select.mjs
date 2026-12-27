// Which items your words mean: companies, kinds of job, positions in a list, a lowest fit, days. All of it is read by
// code, against what InboxPilot has stored. A name it does not know, or knows only nearly, is reported as such and never
// guessed: the caller turns it into a question.
import { questionRange } from '../ask.mjs';
import { companyKey } from '../pipeline/link.mjs';

const ONES = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
const NUMBER = `(?:\\d{1,3}|${Object.keys(ONES).join('|')}|(?:${Object.keys(TENS).join('|')})(?:[ -](?:one|two|three|four|five|six|seven|eight|nine))?|(?:a )?couple(?: of)?|(?:a )?hundred)`;
export const numberOf = word => {
  const plain = String(word || '').toLowerCase().trim();
  if (/^\d+$/.test(plain)) return Number(plain);
  if (/couple/.test(plain)) return 2;
  if (/hundred/.test(plain)) return 100;
  if (plain in ONES) return ONES[plain];
  const [tens, ones] = plain.split(/[ -]/);
  return tens in TENS ? TENS[tens] + (ones in ONES ? ONES[ones] : 0) : NaN;
};

// Your words in a plain form: small letters, no quotes, short forms written out.
export function plainWords(text) {
  return String(text || '').normalize('NFKC').toLowerCase().replace(/[\u2018\u2019`´]/g, "'").replace(/[\u201c\u201d"]/g, '').replace(/[\u2013\u2014]/g, ', ')
    .replace(/\b(?:donot|dont|don t)\b/g, "don't").replace(/\bdo not\b/g, "don't").replace(/\b(?:doesnt|does not)\b/g, "doesn't").replace(/\b(?:didnt|did not)\b/g, "didn't").replace(/(^|\s)'em\b/g, '$1them')
    .replace(/\bc\.?v\.?s?\b(?!\w)/g, 'cv').replace(/r[ée]sum[ée]s?\b/g, 'resume').replace(/\be-mail/g, 'email').replace(/\s+/g, ' ').trim();
}

// ---------- Names ----------
const words = text => String(text).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ').split(/[^a-z0-9+#]+/).filter(Boolean);
const FORM = new Set(['pvt', 'private', 'ltd', 'limited', 'inc', 'incorporated', 'llp', 'llc', 'plc', 'gmbh', 'corp', 'corporation', 'co', 'company', 'technologies', 'technology', 'tech', 'systems', 'solutions', 'labs', 'lab', 'software', 'services', 'india', 'global', 'group']);
export function distance(a, b) {
  if (Math.abs(a.length - b.length) > 3) return 9;
  let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
// How a name sounds, roughly: "Fabricam" and "Fabrikam", "Contosa" and "Contoso", "Nordwind" and "Northwind".
const sound = word => word.replace(/ph/g, 'f').replace(/ck|c(?![eiyh])|q/g, 'k').replace(/th/g, 't').replace(/[dt]/g, 't').replace(/z/g, 's').replace(/([a-z])\1+/g, '$1').replace(/(?!^)[aeiouy]+/g, '');
const near = (said, name) => {
  if (said.length < 4 || name.length < 4) return false;
  const far = distance(said, name), most = name.length >= 10 ? 3 : name.length >= 6 ? 2 : 1;
  return far <= most || (far <= most + 1 && sound(said) === sound(name));
};

// Words that carry no name: what is left after taking them out is a name, a kind of job, or something InboxPilot must ask about.
const PLAIN = new Set(`a an the is isn't aren't isnt sorry oh oops instead actually this that these those it its them they their there here he she we us you your yours i i'm im i'd i'll i've me my mine our ours
and or but not no nor so if then than as at by for from in into of off on onto out over to under up down upon via with within without about after again against all almost also always am any anyone anything are around away back be because been before being below best better between both bunch but came can cannot can't come could couldn't
did didn't do does doesn't doing don't done each either else enough even ever every everybody everyone everything exactly except excluding exclude few fine first last get gets getting give given go goes going gone good got great had has have having hello hey hi how however just keep kind kindly know leave leaving left less let let's like list little long look looking lot lots made make makes making many match matches matching matched maybe mean might minus more most much must my need needs never new newest next nice now number numbers ok okay old once one ones only open other others otherwise ought own part perhaps please plus possible put quick quickly quite rather read ready really recent recently right run said same say see seem select selected send sending sends sent set shall should show side since skip skipping some somebody someone something soon sort start started still stop stuff such suit suitable suited suits sure take taking tell thank thanks thing things think through till time to today today's together tomorrow tonight too top toward try trying two until use used using very wait waiting want wants was way we'll week week's weeks well went were what what's whatever when where which while who whole whom whose why will wish won't work working would yes yeah yep yesterday yet
apply applying applied application applications applicant submit submitting submitted forward email emails emailed emailing mail mails mailed mailing message messages inbox gmail draft drafts drafted drafting letter letters cover write writing written prepare prepared preparing create compose generate resume resumes cv profile skill skills qualification qualifications experience background recruiter recruiters hr hiring team teams manager managers employer employers company companies firm firms organisation organisations organization organizations startup startups place places people person contact contacts
job jobs role roles opening openings opportunity opportunities opps position positions post posts posting postings vacancy vacancies internship internships intern interns drive drives listing listings full part time full-time fulltime part-time fit fits fitting fitted score scores scored scoring rated rating rate percent percentage above least minimum min higher high highest over greater strong strongest stronger strongly closely close closes closing closest due deadline deadlines expire expires expiring relevant related meet meets criteria eligible requirement requirements ask asks asked asking accept accepts allow by-email directly direct
find search check checking scan sort compare identify gather collect pick choose chosen filter shortlist go-ahead ahead confirm confirmed pending review reviewed outbox queue queued latest today tomorrow yesterday morning afternoon evening night day days daily month months hour hours minute minutes monday tuesday wednesday thursday friday saturday sunday received arrived came sent-in posted mentioned mention listed shown above-mentioned earlier previous previously couple hundred
attach attached attaching including include includes included along everywhere anywhere finished finish complete completed done straight immediately instantly asap urgently fast simply properly carefully candidate candidacy candidature chance chances recruiting seem seems seemed sounds sound feel believe ideal ideally perfect decent proper worth worthwhile interesting based according per terms aligned aligns align well-suited everyone's available active current currently remaining rest whichever wherever behalf each-one regarding concerning respective`.split(/\s+/));
// Everyday words that say nothing about which job or company is meant. A word that could narrow a search ("remote",
// "paid", "Pune", "robotics") is not among them, so InboxPilot asks about it.
const COMMON = new Set(`waits wait confirmation confirmations processing process processed scheduled already wrote submission submissions calendar calendars diary screen page list lists lists' app apps thing stuff item items entry entries bit lot kinda sorta okay alright cool awesome great nice lovely amazing brilliant excellent wonderful super cheers hopefully honestly frankly obviously clearly definitely certainly absolutely probably possibly surely truly simply merely exactly precisely roughly nearly almost completely totally fully entirely wholly partly mostly mainly especially particularly specifically generally usually normally often sometimes rarely seldom forever
don doesn didn isn aren wasn weren won wouldn couldn shouldn haven hasn hadn ain re ve ll gonna wanna gotta lemme gimme dunno imma
able allow allowed allowing appear appears appeared arrange arranged ask asked begin beginning believe belong belongs bother bring bringing brought call called care carry cause change changed changing choice choices clear cleared click collect come comes coming consider considered considering contain contains continue copy correct count create created decide decided decision deal deliver delivered delivery describe described detail details different difference double easy easily edit effort end ended ending enjoy ensure entire exist exists existing expect expected explain extra fact fair fall far feel feeling fill filled final finally fix fixed follow followed following forget forgot forth forward found front full further future general gather glad goal guess handle handled handling hand hands happen happens happened happy hard hear heard help helped helpful helping hold holding hope hoping idea ideas important inform information instance interested involve involved issue keep kept kick kicking lately later lead learn learned least leave line little live lined load local-time locate located lose lost love luck main maintain manage mark marked matter means mess mention mind miss missed missing mistake moment move moved moving myself name named names natural near necessary next nobody none normal note noted notes notice obvious occasion offer offered offering order original outcome page pages pass passed passing perfectly person piece pieces plain plan planned planning point points polite pop precise prefer preferred present press pretty problem proceed process processed produce product progress promise proper provide provided pull pulled purpose push pushed question questions quit rather reach reached reaching reason reasons recommend recommended refer regular regardless remember remind remove removed removing replace request requested requesting resolve respect respond result results return returned reveal rid round save saved saving search searched seek seeking sense separate serious serve shape share shared shoot short show showed showing shown sign similar simple single situation small solid solve somehow somewhere sooner speak spot stand standing state stay step steps stick straight strike submitting suggest suggested suggestion suggestions supposed surface swap system talk target task tasks term text thought thoughts tick tidy tie times title toss total touch track treat trouble true trust turn turned turning type typed understand update updated useful user usual value version view visible visit wanted watch wave ways whenever wise wish wishing wonder wondering word words worry write-up wrong yourself yourselves themselves itself himself herself his her hers him he's she's they're we're you're you've you'd you'll that's there's here's it's who's let's anymore anyhow anyway anyways besides otherwise therefore thus hence whether unless except-for concerning
grab grabbing toss tossing shoot shooting blast blasting ship shipping hit hitting throw throwing land landed landing line-up kick-off nail nailing chase chasing target targeting approach approaching reply-to pursue pursuing try-out go-for knock chuck pop-in whip bang rustle draw drawn deal-with sort sorted sorting filter filtered filtering list listing rank ranked ranking order-by highlight highlighted pin pinned tailor tailored tailoring customise customised customize customized personalise personalised personalize personalized
human job-seeker student assistant someone's somebody's anyone's ones' whoever whomever whatever's seekers profile's resume's recruiter's company's application's applicant's opening's job's best-matching best-fitting well-matched top-matching high-matching fitting-ones match-wise fit-wise compatible compatibility corresponding correspond corresponds appropriate appropriately apt decent handy fine-tuned sensible reasonable realistic promising potential possible possibly likely available unread unopened outstanding leftover leftovers left-over untouched undone unsent sent-out half
applicable qualify qualifies qualified qualifying candidate's knowledge expertise abilities ability strengths strength education studies study degree background's history interests interest preference preferences credentials cvs résumé documents document file files paperwork info intro introduction pitch note-to`.split(/\s+/));
export const isPlain = word => PLAIN.has(word) || COMMON.has(word) || /^\d+$/.test(word) || word in ONES || word in TENS || ORDINALS.includes(word) || /^\d+(?:st|nd|rd|th)$/.test(word) || word.length < 2 || FORM.has(word);

// Short forms people use for kinds of work, written out so that "ML" finds "Machine Learning Intern".
const LONG = [[/\bml\b/g, 'machine learning'], [/\bai\b/g, 'artificial intelligence ai'], [/\bartificial intelligence\b(?! ai)/g, 'artificial intelligence ai'], [/\bdl\b/g, 'deep learning'], [/\bnlp\b/g, 'natural language processing nlp'], [/\bcv engineer/g, 'computer vision engineer'], [/\bsde\b|\bswe\b/g, 'software development engineer'], [/\bdevs?\b/g, 'developer'], [/\bback[ -]end\b/g, 'backend'], [/\bfront[ -]end\b/g, 'frontend'], [/\bfull[ -]stack\b/g, 'fullstack'], [/\bgen ?ai\b/g, 'generative ai'], [/\bjs\b/g, 'javascript'], [/\bqa\b/g, 'quality testing qa']];
const longForm = text => LONG.reduce((out, [short, long]) => out.replace(short, long), String(text).toLowerCase());
const stem = word => word.length > 5 ? word.slice(0, 5) : word.replace(/s$/, '');
const EVERY_ROLE = new Set(['inter', 'role', 'posit', 'job', 'train', 'junio', 'fresh', 'gradu']);
export const kindStems = text => new Set(words(longForm(text)).map(stem).filter(item => !EVERY_ROLE.has(item)));
// Is this job about all these words? They are compared with its role, its skills and its company.
export function aboutJob(job, about) {
  const own = kindStems(`${job.role || ''} ${(job.skills || []).join(' ')} ${job.company || ''}`);
  return about.every(word => [...kindStems(word)].every(item => own.has(item)));
}

// The companies named in `text`. Returns { companies, unsure: [{ said, options }], left }, where `left` are the words that
// are neither a known name nor plain.
export function namesIn(text, known, { spoken = false, kinds = new Set() } = {}) {
  const said = words(text), used = new Array(said.length).fill(false), companies = [], unsure = [];
  const names = [...new Map(known.filter(Boolean).map(name => [companyKey(name), name])).entries()].filter(([key]) => key).map(([key, name]) => ({ key, name, parts: key.split(' ') }));
  names.sort((a, b) => b.parts.length - a.parts.length || b.key.length - a.key.length);
  const take = (from, count) => { for (let index = from; index < from + count; index++) used[index] = true; if (FORM.has(said[from + count])) used[from + count] = true; };
  const add = name => { if (!companies.includes(name)) companies.push(name); };
  const twin = item => spoken ? names.filter(other => other.key !== item.key && other.parts.length === item.parts.length && distance(other.key, item.key) <= 1) : [];
  // The whole name, also when it is written in two words ("North wind") or in one ("Bluepeak"). A name made of everyday
  // words ("Send Them All") counts only after "to", "at", "for" or "from": no sender can give your words another meaning.
  for (const item of names) {
    const joined = item.parts.join('');
    for (let at = 0; at < said.length; at++) {
      if (used[at]) continue;
      let word = '', count = 0;
      while (at + count < said.length && !used[at + count] && word.length < joined.length) word += said[at + count++];
      if (word !== joined || (joined.length < 4 && !item.parts.every((part, index) => said[at + index] === part)) || (item.parts.every(part => PLAIN.has(part)) && !/\b(?:to|for|at|with|from)$/.test(said.slice(0, at).join(' ')))) continue;
      take(at, count);
      const twins = twin(item);
      if (twins.length) unsure.push({ said: item.name, options: [item.name, ...twins.map(other => other.name)] }); else add(item.name);
    }
  }
  // The first word of a longer name: "Northwind" for Northwind Traders. Two companies that share it are a question.
  for (let at = 0; at < said.length; at++) {
    if (used[at] || said[at].length < 4 || isPlain(said[at])) continue;
    const starts = names.filter(item => item.parts.length > 1 && item.parts[0] === said[at] && !kinds.has(stem(said[at])));
    if (!starts.length) continue;
    take(at, 1);
    if (starts.length === 1) add(starts[0].name); else unsure.push({ said: said[at], options: starts.map(item => item.name) });
  }
  // Nearly a known name: never used as it is.
  for (let at = 0; at < said.length; at++) {
    if (used[at] || isPlain(said[at]) || kinds.has(stem(said[at]))) continue;
    for (const count of [3, 2, 1]) {
      const span = said.slice(at, at + count);
      if (span.length < count || span.some((word, index) => used[at + index] || (count > 1 && index > 0 && isPlain(word) && word.length < 3))) continue;
      const word = span.join(''), options = names.filter(item => near(word, item.parts.join('')) || (count === 1 && item.parts.length > 1 && near(word, item.parts[0]))).map(item => item.name);
      if (!options.length || (count > 1 && span.every(isPlain))) continue;
      take(at, count); unsure.push({ said: span.join(' '), options: options.slice(0, 3) });
      break;
    }
  }
  return { companies, unsure, left: said.filter((word, index) => !used[index] && !isPlain(word)) };
}

// ---------- Positions, numbers and days ----------
const THING = '(?:ones?|jobs?|applications?|letters?|drafts?|emails?|openings?|roles?|positions?|companies|company|matches|events?|tests?|interviews?|recruiters?)';
const UNIT = '(?:days?|weeks?|months?|hours?|hrs?|minutes?|mins?)';
export function positionsIn(text, { listed = false } = {}) {
  let rest = ` ${text} `, out = {};
  const cut = (pattern, use) => { rest = rest.replace(pattern, (match, ...groups) => { use(...groups); return ' '; }); };
  cut(new RegExp(`\\b(?:first|1st) (${NUMBER})\\b(?! ${UNIT}\\b)`, 'g'), n => { out.first = numberOf(n); });
  cut(new RegExp(`\\b(?:top|best|strongest|closest) (${NUMBER})\\b`, 'g'), n => { out.best = numberOf(n); });
  cut(new RegExp(`\\b(${NUMBER}) (?:best|top|strongest|closest)\\b`, 'g'), n => { out.best = numberOf(n); });
  cut(new RegExp(`\\blast (${NUMBER})\\b(?! ${UNIT}\\b)`, 'g'), n => { out.last = numberOf(n); });
  if (/\b(?:first|top|last|best) few\b/.test(rest)) out.vague = true;
  // "The best job", "the top match": one.
  cut(/\bthe (?:very |single )?(?:best|top|strongest|closest)(?: (?:matching|fitting|suitable|open))? (?:job|opening|role|position|internship|match|fit|one|application|company|offer)\b/g, () => { out.best = 1; });
  const index = [], numbered = value => { if (value > 0 && value <= 50 && !index.includes(value)) index.push(value); };
  // "the second one", "third and fourth", "2nd"
  cut(new RegExp(`\\b(${ORDINALS.join('|')}|\\d{1,2}(?:st|nd|rd|th))\\b(?! (?:round|year|semester|of (?:january|february|march|april|may|june|july|august|september|october|november|december)))(?: ${THING})?`, 'g'), word => numbered(/^\d/.test(word) ? parseInt(word, 10) : ORDINALS.indexOf(word) + 1));
  cut(/\b(?:the |my )?(?:very )?last (?:one|job|application|letter|draft|email|opening|role|position|company|match|event|test|interview|recruiter|item|entry)\b/g, () => index.push(-1));
  cut(/\b(?:(?:the )?(?:one|job|application|letter|email|opening|role|position|item) )?(?:(?:that's|that is|which is) )?(?:at|on|from) the (?:very )?(?:bottom|end)(?: of (?:the|this|that|my) list)?\b|\bthe (?:bottom|final) (?:one|job|application|letter|email|opening|role|position|item)\b/g, () => index.push(-1));
  cut(new RegExp(`\\b(?:the |my )?last(?: ${THING})?(?=\\s*(?:$|[,.;]|and\\b|to\\b|please\\b|now\\b|from\\b|in\\b|on\\b|of\\b|that\\b|which\\b))`, 'g'), () => index.push(-1));
  // "number 2", "numbers 1 and 3", "#4"
  cut(new RegExp(`(?:\\b(?:numbers?|no\\.?|items?|options?)|#) ?(${NUMBER}(?:(?:,| and|, and| &) ?${NUMBER})*)\\b`, 'g'), list => { for (const n of list.split(/,|and|&/)) if (n.trim()) numbered(numberOf(n)); });
  // With a list in front of you, plain numbers name its lines: "only 1, 2 and 4".
  if (listed) {
    cut(new RegExp(`\\b(\\d{1,2}(?:(?:,| and|, and| &) ?\\d{1,2})+)\\b(?! ?(?:%|percent|${UNIT}))`, 'g'), list => { for (const n of list.split(/,|and|&/)) if (n.trim()) numbered(Number(n)); });
    cut(new RegExp(`\\b((?:one|two|three|four|five|six|seven|eight|nine|ten)(?:(?:,| and|, and) (?:one|two|three|four|five|six|seven|eight|nine|ten))+)\\b`, 'g'), list => { for (const n of list.split(/,|and/)) if (n.trim()) numbered(numberOf(n)); });
    cut(/(?:^|\b(?:only|just|not|except|without|send|out|keep|drop|skip|remove|leave)) (\d{1,2})(?= *(?:$|[,.;]| out\b| please\b| now\b))/g, n => numbered(Number(n)));
  }
  // "Two of them" does not say which two; "five jobs" and "apply to 3 openings" do.
  cut(new RegExp(`\\b(?:${NUMBER}|some|a few|any) of (?:them|these|those)\\b`, 'g'), () => { out.vague = true; });
  cut(new RegExp(`\\b(?:up to |at most |around |about |any |only |just )?(${NUMBER}) (?:more |good |matching |suitable |relevant |new |open |other )*(?:jobs|applications|openings|roles|positions|companies|internships|recruiters|matches|places)\\b`, 'g'), n => { out.count = numberOf(n); });
  if (index.length) out.index = index;
  return { ...out, rest: rest.trim() };
}

// A lowest fit: "fit of 80 or more", "above 70", "85% and up".
export function minFitIn(text) {
  const found = text.match(new RegExp(`\\b(?:above|over|at least|more than|minimum(?: of)?|min|greater than|higher than|from) (${NUMBER})\\b(?! (?:jobs|applications|openings|${UNIT}))(?: ?(?:%|percent|points?))?`))
    || text.match(new RegExp(`\\b(${NUMBER}) ?(?:%|percent)?,? ?(?:\\+|plus|or (?:more|higher|above|better|over|up)|and (?:above|up|over|higher|more)|minimum)`))
    || text.match(new RegExp(`\\b(?:fits?|match(?:es)?|scores?|scoring|rated|suit)\\b[^.,]{0,14}\\b(${NUMBER})\\b(?! (?:jobs|applications|openings|${UNIT}))`))
    || text.match(new RegExp(`\\b(${NUMBER}) ?(?:%|percent)`));
  if (!found) return null;
  const value = numberOf(found[1]);
  // "At least two" and "over 3" speak of a count; a fit is a score out of 100.
  return Number.isInteger(value) && value >= 20 && value <= 100 ? { value, words: found[0] } : null;
}

const EXCEPT = /\b(?:except(?: for| from)?|excluding|exclude|excepting|other than|apart from|aside from|besides|leav(?:e|ing) out|skip(?:ping)?|minus|(?:all|everything|everyone|any|every one|both) but|but not|and not|, not|but (?:don't|skip|leave|leave out|exclude|without)|(?:but |and |, )?don't (?:send|apply|include|write|do|mail|email|touch|use|pick)(?: (?:it|them|one))?(?: (?:to|for|the one (?:to|for)))?|without|not(?! (?:sure|yet|now|only|just|too|that|really|sent|applied|sending|reviewed|read|seen)\b))\b/;
const REPEAT = /\b(?:in|within|over|from|during|since|of|received|posted|sent|that came|which came|came|arrived|for|on)?\s*(?:the )?(?:today'?s?|tonight|day after tomorrow|tomorrow|yesterday'?s?|(?:next|coming|within|in|last|past|previous) (?:\d{1,3}|[a-z]+) (?:days?|hours?|hrs?|weeks?)|(?:this|next|last|past|previous) (?:week(?:end)?|month)(?:'s)?|(?:on |this |next )?(?:sun|mon|tues|wednes|thurs|fri|satur)day)\b/g;

// Everything a command says about which items it means. `known` holds { companies, jobs } and `listed` tells whether a
// list is in front of you. `except` is the same reading of what is left out.
export function readSelection(text, { now, timeZone, companies = [], jobs = [], spoken = false, listed = false } = {}, inner = false) {
  const at = inner ? null : text.match(EXCEPT), whole = at ? text.slice(0, at.index).trim() + (/\b(all|everything|everyone|both) but$/.test(at[0]) ? ' all' : '') : text;
  const tail = at ? text.slice(at.index + at[0].length).trim() : '';
  const out = { companies: [], unsure: [], unknown: [], about: [] };
  const range = questionRange(whole, { now, timeZone }), byDeadline = /\b(?:clos(?:e|es|ing)|due|deadlines?|last dates?|expir\w*|ends?|ending)\b/.test(whole);
  if (range) out[byDeadline ? 'closing' : 'range'] = range;
  let rest = range ? whole.replace(REPEAT, ' ') : whole;
  const fit = minFitIn(rest); if (fit) { out.minFit = fit.value; rest = rest.replace(fit.words, ' '); }
  const { rest: left, ...places } = positionsIn(rest, { listed }); Object.assign(out, places); rest = left;
  if (/\binternships?\b|\binterns?\b/.test(rest) && !/\bfull[ -]?time\b/.test(rest)) out.kind = 'internship';
  else if (/\bfull[ -]?time\b/.test(rest) && !/\binternships?\b/.test(rest)) out.kind = 'full-time';
  const kinds = new Set(jobs.flatMap(job => [...kindStems(`${job.role || ''} ${(job.skills || []).join(' ')}`)]));
  const expanded = longForm(rest), names = namesIn(expanded, companies, { spoken, kinds });
  out.companies = names.companies; out.unsure = names.unsure;
  for (const word of names.left) (kinds.has(stem(word)) ? out.about : out.unknown).push(word);
  out.all = /\b(?:all|every|everything|everyone|each|both|whole|any)\b/.test(rest);
  // A place in a list that was not read ("the middle one", "the other half"): never taken for the whole list.
  out.place = /\b(?:first|last|bottom|final|middle|latter|former|half|rest|remaining|others?|second|third|fourth|fifth|penultimate|every other|odd|even)\b/.test(rest);
  out.pronoun = /\b(?:them|these|those|it|this|that|they|ones?|both|same)\b/.test(rest);
  if (tail) {
    out.except = readSelection(tail, { now, timeZone, companies, jobs, spoken, listed }, true);
    out.unsure.push(...out.except.unsure);
  }
  return out;
}
export const saysWhich = sel => !!(sel.companies.length || sel.about.length || sel.index || sel.first || sel.last || sel.best || sel.count || sel.minFit !== undefined || sel.range || sel.closing || sel.unsure.length);

// The items of a list your words pick, by position and name. `missing` is what was named and is not in the list.
export function pickFrom(items, sel) {
  const missing = [], own = (part, all) => {
    const numbers = new Set();
    for (const place of part.index || []) { const index = place < 0 ? items.length - 1 : place - 1; if (index >= 0 && index < items.length) numbers.add(index); else missing.push(`number ${place}`); }
    if (part.first || part.best) for (let index = 0; index < Math.min(part.first || part.best, items.length); index++) numbers.add(index);
    if (part.last) for (let index = Math.max(0, items.length - part.last); index < items.length; index++) numbers.add(index);
    for (const name of part.companies) { const found = items.flatMap((item, index) => companyKey(item.company) === companyKey(name) ? [index] : []); if (found.length) found.forEach(index => numbers.add(index)); else missing.push(name); }
    if (part.about.length) { const found = items.flatMap((item, index) => aboutJob(item, part.about) ? [index] : []); if (found.length) found.forEach(index => numbers.add(index)); else missing.push(part.about.join(' ')); }
    if (part.minFit !== undefined) items.forEach((item, index) => { if ((item.score ?? -1) >= part.minFit) numbers.add(index); });
    return numbers.size || missing.length || !all ? numbers : new Set(items.keys());
  };
  const named = own(sel, true), left = sel.except ? own(sel.except, false) : new Set();
  return { items: items.filter((_, index) => named.has(index) && !left.has(index)), missing };
}
