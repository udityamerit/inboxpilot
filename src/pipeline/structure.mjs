// Code-first reading of a job post: the company and the role as the post writes them, and its eligibility line.
// Placement offices and recruiters lay posts out in a handful of ways; code reads those exactly, so the model only has to
// judge fit and skills, and a company or role is never invented. Anything code does not recognise is left to the model.

import { companyName, roleName } from './names.mjs';

const clean = value => String(value || '').replace(/\s+/g, ' ').replace(/^[\s"'“”‘’*•·\-–—:!]+|[\s"'“”‘’*•·.,;:!\-–—]+$/g, '').trim();
const plausible = value => value.length >= 2 && value.length <= 90 && /\p{L}/u.test(value) && !/@|https?:\/\//i.test(value);
const LEAD = '(?:^|\\n)[ \\t]*(?:\\(?\\d{1,2}[.)]|[*•·\\-–]|opening\\s+\\d+[:.]?)?[ \\t]*';
// The line labels used for each field.
const LABEL = {
  company: '(?:company|company name|organi[sz]ation|employer|firm|recruiter)',
  role: '(?:role|position|designation|job title|job role|profile|post|opening)',
  eligibility: '(?:eligibility|eligible|who can apply|criteria)',
};
const labelled = (text, field) => text.match(new RegExp(`${LEAD}${LABEL[field]}\\s*[:\\-–]\\s*([^\\n]+)`, 'i'))?.[1];

// The company and role a subject line names, in the shapes placement offices, test platforms and recruiters use:
// "Acme: online test", "Change in schedule - Acme", "Online assessment for ML Intern - Acme",
// "Interview invitation: ML Intern at Acme", "Acme - next step for your ML Intern application". Used only to fill what
// the model left blank.
const GENERIC = /^(?:re|fwd?|update|reminder|important|urgent|notice|announcement|info|hello|hi|dear|congratulations|students|all|the|your|our|a|an|new|final|today|tomorrow|placement|campus|hiring|recruitment|pool|off-?campus|on-?campus|mba|b\.?\s?tech|m\.?\s?tech|mca|bba|b\.?\s?sc|m\.?\s?sc|registration)$/i;
const SUBJECT_FORMS = [
  // Placement-office shapes: "Acme next round of selection process is scheduled on …", "Kind Attn: Acme Applied Students",
  // "Congratulations !! Acme Dream Core Internship selection list", "Acme Regular Internship Offer - 2027 Batch".
  [/^(.+?)\s+(?:next round|(?:physical |final )?selection process|online test|ppt(?:\s*(?:&|and)\s*online test)?|pre-?placement talk|interview|aptitude test|coding test|test|group discussion)\b.*?\bis (?:scheduled|rescheduled|postponed|preponed|cancell?ed)\b/i, m => ({ company: m[1] })],
  [/^(?:confirmed:?\s*)?(?:your )?registration (?:for|to) (?:the )?(.+?)\s+(?:placement |campus |hiring |recruitment )?drive\b/i, m => ({ company: m[1] })],
  [/^(?:congratulations[\s!.,]*)?you(?:'re|’re| are) eligible for (?:the )?(.+?)\s+(?:placement |campus |hiring |recruitment )?drive\b/i, m => ({ company: m[1] })],
  [/^congratulations[\s!.,]*(.+?)\s+(?:super dream|dream core|dream|regular|core|mass)\b/i, m => ({ company: m[1] })],
  [/^congratulations[\s!.,]*(.+?)\s+(?:(?:placement|internship|offer)\s+)*(?:final selects|selection list|shortlist|selects)\b/i, m => ({ company: m[1] })],
  [/^kind att(?:n|en[a-z]*)\b[\s:!.]*(.+?)\s+applied students\b/i, m => ({ company: m[1] })],
  [/^(.+?)\s+(?:(?:regular|dream|super dream|core)\s+)+(?:internship|placement|job)?\s*offer\b/i, m => ({ company: m[1] })],
  [/^(.+?)\s*:\s*(?:registration|(?:super )?dream (?:internship|placement)|regular (?:internship|placement))\b/i, m => ({ company: m[1] })],
  [/^(.+?)\s*\|\s*(.+?)\s+[–-]\s+(?:jd|job description|assignment|process|details|registration|apply)\b/i, m => ({ company: m[1], role: m[2] })],
  [/^invitation to (.+?)['’]s (?:assessment|online test|interview|test|coding)/i, m => ({ company: m[1] })],
  [/^(?:placement|campus|hiring|pool|off-?campus|on-?campus)?\s*(?:hiring )?drive\s*[:\-–]\s*(.+)$/i, m => ({ company: m[1] })],
  [/^registration (?:open|opens|is open|closes|closing)\s*[:\-–]\s*(.+?)\s*\((.+?)\)\s*$/i, m => ({ company: m[1], role: m[2] })],
  [/^(?:new job posted|job posted|new opening|new job|job opening)\s*[:\-–]\s*(.+?)\s+[-–|]\s+(.+)$/i, m => ({ company: m[1], role: m[2] })],
  [/^(?:online assessment|assessment|online test|coding test|coding challenge|interview invitation|interview|invitation to interview)\s*(?:for|:)\s*(.+?)\s+(?:at|[-–|])\s+(.+)$/i, m => ({ role: m[1], company: m[2] })],
  [/^(.+?)\s+[-–]\s+next steps? (?:for|on) your (.+?) application$/i, m => ({ company: m[1], role: m[2] })],
  [/^(?:scheduling|schedule) your (?:interview|test|assessment) with (.+)$/i, m => ({ company: m[1] })],
  [/^(?:change in schedule|schedule change|revised schedule|rescheduled|postponed|cancell?ed|selection list|shortlist(?:ed students)?|final selects|results?)\s*[:\-–]\s*(.+?)(?:\s+(?:campus )?(?:drive|test|interview))?$/i, m => ({ company: m[1] })],
  [/^(.+?)\s+(?:online test|test|interview|campus drive|drive)\s+(?:postponed|rescheduled|preponed|cancell?ed|withdrawn)$/i, m => ({ company: m[1] })],
  [/^(.+?)\s*:\s*(?:technical interview|hr interview|online test|aptitude test|interview|test|coding round|hr round|pre-?placement talk|shortlisted students|selection list|results?|final selects)\b/i, m => ({ company: m[1] })],
  [/^congratulations!?\s+(.+?)\s+(?:final selects|selection list|shortlist|selects)\b/i, m => ({ company: m[1] })],
  [/^(.+?)\s+(?:hiring drive|campus drive|placement drive|drive)\b/i, m => ({ company: m[1] })],
];
export function subjectFields(subject) {
  const line = String(subject || '').replace(/^(?:\s*(?:re|fwd?|fw|reminder|gentle reminder|update|important|urgent)\s*[:!-]\s*)+/i, '').replace(/^update\s+(?=kind\s+att)/i, '').trim();
  for (const [pattern, pick] of SUBJECT_FORMS) {
    const match = line.match(pattern);
    if (!match) continue;
    const found = pick(match), company = clean(found.company), role = clean(found.role);
    // A sentence is not a company: "Confirmed: Your Registration for Acme" or "Your interview".
    if (company && (!plausible(company) || GENERIC.test(company) || company.split(' ').length > 6 || /[:!?]/.test(company) || /^(?:your|our|the|congratulations|confirmed|reminder|update|kind|dear|you)\b/i.test(company))) continue;
    return { company: company || '', role: role && plausible(role) ? role : '' };
  }
  return { company: '', role: '' };
}

// Returns { company, role, eligibility }, each '' when code could not read it.
// The skills a post asks for, from its labelled line ("Skills:", "Requirements:", "What they look for:", "Tech stack:").
const SKILL_LINE = /(?:^|[.!?][ \t]+)[ \t*•·-]*(?:(?:key |technical |required |desired )?skills?(?: required| needed| set)?|requirements?|required skills|eligibility skills|what (?:they|we) (?:look|are looking) for|looking for|tech(?:nology)? stack|must[- ]haves?)[ \t]*[:\-–][ \t]*((?:[^.\n]|\.(?=\S))+)/im;
export function postSkills(text) {
  const line = String(text || '').match(SKILL_LINE)?.[1] || '';
  return [...new Set(line.split(/,|;|\band\b/i).map(item => clean(item)).filter(item => item.length >= 1 && item.length <= 40))].slice(0, 15);
}
// Does the post ask for an application at this address? Code reads the sentence around the address: "Send your resume
// to …", "Apply: share your CV at …". A sentence about queries or help is not an application.
const APPLY_WORDS = /\b(?:send|share|mail|e-?mail|submit|forward|drop|apply|applications?|resumes?|cvs?|profiles?)\b/i;
const QUERY_WORDS = /\b(?:quer(?:y|ies)|questions?|doubts?|clarifications?|help ?desk|support|grievances?|unsubscribe)\b/i;
export function asksByEmail(text, email) {
  const source = String(text || ''), at = source.toLowerCase().lastIndexOf(String(email || '').toLowerCase());
  if (!email || at < 0) return false;
  const before = source.slice(0, at), after = source.slice(at + email.length);
  const start = Math.max(before.lastIndexOf('\n'), before.search(/[.!?]\s[^.!?\n]*$/));
  const sentence = before.slice(start + 1) + email + after.split(/\n|[.!?](?:\s|$)/)[0];
  return APPLY_WORDS.test(sentence) && !QUERY_WORDS.test(sentence);
}
export function postFields(text) {
  const source = String(text || '').replace(/\r/g, '');
  let company = companyName(clean(labelled(source, 'company'))), role = roleName(clean(labelled(source, 'role')));
  const eligibility = clean(labelled(source, 'eligibility')).slice(0, 200);
  const first = (pattern, pick) => { const match = source.match(pattern); return match ? pick(match) : null; };
  const forms = [
    // Acme Labs | ML Intern   (a heading line, or a table row from a spreadsheet)
    () => first(new RegExp(`${LEAD}([^|\\t\\n]{2,80}?)[ \\t]*[|\\t][ \\t]*([^|\\t\\n]{2,90}?)[ \\t]*(?:[|\\t][^\\n]*)?(?=\\n|$)`, 'i'), m => ({ company: m[1], role: m[2] })),
    // Acme Labs is hiring a ML Intern.   /   Acme Labs is looking for an ML Intern
    () => first(/(?:^|\n|\.\s)[ \t]*([A-Z][\w&.,'’ -]{1,70}?)\s+(?:is|are)\s+(?:hiring|looking for|recruiting|inviting applications for)\s+(?:an?\s+|the\s+|for\s+(?:an?\s+|the\s+)?)?([^.\n]{2,90}?)(?:\s+(?:role|position|post))?\s*(?:[.,;]|\n|$)/, m => ({ company: m[1], role: m[2] })),
    // (1) ML Intern at Acme Labs   /   ML Intern - Acme Labs on a numbered heading line
    () => first(new RegExp(`${LEAD}([^\\n]{2,80}?)\\s+(?:at|with|@)\\s+([A-Z][^\\n]{1,70}?)[ \\t]*(?=\\n|$)`, ''), m => ({ role: m[1], company: m[2] })),
  ];
  for (const form of forms) {
    if (company && role) break;
    const found = form();
    if (!found) continue;
    // A slogan ("We're Hiring") or praise ("talented") is neither a company nor a role.
    const [c, r] = [companyName(clean(found.company)), roleName(clean(found.role))];
    if (!plausible(c) || !plausible(r)) continue;
    // A label word on its own ("Company", "Role") is a header row, not a post.
    if (/^(?:company|organi[sz]ation|employer|role|position|designation|s\.?\s?no\.?)$/i.test(c) || /^(?:role|position|designation|company)$/i.test(r)) continue;
    company ||= c; role ||= r;
  }
  return { company: plausible(company) ? company : '', role: plausible(role) ? role : '', eligibility };
}
