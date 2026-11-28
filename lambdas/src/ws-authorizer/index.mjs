/** REQUEST authorizer for the WebSocket $connect route. */
import { CognitoJwtVerifier } from 'aws-jwt-verify';
import { requireEnv } from '../shared/env.mjs';
import { createLogger } from '../shared/log.mjs';

function policy(principalId, effect, resource, context) {
  return {
    principalId,
    policyDocument: {
      Version: '2012-10-17',
      Statement: [{ Action: 'execute-api:Invoke', Effect: effect, Resource: resource }],
    },
    ...(context && { context }),
  };
}

function defaultVerifier(env) {
  return CognitoJwtVerifier.create({
    userPoolId: requireEnv(env, 'USER_POOL_ID'),
    clientId: requireEnv(env, 'CLIENT_ID'),
    tokenUse: 'id',
  });
}

export function createHandler({
  env = process.env,
  createVerifier = defaultVerifier,
  logger = createLogger('ws-authorizer'),
} = {}) {
  // Kept between invocations so the Cognito public keys are cached.
  let verifier;

  return async (event) => {
    try {
      const token = event.queryStringParameters?.token;
      if (!token) throw new Error('no token');
      verifier ??= createVerifier(env);
      const claims = await verifier.verify(token);
      const staffGroup = env.STAFF_GROUP || 'staff';
      const role = claims['cognito:groups']?.includes(staffGroup) ? 'staff' : 'student';
      return policy(claims.sub, 'Allow', event.methodArn, { userId: claims.sub, role });
    } catch (err) {
      // Only the error type is logged: messages can quote parts of the token.
      logger.warn('connection denied', { reason: err.name });
      return policy('anonymous', 'Deny', event.methodArn || '*');
    }
  };
}

export const handler = createHandler();
