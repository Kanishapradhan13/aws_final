/** WebSocket $connect: remember who is on this connection. */
import { PutCommand } from '@aws-sdk/lib-dynamodb';
import { createDb } from '../shared/db.mjs';
import { createLogger } from '../shared/log.mjs';

export const CONNECTION_TTL_SECONDS = 2 * 60 * 60;

export function createHandler({
  env = process.env,
  db = createDb(),
  now = () => Date.now(),
  logger = createLogger('ws-connect'),
} = {}) {
  return async (event) => {
    const { connectionId, authorizer } = event.requestContext ?? {};
    const { userId, role } = authorizer ?? {};
    if (!connectionId || !userId || !role) {
      logger.warn('connect without identity', { connectionId });
      return { statusCode: 401 };
    }
    // A database error is thrown, which refuses the connection and counts as a Lambda error.
    await db.send(new PutCommand({
      TableName: env.CONNECTIONS_TABLE || 'cafe-connections',
      Item: {
        connectionId,
        userId,
        role,
        expiresAt: Math.floor(now() / 1000) + CONNECTION_TTL_SECONDS,
      },
    }));
    logger.info('connected', { connectionId, userId, role });
    return { statusCode: 200 };
  };
}

export const handler = createHandler();
