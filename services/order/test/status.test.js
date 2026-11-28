'use strict';

const request = require('supertest');
const { fakeDb, buildApp, staff } = require('./helpers');

const patch = (app, status) =>
  request(app).patch('/api/orders/o1/status').set(staff).send({ status });

/** A mocked table holding one order that honours the condition expression. */
function dbWithOrder(current) {
  return fakeDb({
    overrides: {
      UpdateCommand: (input) => {
        const values = input.ExpressionAttributeValues;
        if (current !== values[':previous']) {
          const err = new Error('The conditional request failed');
          err.name = 'ConditionalCheckFailedException';
          if (current) err.Item = { status: { S: current } };
          throw err;
        }
        return { Attributes: { orderId: 'o1', status: values[':next'] } };
      },
    },
  });
}

const STATUSES = ['Placed', 'Preparing', 'Ready', 'Collected'];
const allowed = { Placed: 'Preparing', Preparing: 'Ready', Ready: 'Collected' };
const pairs = STATUSES.flatMap((from) =>
  STATUSES.map((to) => [from, to, allowed[from] === to ? 200 : 409]));

test.each(pairs)('%s to %s gives %i', async (from, to, expected) => {
  const res = await patch(buildApp({ db: dbWithOrder(from) }), to);
  expect(res.status).toBe(expected);
  if (expected === 200) expect(res.body.order.status).toBe(to);
});

test('the step is enforced with a DynamoDB condition expression', async () => {
  const db = dbWithOrder('Preparing');
  await patch(buildApp({ db }), 'Ready');
  const [{ input }] = db.of('UpdateCommand', 'cafe-orders');
  expect(input.ConditionExpression).toBe('#status = :previous');
  expect(input.ExpressionAttributeValues).toEqual({ ':next': 'Ready', ':previous': 'Preparing' });
});

test('an unknown order gives 404', async () => {
  const res = await patch(buildApp({ db: dbWithOrder(undefined) }), 'Preparing');
  expect(res.status).toBe(404);
});

test.each([['Cancelled'], [undefined], [42]])('status %p gives 400', async (status) => {
  const db = dbWithOrder('Placed');
  const res = await patch(buildApp({ db }), status);
  expect(res.status).toBe(400);
  expect(db.send).not.toHaveBeenCalled();
});

test('other database errors are not reported as conflicts', async () => {
  const db = fakeDb({ overrides: { UpdateCommand: () => { throw new Error('boom'); } } });
  const res = await patch(buildApp({ db }), 'Preparing');
  expect(res.status).toBe(500);
});
