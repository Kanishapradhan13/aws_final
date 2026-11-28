'use strict';

const { thimphuDate } = require('../src/dates');
const { formatPickupCode } = require('../src/orders');

test.each([[1, 'A-001'], [47, 'A-047'], [999, 'A-999'], [1000, 'A-1000']])(
  'pickup number %i is formatted as %s', (n, code) => {
    expect(formatPickupCode(n)).toBe(code);
  },
);

test.each([
  ['2026-11-28T17:59:59Z', '2026-11-28'],
  ['2026-11-28T18:00:00Z', '2026-11-29'],
  ['2026-12-31T18:30:00Z', '2027-01-01'],
])('%s is %s in Thimphu', (instant, date) => {
  expect(thimphuDate(new Date(instant))).toBe(date);
});
