// Dates and times in email text, read by code. The model never decides a date: code finds every date and time an email
// gives, works out the time zone and the year from the email's own sent date, and tells an event apart from a deadline or
// the old time of a postponed event. An event is created only from a date that is really in the text.

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const MONTH = '(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?';
const WEEKDAY = '(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*\\.?';
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
// Offsets in minutes for the time zone names emails use. IST is India's, the audience InboxPilot is built for.
const ZONES = { ist: 330, utc: 0, gmt: 0, z: 0, pst: -480, pdt: -420, est: -300, edt: -240, cet: 60, cest: 120, sgt: 480, jst: 540, aest: 600, aedt: 660, gst: 240, pkt: 300, npt: 345 };
const ZONE = '(?:\\(?\\s*(IST|UTC|GMT|PST|PDT|EST|EDT|CET|CEST|SGT|JST|AEST|AEDT|GST|PKT|NPT)(?:\\s*([+-])\\s*(\\d{1,2})(?::?(\\d{2}))?)?\\s*\\)?)';

// "may" in lower case is the verb ("10 may apply"), not the month.
const monthOf = word => word === 'may' ? 0 : MONTHS[word.slice(0, 3).toLowerCase()];
const DAY_LIST = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:&|and|,)\\s*(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+of)?[\\s-]+${MONTH}(?:,?[\\s-]+(\\d{4}))?\\b`, 'gi');
const DATE_PATTERNS = [
  // 7 December 2026, 7th Dec, 7 of December, Monday 7 December
  { re: new RegExp(`\\b(?:${WEEKDAY},?\\s+)?(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+of)?[\\s-]+${MONTH}(?:,?[\\s-]+(\\d{4}))?\\b`, 'gi'), parts: m => ({ day: +m[1], month: monthOf(m[2]), year: m[3] ? +m[3] : 0 }) },
  // December 7, 2026 / Dec 7th
  { re: new RegExp(`\\b(?:${WEEKDAY},?\\s+)?${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4}))?`, 'gi'), parts: m => ({ day: +m[2], month: monthOf(m[1]), year: m[3] ? +m[3] : 0 }) },
  // 2026-12-07 (not a full ISO time, which is read separately)
  { re: /\b(\d{4})-(\d{2})-(\d{2})\b(?!T\d)/g, parts: m => ({ year: +m[1], month: +m[2], day: +m[3] }) },
  // 07/12/2026, 7.12.2026, 07-12-26: day first, as in India and most of the world, unless the first number cannot be a day's month partner
  { re: /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/g, parts: m => { let [day, month] = [+m[1], +m[2]]; if (month > 12 && day <= 12) [day, month] = [month, day]; return { day, month, year: m[3].length === 2 ? 2000 + +m[3] : +m[3] }; } },
];
const DAY_NAME = '(?:Mon|Tues?|Wed(?:nes)?|Thu(?:rs)?|Fri|Sat(?:ur)?|Sun)(?:day)?';
const RELATIVE = new RegExp(`\\b(day after tomorrow|tomorrow|today|tonight|(?:(?:this|next|coming|on)\\s+)${DAY_NAME})\\b`, 'gi');
const BARE_DAY = new RegExp(`\\b${DAY_NAME}\\b`, 'gi');
// 10:00 AM, 10 am, 10.30 a.m., 14:00, 14:00 hrs, noon. Minutes need two digits, so "CGPA 7.0" is not a time.
const TIME = /\b(?:(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?\s?m\.?|p\.?\s?m\.?)(?![a-z])|([01]?\d|2[0-3])[:.]([0-5]\d)(?:\s*(?:hrs|hours|h)\b)?|(noon|midday|midnight))/gi;
const ISO = /\b(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?/g;

// Days offered as a choice, with the time after each day ("Friday 2 pm or Saturday 11 am") or before it ("2 pm Friday or
// 11 am Saturday"). SPAN is a time or a range of times.
const ONE_TIME = `(?:${TIME.source})(?:\\s*${ZONE})?`, SPAN = `(?:(?:at|from|between|around)\\s+|@\\s*)?${ONE_TIME}(?:\\s*(?:-|–|—|to|till|until|and)\\s*${ONE_TIME})?`;
const JOIN = '(?:,?\\s*\\b(?<word>or|and)\\b(?:\\s+(?:else|alternatively|maybe|possibly|perhaps)\\b)?|(?<mark>[,/&]))', AFTER_DAY = `(?:\\s+(?:morning|afternoon|evening|night))?\\s*[,:(–—-]?\\s*(?<time>${SPAN})\\)?`;
const DAY_THEN_TIME = new RegExp(`^(?:${AFTER_DAY})?\\s*${JOIN}\\s*$`, 'i'), TIME_THEN_DAY = new RegExp(`^\\s*${JOIN}\\s*(?<time>${SPAN})\\s*,?\\s*$`, 'i');
const OWN_TIME = new RegExp(`^${AFTER_DAY}`, 'i'), TIME_BEFORE = new RegExp(`(?<![\\d:.])${SPAN}\\s*,?\\s*$`, 'i');
const NO_CHOICE = new RegExp(`\\b${DAY_NAME}\\s*(?:-|–|—|to|till|until|through|thru)\\s*$|\\b(?:every|each|instead of|rather than|except|not)\\s+$`, 'i');

const CHANGE = /\b(?:postponed|rescheduled|re-scheduled|preponed|deferred|moved|shifted|changed|revised|pushed)\b/i;
const MOVED = /\b(?:postponed|rescheduled|re-scheduled|preponed|deferred|change in schedule|schedule change|revised (?:schedule|date|time|timings?))\b|\b(?:moved|shifted|changed|pushed)\s+to\b/i;
const CANCEL = /\b(?:cancel(?:l?ed|ling|lation)|called off|withdrawn|stands cancelled|will not (?:be held|take place)|has been dropped)\b/i;
const PREVIOUS = /\b(?:planned|scheduled|originally|earlier|previously|was (?:to be )?(?:held|conducted)|instead of|from)\b[^.!?\n]{0,60}$/i;
const NEW_TIME = /\b(?:now|new (?:date|time|schedule)|will (?:now )?be (?:held|conducted)|moved to|rescheduled to|postponed to|shifted to|changed to|revised to)\b|\bto\s*$/i;
const DEADLINE = /\b(?:before|by|until|till|no later than|last date|deadline|due(?: date| on| by)?|closes?(?: on| at)?|on or before|latest by|apply by|register by|submit by|expires?(?: on)?)\s*[:,-]?\s*(?:the\s+)?(?:end of\s+)?$/i;
// What kind of event a sentence is about.
const KINDS = [
  ['interview', /\b(?:interview|hr round|technical round|viva|personal round)\b/i],
  ['test', /\b(?:online test|aptitude|coding (?:test|round|challenge)|assessment|test|exam(?:ination)?|quiz|hackathon)\b/i],
  ['talk', /\b(?:pre-?placement talk|ppt|talk|webinar|seminar|orientation|session|workshop)\b/i],
  // A placement round that is not named as an interview or a test: "next round of selection process", "physical selection".
  ['round', /\b(?:selection process|selection round|next round|final round|round \d|physical selection|group discussion|campus drive|placement drive|hiring drive|recruitment drive)\b/i],
  ['meeting', /\b(?:meeting|call|discussion|group discussion|gd|presentation|review)\b/i],
];
export const eventKind = text => KINDS.find(([, pattern]) => pattern.test(text))?.[0] || '';

// The offset of an IANA time zone at a moment, in minutes.
export function zoneOffset(timeZone, at) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(at)).map(part => [part.type, part.value]));
  return (Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour % 24, +parts.minute, +parts.second) - Math.floor(at / 1000) * 1000) / 60000;
}
// A wall-clock time in a zone (an IANA name, or a fixed offset in minutes) as a UTC moment.
export function toUtc({ year, month, day, hour, minute }, zone) {
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  if (typeof zone === 'number') return wall - zone * 60000;
  let guess = wall - zoneOffset(zone, wall) * 60000;
  guess = wall - zoneOffset(zone, guess) * 60000;
  return guess;
}
// The calendar date of a moment in a zone.
function localDate(at, timeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' }).formatToParts(new Date(at)).map(part => [part.type, part.value]));
  return { year: +parts.year, month: +parts.month, day: +parts.day, weekday: WEEKDAYS.indexOf(parts.weekday.slice(0, 3).toLowerCase()) };
}
const validDate = ({ year, month, day }) => month >= 1 && month <= 12 && day >= 1 && day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
const addDays = (date, days) => { const at = new Date(Date.UTC(date.year, date.month - 1, date.day + days)); return { year: at.getUTCFullYear(), month: at.getUTCMonth() + 1, day: at.getUTCDate() }; };

function zoneOf(match) {
  if (!match) return null;
  const name = match[1].toLowerCase(), base = ZONES[name];
  if (base === undefined) return null;
  return match[2] ? (match[2] === '-' ? -1 : 1) * (+match[3] * 60 + +(match[4] || 0)) : base;
}
function clock(match) {
  if (match[6]) return { hour: /midnight/i.test(match[6]) ? 0 : 12, minute: 0, meridiem: '' };
  if (match[3] !== undefined) { const hour = +match[1], minute = +(match[2] || 0); if (hour < 1 || hour > 12 || minute > 59) return null; return { hour, minute, meridiem: /p/i.test(match[3]) ? 'pm' : 'am' }; }
  return { hour: +match[4], minute: +match[5], meridiem: '' };
}
const in24 = ({ hour, minute, meridiem }) => ({ hour: meridiem === 'pm' ? (hour % 12) + 12 : meridiem === 'am' ? hour % 12 : hour, minute });

const weekdayOf = date => new Date(Date.UTC(date.year, date.month - 1, date.day)).getUTCDay();

// The days a text offers as a choice. "on Friday 2 pm or Saturday 11 am" says "on" only once, and emails are full of
// weekdays that announce nothing ("Monday to Friday, 9 AM to 6 PM"). So a weekday by itself counts only when "or", "and"
// or a comma ties it to another day and it has a time. Returns the weekdays to add; days already found learn their time.
function offeredDays(source, dates, times, sent) {
  // "4 December, Friday" and "tomorrow (Friday)" name one day twice.
  const named = index => dates.some(day => !day.weekday && day.end <= index && /^\s*[,(–—-]?\s*$/.test(source.slice(day.end, index)));
  const bare = [...source.matchAll(BARE_DAY)].filter(m => !dates.some(day => m.index < day.end && day.index < m.index + m[0].length) && !named(m.index))
    .map(m => ({ index: m.index, end: m.index + m[0].length, weekday: true, bare: true, target: WEEKDAYS.indexOf(m[0].slice(0, 3).toLowerCase()) }));
  // A text with this many days offers no choice, and comparing them all could take long.
  if (bare.length > 60 || dates.length + bare.length > 200) return [];
  const days = [...dates, ...bare].sort((a, b) => a.index - b.index), added = [];
  const linkOf = (a, b) => {
    const gap = source.slice(a.end, b.index), after = gap.length <= 90 && gap.match(DAY_THEN_TIME), before = !after && gap.length <= 90 && gap.match(TIME_THEN_DAY), found = after || before;
    return found ? { timeFirst: !!before, timed: !!found.groups.time, or: /^or$/i.test(found.groups.word || '') || found.groups.mark === '/', word: !!found.groups.word } : null;
  };
  const timeIn = (from, to) => times.find(time => time.index >= from && time.end <= to);
  const timeBefore = day => { const from = Math.max(0, day.index - 60), found = source.slice(from, day.index).match(TIME_BEFORE); return found ? timeIn(from + found.index, day.index) : undefined; };
  for (let at = 0; at < days.length;) {
    let chain = [days[at]], links = [];
    for (let link; days[at + chain.length] && (link = linkOf(chain.at(-1), days[at + chain.length])) && (!links.length || link.timeFirst === links[0].timeFirst);) { chain.push(days[at + chain.length]); links.push(link); }
    // The last day of one chain may begin the next.
    at += Math.max(1, chain.length - 1);
    // Only a clear choice may begin with a weekday by itself, and neither a range of days, a day that is ruled out nor a deadline is one.
    const leads = () => {
      const start = links[0].timeFirst ? timeBefore(chain[0])?.index ?? chain[0].index : chain[0].index, before = source.slice(Math.max(0, start - 60), start);
      return links.some(link => link.or && link.word) && !NO_CHOICE.test(before) && !DEADLINE.test(before);
    };
    while (chain.length > 1 && chain[0].bare && !leads()) { chain = chain.slice(1); links = links.slice(1); }
    if (chain.length < 2) continue;
    const either = links.some(link => link.or), first = timeBefore(chain[0]), own = chain.map(day => OWN_TIME.test(source.slice(day.end, day.end + 60))), last = own.lastIndexOf(true);
    let kept;
    if (links[0].timeFirst) {
      if (!first) continue;
      chain.forEach((day, index) => { day.time = index ? timeIn(chain[index - 1].end, day.index) : first; });
      kept = chain;
    } else if (either && last < 0 && first) {
      chain.forEach(day => { day.time = first; });
      kept = chain;
    } else {
      // "Friday or Saturday at 11 am": a day without a time of its own takes the one that follows.
      if (either) chain.forEach((day, index) => { if (!own[index] && index < last) day.listed = true; });
      kept = chain.filter((day, index) => !day.bare || (own[index] ? either || links[index - 1]?.timed : either && index < last));
    }
    if (kept.length < 2 && chain[0].bare) continue;
    // The first weekday is the next one; each day after it follows in the calendar.
    kept.forEach((day, index) => {
      if (!day.bare || day.date) return;
      const from = index ? kept[index - 1].date : sent, ahead = (day.target - weekdayOf(from) + 7) % 7;
      const date = addDays(from, index ? ahead : ahead || 7);
      Object.assign(day, { date, relative: true, lead: links[0].timeFirst && first ? first.index : chain[0].index }); added.push(day);
    });
  }
  return added;
}

// Every date and time the text gives, with where it stands: an event, a deadline or the old time of a changed event.
// `sentAt` is when the email was sent (for the year and words such as "tomorrow"); `timeZone` is the person's own.
export function findDates(text, { sentAt = Date.now(), timeZone = 'Asia/Kolkata' } = {}) {
  const source = String(text || '').replace(/\r/g, '');
  const sent = localDate(sentAt, timeZone), found = [];
  const fixYear = parts => {
    if (parts.year) return parts;
    const dated = { ...parts, year: sent.year };
    // A date without a year that is well before the email was sent is next year's ("5 Jan" in a December email).
    return Date.UTC(dated.year, dated.month - 1, dated.day) < Date.UTC(sent.year, sent.month - 1, sent.day) - 14 * 86400000 ? { ...dated, year: sent.year + 1 } : dated;
  };
  // Full ISO times with an offset are exact; "Start:" and "End:" lines pair up.
  const iso = [...source.matchAll(ISO)].map(m => {
    const offset = m[7] ? (m[7] === 'Z' ? 0 : (m[7][0] === '-' ? -1 : 1) * (+m[7].slice(1, 3) * 60 + +m[7].slice(-2))) : timeZone;
    return { index: m.index, end: m.index + m[0].length, text: m[0], at: toUtc({ year: +m[1], month: +m[2], day: +m[3], hour: +m[4], minute: +m[5] }, offset) };
  }).filter(item => Number.isFinite(item.at));
  for (let i = 0; i < iso.length; i++) {
    const item = iso[i], next = iso[i + 1], between = next ? source.slice(item.end, next.index) : '';
    const before = source.slice(Math.max(0, item.index - 40), item.index);
    if (next && between.length < 80 && (/\b(?:to|until|till|ends?|end time)\b|[-–—]/i.test(between) || (/\b(?:start|from|begins?)\b/i.test(before) && /\bend/i.test(between))) && next.at > item.at && next.at - item.at <= 86400000) {
      found.push({ index: item.index, quoteEnd: next.end, start: item.at, end: next.at }); i++;
    } else found.push({ index: item.index, quoteEnd: item.end, start: item.at, end: null });
  }
  const covered = index => found.some(item => index >= item.index && index < item.quoteEnd);

  // Dates in words or numbers, and words such as "tomorrow".
  const dates = [];
  // "10th & 11th December 2026": the first day takes the month, year and time of the day after it.
  for (const m of source.matchAll(DAY_LIST)) {
    if (covered(m.index)) continue;
    const date = fixYear({ day: +m[1], month: monthOf(m[3]), year: m[4] ? +m[4] : 0 });
    if (validDate(date) && +m[1] < +m[2]) dates.push({ index: m.index, end: m.index + m[1].length + (m[0].slice(m[1].length).match(/^(?:st|nd|rd|th)?/)[0].length), date, listed: true });
  }
  for (const { re, parts } of DATE_PATTERNS) for (const m of source.matchAll(re)) {
    if (covered(m.index) || dates.some(item => m.index < item.end && item.index < m.index + m[0].length)) continue;
    const date = fixYear(parts(m));
    if (validDate(date)) dates.push({ index: m.index, end: m.index + m[0].length, date });
  }
  for (const m of source.matchAll(RELATIVE)) {
    if (covered(m.index) || dates.some(item => m.index < item.end && item.index < m.index + m[0].length)) continue;
    const word = m[1].toLowerCase();
    let date;
    if (word === 'today' || word === 'tonight') date = sent;
    else if (word === 'tomorrow') date = addDays(sent, 1);
    else if (word === 'day after tomorrow') date = addDays(sent, 2);
    else { const target = WEEKDAYS.indexOf(word.split(/\s+/).pop().slice(0, 3)); const ahead = (target - sent.weekday + 7) % 7 || 7; date = addDays(sent, /^next\b/.test(word) && ahead < 7 ? ahead + 7 : ahead); }
    dates.push({ index: m.index, end: m.index + m[0].length, date: { year: date.year, month: date.month, day: date.day }, relative: true, weekday: !/^(?:to|day)/.test(word) });
  }
  const times = [...source.matchAll(TIME)].filter(m => !covered(m.index) && !dates.some(item => m.index >= item.index && m.index < item.end)).map(m => ({ index: m.index, end: m.index + m[0].length, clock: clock(m) })).filter(item => item.clock);
  dates.push(...offeredDays(source, dates, times, sent));
  dates.sort((a, b) => a.index - b.index);

  // Each date takes the time or range that follows it in the same sentence ("on 7 Dec from 10 AM to 11 AM"), or the one just
  // before it ("at 2 PM on 7 Dec").
  dates.forEach((date, index) => {
    const lineEnd = (() => { const stop = source.slice(date.end).search(/[\n]|[.!?](?:\s|$)(?!\d)/); return stop < 0 ? source.length : date.end + stop; })();
    const limit = Math.min(lineEnd, dates[index + 1]?.index ?? source.length);
    let first = date.time || times.find(time => time.index >= date.end && time.index < limit && time.index - date.end <= 60);
    const following = dates[index + 1];
    if (!first && date.listed && following) first = times.find(time => time.index >= following.end && time.index - following.end <= 60 && !/[\n]/.test(source.slice(following.end, time.index)));
    if (!first) first = [...times].reverse().find(time => time.end <= date.index && date.index - time.end <= 25 && !dates.some(other => other !== date && other.index >= time.end && other.index < date.index) && !/[.!?\n]/.test(source.slice(time.end, date.index)));
    let second = null;
    if (first) {
      const after = times.find(time => time.index > first.end && time.index < Math.max(limit, first.end + 1) + 30);
      if (after && /^\s*(?:-|–|—|to|till|until|and)\s*$/i.test(source.slice(first.end, after.index).replace(/\s*(?:IST|UTC|GMT|hrs|hours)\b/gi, ''))) second = after;
    }
    const zoneText = source.slice((second || first || date).end, (second || first || date).end + 30).match(new RegExp(`^\\s*${ZONE}`, 'i'));
    const zone = zoneOf(zoneText) ?? timeZone;
    let start = null, end = null;
    if (first) {
      // "10:00 to 11:00 AM": the start takes the end's AM or PM when it has none.
      const startClock = { ...first.clock, meridiem: first.clock.meridiem || (second?.clock.meridiem && first.clock.hour <= 12 ? second.clock.meridiem : '') };
      const a = in24(startClock);
      if (second?.clock.meridiem && !first.clock.meridiem && a.hour % 12 > in24(second.clock).hour % 12 && second.clock.meridiem === 'pm') a.hour = a.hour % 12; // 11 to 1 PM
      start = toUtc({ ...date.date, ...a }, zone);
      if (second) { const b = in24(second.clock); end = toUtc({ ...date.date, ...b }, zone); if (end <= start) end = null; }
    }
    found.push({ index: date.index, quoteEnd: (second || first || date).end + (zoneText ? zoneText[0].replace(/[\s.,;]+$/, '').length : 0), start, end, dateOnly: !first, date: date.date, zone: typeof zone === 'number' ? zone : null, lead: date.lead });
  });
  // A time with no date of its own after "today" or "tomorrow" was already paired above; times alone are left out.

  found.sort((a, b) => a.index - b.index);
  return found.map(({ lead, ...item }) => {
    const sentenceStart = Math.max(source.lastIndexOf('\n', item.index - 1), ...['. ', '! ', '? '].map(stop => { const at = source.lastIndexOf(stop, item.index - 1); return at < 0 ? -1 : at + 1; })) + 1;
    const sentenceEnd = (() => { const stop = source.slice(item.quoteEnd).search(/\n|[.!?](?:\s|$)/); return stop < 0 ? source.length : item.quoteEnd + stop; })();
    // A day offered as a choice is what the first day of that choice is: an event, a deadline or an old time.
    const before = source.slice(sentenceStart, Math.max(sentenceStart, lead ?? item.index)), sentence = source.slice(sentenceStart, sentenceEnd);
    const role = DEADLINE.test(before) ? 'deadline'
      : (CHANGE.test(sentence) || CANCEL.test(sentence)) && PREVIOUS.test(before) && !NEW_TIME.test(before) ? 'previous'
      : 'event';
    return { ...item, quote: source.slice(item.index, item.quoteEnd).trim(), sentence: sentence.trim(), role, kind: eventKind(sentence) };
  });
}

// The event an email announces, or null. An event needs a start time, and an end when the email gives one; without an end
// it lasts an hour and says so. Several different times are a question for the person, not a guess.
export function eventFromText({ subject = '', text = '' }, { sentAt = Date.now(), timeZone = 'Asia/Kolkata', now = sentAt } = {}) {
  const all = `${subject}\n${text}`;
  const dates = findDates(all, { sentAt, timeZone });
  const candidates = dates.filter(item => item.role === 'event' && item.start !== null);
  const distinct = [...new Map(candidates.map(item => [item.start, item])).values()];
  const kind = eventKind(`${subject} ${candidates.map(item => item.sentence).join(' ')}`) || eventKind(all);
  const previous = dates.find(item => item.role === 'previous');
  const cancelled = CANCEL.test(all) && !distinct.length;
  if (cancelled) return { status: 'cancelled', kind, previousStart: previous?.start ?? null, previousDate: previous?.date || null, quote: previous?.quote || '' };
  if (!kind) return null;
  // One event: a single start, or one range that every other mention of the same start agrees with.
  const ranged = distinct.filter(item => item.end);
  const chosen = distinct.length === 1 ? distinct[0] : ranged.length === 1 && distinct.every(item => item === ranged[0] || Math.abs(item.start - ranged[0].start) < 60000) ? ranged[0] : null;
  if (!chosen) return distinct.length > 1 ? { status: 'unclear', kind, options: distinct.slice(0, 4).map(item => ({ start: new Date(item.start).toISOString(), quote: item.quote })) } : null;
  const end = chosen.end ?? chosen.start + 3600000;
  // An event that was already over when the email was sent is a record, not something to plan for.
  if (end <= sentAt - 60000) return null;
  // A change names the earlier time, or says plainly in its subject or in the sentence with the new time that it moved.
  const moved = previous ? CHANGE.test(all) || CANCEL.test(all) : MOVED.test(subject) || MOVED.test(chosen.sentence);
  return {
    start: new Date(chosen.start).toISOString(), end: new Date(end).toISOString(), kind, quote: chosen.quote, endAssumed: !chosen.end,
    status: moved ? 'rescheduled' : 'scheduled', previousStart: previous?.start != null ? new Date(previous.start).toISOString() : null, previousDate: previous?.date || null,
    upcoming: +new Date(chosen.start) > now, source: 'date in email',
  };
}

// The first deadline the email gives, such as "apply by 5 December, 6 PM", or null.
export function deadlineFromText({ subject = '', text = '' }, options = {}) {
  const item = findDates(`${subject}\n${text}`, options).find(entry => entry.role === 'deadline');
  if (!item) return null;
  const at = item.start ?? toUtc({ ...item.date, hour: 23, minute: 59 }, item.zone ?? options.timeZone ?? 'Asia/Kolkata');
  return { at: new Date(at).toISOString(), quote: item.quote, timeGiven: item.start !== null };
}
