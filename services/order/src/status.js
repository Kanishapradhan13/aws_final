'use strict';

/** Order statuses in the only order they may happen. */
const STATUSES = ['Placed', 'Preparing', 'Ready', 'Collected'];

/** Statuses that count towards a student's open order limit. */
const OPEN_STATUSES = ['Placed', 'Preparing', 'Ready'];

const MAX_OPEN_ORDERS = 3;

/** The status an order must be in to move to `next`, or undefined for the first one. */
function previousStatus(next) {
  return STATUSES[STATUSES.indexOf(next) - 1];
}

module.exports = { STATUSES, OPEN_STATUSES, MAX_OPEN_ORDERS, previousStatus };
