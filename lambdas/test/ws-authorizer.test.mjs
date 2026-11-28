import { jest } from '@jest/globals';
import { createHandler } from '../src/ws-authorizer/index.mjs';
import { namedError, recordingLogger } from './helpers.mjs';

const methodArn = 'arn:aws:execute-api:us-east-1:111111111111:abc/prod/$connect';
const event = (token = 'secret.token.value') => ({
  methodArn,
  queryStringParameters: token === null ? null : { token },
});

function setup(verify, env = {}) {
  const logger = recordingLogger();
  const createVerifier = jest.fn(() => ({ verify }));
  return { logger, createVerifier, handler: createHandler({ env, createVerifier, logger }) };
}

test.each([
  [['staff'], 'staff'],
  [['students', 'staff'], 'staff'],
  [['staff-intern'], 'student'],
  [[], 'student'],
  [undefined, 'student'],
])('groups %j give the role %s', async (groups, role) => {
  const { handler } = setup(async () => ({ sub: 'user-1', 'cognito:groups': groups }));
  await expect(handler(event())).resolves.toEqual({
    principalId: 'user-1',
    policyDocument: {
      Version: '2012-10-17',
      Statement: [{ Action: 'execute-api:Invoke', Effect: 'Allow', Resource: methodArn }],
    },
    context: { userId: 'user-1', role },
  });
});

test('verifies the token from the query string and reuses the verifier', async () => {
  const verify = jest.fn(async () => ({ sub: 'u' }));
  const { handler, createVerifier } = setup(verify);
  await handler(event('one'));
  await handler(event('two'));
  expect(verify.mock.calls).toEqual([['one'], ['two']]);
  expect(createVerifier).toHaveBeenCalledTimes(1);
});

const effect = (result) => result.policyDocument.Statement[0].Effect;

test('denies a bad token without logging it', async () => {
  const { handler, logger } = setup(async () => {
    throw namedError('JwtExpiredError', { message: 'expired secret.token.value' });
  });
  const result = await handler(event());
  expect(effect(result)).toBe('Deny');
  expect(result.context).toBeUndefined();
  expect(logger.lines.join()).toContain('JwtExpiredError');
  expect(logger.lines.join()).not.toContain('secret');
});

test.each([[null], ['']])('denies a missing token (%j)', async (token) => {
  const verify = jest.fn();
  const { handler } = setup(verify);
  expect(effect(await handler(event(token)))).toBe('Deny');
  expect(verify).not.toHaveBeenCalled();
});

test('denies when the pool settings are missing', async () => {
  const handler = createHandler({ env: {}, logger: recordingLogger() });
  expect(effect(await handler(event()))).toBe('Deny');
});

test('the real verifier denies a forged token without calling AWS', async () => {
  const env = { USER_POOL_ID: 'us-east-1_abcdefghi', CLIENT_ID: 'client' };
  const handler = createHandler({ env, logger: recordingLogger() });
  expect(effect(await handler(event('not-a-jwt')))).toBe('Deny');
});
