/** Daily sales summary, run by EventBridge Scheduler at 8 pm Asia/Thimphu. */
import { PublishCommand, SNSClient } from '@aws-sdk/client-sns';
import { PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { thimphuDate } from '../shared/dates.mjs';
import { createDb } from '../shared/db.mjs';
import { requireEnv } from '../shared/env.mjs';
import { createLogger } from '../shared/log.mjs';
import { formatSummary, summarise } from './report.mjs';

/** event.date overrides today, for manual runs. It must be a real YYYY-MM-DD date. */
function reportDate(event, now) {
  const date = event?.date;
  if (date === undefined) return thimphuDate(now);
  const parsed = new Date(`${date}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsed.getTime())
      || !parsed.toISOString().startsWith(date)) {
    throw new Error('event.date must be a date written as YYYY-MM-DD');
  }
  return date;
}

export function createHandler({
  env = process.env,
  db = createDb(),
  sns = new SNSClient({}),
  now = () => new Date(),
  logger = createLogger('summary'),
} = {}) {
  async function ordersOn(date) {
    const orders = [];
    let startKey;
    do {
      const page = await db.send(new QueryCommand({
        TableName: env.ORDERS_TABLE || 'cafe-orders',
        IndexName: 'byDate',
        KeyConditionExpression: 'orderDate = :date',
        ExpressionAttributeValues: { ':date': date },
        ExclusiveStartKey: startKey,
      }));
      orders.push(...(page.Items ?? []));
      startKey = page.LastEvaluatedKey;
    } while (startKey);
    return orders;
  }

  // Errors are thrown so that they show up in the Lambda error alarm.
  return async (event) => {
    const topicArn = requireEnv(env, 'TOPIC_ARN');
    const generatedAt = now();
    const date = reportDate(event, generatedAt);
    const summary = summarise(date, await ordersOn(date));

    await db.send(new PutCommand({
      TableName: env.SUMMARIES_TABLE || 'cafe-summaries',
      Item: { summaryId: `DATE#${date}`, ...summary, generatedAt: generatedAt.toISOString() },
    }));
    await sns.send(new PublishCommand({
      TopicArn: topicArn,
      Subject: `Cafe daily summary ${date}`,
      Message: formatSummary(summary),
    }));

    logger.info('summary sent', { date, totalOrders: summary.totalOrders });
    return summary;
  };
}

export const handler = createHandler();
