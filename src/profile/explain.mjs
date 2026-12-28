// How the fit score comes about, in plain words: the rule for every job, and the numbers of one job. The same weights as
// fitScore (match.mjs); test/fit-explain.test.mjs keeps the two together.
import { jobsIn } from '../agent/jobs.mjs';
import { sameCompany } from '../pipeline/link.mjs';
import { hubOf } from './hub.mjs';
import { roleMatch, skillCoverage } from './match.mjs';

export const FIT_PARTS = { skills: 50, work: 25, role: 25 };
export const FIT_BANDS = { strong: [70, 100], some: [45, 80], none: [0, 45] };
const JUDGED = { strong: 'a strong match', some: 'some match', none: 'no match' };
const and = list => list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`;
const name = job => [job.role, job.company].filter(Boolean).join(' at ') || 'this job';

export function fitRules(profile) {
  const { minFit, askMinFit } = hubOf(profile).preferences;
  return [
    { title: '1. The model reads the job and judges it', lines: [`Strong match: the score lies between ${FIT_BANDS.strong.join(' and ')}.`, `Some match: between ${FIT_BANDS.some.join(' and ')}.`, `No match: between ${FIT_BANDS.none.join(' and ')}.`] },
    { title: '2. Fixed rules place it inside that range', lines: [`Skills, ${FIT_PARTS.skills}%: how many of the skills the job asks for are in your profile.`, `Your work, ${FIT_PARTS.work}%: how close the job is to your own projects and experience.`, `Role, ${FIT_PARTS.role}%: full marks when it is one of your target roles, half for a related field.`, 'When an email says nothing about one of these, its share goes to the others.'] },
    { title: '3. What the number means', lines: ['75 to 100 is a strong fit, 50 to 74 a partial fit, below 50 a weak fit.', `Automatic sending needs ${minFit} or more.`, askMinFit ? `Ask leaves out jobs below ${askMinFit}.` : 'Ask shows every job, whatever its fit. You can set a lowest fit under Profile & resumes.'] },
    { title: 'What raises it', lines: ['Add the skills you really have, your projects, and the roles you aim for.', 'Eligibility (CGPA, batch, branch) is checked apart from the fit and never hidden in the number.'] },
  ];
}

// One job's score, part by part. Jobs read by an older version kept only their skills: the rest is worked out again.
export function explainJob(job, profile) {
  const { match } = job;
  if (!match || !Number.isFinite(match.score)) return null;
  const coverage = skillCoverage([...(match.matched || []), ...(match.missing || [])], profile), parts = match.parts || { label: '', skills: coverage.share === null ? null : Math.round(coverage.share * 100), work: null, role: Math.round(roleMatch(job.role, profile) * 100) };
  const lines = [];
  if (parts.label) lines.push(`The model judged it ${JUDGED[parts.label]}, so the score lies between ${FIT_BANDS[parts.label].join(' and ')}.`);
  lines.push(parts.skills === null ? 'Skills: the email names none, so their share went to the other parts.' : `Skills (${FIT_PARTS.skills}%): ${parts.skills}% covered.${match.matched?.length ? ` You have ${and(match.matched)}.` : ''}${match.missing?.length ? ` Missing: ${and(match.missing)}.` : ''}`);
  if (parts.work !== null && parts.work !== undefined) lines.push(`Your work (${FIT_PARTS.work}%): ${parts.work}% close.${match.cited?.length ? ` Closest: ${and(match.cited.map(item => item.name))}.` : ''}`);
  lines.push(`Role (${FIT_PARTS.role}%): ${parts.role >= 100 ? 'one of your target roles' : parts.role > 0 ? 'a field related to your target roles' : 'not among your target roles'}.`);
  return { title: `${name(job)}: ${match.score}`, lines, alertId: job.alertId };
}

// The answer in Ask: the rule, or why the jobs of one company got their scores.
export function explainFit(state, company = '') {
  if (company) {
    const cards = jobsIn(state).filter(job => sameCompany(job.company, company)).map(job => explainJob(job, state.profile)).filter(Boolean).slice(0, 5);
    if (cards.length) return { topic: 'fit', text: cards.length === 1 ? 'This is how that score came about.' : `${company} has ${cards.length} scored jobs. This is how each score came about.`, cards, page: 'profile', pageName: 'Profile & resumes' };
    return { topic: 'fit', text: `InboxPilot has no scored job from ${company}. This is how every score comes about.`, cards: fitRules(state.profile), page: 'profile', pageName: 'Profile & resumes' };
  }
  return { topic: 'fit', text: 'The fit score says how well a job matches your profile, from 0 to 100. The model judges the job, and fixed rules set the exact number.', cards: fitRules(state.profile), page: 'profile', pageName: 'Profile & resumes' };
}
