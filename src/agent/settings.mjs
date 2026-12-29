// Settings by command: every setting you can change by typing or saying it in Ask, with the words that name it, how its new
// value is read from your words, and what it is now. The model never supplies a value: at most it says which setting you
// mean (understand.mjs), and code reads the value from what you said.
//
// A change is made at once and can be undone. One that lets InboxPilot do more without asking you is shown first, with
// what it is now and what it would be, and waits for your yes (`loosens`). Passwords and keys, connecting or removing an
// account, approving a resume and deleting are not settings: they stay in your hands.
import { AppError } from '../errors.mjs';
import { hubOf, skillNames } from '../profile/hub.mjs';
import { anyAutomatic, modeFor } from './policy.mjs';
import { numberOf } from './select.mjs';
import { address } from '../mail.mjs';

const plural = (count, one, many = `${one}s`) => `${count} ${Number(count) === 1 ? one : many}`;
const and = list => list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`;
const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
const escaped = text => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ---------- Values in your words ----------
const WORD_NUMBER = '(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[ -](?:one|two|three|four|five|six|seven|eight|nine))?|(?:one |a )?hundred)';
const UNITS = { minute: { minute: 1, hour: 60, day: 1440 }, day: { day: 1, week: 7, month: 30 } };
const AMOUNT = new RegExp(`(?<![\\w.:-])(half an?(?= hour)|an?(?= (?:hour|minute|day|week|month)\\b)|\\d+(?:\\.\\d+)?|${WORD_NUMBER})(?![\\w:])\\s*(%|percent|points?|minutes?|mins?|hours?|hrs?|days?|weeks?|months?)?`, 'g');
// The number a clause sets: "from 7 to 20" is 20, "20 days" is 20, "two weeks" is 14 for a setting in days.
export function amountIn(text, unit = '') {
  const found = [...text.matchAll(AMOUNT)].filter(match => unit || !/^an?$/.test(match[1])).map(match => {
    const raw = match[1], base = /^half/.test(raw) ? 0.5 : /^an?$/.test(raw) ? 1 : /^\d/.test(raw) ? Number(raw) : numberOf(raw.replace(/^one hundred$/, 'hundred'));
    const word = (match[2] || '').replace(/^min.*/, 'minute').replace(/^h.*rs?$|^hours?$/, 'hour').replace(/^(day|week|month)s$/, '$1'), times = UNITS[unit]?.[word];
    return { value: Math.round(base * (times || 1) * 100) / 100, target: /\b(?:to|at|is|be|=)\s*(?:exactly |about |only )?$/.test(text.slice(0, match.index)), by: /\bby\s*$/.test(text.slice(0, match.index)) };
  });
  return found.findLast(item => item.target) || found.at(-1) || null;
}
const CLOCK = /(?<![\d.])(?:(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\b\.?|p\.?m\b\.?|o'?clock)?|(noon|midnight))(?![\d%])/g;
// Times of day, in the order they are said: "11 pm", "7:30", "22", "midnight".
export function clocksIn(text) {
  const out = [];
  for (const [, hour, minute, half, word] of text.matchAll(CLOCK)) {
    let h = word === 'noon' ? 12 : word === 'midnight' ? 0 : Number(hour); const m = Number(minute || 0);
    if (/^p/.test(half || '') && h < 12) h += 12; if (/^a/.test(half || '') && h === 12) h = 0;
    if (h <= 23 && m <= 59) out.push(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
  }
  return out;
}
const OFF = /\b(?:off|shut|no|manual(?:ly)?|myself|block|prevent|aren't|isn't|shouldn't|disable[ds]?|deactivate|stop|mute|silence|no longer|don't|never|hide|without|forbid|disallow|remove|not)\b/, ON = /\b(?:on|enable[ds]?|activate|start|allow|show|always|again|unmute|resume|automatically|notify|yes)\b/;
const offIn = text => !/\b(?:turn|switch|set|put)\b[^.]*\bon\b|\benable\b/.test(text) && OFF.test(text);
const switchIn = text => /\b(?:turn|switch|put|set|make)\b.*\bon\b/.test(text) && !/\boff\b/.test(text) ? true : OFF.test(text) ? false : ON.test(text) ? true : null;
// A name you gave, as you wrote it: the words were read in small letters.
export function asTyped(value, original) {
  const plain = String(value).trim(); if (!plain) return '';
  const found = String(original).match(new RegExp(plain.split(/\s+/).map(word => escaped(word).replace(/'/g, "['\u2019]")).join('\\s+'), 'i'));
  return found ? found[0].trim() : plain;
}
const firstSentence = text => text.replace(/[?!](?=\s|$)[\s\S]*$|\.\s+(?=(?:thanks?|thank you|cheers|please|could|can|would|that|it)\b)[\s\S]*$/i, '');
const itemsOf = text => text.split(/\s*(?:[,;]|\s(?:and|&|plus)\s)\s*/).map(item => item.trim().replace(/^(?:and|also|the|a|an) /i, '').replace(/[.?!]+$/, '').trim()).filter(Boolean);
const zones = (() => { try { return Intl.supportedValuesOf('timeZone'); } catch { return []; } })();
const PLACES = { india: 'Asia/Calcutta', ist: 'Asia/Calcutta', 'indian standard time': 'Asia/Calcutta', kolkata: 'Asia/Calcutta', 'asia/kolkata': 'Asia/Calcutta', mumbai: 'Asia/Calcutta', delhi: 'Asia/Calcutta', utc: 'UTC', gmt: 'UTC', uk: 'Europe/London', germany: 'Europe/Berlin', japan: 'Asia/Tokyo', uae: 'Asia/Dubai' };
function zoneIn(text) {
  const said = text.replace(/^.*\btime ?zone\b/, ' ').replace(/\b(?:to|is|as|be|the|my|time|please|of|in)\b/g, ' ').replace(/[^a-z/_+\- ]/g, ' ').trim().replace(/\s+/g, ' ');
  if (!said) return '';
  const key = value => value.toLowerCase().replace(/[_ ]+/g, ' ');
  return PLACES[said] || zones.find(zone => key(zone) === said || key(zone).replace('/', ' ') === said) || zones.find(zone => key(zone.split('/').at(-1)) === said) || '';
}

// ---------- Kinds of settings ----------
// Each returns, for a clause of yours, { value } | { ask } | null (the clause says nothing this setting understands).
// "Light instead of dark", "all of them, not just the important ones": what is left behind is no new value.
const withoutOther = text => text.replace(/\s*,?\s*\b(?:instead of|rather than|and not|not (?:just|only)|in place of|any ?more,? but|no longer)\b\s+(?:(?:the|a|an|my|from|at|in)\s+)*[\w:.%-]+(?:\s+(?:mode|theme|ones?|e?mails?|days?|minutes?|hours?|colou?rs?|percent))*/g, ' ').replace(/\bnot (?:be )?(?:dark|light)\b/g, ' ');
const NUMBER = {
  read(entry, said, { now }) {
    const text = withoutOther(said), plain = entry.keep ? text : text.replace(entry.names, ' '), found = amountIn(plain, entry.unit) || (/\d/.test(text) ? amountIn(text, entry.unit) : null);
    if (/\b(?:default|reset)\b/.test(plain) && entry.standard !== undefined && !found) return { value: entry.standard };
    if (!found) return /\bdouble\b/.test(plain) ? { value: now * 2 } : /\btriple\b/.test(plain) ? { value: now * 3 } : entry.zero?.test(plain) ? { value: 0 } : { ask: true };
    if (!found.by) return { value: found.value };
    return { value: Math.round((now + (/\b(?:lower|reduce|decrease|cut|drop|less|shorten|down)\b/.test(plain) ? -1 : 1) * found.value) * 100) / 100 };
  },
  check(entry, value) {
    if (typeof value !== 'number' || !Number.isFinite(value) || (!entry.decimal && !Number.isInteger(value)) || value < entry.min || value > entry.max) throw new AppError('SETTINGS', `${entry.label} can be ${entry.decimal ? 'a' : 'a whole'} number from ${entry.min} to ${entry.max}.`);
    return value;
  },
  show: (entry, value) => value === '' || value === undefined || value === null ? 'not set' : entry.zeroText && Number(value) === 0 ? entry.zeroText : entry.unit ? plural(value, entry.unit) : `${value}${entry.suffix || ''}`,
};
const SWITCH = {
  read(entry, text) { const value = (entry.reads || switchIn)(text); return value === null ? { ask: true } : { value }; },
  check(entry, value) { if (typeof value !== 'boolean') throw new AppError('SETTINGS', `${entry.label} can be on or off.`); return value; },
  show: (entry, value) => value ? 'on' : 'off',
};
const CHOICE = {
  read(entry, said) { const text = withoutOther(said), plain = entry.keep ? text : text.replace(entry.names, ' '), found = entry.options.find(option => option.words.test(plain)); return found ? { value: found.value } : { ask: true }; },
  check(entry, value) { if (!entry.options.some(option => option.value === value)) throw new AppError('SETTINGS', `${entry.label} can be ${entry.options.map(option => option.label).join(' or ')}.`); return value; },
  show: (entry, value) => entry.options.find(option => option.value === value)?.label || 'not set',
};
const TEXT = {
  read(entry, text, { original }) {
    const found = original.match(new RegExp(`(?:${entry.names.source})[^\\n:]{0,40}?(?:\\s(?:to|as|is|=)(?:\\s+say)?\\s*:?|:)\\s*([\\s\\S]+)$`, 'i'))?.at(-1)?.trim().replace(/^["\u201c']|["\u201d']$/g, '').trim();
    return found ? { value: entry.tidy ? entry.tidy(found) : found } : /\b(?:remove|clear|delete|empty)\b/.test(text) && entry.empty ? { value: '' } : { ask: true };
  },
  check(entry, value) { if (typeof value !== 'string' || value.length > entry.max || (!value && !entry.empty)) throw new AppError('SETTINGS', value ? `${entry.label} is too long. Shorten it and try again.` : `Say what ${entry.label.toLowerCase()} should be.`); return value; },
  show: (entry, value) => value ? `“${String(value).replace(/\s+/g, ' ').slice(0, 90)}${String(value).length > 90 ? '…' : ''}”` : 'empty',
};
const ADD = /\b(?:add|include|append|put|also|plus|new|learn(?:ed|t)?|know|block|skip|avoid|never|ignore)\b/, REMOVE = /\b(?:remove|delete|drop|take|unblock|clear|no longer|stop|don't (?:skip|block|avoid)|allow)\b/;
const LIST = {
  read(entry, text, { original, now }) {
    const names = `(?:my |the |your |to |a |an |new |another |list of |${entry.extra || ''})*(?:${entry.names.source.replaceAll('^(?:', '(?:')})(?: (?:list|field|section))?(?: in (?:my|the) profile)?`, take = pattern => original.match(new RegExp(pattern, 'i'))?.at(-1) || '';
    const removing = REMOVE.test(text) && !NOT_TO_ONE.test(text) && !/^(?:set|change)\b/.test(text), setting = /^(?:set|change|update|make|replace)\b/.test(text);
    let said = removing ? take(`\\b(?:remove|delete|drop|take|unblock|clear|stop (?:skipping|blocking|avoiding)|don['\u2019]t (?:skip|block|avoid))\\s+(.+?)\\s+(?:from|off|out of|in)\\s+${names}`)
      : take(`\\b(?:add|include|append|put)\\s+(.+?)\\s+(?:to|in|into|on|as|among|under)\\s+${names}`) || take(`${names}\\s*(?:to|as|is|are|=|:)\\s*(.+)$`);
    // "Rust should be added to my skills", "Data Analyst, add to my target roles".
    said ||= take(`^(?:[^,]*\\binbox ?pilot,?\\s+)?(.+?)\\s+(?:should|must|has to|needs to)\\s+(?:be|go|stand)\\s+(?:added\\s+)?(?:(?:to|in|on|as|one more|another|a|an|part of|among)\\s+)*${names}`) || take(`\\b(?:have|get|see)\\s+(.+?)\\s+(?:added|listed)\\s+(?:to|in|on|as)\\s+(?:${names}|my profile)`) || take(`^(.+?),?\\s+add(?: it| them)?\\s+(?:to|as)\\s+${names}`);
    said ||= take(`${names}\\s*[:,]?\\s+(?!in\\b|on\\b|from\\b|to\\b)(.+)$`);
    let items = itemsOf(firstSentence(said).replace(/\s+(?:to|from|in|on|as|please|any ?more|again|ever|in (?:the )?future|from now on|(?:skills? )?(?:in|to) (?:any|all|my|the) letters|(?:are|is|get|gets|go|goes)(?: ever)? (?:sent|made|submitted|out)(?: out)?)[.!\s]*$/i, '')).filter(item => !/^(?:it|them|one|this|that|something|new|all|everything|list|skills?|roles?|please|thanks?|thank you|ok(?:ay)?|yeah|(?:to |in |into |on )?(?:my|the) (?:profile|resume|cv|list|account)|(?:can|could|will|would) you\b.*)$/i.test(item));
    if (removing && /\b(?:all|everything|every one|clear|empty)\b/.test(text) && !items.length) return { value: [] };
    if (!items.length) return { ask: true };
    items = items.map(item => entry.item ? entry.item(item) : item).filter(Boolean); if (!items.length) return { ask: true };
    if (removing) { const left = now.filter(item => !items.some(gone => same(gone, item))); return left.length === now.length ? { say: `${and(items)} ${items.length === 1 ? 'is' : 'are'} not in ${entry.label.toLowerCase()}, so nothing was changed.` } : { value: left }; }
    if (setting && !ADD.test(text)) return { value: items };
    const added = items.filter(item => !now.some(own => same(own, item)));
    return added.length ? { value: [...now, ...added] } : { say: `${and(items)} ${items.length === 1 ? 'is' : 'are'} in ${entry.label.toLowerCase()} already.` };
  },
  check(entry, value) { if (!Array.isArray(value) || value.length > entry.max || value.some(item => typeof item !== 'string' || !item.trim() || item.length > 120)) throw new AppError('SETTINGS', `${entry.label} can hold up to ${entry.max} short names.`); return [...new Set(value.map(item => item.trim()))]; },
  show: (entry, value) => value?.length ? value.length > 6 ? `${value.slice(0, 6).join(', ')} and ${value.length - 6} more` : value.join(', ') : 'empty',
};

// ---------- The settings ----------
const setting = (key, read) => ({ get: state => read ? read(state.settings) : state.settings[key], put: (value, patch) => { patch.settings[key] = value; } });
const hub = (group, key, read = value => value) => ({ get: state => read(group ? hubOf(state.profile)[group][key] : hubOf(state.profile)[key]), put: (value, patch) => { if (group) patch.hub[group] = { ...patch.hub[group], [key]: value }; else patch.hub[key] = value; } });
const own = key => ({ get: state => state.profile[key] || '', put: (value, patch) => { patch.profile[key] = value; } });
const numeric = value => value === '' ? '' : Number(value);
const sends = state => anyAutomatic(state.settings) || (state.routines || []).some(routine => routine.on && routine.sends);
const OPEN_MODE = 'Applications that pass every check then go out without asking you.';
const MODES = [{ value: 'automatic', label: 'Automatic', words: /\b(?:auto\w*|by (?:itself|yourself)|on|without asking)\b/ }, { value: 'manual', label: 'Manual', words: /\b(?:manual\w*|ask me|off|approve each|wait for me)\b/ }];
const mode = text => /\b(?:off|manual\w*|stop|disable|don't|no longer|never|block|prevent|avoid|forbid|disallow|no(?: more)? auto\w*|not auto\w*|aren't|isn't|shouldn't|mustn't|nothing)\b/.test(text) ? 'manual' : /\b(?:auto\w*|by (?:itself|yourself)|on its own|enable|without (?:asking|having|being|me having))\b/.test(text) ? 'automatic' : null;
const modeKind = { ...CHOICE, read: (entry, text) => { const value = mode(text); return value ? { value } : { ask: true }; } };
// "Block all automatic applications to Contoso": about one company, not about how applications are sent.
const ALL_OF_THEM = '(?:recruiters?|any\\w*|every\\w*|all|my|the|placement|companies|jobs?|openings?|new|others?|them|it|people)';
const APPLYING_TO = `applications? (?:to|at|for|with)(?= (?!${ALL_OF_THEM}\\b))`, AUTO = 'auto(?:matic(?:ally)?|mated)?[ -]?', HOWEVER = '(?: (?:any|all|more|every|further|the|sending))*';
export const NOT_TO_ONE = new RegExp(`^(?:(?:block|prevent|forbid|never (?:send|make|submit))${HOWEVER} (?:${AUTO})?${APPLYING_TO}|(?:avoid|no|stop|don't(?: ever)? (?:send|make|submit))${HOWEVER} ${AUTO}${APPLYING_TO}|(?:never|don't(?: ever)?) ${AUTO}(?:apply|send)(?: applications?| anything)? to(?= (?!${ALL_OF_THEM}\\b)))`);
const SCHEDULED = /\b(?:every|each) (?:single )?(?:day|morning|evening|night|afternoon|week|weekday|hour|monday|tuesday|wednesday|thursday|friday|saturday|sunday|other day)\b|\b(?:daily|once a day)\b/;
export const SHOWING = /\b(?:show\w*|see|filter\w*|display\w*|hid(?:e|den|ing)|search\w*|list(?:ed|ing)?s?)\b/;
const more = (before, after) => after.filter(item => !before.some(other => same(other, item))), less = (before, after) => more(after, before);
const day = '(?:a|per|each|every|in a|one) day|daily';

// Your skills keep the way you wrote them ("Languages: Python, SQL"): new ones go at the end, removed ones are cut out.
function skillText(written, value) {
  const before = skillNames({ skills: written }), added = more(before, value), gone = less(before, value); let out = String(written || '').trim();
  for (const name of gone) out = out.replace(new RegExp(`(^|[,;\\n:]\\s*)${escaped(name)}\\s*(?=[,;\\n]|$)`, 'i'), '$1').replace(/([,;])\s*(?=[,;])/g, '').replace(/(^|[\n:])(\s*)[,;]\s*/g, '$1$2').replace(/[,;]\s*(?=\n|$)/g, '');
  out = out.trim(); return [out, added.join(', ')].filter(Boolean).join(', ');
}
// The order matters where two names could match the same words: the more exact one stands first.
export const SETTINGS = [
  { key: 'theme', label: 'Appearance', page: '', kind: CHOICE, keep: true, names: /\b(?:dark|light|night|bright|system|windows)(?:er)? (?:mode|theme|colou?rs?|appearance|look)\b|\b(?:theme|appearance|colou?r scheme|(?:app|window|screen)(?:'s)? colou?rs?)\b|\b(?:go|make (?:it|everything|the (?:app|window|screen)|inboxpilot))(?: (?:super|very|really|all|more|a bit))* (?:dark|light|bright)(?:er)?\b|^(?:darken|lighten)\b/, options: [{ value: 'dark', label: 'Dark', words: /\b(?:dark(?:er|en)?|night|black)\b/ }, { value: 'light', label: 'Light', words: /\b(?:light(?:er|en)?|bright(?:er)?|white|day)\b/ }, { value: 'system', label: 'Same as Windows', words: /\b(?:system|windows|automatic|auto|default|pc|computer)\b/ }], ...setting('theme', settings => settings.theme || 'light') },
  // Scanning
  { key: 'lookbackDays', label: 'Initial lookback', page: 'accounts', kind: NUMBER, min: 1, max: 30, unit: 'day', standard: 7, names: /\b(?:initial|first) look ?(?:back|up)(?: (?:window|period|time|days?))?\b|\blook ?back(?: (?:window|period|time|days?))?\b/, ...setting('lookbackDays') },
  { key: 'keepDays', label: 'Time InboxPilot keeps what it read', page: 'accounts', kind: NUMBER, min: 7, max: 30, unit: 'day', standard: 30, names: /\b(?:keep|store|delete|remove|hold|save|forget|clear)\b(?: \w+){0,8} (?:for|after|older than|to|than) (?=(?:\d+|\w+(?: \w+)?) (?:days?|weeks?|months?)\b)|\b(?:data |mail |e?mail )?retention(?: (?:time|period|limit|days?))?\b|\bkeep days\b/, when: text => /\b(?:data|mail|e?mails|read|copy|copies|history|retention|summar\w+|applications?|conversations?|keep days)\b/.test(text) && !!amountIn(text, 'day'), ...setting('keepDays', settings => settings.keepDays || 30), loosens: (before, after) => after < before ? `InboxPilot then removes the summaries, applications and answers it made more than ${after} days ago. Your mail stays in Gmail.` : '' },
  { key: 'times', label: 'Scan times', page: 'accounts', keep: true, names: /\b(?:scan(?:ning)?|check(?:ing)?|sync) times?\b|\bscans? (?:to |should |must )?(?:run )?(?:at|for) (?=\d|noon|midnight)|\b(?:scan|check|read|fetch|sync)\b(?: (?:my|the|for|new|all|gmail|e?mails?|inbox|it|daily|every ?day|each day|once|twice))*(?: a day)? at (?=\d|noon|midnight)/, kind: { read: (entry, text) => { const value = clocksIn(text.replace(/^.*?\b(?:times?|at)\b/, ' ')); return value.length ? { value: [...new Set(value)].sort() } : { ask: true }; }, check: (entry, value) => { if (!Array.isArray(value) || !value.length || value.length > 24 || value.some(time => !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))) throw new AppError('SETTINGS', 'Say between 1 and 24 times, such as 07:00 and 18:30.'); return value; }, show: (entry, value) => `at ${and(value || [])}` }, get: state => state.settings.times, put: (value, patch) => { patch.settings.times = value; patch.settings.sync = 'times'; }, back: state => ({ times: state.settings.times, sync: state.settings.sync || 'live' }) },
  { key: 'intervalMinutes', label: 'Minutes between scans', page: 'accounts', kind: NUMBER, keep: true, min: 5, max: 240, unit: 'minute', names: /\b(?:scan|sync|check|refresh)(?:ning|ing)? (?:interval|frequency)\b|\b(?:frequency|interval)\b[^.]*?\b(?:checks?|checking|scans?|scanning|sync\w*|refresh\w*)\b|\bminutes between (?:scans|checks)\b|\b(?:scan|check|sync|refresh|read|fetch|look)\b(?: (?:my|the|for|new|all|gmail|e?mails?|inbox|it|at))* (?:every|each) (?=(?:\d+|few|half|an?|one|two|three|four|five|ten|fifteen|twenty|thirty|forty|sixty)?\b ?(?:an? )?(?:minutes?|mins?|hours?|hrs?))/, get: state => state.settings.intervalMinutes || 30, put: (value, patch) => { patch.settings.intervalMinutes = value; patch.settings.sync = 'interval'; }, back: state => ({ intervalMinutes: state.settings.intervalMinutes || 30, sync: state.settings.sync || 'live' }) },
  { key: 'sync', label: 'When scans run', page: 'accounts', kind: CHOICE, keep: true, names: /\b(?:real[- ]?time (?:scan\w*|sync\w*|check\w*)|(?:scan|sync|read|check|fetch)\b[^.]*\bas (?:they|it) (?:come|arrive)s?(?: in)?)\b|\blive (?:scan\w*|sync\w*|mode|check\w*|mail|updates?)\b|\b(?:scan|sync|check)\w*(?: (?:my|the|e?mails?|inbox))* live\b|\bscan schedule\b|\bwhen scans run\b/, options: [{ value: 'live', label: 'Live', words: /\b(?:live|real[- ]?time|as (?:they|it) (?:come|arrive)s?)\b/ }, { value: 'interval', label: 'Every few minutes', words: /\b(?:every few minutes|interval)\b/ }, { value: 'times', label: 'At fixed times', words: /\bfixed times?\b/ }], ...setting('sync', settings => settings.sync || 'live') },
  { key: 'enabled', label: 'Automatic scanning', page: 'accounts', kind: SWITCH, names: /\b(?:automatic(?:ally)?|scheduled|auto|background)[ -]?(?:mail )?(?:scan\w*|check\w*|sync\w*)\b|\bscann?ing (?:automatically|by itself|in the background)\b|\bscan (?:my |the )?(?:e?mails? |inbox )?automatically\b/, ...setting('enabled') },
  { key: 'scanMode', label: 'Emails to fetch', page: 'automation', kind: CHOICE, keep: true, names: /\b(?:fetch|scan|reading) mode\b|\b(?:e?mails?|messages) to fetch\b|\bonly (?:fetch|scan|read) (?:the )?important\b|\b(?:fetch|scan|read) (?:only )?(?:the )?important (?:e?mails? |messages )?only\b|\bset (?:the )?(?:fetch|scan)(?:ing)? to (?:all|important)\b|\b(?:read|fetch|scan|check) (?:all|every)\b(?=[^.]*\b(?:un|less )?important\b)/, options: [{ value: 'all', label: 'All emails', words: /\b(?:all|every\w*)\b(?! (?:the )?important)/ }, { value: 'important', label: 'Important only', words: /\bimportant\b/ }], ...setting('scanMode', settings => settings.scanMode || 'important') },
  { key: 'timezone', label: 'Time zone', page: 'accounts', names: /\btime ?zone\b/, kind: { read: (entry, text) => { const value = zoneIn(text); return value ? { value } : { ask: true }; }, check: (entry, value) => { if (typeof value !== 'string' || !value) throw new AppError('SETTINGS', 'Say a time zone, such as Asia/Calcutta.'); return value; }, show: (entry, value) => value }, ...setting('timezone') },
  { key: 'jobPortals', label: 'Other job portals', page: 'accounts', kind: LIST, max: 50, names: /\b(?:other )?job portals?\b/, item: value => value.toLowerCase().replace(/^https?:\/\//, '').replace(/^@|^www\./, '').replace(/\/.*$/, ''), ...setting('jobPortals', settings => settings.jobPortals || []) },
  { key: 'query', label: 'Gmail search scope', page: 'accounts', kind: TEXT, max: 400, empty: true, names: /\b(?:gmail )?search scope\b/, ...setting('query') },
  { key: 'model', label: 'Model', page: 'accounts', names: /\b(?:scan(?:ning)? |ai |language |active |local |writing )?model\b/, kind: { read: (entry, text, { original }) => { const said = original.match(/\b(?:to|use|using|with|as|model|choose|pick)\s+(?:the |my )?(?:model )?([\w][\w.:/-]*(?:[\d:][\w.:/-]*))(?: model)?\b/i)?.[1]; return said ? { value: said } : { ask: true }; }, check: (entry, value) => { if (typeof value !== 'string' || !value || value.length > 200) throw new AppError('SETTINGS', 'Say which model, such as qwen3:8b.'); return value; }, show: (entry, value) => value ? value.replace(/^cloud:/, '') : 'none' }, ...setting('model'), loosens: (before, after) => /^cloud:/.test(after) && !/^cloud:/.test(before || '') ? 'The text of your emails and resume is then sent to that online service.' : '' },
  // Notices and calendar
  { key: 'notifications', label: 'Windows notifications', page: 'accounts', kind: SWITCH, names: /\b(?:windows |desktop |all |the |my )?notifications?\b|\bnotify me (?:when|if|about|of)\b[^.]*\bnew (?:e?mails?|messages?)\b/, when: text => switchIn(text) !== null && !/\bmark\b/.test(text), ...setting('notifications') },
  { key: 'reminderMinutes', label: 'Event reminder', page: 'accounts', kind: NUMBER, min: 0, max: 1440, unit: 'minute', keep: true, names: /\breminders?(?: time)?\b|\bremind(?:ing)? me\b(?=.*\bbefore\b)|\bbefore (?:an? |the |my |every |each )?events?\b[^.]*\bremind me\b/, when: text => !!amountIn(text, 'minute'), ...setting('reminderMinutes') },
  { key: 'calendar', label: 'Add events to Calendar by itself', page: 'accounts', kind: SWITCH, names: /\b(?:automatic(?:ally)?|auto)\b[^.]*\bcalendar\b|\bcalendar\b[^.]*\bautomatic(?:ally)?\b/, ...setting('calendar'), loosens: (before, after) => after && !before ? 'Events with a clear date and time then go on your Google Calendar without asking you.' : '' },
  // Applications
  { key: 'automaticCloud', label: 'Automatic sending with an online model', page: 'accounts', kind: SWITCH, names: /\bautomatic(?:ally)? (?:sending|send|applications)\b[^.]*\b(?:online|cloud) model\b|\b(?:online|cloud) models?\b[^.]*\b(?:send|sending) automatic(?:ally)?\b/, ...setting('automaticCloud', settings => !!settings.automaticCloud), loosens: (before, after) => after && !before ? 'Letters written by an online model can then go out without asking you.' : '' },
  { key: 'recruiter', label: 'Applications to recruiters who write to you', page: 'accounts', kind: modeKind, options: [...MODES, { value: 'same', label: 'Same as the main switch', words: /\bsame\b/ }], keep: true, names: /\b(?:recruiters?'?s?|recruiter)(?: (?:e?mails?|applications?|source))\b(?=.*\b(?:auto\w*|manual\w*)\b)|\bapplications? (?:from|to) recruiters\b(?=.*\b(?:auto\w*|manual\w*)\b)/, get: state => state.settings.sources?.recruiter || 'same', put: (value, patch) => { patch.settings.sources = { ...patch.settings.sources, recruiter: value }; }, loosens: (before, after, state) => after === 'automatic' && modeFor(state.settings, 'recruiter') !== 'automatic' ? OPEN_MODE : '' },
  { key: 'placement', label: 'Applications from placement-office mail', page: 'accounts', kind: modeKind, options: [...MODES, { value: 'same', label: 'Same as the main switch', words: /\bsame\b/ }], keep: true, names: /\bplacement(?: office| cell)?(?: (?:e?mails?|applications?|source))\b(?=.*\b(?:auto\w*|manual\w*)\b)|\bapplications? from (?:my |the )?placement(?: office| cell)?\b(?=.*\b(?:auto\w*|manual\w*)\b)/, get: state => state.settings.sources?.placement || 'same', put: (value, patch) => { patch.settings.sources = { ...patch.settings.sources, placement: value }; }, loosens: (before, after, state) => after === 'automatic' && modeFor(state.settings, 'placement') !== 'automatic' ? OPEN_MODE : '' },
  { key: 'minFit', label: 'Minimum fit for automatic sending', page: 'profile', kind: NUMBER, min: 0, max: 100, standard: 75, names: /\b(?:minimum|min|lowest|least)(?: (?:job|automatic|required))? (?:fit(?:ness)?|match|score)(?: score| percent(?:age)?)?(?: (?:for|to|of|in) (?:the )?(?:automatic(?:ally)?|auto)[ -]?(?:send\w*|appl\w*)?)?\b|\bfit (?:score )?(?:for|to) (?:automatic(?:ally)?|auto)[ -]?(?:send\w*|appl\w*)?\b|\bonly\b[^.]*?\bfit\b[^.]*?\d[^.]*?\b(?:sent|go out|submitted) (?:out )?(?:automatically|by (?:itself|themselves))\b/, when: text => !/^(?:apply|send|find|show|write|draft|submit|list)\b/.test(text) && !/\b(?:ask|chat|answers?)\b/.test(text) && (/\b(?:auto\w*|send\w*)\b/.test(text) || !SHOWING.test(text)), ...hub('preferences', 'minFit'), loosens: (before, after, state) => after < before && sends(state) ? 'Jobs that fit you less can then get an application without asking you.' : '' },
  { key: 'askMinFit', label: 'Lowest fit shown in Ask', page: 'profile', kind: NUMBER, min: 0, max: 100, standard: 0, zeroText: 'off, every job is shown', zero: /\b(?:off|disable|stop|every (?:job|opening)|all (?:jobs|openings)|remove|clear)\b/, names: /\b(?:best[- ]?fit|fit|score|job(?: search| posting)?|search)(?: score)? (?:filter|option)\b|\b(?:minimum|min|lowest) (?:fit|score)(?: score)? (?:shown |to show )?(?:in|for) (?:the )?(?:ask|chat|answers?)(?: section| page| box)?\b|\b(?:hide|don't show(?: me)?|never show(?: me)?|don't want to see|do not want to see) (?:any |all |the )?(?:job )?(?:jobs?|postings?|openings?|roles?|ones?)\b[^.]*?(?:\b(?:below|under|less than|lower than)\b|<)|\b(?:jobs?|openings?|roles?|matches)\b[^.]*?\bfit\b[^.]*?(?:\b(?:below|under|less than|lower than)\b|<)(?=.*\b(?:hidden|disappear|vanish|removed|gone|excluded|(?:not|never)(?: be)? (?:shown|show|appear)|(?:aren't|isn't) (?:shown|listed|displayed)|don't (?:show|appear)|stay out|left out|kept out|out of)\b)(?=.*\b(?:ask|chat|answers?)\b)|\b(?:remove|delete|drop|exclude|leave out|keep out|filter out|take out) (?:any |all |the )?(?:job )?(?:jobs?|postings?|openings?|roles?|ones?)\b[^.]*?(?:\b(?:below|under|less than|lower than)\b|<)(?=.*\b(?:ask|chat|answers?)\b)|\bshow(?: me)? (?:the |only )?(?:jobs?|openings?|roles?|matches) in (?:the )?(?:ask|chat)\b|\bonly (?:ever )?show(?: me)?\b[^.]*?\b(?:in ask|in the chat|from now on|always)\b/, ...hub('preferences', 'askMinFit') },
  { key: 'dailyCap', label: 'Most applications a day', page: 'accounts', kind: NUMBER, min: 1, max: 50, names: new RegExp(`\\b(?:daily|day) (?:\\w+ )?(?:limits?|cap|maximum|max|quota)\\b(?: (?:for|of|on) (?:\\w+ )?applications?)?|\\b(?:limits?|cap|maximum|max|quota)\\b(?: \\w+){0,3} (?:${day})\\b|\\b(?:most|max(?:imum)?) applications (?:${day})\\b|\\b(?:my|the|application|sending) (?:limits?|cap|quota)\\b|\\b(?:at most|no more than|not more than|max(?:imum)?(?: of)?|up to) (?:\\d+|\\w+) applications? (?:${day})|^(?:limit|cap)\\b(?=.*\\bapplications?\\b.*\\b(?:${day})\\b)`), when: text => !/\bmore than (?:the|my)\b|\b(?:ignore|bypass|exceed|skip)\b/.test(text) && (/\b(?:at most|no more than|not more than)\b/.test(text) || !/\b(?:send|apply)\b/.test(text)), ...setting('dailyCap'), loosens: (before, after) => after > before ? 'More applications can then go out on one day.' : '' },
  { key: 'undoMinutes', label: 'Time to cancel an application', page: 'accounts', kind: NUMBER, min: 0, max: 60, unit: 'minute', zeroText: 'none, it goes out at once', names: /\b(?:undo|cancel(?:l?ation|l?ing)?)[ -](?:time|minutes?|window|period|delay)\b|\bcancel (?:an? |the |my )?applications? (?:with)?in\b(?=[^.]*\bminutes?\b)|\btime to (?:cancel|undo)(?: an? application)?\b|\bminutes to (?:cancel|undo)\b/, zero: /\b(?:off|remove|none|no)\b/, ...setting('undoMinutes'), loosens: (before, after) => after < before ? 'You then have less time to stop an application before it goes out.' : '' },
  { key: 'quietHours', label: 'Quiet hours', page: 'accounts', names: /\bquiet (?:hours?|time)\b/, kind: {
    read: (entry, text, { now }) => { const plain = text.replace(entry.names, ' '), clocks = clocksIn(plain.replace(/\b\d+ (?:minutes?|hours?)\b/g, ' ')); if (clocks.length >= 2) return { value: { on: true, from: clocks[0], to: clocks[1] } }; if (clocks.length === 1) return /\b(?:end|until|till|finish|stop)\w*\b/.test(plain) ? { value: { ...now, on: true, to: clocks[0] } } : /\b(?:start|begin|from)\w*\b/.test(plain) ? { value: { ...now, on: true, from: clocks[0] } } : { ask: true }; const on = switchIn(plain); return on === null ? { ask: true } : { value: { ...now, on } }; },
    check: (entry, value) => { if (typeof value?.on !== 'boolean' || [value.from, value.to].some(time => !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) || value.from === value.to) throw new AppError('SETTINGS', 'Say when your quiet hours start and end, such as 23:00 to 07:00.'); return { on: value.on, from: value.from, to: value.to }; },
    show: (entry, value) => value?.on ? `${value.from} to ${value.to}` : 'off' }, get: state => state.settings.quietHours || { on: false, from: '23:00', to: '07:00' }, put: (value, patch) => { patch.settings.quietHours = value; }, loosens: (before, after) => before.on && !after.on ? 'Notifications and automatic sending are then no longer held at night.' : '' },
  { key: 'autoDraft', label: 'Prepare drafts for job emails', page: 'accounts', kind: SWITCH, names: /\b(?:automatic(?:ally)?|auto)[ -]?(?:draft\w*|(?:prepar|writ)\w* (?:\w+ )?(?:drafts?|letters?|applications?))\b|\b(?:prepare|write|draft|preparing|writing|drafting)\b(?: \w+){0,3} (?:drafts?|letters?|applications?)(?: \w+){0,3} automatically\b|\b(?:stop|don't|no longer) (?:generat|creat|writ|prepar|mak)(?:e|ing)? (?:any |the |new |more )*drafts? (?:for|from)\b/, ...setting('autoDraft') },
  { key: 'onlyTo', label: 'Send automatically only to', page: 'accounts', kind: LIST, max: 200, names: /\b(?:send|apply) automatically only to\b|\bonly send automatically to\b/, ...setting('onlyTo', settings => settings.onlyTo || []), loosens: (before, after) => before.length && (!after.length || more(before, after).length) ? 'Automatic applications can then go to more addresses.' : '' },
  { key: 'blocked', label: 'Never send automatically to', page: 'accounts', kind: LIST, max: 200, names: /\bnever send(?: automatically)? to\b|\bblock(?:ed)?(?: (?:list|addresses|senders|companies))\b|\b(?:un)?block\b(?= [\w.@-]+\.[a-z]{2,}\b)/, ...setting('blocked', settings => settings.blocked || []), loosens: (before, after) => less(before, after).length ? 'Automatic applications can then go to those addresses again.' : '' },
  { key: 'signature', label: 'Signature', page: 'accounts', long: true, kind: TEXT, max: 800, empty: true, names: /\bsignature(?: and links)?\b/, ...setting('signature') },
  { key: 'template', label: 'Standard text', page: 'accounts', long: true, kind: TEXT, max: 3000, names: /\b(?:standard text|(?:application|letter) template|template)\b/, ...setting('template') },
  { key: 'resumeId', label: 'Default resume', page: 'accounts', names: /\bdefault (?:approved )?resume\b/, kind: {
    read: (entry, text, { state }) => { const words = text.replace(/\b(?:set|make|use|change|choose|select|switch|put|my|the|a|to|as|resume|cv|default|approved|file|is|be|for|applications?)\b/g, ' ').split(/[^a-z0-9+#]+/).filter(word => word.length > 1), files = state.attachments.filter(file => file.approved), about = file => `${file.name} ${file.tags || ''}`.toLowerCase(), found = words.length ? files.filter(file => words.every(word => about(file).includes(word))) : []; return found.length === 1 ? { value: found[0].id } : { ask: true, options: (found.length ? found : files).slice(0, 5).map(file => ({ label: file.name, say: `Make ${file.name} my default resume` })) }; },
    check: (entry, value, state) => { if (value && !state.attachments.some(file => file.id === value && file.approved)) throw new AppError('SETTINGS', 'That resume is not approved yet. Approve it under Profile & resumes first.'); return value; },
    show: (entry, value, state) => state?.attachments.find(file => file.id === value)?.name || (state?.attachments.some(file => file.approved) ? 'none, so each application gets the one closest to the job' : 'none') }, ...setting('resumeId', settings => settings.resumePick === 'closest' ? '' : settings.resumeId || '') },
  { key: 'sending', label: 'Sending', page: 'applications', keep: true, names: /\b(?:resume|restart|unpause|continue|start|turn on|switch on|re-?enable) (?:all |the |my |automatic )?(?:sending|sends)\b(?: again)?/, when: text => !/\bautomatic\b/.test(text), kind: { ...SWITCH, read: () => ({ value: true }), show: (entry, value) => value ? 'on' : 'paused' }, get: state => !(state.sending?.paused || state.sending?.auto), put: (value, patch) => patch.after.push(engine => value ? engine.outbox.resume() : engine.outbox.pause()), loosens: (before, after) => after && !before ? 'Applications you confirmed, and automatic ones, can then go out again.' : '' },
  { key: 'applications', label: 'How applications are sent', page: 'accounts', kind: modeKind, options: MODES, keep: true, names: /\b(?:auto(?:matic(?:ally)?)?)[ -]?(?:mode|pilot|send(?:ing|s)?|appl(?:y|ication)s?)\b|\bmanual (?:\w+ )?mode\b|\bapplications? (?:to|on|in|mode(?: to)?) (?:auto\w*|manual\w*)\b|\b(?:send|submit|sending|submitting)\b(?: \w+){0,4} automatically\b|\bautomatically (?:send|submit)\b|\b(?:it|inboxpilot|them|applications) (?:to )?(?:send|go out)(?: \w+)? (?:by itself|on its own|automatically)\b|\b(?:switch|go|change)(?: back)? to (?:automatic|manual)\b/, when: text => !SCHEDULED.test(text) && !NOT_TO_ONE.test(text) && !/\b(?:send|submit|apply)\b[^.]*\b(?:these|those|them|it|this)\b/.test(text), ...setting('applications', settings => settings.applications || 'manual'), loosens: (before, after) => after === 'automatic' && before !== 'automatic' ? OPEN_MODE : '' },
  // Your profile
  { key: 'skipCompanies', label: 'Companies to skip', page: 'profile', kind: LIST, max: 50, names: new RegExp(`${NOT_TO_ONE.source}|${/\b(?:companies|company|firms?) to (?:skip|avoid|ignore)\b|\b(?:skip|avoid)(?:ped)? (?:companies|company list|list)\b|\bnever apply (?:to|at)\b|\balways skip\b|\b(?:skip|avoid|ignore|exclude)\b(?=.*\b(?:from now on|for good|forever|permanently|always|in (?:the )?future)$)|\b(?:don't|do not) (?:ever )?apply (?:to|at)\b(?=.*\b(?:any ?more|again|ever|in (?:the )?future|from now on)$)/.source}`), item: value => value.replace(/\s+company$/i, ''), ...hub('preferences', 'skipCompanies') },
  { key: 'neverClaim', label: 'Skills never to claim', page: 'profile', kind: LIST, max: 40, names: /\bnever (?:claim|mention|say|assume|write)(?: that)?(?: i (?:know|have|can use|can))?(?: (?:the )?skills?)?\b|\bletters? (?:don't|must not|should not|shouldn't) (?:claim|mention|say|assume)(?: that)?(?: i (?:know|have|can use|can))?(?: (?:the )?skills?)?\b|\bdon't (?:ever )?(?:claim|mention)\b(?=.*\b(?:in|to) (?:any|all|my|the) letters\b)|\bskills? (?:never to claim|i (?:don't|do not) have)\b/, ...hub('', 'neverClaim'), loosens: (before, after) => less(before, after).length ? 'Letters can then name those skills as yours.' : '' },
  { key: 'targetRoles', label: 'Target roles', page: 'profile', kind: LIST, max: 20, names: /\b(?:target|preferred|wanted|dream) (?:roles?|jobs?|positions?)\b|\broles? i (?:want|aim for|look for)\b/, get: state => hubOf(state.profile).preferences.targetRoles, put: (value, patch, state) => { const before = hubOf(state.profile).preferences.targetRoles, gone = less(before, value); patch.hub.preferences = { ...patch.hub.preferences, targetRoles: value }; patch.profile.interests = [...String(state.profile.interests || '').split(/\s*[\n,;]\s*/).filter(item => item && !gone.some(other => same(other, item))), ...value].filter((item, index, all) => all.findIndex(other => same(other, item)) === index).join('\n'); }, back: state => ({ interests: state.profile.interests || '' }) },
  { key: 'domains', label: 'Domains', page: 'profile', kind: LIST, max: 20, names: /\b(?:preferred )?(?:domains|industries|domain|industry)\b/, when: text => /\b(?:my|preferred|add|remove|set)\b/.test(text), ...hub('preferences', 'domains') },
  { key: 'jobTypes', label: 'Looking for', page: 'profile', keep: true, names: /\b(?:job types?|kinds? of jobs?|looking for)\b(?=.*\b(?:internships?|full[- ]?time|both)\b)/, kind: { read: (entry, text) => { const value = [/\b(?:internships?|both)\b/.test(text) && 'Internship', /\b(?:full[- ]?time|both)\b/.test(text) && 'Full-time'].filter(Boolean); return value.length ? { value } : { ask: true }; }, check: (entry, value) => { if (!Array.isArray(value) || value.some(item => !['Internship', 'Full-time'].includes(item))) throw new AppError('SETTINGS', 'Say internships, full-time jobs or both.'); return value; }, show: (entry, value) => value?.length ? and(value) : 'both' }, when: text => /^(?:set|change|update|make|i am|i'm)\b/.test(text), ...hub('preferences', 'jobTypes') },
  { key: 'cgpaScale', label: 'CGPA scale', page: 'profile', kind: NUMBER, min: 4, max: 10, names: /\bcgpa (?:scale|out of)\b/, ...hub('academics', 'cgpaScale', numeric), text: true },
  { key: 'cgpa', label: 'CGPA', page: 'profile', kind: NUMBER, min: 0, max: 10, decimal: true, names: /\b(?:c?gpa|cumulative grade)\b/, when: text => !/\b(?:jobs?|openings?|roles?|drives?|compan\w+|eligib\w*|needs?|requires?|criteria|cut-?off)\b/.test(text), ...hub('academics', 'cgpa', numeric), text: true },
  { key: 'class10', label: 'Class 10 marks', page: 'profile', kind: NUMBER, min: 0, max: 100, decimal: true, suffix: ' %', names: /\b(?:class|grade|std|standard) ?(?:10|ten|x)(?:th)?(?: (?:marks?|percent(?:age)?|score))?\b|\b(?:10th|tenth)(?: (?:class|grade|std|standard))?(?: (?:marks?|percent(?:age)?|score))\b/, ...hub('academics', 'class10', numeric), text: true },
  { key: 'class12', label: 'Class 12 marks', page: 'profile', kind: NUMBER, min: 0, max: 100, decimal: true, suffix: ' %', names: /\b(?:class|grade|std|standard) ?(?:12|twelve|xii)(?:th)?(?: (?:marks?|percent(?:age)?|score))?\b|\b(?:12th|twelfth)(?: (?:class|grade|std|standard))?(?: (?:marks?|percent(?:age)?|score))\b/, ...hub('academics', 'class12', numeric), text: true },
  { key: 'backlogs', label: 'Active backlogs', page: 'profile', kind: NUMBER, min: 0, max: 60, names: /\b(?:active )?backlogs?\b/, zero: /\b(?:no|none|cleared?)\b/, ...hub('academics', 'backlogs', numeric), text: true },
  { key: 'graduationYear', label: 'Graduation year', page: 'profile', kind: NUMBER, min: 1950, max: 2099, names: /\b(?:graduation|passing|passout|pass(?:ing)? out|batch) ?(?:year)?\b/, when: text => /\b(?:19|20)\d\d\b/.test(text) || /\byear\b/.test(text), ...hub('academics', 'graduationYear', numeric), text: true },
  { key: 'degree', label: 'Degree', page: 'profile', kind: TEXT, max: 200, names: /\bmy degree\b|\bdegree\b(?= (?:to|as)\b)/, ...hub('academics', 'degree') },
  { key: 'branch', label: 'Branch', page: 'profile', kind: TEXT, max: 200, names: /\bmy (?:branch|major|specialisation|specialization)\b/, ...hub('academics', 'branch') },
  { key: 'university', label: 'University', page: 'profile', kind: TEXT, max: 200, names: /\bmy (?:university|college)(?: name)?\b(?= (?:to|is|as)\b)/, when: text => !/\b(?:account|gmail|inbox|mail)\b/.test(text), ...hub('academics', 'university') },
  { key: 'phone', label: 'Phone number', page: 'profile', kind: TEXT, max: 40, names: /\b(?:phone|mobile|contact)(?: number)?\b/, when: text => /\bmy\b/.test(text), ...hub('', 'phone') },
  ...[['github', 'GitHub'], ['linkedin', 'LinkedIn'], ['portfolio', 'Portfolio'], ['leetcode', 'LeetCode']].map(([key, label]) => ({ key, label: `${label} link`, page: 'profile', kind: TEXT, max: 300, empty: true, names: new RegExp(`\\b${key.replace('linkedin', 'linked ?in')} (?:link|url|profile|page|address)\\b`), tidy: value => /^https?:/i.test(value) ? value : `https://${value}`, when: text => !/^(?:open|show|go|apply|find)\b/.test(text), ...hub('links', key) })),
  { key: 'skills', label: 'Skills', page: 'profile', kind: LIST, max: 200, names: /\bskills?\b/, when: text => /\b(?:my|profile|add|new)\b/.test(text) && !/\b(?:jobs?|openings?|roles?|letter|application|match\w*|fits?)\b/.test(text), get: state => skillNames(state.profile), put: (value, patch, state) => { patch.profile.skills = skillText(state.profile.skills, value); }, item: value => value.replace(/\s+skill$/i, ''), back: state => ({ skills: state.profile.skills || '' }) },
  { key: 'persona', label: 'You are', page: 'profile', kind: CHOICE, keep: true, names: /\bi am (?:now )?an? (?:student|employee|job[- ]?seeker)\b|\bmark me as an? (?:student|employee|job[- ]?seeker)\b/, options: [{ value: 'student', label: 'a student', words: /\bstudent\b/ }, { value: 'employee', label: 'an employee', words: /\bemployee\b/ }, { value: 'job-seeker', label: 'a job seeker', words: /\bseeker\b/ }], ...own('persona') },
  { key: 'identity', label: 'Student or employee IDs', page: 'profile', kind: TEXT, max: 100, empty: true, names: /\bmy (?:student|employee|register|registration|roll)(?: or employee)? (?:ids?|numbers?|no)\b/, ...own('identity') },
  { key: 'email', label: 'Email in your profile', page: 'profile', kind: TEXT, max: 254, names: /\bmy (?:profile |contact )?e?mail(?: address)?\b(?= (?:to|as|is)\b)/, tidy: value => address(value) || value, when: text => /@/.test(text), ...own('email') },
  { key: 'name', label: 'Name', page: 'profile', kind: TEXT, max: 150, names: /\bmy (?:full )?name\b/, when: text => /^(?:set|change|update|correct|make|edit|my)\b/.test(text), ...own('name') },
  // The application itself
  { key: 'startup', label: 'Start with Windows', page: 'accounts', kind: SWITCH, names: /\b(?:start|open|launch|run)(?:ing|s|up)? (?:inboxpilot |it |the app |by itself |automatically )*(?:(?:with|when) (?:windows|my (?:pc|computer|laptop))(?: starts)?|(?:on|at) (?:boot|start-?up|log ?in))\b|\bwindows start-?up\b|\bstart[- ]?up (?:on|with|at|in) (?:windows|boot|login)\b|\bauto(?:matic(?:ally)?)?[- ]?(?:start(?:[- ]?up)?|launch|boot)\b|\bstart-?up setting\b/, reads: text => !offIn(text), get: () => undefined, needs: controls => !!controls?.startup, put: (value, patch) => patch.after.push(engine => engine.controls.startup(value)) },
  { key: 'readAloud', label: 'Read answers aloud', page: 'setup', kind: SWITCH, names: /\bread(?:ing)? (?:the |my )?(?:answers?|lists?|repl(?:y|ies))(?: and lists)? (?:aloud|out(?: loud)?)\b|\bspeak(?:ing)? (?:the |your |me the )?answers?\b|\bvoice answers?\b|\b(?:stop|don't|no) read(?:ing)? (?:[\w']+ ){0,3}(?:aloud|out(?: loud)?)\b|\b(?:stop|don't) (?:speak|talk)(?:ing)?(?: (?:to me|aloud|out loud|my (?:e?mails|answers)))?$|\banswers? (?:be |to be )?(?:audible|aloud|out loud|spoken|read (?:aloud|out(?: loud)?))\b/, reads: text => !offIn(text), get: (state, controls) => !!controls?.voice?.settings().readAloud, needs: controls => !!controls?.voice, put: (value, patch) => patch.after.push(engine => engine.controls.voice.saveSettings({ readAloud: value })) },
  { key: 'autoUpdate', label: 'Install updates by itself', page: '', kind: SWITCH, names: /\bauto(?:matic(?:ally)?)?[ -]?updat(?:es?|ing)\b|\binstall(?:ing)? (?:the )?updates? (?:automatically|by itself)\b|\bupdate (?:itself|automatically)\b|\bupdates? (?:manually|by hand|myself)\b|\bno updates? (?:\w+ ){0,3}without (?:me|my|asking)\b|\binstall(?:ing)? (?:any |the |new )*updates?\b(?=[^.]*\bwithout (?:me|my|asking)\b)/, get: (state, controls) => !!controls?.updates?.publicState().auto, needs: controls => !!controls?.updates, reads: text => !offIn(text), put: (value, patch) => patch.after.push(engine => engine.controls.updates.setAuto(value)) },
];
const byKey = new Map(SETTINGS.map(entry => [entry.key, entry]));
export const settingOf = key => byKey.get(key) || null;
export const showSetting = (key, value, state) => byKey.get(key).kind.show(byKey.get(key), value, state);

// ---------- Reading a change ----------
const CHANGING = /^(?:reminding|have quiet hours|give me (?=\d|\w+ minutes)|(?:we |i )?have (?=\d|\w+ minutes)|have (?=.* added )|\w+ (?:minutes?|hours?) before (?=.*\bremind me\b)|ignore|letters? (?:don't|must|should|shouldn't)|shut|prevent|not? (?:more )?auto\w*|no (?:more )?updates|no (?:more )?(?:windows )?notifications|exclude|handle|darken|lighten|notify|set|change|make|update|raise|increase|lift|lower|reduce|decrease|shorten|cut|bump|double|triple|turn|switch|enable|disable|activate|deactivate|put|add|remove|delete|drop|take|edit|correct|use|adjust|modify|keep|allow|forbid|stop|start|mute|unmute|silence|hide|show|only|never|always|block|unblock|skip|avoid|scan|check|fetch|read|sync|refresh|look|remind|write|prepare|draft|send|submit|let|go|don't|limit|cap|choose|pick|select|save|reset|clear|resume|restart|unpause|continue|re-?enable|install|mark|include|replace|speak|run|open|launch|automatically|apply|schedule)\b/;
// "My CGPA is 9.1", "minimum fit 75", "dark mode": no verb, but a name with its value.
const NOUN_FIRST = /^(?:max(?:imum)?|at most|no more than|graduation year|i (?:don't|do not) want|manual|c?gpa|event reminders?|windows notifications?|my|the|initial|minimum|min|lowest|daily|dark|light|system|default|automatic|auto|live|quiet|time ?zone|theme|reminders?|notifications?|i am|i'm|lookback|fit|best)\b/;
const PLACE = /^(?:(?:go|jump|navigate|head|move|get)(?: back)? (?:to|into|in)|open(?: up)?|visit|inside|in|under|from|on)\s+(?:the |my |that |your )?[\w&,/ -]*?\b(?:settings?|accounts?(?: (?:and|&) schedules?| page| section| tab)?|schedules?|profile(?: (?:and|&) resumes?)?|resumes?|application rules|model(?: (?:and|&) setup)?|setup|page|section|tab)\b(?: (?:page|section|tab|part|menu|settings?))?(?:\s*,\s*|\s+(?:and|then|to)\s+(?:then |there |also |please )?|\s+(?=(?:set|change|make|update|raise|increase|lower|turn|switch|enable|disable|add|remove|please|i want|i would|i'd|i need|can you|could you)\b))/;
const ONE_OFF = /\b(?:letter|draft|mail|email) (?:for|to)\b/;
// Takes "go to the settings and" off the front; the page it names is not needed for the change.
export function withoutPlace(text) { let out = text, before; do { before = out; out = out.replace(PLACE, '').replace(/^(?:the )?(?:settings?|schedules?|resumes?|setup|page|section|tab|menu|options?)(?: (?:page|section|tab|menu))?(?:\s*,\s*|\s+)(?:and|then)\s+/, '').replace(/^(?:there|then|and|also|in (?:it|there|that))[, ]+/, ''); } while (out !== before && out); return out; }

// The settings one piece of a command changes: { changes: [{ key, value }] }, a question or a note to give back, or null when
// it is no change of a setting. `ctx.state` is what is stored now; `only` limits the reading to settings the model named.
// `asked` says that a wish opened the words ("I'd like it if ..."), so they need no verb of their own.
export function readSettings(piece, original, ctx, { only = null, asked = false } = {}) {
  const text = withoutPlace(piece), { state, controls } = ctx;
  const plain = !only && !CHANGING.test(text) && !NOUN_FIRST.test(text); if (!state || plain && !asked) return null;
  const found = [];
  for (const entry of SETTINGS) {
    if (only && !only.includes(entry.key) || entry.needs && !entry.needs(controls)) continue;
    const match = text.match(entry.names); if (!match && !only) continue;
    if (entry.when && !only && !entry.when(text) || (plain || asked && !CHANGING.test(text)) && entry.kind === LIST && !/\b(?:should|must|has to|needs to) (?:be|go|stand|never|not)\b|, add (?:it |them )?(?:to|as)\b/.test(text)) continue;
    const from = match ? match.index : 0, to = from + (match ? match[0].length : 0);
    // Words that name one setting do not name a second.
    if (found.some(other => from < other.to && to > other.from)) continue;
    found.push({ entry, from, to });
  }
  if (!found.length || found.some(item => item.entry.keep !== true && item.entry.kind === LIST && ONE_OFF.test(text))) return null;
  found.sort((a, b) => a.from - b.from);
  // One clause for each setting: "the lookback to 20 days and the minimum fit to 75".
  const clauses = [];
  for (const [index, item] of found.entries()) {
    const start = index ? clauses.at(-1).end : 0, next = found[index + 1]; let end = text.length;
    if (next) { const between = text.slice(item.to, next.from), cut = Math.max(...[...between.matchAll(/,|;|\.(?=\s)|\s(?:and|then|plus|but)\s/g)].map(match => match.index + match[0].length), -1); if (cut < 0) { found.splice(index + 1, 1); return finish(clauses.concat({ entry: item.entry, text: text.slice(start), end: text.length })); } end = item.to + cut; }
    clauses.push({ entry: item.entry, text: text.slice(start, end).replace(/[\s,;.]*(?:\b(?:and|then|plus|but)\b)?[\s,;.]*$/, ''), end });
  }
  return finish(clauses);

  function finish(list) {
    const changes = [], notes = [], verb = text.match(/^(?:(?:turn|switch) (?:on|off)|\w[\w'-]*)/)?.[0] || '';
    for (const [index, clause] of list.entries()) {
      const { entry } = clause, now = entry.get(state, controls), said = index && !CHANGING.test(clause.text) ? `${verb} ${clause.text}` : clause.text;
      const read = entry.kind.read(entry, said, { original: list.length > 1 ? said : original, now, state });
      if (read?.say) { notes.push(read.say); continue; }
      if (!read || read.ask) {
        // Without a word for changing it and without a value, the words were about something else.
        if (!only && !/^(?:set|change|make|update|raise|increase|lower|reduce|decrease|edit|adjust|modify|add|remove|turn|switch|correct|choose|pick|select|use|go|double|triple)\b/.test(text)) return null;
        if (asked) return null;
        return { ask: { key: entry.key, text: question(entry, now, state), options: read?.options || optionsOf(entry, now) } };
      }
      changes.push({ key: entry.key, value: read.value });
    }
    return changes.length ? { changes, ...(list.some(({ entry }) => entry.long) ? { long: true } : {}) } : { say: notes.join(' ') };
  }
}
const question = (entry, now, state) => now === undefined ? `Should InboxPilot turn “${entry.label}” on or off?` : entry.kind === LIST ? `Which one do you mean? ${entry.label} now: ${entry.kind.show(entry, now, state)}.` : `What should “${entry.label}” be? It is ${entry.kind.show(entry, now, state)} now.${entry.kind === NUMBER ? ` It can be from ${entry.min} to ${entry.max}.` : ''}`;
function optionsOf(entry, now) {
  if (entry.kind === SWITCH) return [true, false].filter(value => value !== now).map(value => ({ label: `Turn it ${value ? 'on' : 'off'}`, say: `Turn ${value ? 'on' : 'off'} ${SAY[entry.key] || entry.label.toLowerCase()}` }));
  if (entry.options) return entry.options.filter(option => option.value !== now && option.value !== 'same').map(option => ({ label: option.label, say: entry.key === 'theme' ? `Switch to ${option.value === 'system' ? 'the system theme' : `${option.value} mode`}` : entry.key === 'applications' ? `Switch to ${option.value} mode` : entry.key === 'sync' ? option.value === 'live' ? 'Switch to live scanning' : option.value === 'interval' ? 'Check my mail every 30 minutes' : 'Set the scan times to 07:00, 13:00 and 18:00' : `Set the ${SAY[entry.key] || entry.label.toLowerCase()} to ${option.label}` }));
  return [];
}
const SAY = { enabled: 'automatic scanning', notifications: 'notifications', calendar: 'automatically adding events to my calendar', autoDraft: 'automatic drafts', scanMode: 'fetch mode', readAloud: 'reading the answers aloud', autoUpdate: 'automatic updates', startup: 'starting with Windows' };
// The settings a question is about: "what is my daily limit?".
export function settingsAsked(text, ctx) {
  const found = SETTINGS.filter(entry => entry.names.test(text) && (!entry.needs || entry.needs(ctx.controls)) && entry.get(ctx.state, ctx.controls) !== undefined);
  return found.slice(0, 1).map(entry => entry.key);
}

// ---------- Checking and making a change ----------
// Checks each change against what is stored now, and says what it is, what it would be and what it would open up.
export function checkChanges(changes, state, controls) {
  if (!Array.isArray(changes) || !changes.length || changes.length > 8) throw new AppError('SETTINGS', 'Say which setting to change.');
  return changes.map(change => {
    const entry = byKey.get(change?.key); if (!entry || entry.needs && !entry.needs(controls)) throw new AppError('SETTINGS', 'InboxPilot does not have that setting.');
    const before = entry.get(state, controls), value = entry.kind.check(entry, change.value, state);
    return { key: entry.key, value, before, label: entry.label, page: entry.page, from: before === undefined ? '' : entry.kind.show(entry, before, state), to: entry.kind.show(entry, value, state), why: entry.loosens?.(before, value, state) || '', same: before !== undefined && JSON.stringify(before) === JSON.stringify(value) };
  });
}
// What to store for these changes: { settings, hub, profile, after }. `after` is what other parts of InboxPilot must do.
export function patchOf(changes, state) {
  const patch = { settings: {}, hub: {}, profile: {}, after: [] };
  for (const { key, value } of changes) { const entry = byKey.get(key); entry.put(entry.text ? String(value) : value, patch, state); }
  return patch;
}
// What brings the old values back, taken before the change.
export function undoOf(checked, state) {
  const extra = checked.flatMap(({ key }) => Object.entries(byKey.get(key).back?.(state) || {}));
  return { what: 'settings', changes: checked.map(({ key, before, value }) => ({ key, value: before === undefined ? !value : before, set: value })), extra: Object.fromEntries(extra), label: 'Change it back' };
}
