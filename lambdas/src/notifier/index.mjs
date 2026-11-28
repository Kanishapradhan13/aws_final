/** Push order changes from the cafe-notify.fifo queue to open WebSockets. */
import {
  ApiGatewayManagementApiClient,
  PostToConnectionCommand,
} from '@aws-sdk/client-apigatewaymanagementapi';
import { DeleteCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { unmarshall } from '@aws-sdk/util-dynamodb';
import { createDb } from '../shared/db.mjs';
import { requireEnv } from '../shared/env.mjs';
import { createLogger } from '../shared/log.mjs';

function defaultGateway(env) {
  // The management API is HTTPS even when the endpoint is given as the wss:// URL.
  const endpoint = requireEnv(env, 'WS_ENDPOINT').replace(/^wss:/, 'https:');
  return new ApiGatewayManagementApiClient({ endpoint });
}

/**
 * Turn one DynamoDB Streams record into the message to send, or null when the
 * change is of no interest to browsers.
 */
export function toNotification(record) {
  const { eventName, dynamodb } = record ?? {};
  if (!eventName) throw new Error('Not a stream record');
  if (eventName !== 'INSERT' && eventName !== 'MODIFY') return null;
  if (!dynamodb?.NewImage) throw new Error('Stream record has no NewImage');

  const order = unmarshall(dynamodb.NewImage);
  if (eventName === 'INSERT') return { type: 'order.created', order, toStudent: false };

  if (!dynamodb.OldImage) throw new Error('Stream record has no OldImage');
  if (unmarshall(dynamodb.OldImage).status === order.status) return null;
  return { type: 'order.status', order, toStudent: true };
}

export function createHandler({
  env = process.env,
  db = createDb(),
  createGateway = defaultGateway,
  logger = createLogger('notifier'),
} = {}) {
  let gateway;
  const table = () => env.CONNECTIONS_TABLE || 'cafe-connections';

  async function connectionIds(index, attribute, value) {
    const ids = [];
    let startKey;
    do {
      const page = await db.send(new QueryCommand({
        TableName: table(),
        IndexName: index,
        KeyConditionExpression: '#key = :value',
        ExpressionAttributeNames: { '#key': attribute },
        ExpressionAttributeValues: { ':value': value },
        ExclusiveStartKey: startKey,
      }));
      ids.push(...(page.Items ?? []).map((i) => i.connectionId));
      startKey = page.LastEvaluatedKey;
    } while (startKey);
    return ids;
  }

  async function send(connectionId, data) {
    try {
      await gateway.send(new PostToConnectionCommand({ ConnectionId: connectionId, Data: data }));
    } catch (err) {
      if (err.name !== 'GoneException' && err.$metadata?.httpStatusCode !== 410) throw err;
      await db.send(new DeleteCommand({ TableName: table(), Key: { connectionId } }));
      logger.info('removed gone connection', { connectionId });
    }
  }

  async function deliver(record) {
    const notification = toNotification(record);
    if (!notification) return;
    const { type, order, toStudent } = notification;

    const lookups = [connectionIds('byRole', 'role', 'staff')];
    if (toStudent) lookups.push(connectionIds('byUser', 'userId', order.studentId));
    // A set, so that a staff member who ordered is told once.
    const ids = [...new Set((await Promise.all(lookups)).flat())];

    gateway ??= createGateway(env);
    const data = JSON.stringify({ type, order });
    // Try everyone before failing, so one bad connection does not starve the rest.
    const results = await Promise.allSettled(ids.map((id) => send(id, data)));
    const failed = results.filter((r) => r.status === 'rejected');
    if (failed.length) {
      throw new Error(`${failed.length} of ${ids.length} sends failed: ${failed[0].reason.name}`);
    }
    logger.info('notified', { type, orderId: order.orderId, connections: ids.length });
  }

  return async (event) => {
    const batchItemFailures = [];
    // Message groups (one per order) that already have a failure in this batch.
    const blocked = new Set();

    // One at a time: messages in a FIFO group must be handled in order.
    for (const message of event.Records ?? []) {
      const group = message.attributes?.MessageGroupId;
      if (group && blocked.has(group)) {
        // Sending this now would overtake the failed message, so retry it too.
        batchItemFailures.push({ itemIdentifier: message.messageId });
        continue;
      }
      try {
        // EventBridge Pipes may deliver one record or a list of them.
        for (const record of [JSON.parse(message.body)].flat()) await deliver(record);
      } catch (err) {
        // The body is not logged: it holds student details.
        const reason = err instanceof SyntaxError ? 'body is not valid JSON' : err.message;
        logger.error('message failed', { messageId: message.messageId, reason });
        if (group) blocked.add(group);
        batchItemFailures.push({ itemIdentifier: message.messageId });
      }
    }
    return { batchItemFailures };
  };
}

export const handler = createHandler();
