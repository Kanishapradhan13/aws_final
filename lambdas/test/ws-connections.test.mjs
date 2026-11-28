import { createHandler as connect } from '../src/ws-connect/index.mjs';
import { createHandler as disconnect } from '../src/ws-disconnect/index.mjs';
import { fakeClient, silentLogger } from './helpers.mjs';

const requestContext = { connectionId: 'c1', authorizer: { userId: 'u1', role: 'student' } };
const fail = () => { throw new Error('table is down'); };

describe('ws-connect', () => {
  const build = (db) => connect({
    env: {}, db, logger: silentLogger, now: () => Date.parse('2026-11-28T10:00:00.900Z'),
  });

  test('saves the connection with a 2 hour expiry in epoch seconds', async () => {
    const db = fakeClient();
    await expect(build(db)({ requestContext })).resolves.toEqual({ statusCode: 200 });
    expect(db.calls).toEqual([{
      type: 'PutCommand',
      input: {
        TableName: 'cafe-connections',
        Item: {
          connectionId: 'c1',
          userId: 'u1',
          role: 'student',
          expiresAt: Date.parse('2026-11-28T12:00:00Z') / 1000,
        },
      },
    }]);
  });

  test.each([
    [{}],
    [{ connectionId: 'c1' }],
    [{ connectionId: 'c1', authorizer: { userId: 'u1' } }],
    [{ authorizer: requestContext.authorizer }],
  ])('refuses %j and writes nothing', async (context) => {
    const db = fakeClient();
    await expect(build(db)({ requestContext: context })).resolves.toEqual({ statusCode: 401 });
    expect(db.calls).toHaveLength(0);
  });

  test('throws when the write fails', async () => {
    await expect(build(fakeClient({ PutCommand: fail }))({ requestContext }))
      .rejects.toThrow('table is down');
  });
});

describe('ws-disconnect', () => {
  const build = (db) => disconnect({
    env: { CONNECTIONS_TABLE: 'cafe-connections' }, db, logger: silentLogger,
  });

  test('deletes the row', async () => {
    const db = fakeClient();
    await expect(build(db)({ requestContext })).resolves.toEqual({ statusCode: 200 });
    expect(db.of('DeleteCommand')[0].input).toEqual({
      TableName: 'cafe-connections', Key: { connectionId: 'c1' },
    });
  });

  test('ignores an event without a connection id', async () => {
    const db = fakeClient();
    await expect(build(db)({})).resolves.toEqual({ statusCode: 400 });
    expect(db.calls).toHaveLength(0);
  });

  test('throws when the delete fails', async () => {
    await expect(build(fakeClient({ DeleteCommand: fail }))({ requestContext }))
      .rejects.toThrow('table is down');
  });
});
