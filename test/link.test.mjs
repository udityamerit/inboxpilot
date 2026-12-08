import test from 'node:test';
import assert from 'node:assert/strict';
import { companyKey, sameCompany, earlierEvents } from '../src/pipeline/link.mjs';

test('company names match without their legal form, and one name may start the other', () => {
  assert.equal(companyKey('Acme Labs Pvt. Ltd.'), 'acme');
  assert.equal(companyKey('Zenith Foods'), 'zenith foods');
  assert.ok(sameCompany('Acme', 'ACME Technologies'));
  assert.ok(sameCompany('Zenith', 'Zenith Foods'));
  assert.ok(!sameCompany('Tata Steel', 'Tata Motors'));
  assert.ok(!sameCompany('', 'Acme'));
});

const event = (id, company, start, kind = 'test', receivedAt = '2026-12-01T00:00:00Z') => ({ id, company, receivedAt, event: { start, end: new Date(+new Date(start) + 3600000).toISOString(), kind, status: 'scheduled' } });
test('a change finds the event at the time it names, then on the day it names, then the company\'s upcoming one', () => {
  const alerts = [event('a', 'Acme', '2026-12-09T04:30:00Z'), event('b', 'Acme', '2026-12-10T04:30:00Z'), event('c', 'Acme', '2026-12-10T08:30:00Z', 'interview'), event('d', 'Orbit', '2026-12-09T04:30:00Z')];
  const change = extra => ({ id: 'n', company: 'Acme Labs', receivedAt: '2026-12-06T00:00:00Z', subject: 'Acme test postponed', change: { status: 'rescheduled', kind: 'test', previousStart: null, previousDate: null, ...extra } });
  assert.deepEqual(earlierEvents(alerts, change({ previousStart: '2026-12-09T04:30:00.000Z' })).targets.map(item => item.id), ['a']);
  assert.deepEqual(earlierEvents(alerts, change({ previousDate: { year: 2026, month: 12, day: 10 } })).targets.map(item => item.id), ['b'], 'an interview the same day is a different event');
  assert.deepEqual(earlierEvents(alerts, change({})).targets.map(item => item.id).sort(), ['a', 'b']);
  // An event already over, or one already moved, is not changed again.
  assert.deepEqual(earlierEvents([{ ...alerts[0], event: { ...alerts[0].event, status: 'moved' } }], change({})).targets, []);
  assert.deepEqual(earlierEvents(alerts, { ...change({}), receivedAt: '2026-12-11T00:00:00Z' }).targets, []);
});
