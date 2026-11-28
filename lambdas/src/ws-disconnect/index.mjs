/** WebSocket $disconnect: forget the connection. */
import { DeleteCommand } from '@aws-sdk/lib-dynamodb';
import { createDb } from '../shared/db.mjs';
import { createLogger } from '../shared/log.mjs';

export function createHandler({
  env = process.env,
  db = createDb(),
  logger = createLogger('ws-disconnect'),
} = {}) {
  return async (event) => {
    const connectionId = event.requestContext?.connectionId;
    if (!connectionId) return { statusCode: 400 };
    await db.send(new DeleteCommand({
      TableName: env.CONNECTIONS_TABLE || 'cafe-connections',
      Key: { connectionId },
    }));
    logger.info('disconnected', { connectionId });
    return { statusCode: 200 };
  };
}

export const handler = createHandler();
