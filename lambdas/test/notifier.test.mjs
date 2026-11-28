import { marshall } from '@aws-sdk/util-dynamodb';
import { createHandler } from '../src/notifier/index.mjs';
import { fakeClient, namedError, recordingLogger } from './helpers.mjs';

const order = {
  orderId: 'o1',
  studentId: 'stu',
  studentEmail: 'stu@rub.edu.bt',
  pickupCode: 'A-001',
  status: 'Placed',
  totalNu: 80,
  items: [{ itemId: 'suja', name: 'Suja', qty: 4, priceNu: 20 }],
};
const insert = { eventName: 'INSERT', dynamodb: { NewImage: marshall(order) } };
const modify = (from, to, extra = {}) => ({
  eventName: 'MODIFY',
  dynamodb: {
    OldImage: marshall({ ...order, status: from }),
    NewImage: marshall({ ...order, ...extra, status: to }),
  },
});
const message = (messageId, body, group = 'o1') => ({
  messageId,
  body: typeof body === 'string' ? body : JSON.stringify(body),
  attributes: { MessageGroupId: group },
});

function setup({ staff = ['staff-1', 'staff-2'], student = ['stu-1'], post, query } = {}) {
  const logger = recordingLogger();
  const db = fakeClient({
    QueryCommand: query ?? ((input) => ({
      Items: (input.IndexName === 'byRole' ? staff : student).map((connectionId) => ({ connectionId })),
    })),
  });
  const gateway = fakeClient({ PostToConnectionCommand: post ?? (() => ({})) });
  const handler = createHandler({ env: {}, db, createGateway: () => gateway, logger });
  const run = (...records) => handler({ Records: records });
  const sent = () => gateway.calls.map((c) => ({
    to: c.input.ConnectionId, ...JSON.parse(c.input.Data),
  }));
  return { db, gateway, logger, run, sent };
}

test('INSERT sends order.created to staff only', async () => {
  const t = setup();
  await expect(t.run(message('m1', insert))).resolves.toEqual({ batchItemFailures: [] });
  expect(t.sent()).toEqual([
    { to: 'staff-1', type: 'order.created', order },
    { to: 'staff-2', type: 'order.created', order },
  ]);
  expect(t.db.calls.map((c) => c.input.IndexName)).toEqual(['byRole']);
  expect(t.db.calls[0].input.ExpressionAttributeValues).toEqual({ ':value': 'staff' });
});

test('a status change sends order.status to the owner and staff', async () => {
  const t = setup();
  await t.run(message('m1', modify('Preparing', 'Ready')));
  expect(t.sent().map((s) => s.to)).toEqual(['staff-1', 'staff-2', 'stu-1']);
  expect(t.sent()[2]).toMatchObject({ type: 'order.status', order: { status: 'Ready' } });
  const byUser = t.db.calls.find((c) => c.input.IndexName === 'byUser');
  expect(byUser.input.ExpressionAttributeValues).toEqual({ ':value': 'stu' });
});

test('a connection found twice is told once', async () => {
  const t = setup({ staff: ['both'], student: ['both'] });
  await t.run(message('m1', modify('Placed', 'Preparing')));
  expect(t.sent()).toHaveLength(1);
});

test('follows every page of connections', async () => {
  const t = setup({
    query: (input) => (input.ExclusiveStartKey
      ? { Items: [{ connectionId: 'b' }] }
      : { Items: [{ connectionId: 'a' }], LastEvaluatedKey: { connectionId: 'a' } }),
  });
  await t.run(message('m1', insert));
  expect(t.sent().map((s) => s.to)).toEqual(['a', 'b']);
});

test.each([
  ['a change that keeps the status', modify('Ready', 'Ready', { totalNu: 90 })],
  ['a removal', { eventName: 'REMOVE', dynamodb: {} }],
])('ignores %s', async (_label, record) => {
  const t = setup();
  await expect(t.run(message('m1', record))).resolves.toEqual({ batchItemFailures: [] });
  expect(t.gateway.calls).toHaveLength(0);
});

test('accepts a list of records in one message', async () => {
  const t = setup({ staff: ['s'], student: ['u'] });
  await t.run(message('m1', [insert, modify('Placed', 'Preparing')]));
  expect(t.sent().map((s) => s.type)).toEqual(['order.created', 'order.status', 'order.status']);
});

test.each([
  ['by name', namedError('GoneException')],
  ['by status code', namedError('Unknown', { $metadata: { httpStatusCode: 410 } })],
])('deletes a gone connection (%s) and carries on', async (_label, gone) => {
  const t = setup({
    post: (input) => { if (input.ConnectionId === 'staff-1') throw gone; return {}; },
  });
  await expect(t.run(message('m1', insert))).resolves.toEqual({ batchItemFailures: [] });
  expect(t.db.of('DeleteCommand').map((c) => c.input.Key)).toEqual([{ connectionId: 'staff-1' }]);
  expect(t.gateway.calls).toHaveLength(2);
});

test('another send error fails the message after trying every connection', async () => {
  const t = setup({
    post: (input) => {
      if (input.ConnectionId === 'staff-1') throw namedError('LimitExceededException');
      return {};
    },
  });
  await expect(t.run(message('m1', insert))).resolves.toEqual({
    batchItemFailures: [{ itemIdentifier: 'm1' }],
  });
  expect(t.gateway.calls).toHaveLength(2);
  expect(t.db.of('DeleteCommand')).toHaveLength(0);
});

test('only the failed messages are returned', async () => {
  const t = setup();
  const result = await t.run(
    message('good-1', insert, 'a'),
    message('bad-json', '{oops', 'b'),
    message('bad-shape', { hello: 1 }, 'c'),
    message('no-image', { eventName: 'INSERT', dynamodb: {} }, 'd'),
    message('good-2', insert, 'e'),
  );
  expect(result.batchItemFailures.map((f) => f.itemIdentifier))
    .toEqual(['bad-json', 'bad-shape', 'no-image']);
  expect(t.gateway.calls).toHaveLength(4);
});

test('later messages of a failed order wait, other orders carry on', async () => {
  const t = setup();
  const result = await t.run(
    message('a1', '{oops', 'a'),
    message('a2', modify('Preparing', 'Ready'), 'a'),
    message('b1', insert, 'b'),
  );
  expect(result.batchItemFailures.map((f) => f.itemIdentifier)).toEqual(['a1', 'a2']);
  expect(t.sent().map((s) => s.type)).toEqual(['order.created', 'order.created']);
});

test('a failed connection lookup fails the message', async () => {
  const t = setup({ query: () => { throw new Error('throttled'); } });
  await expect(t.run(message('m1', insert))).resolves.toEqual({
    batchItemFailures: [{ itemIdentifier: 'm1' }],
  });
});

test('a missing WS_ENDPOINT fails the message', async () => {
  const handler = createHandler({
    env: {}, db: fakeClient({ QueryCommand: () => ({ Items: [] }) }), logger: recordingLogger(),
  });
  await expect(handler({ Records: [message('m1', insert)] })).resolves.toEqual({
    batchItemFailures: [{ itemIdentifier: 'm1' }],
  });
});

test('logs never contain message bodies', async () => {
  const t = setup();
  await t.run(message('m1', insert), message('m2', 'token=abc.def.ghi stu@rub.edu.bt', 'z'));
  expect(t.logger.lines.join()).not.toMatch(/rub\.edu\.bt|abc\.def/);
});
