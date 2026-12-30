import test from 'node:test';
import assert from 'node:assert/strict';
import { eventFromText, deadlineFromText, findDates, toUtc } from '../src/pipeline/dates.mjs';

const sentAt = Date.parse('2026-12-01T04:00:00Z'); // Tuesday 1 December 2026, 09:30 in India
const options = { sentAt, timeZone: 'Asia/Kolkata' };
const event = (text, subject = '', extra = {}) => eventFromText({ subject, text }, { ...options, ...extra });

test('a date in words with a time range in IST', () => {
  const found = event('The technical interview will be held online.\non 7 December 2026 from 10:00 AM IST to 11:00 AM IST');
  assert.equal(found.start, '2026-12-07T04:30:00.000Z');
  assert.equal(found.end, '2026-12-07T05:30:00.000Z');
  assert.equal(found.kind, 'interview');
  assert.equal(found.endAssumed, false);
  assert.equal(found.status, 'scheduled');
  assert.match(found.quote, /7 December 2026 from 10:00 AM IST to 11:00 AM IST/);
});

test('ISO times on Start and End lines', () => {
  const found = event('The online test is scheduled as follows.\nStart: 2026-12-04T11:30:00+05:30\nEnd: 2026-12-04T12:15:00+05:30');
  assert.deepEqual([found.start, found.end, found.kind], ['2026-12-04T06:00:00.000Z', '2026-12-04T06:45:00.000Z', 'test']);
});

test('a postponed event: the new time is the event and the old one is kept', () => {
  const found = event('The Solace Mobility interview planned for 5 December 2026 at 10:00 AM IST has been postponed.\nIt will now be held on 7 December 2026 from 4:00 PM IST to 5:00 PM IST.');
  assert.equal(found.start, '2026-12-07T10:30:00.000Z');
  assert.equal(found.status, 'rescheduled');
  assert.equal(found.previousStart, '2026-12-05T04:30:00.000Z');
  const moved = event('Online test postponed from 8 Dec 10:00 to 10 Dec 14:00.');
  assert.equal(moved.start, '2026-12-10T08:30:00.000Z');
  assert.equal(moved.previousStart, '2026-12-08T04:30:00.000Z');
  assert.equal(moved.status, 'rescheduled');
});

test('no year, no end: the year comes from the sent date and the hour is marked as assumed', () => {
  const found = event('Your interview is on 10th Dec at 2 PM.');
  assert.equal(found.start, '2026-12-10T08:30:00.000Z');
  assert.equal(found.end, '2026-12-10T09:30:00.000Z');
  assert.equal(found.endAssumed, true);
  // A January date in a December email is next year's.
  assert.equal(event('Interview on 5 Jan at 11 AM.').start, '2027-01-05T05:30:00.000Z');
});

test('relative days, weekdays and other formats', () => {
  assert.equal(event('Your interview call is tomorrow at 10:30 am.').start, '2026-12-02T05:00:00.000Z');
  assert.equal(event('The interview will be on Friday, 4 December at 3 p.m.').start, '2026-12-04T09:30:00.000Z');
  assert.equal(event('Interview this Thursday at 11:00 AM').start, '2026-12-03T05:30:00.000Z');
  assert.equal(event('Interview date: 09/12/2026 Time: 14:00 hrs').start, '2026-12-09T08:30:00.000Z');
  assert.equal(event('Your interview is on December 7, 2026 at 3:00 PM PST.').start, '2026-12-07T23:00:00.000Z');
  assert.equal(event('Interview on 2026-12-09 at 15:30.').start, '2026-12-09T10:00:00.000Z');
});

test('AM and PM given once for a range', () => {
  const morning = event('Interview on 9 December 2026, 10:00 to 11:00 AM');
  assert.deepEqual([morning.start, morning.end], ['2026-12-09T04:30:00.000Z', '2026-12-09T05:30:00.000Z']);
  const noon = event('Interview on 9 December 2026, 11:00 to 1:00 PM');
  assert.deepEqual([noon.start, noon.end], ['2026-12-09T05:30:00.000Z', '2026-12-09T07:30:00.000Z']);
});

test('the person\'s own time zone applies when the email names none', () => {
  assert.equal(event('Interview on 7 December 2026 at 10:00', '', { timeZone: 'Europe/London' }).start, '2026-12-07T10:00:00.000Z');
  assert.equal(toUtc({ year: 2026, month: 7, day: 1, hour: 9, minute: 0 }, 'America/New_York'), Date.parse('2026-07-01T13:00:00Z'));
});

test('deadlines are not events', () => {
  const text = 'Please complete the online coding assessment. It must be finished before 5 December 2026 at 11:59 PM IST.';
  assert.equal(event(text), null);
  const deadline = deadlineFromText({ text }, options);
  assert.equal(deadline.at, '2026-12-05T18:29:00.000Z');
  assert.equal(deadline.timeGiven, true);
  const dateOnly = deadlineFromText({ text: 'The examination fee must be paid by 10 December 2026.' }, options);
  assert.equal(dateOnly.at, '2026-12-10T18:29:00.000Z');
  assert.equal(dateOnly.timeGiven, false);
});

test('a cancellation, several possible times and dates without a time', () => {
  const cancelled = event('We regret to inform you that Northwind Analytics has cancelled its campus drive.');
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(cancelled.start, undefined);
  const unclear = event('Interview slots: 9 December 2026 at 10:00 AM or 9 December 2026 at 2:00 PM.');
  assert.equal(unclear.status, 'unclear');
  assert.equal(unclear.options.length, 2);
  assert.equal(event('The end-semester examinations begin on 15 December 2026.'), null);
});

test('things that are not dates', () => {
  assert.deepEqual(findDates('Students with CGPA 7.0 and above may apply. Top 10 may join.', options), []);
  // An event that was over before the email was sent is not planned.
  assert.equal(event('The interview was held on 20 November 2026 at 10:00 AM.'), null);
  // No kind of event: a water cut is not an interview.
  assert.equal(event('Water supply will be interrupted on 5 December 2026 from 10 AM to 1 PM.'), null);
});

test('a postponement that names only the new time is still a change', () => {
  const moved = eventFromText({ subject: 'Acme online test postponed', text: 'The Acme online test is postponed to 9 December 2026, 10 AM IST.' }, { sentAt: Date.parse('2026-12-06T02:00:00Z') });
  assert.equal(moved.status, 'rescheduled');
  assert.equal(moved.previousStart, null);
  assert.equal(moved.start, '2026-12-09T04:30:00.000Z');
  const fresh = eventFromText({ subject: 'Acme: online test', text: 'The Acme online test is on 9 December 2026, 10 AM IST. The venue has changed.' }, { sentAt: Date.parse('2026-12-06T02:00:00Z') });
  assert.equal(fresh.status, 'scheduled', 'a changed venue is not a new time');
});

test('two days for one round is a choice, and a selection round is an event', () => {
  const sentAt = Date.parse('2026-12-07T05:00:00Z');
  const split = eventFromText({ subject: 'Update: Contoso next round of selection process is scheduled on 10th & 11th December 2026 by 9.30 am, Room 12', text: '' }, { sentAt });
  assert.equal(split.status, 'unclear');
  assert.deepEqual(split.options.map(option => option.start), ['2026-12-10T04:00:00.000Z', '2026-12-11T04:00:00.000Z']);
  const round = eventFromText({ subject: 'Northwind Gas next round of selection process is scheduled on 9th December 2026 by 8.30 am at the main campus', text: '' }, { sentAt });
  assert.equal(round.kind, 'round');
  assert.equal(round.start, '2026-12-09T03:00:00.000Z');
});

// The email was sent on Tuesday 1 December 2026: Friday is the 4th, Saturday the 5th, Monday the 7th.
const starts = text => { const found = event(text); return found?.status === 'unclear' ? found.options.map(option => option.start) : found?.start ? `only ${found.start}` : found; };
const FRIDAY_2PM = '2026-12-04T08:30:00.000Z', SATURDAY_11AM = '2026-12-05T05:30:00.000Z', FRIDAY_11AM = '2026-12-04T05:30:00.000Z';

test('two weekdays offered as a choice are both found, however they are written', () => {
  for (const text of [
    'Your interview can be on Friday 2 pm or Saturday 11 am.',
    'We can offer an interview either Friday 2 pm or Saturday 11 am.',
    'Interview slots: Friday, 2:00 PM or Saturday, 11:00 AM.',
    'Your interview is on Friday at 2 pm IST, or Saturday at 11 am IST.',
    'Interview on Friday from 2 pm to 3 pm or Saturday from 11 am to 12 pm.',
    'Interview: Fri 2 pm or Sat 11 am, as you like.',
    'Your interview can be on Friday 2 pm or\nSaturday 11 am.',
    'Your interview is on Friday 2 pm and Saturday 11 am.',
    'Your interview can be on Friday 2 pm or on Saturday 11 am.',
    'Your interview can be either Friday 2 pm or this Saturday 11 am.',
    'Your interview can be on 4 December 2 pm or Saturday 11 am.',
    // The time may also stand before its day.
    'Your interview can be at 2 pm on Friday or 11 am on Saturday.',
    'Your interview can be at 2 pm on Friday or 11 am Saturday.',
    'We can offer an interview at 2 pm Friday or 11 am Saturday.',
  ]) assert.deepEqual(starts(text), [FRIDAY_2PM, SATURDAY_11AM], text);
});

test('days that share one time are a choice too', () => {
  for (const text of [
    'Your interview can be on Friday or Saturday at 11 am.',
    'Your interview can be either Friday or Saturday at 11 am.',
    'Your interview can be at 11 am on Friday or Saturday.',
    'Your interview can be on 4 December or 5 December at 11 am.',
  ]) assert.deepEqual(starts(text), [FRIDAY_11AM, SATURDAY_11AM], text);
  assert.deepEqual(starts('Your interview can be on Friday, Saturday or Monday at 11 am.'), [FRIDAY_11AM, SATURDAY_11AM, '2026-12-07T05:30:00.000Z']);
});

test('the days of a choice follow each other in the calendar', () => {
  // "next Friday" is the 11th, so the Saturday after it is the 12th.
  assert.deepEqual(starts('Your interview can be next Friday 2 pm or Saturday 11 am.'), ['2026-12-11T08:30:00.000Z', '2026-12-12T05:30:00.000Z']);
  assert.deepEqual(starts('Your interview can be on Monday 2 pm or Friday 11 am.'), ['2026-12-07T08:30:00.000Z', '2026-12-11T05:30:00.000Z']);
  assert.deepEqual(starts('Your interview can be on Friday 2 pm or Friday 4 pm.'), [FRIDAY_2PM, '2026-12-04T10:30:00.000Z']);
  assert.deepEqual(starts('Your interview can be tomorrow 2 pm or Friday 11 am.'), ['2026-12-02T08:30:00.000Z', FRIDAY_11AM]);
});

test('weekdays that offer nothing change nothing', () => {
  const clear = { start: '2026-12-07T04:30:00.000Z' }, interview = 'Your interview is on 7 December 2026 at 10 AM.';
  for (const rest of [
    'Office hours: Monday to Friday, 9 AM to 6 PM.', 'Call us Monday to Friday 9 AM - 6 PM or Saturday 10 AM - 2 PM.', 'We are open Mon-Fri 9 AM to 6 PM, or Sat 10 AM to 1 PM.',
    'Classes run every Friday 2 pm or Saturday 11 am.', 'Monday 9 AM to 6 PM and Saturday 10 AM to 2 PM.', 'Reply by Friday 5 pm or Saturday 11 am at the latest.',
    'Send your papers by 5 pm Friday or 11 am Saturday.', 'We answer on Mondays or Fridays.', 'Bring your ID on Friday or Saturday.',
  ]) assert.equal(event(`${interview}\n${rest}`)?.start, clear.start, rest);
  // A weekday that only names the date beside it is not a second day.
  assert.equal(starts('Your interview is on 4 December, Friday, at 2 pm.'), `only ${FRIDAY_2PM}`);
  assert.equal(starts('Your interview is tomorrow, Wednesday, at 2 pm.'), 'only 2026-12-02T08:30:00.000Z');
  assert.equal(starts('Your interview is on Friday 2 pm.'), `only ${FRIDAY_2PM}`);
  assert.equal(starts('Your interview is on Friday 2 pm and Saturday is a holiday.'), `only ${FRIDAY_2PM}`);
  assert.equal(starts('Working days are Monday to Friday, 9 AM to 6 PM. An interview will follow.'), null);
  assert.equal(starts('Instead of Friday 2 pm or Saturday 11 am, your interview is on Monday 3 pm.'), 'only 2026-12-07T09:30:00.000Z');
  // A deadline stays a deadline.
  assert.equal(deadlineFromText({ text: 'Apply before 4 December 5 pm or Saturday 11 am.' }, options).at, '2026-12-04T11:30:00.000Z');
  assert.equal(event('Take the online test before 4 December 5 pm or Saturday 11 am.'), null);
});

test('a text full of weekdays is read quickly', () => {
  const started = performance.now();
  assert.equal(event(`Interview: ${'Friday 2 pm or Saturday 11 am, '.repeat(4000)}`), null);
  assert.ok(performance.now() - started < 2000);
});
