import { createHandler } from '../src/summary/index.mjs';
import { formatSummary, summarise } from '../src/summary/report.mjs';
import { fakeClient, silentLogger } from './helpers.mjs';

const line = (itemId, qty) => ({ itemId, name: itemId.toUpperCase(), qty, priceNu: 10 });
const order = (status, totalNu, createdAt, items) => ({ status, totalNu, createdAt, items });

// Thimphu is UTC+6, so 06:xx UTC is the 12:00 hour there.
const ORDERS = [
  order('Collected', 100, '2026-11-28T06:05:00Z', [line('a', 5), line('b', 1)]),
  order('Collected', 50, '2026-11-28T06:50:00Z', [line('c', 4), line('d', 3)]),
  order('Ready', 999, '2026-11-28T03:00:00Z', [line('e', 2), line('f', 1), line('b', 5)]),
];

describe('summarise', () => {
  const summary = summarise('2026-11-28', ORDERS);

  test('counts every order but only collected revenue', () => {
    expect(summary).toMatchObject({ totalOrders: 3, collectedOrders: 2, revenueNu: 150 });
  });

  test('ranks the top 5 items by quantity across orders', () => {
    expect(summary.topItems).toEqual([
      { name: 'B', qty: 6 }, { name: 'A', qty: 5 }, { name: 'C', qty: 4 },
      { name: 'D', qty: 3 }, { name: 'E', qty: 2 },
    ]);
  });

  test('finds the busiest hour in Thimphu time', () => {
    expect(summary.busiestHour).toEqual({ hour: 12, orders: 2 });
  });

  test('gives a tie to the earlier hour', () => {
    const tied = summarise('2026-11-28', [ORDERS[0], ORDERS[2]]);
    expect(tied.busiestHour).toEqual({ hour: 9, orders: 1 });
  });

  test('writes readable text', () => {
    const text = formatSummary(summary);
    expect(text).toContain('Total orders: 3');
    expect(text).toContain('Revenue (collected orders only): Nu 150');
    expect(text).toContain('12:00 to 13:00, 2 orders');
    expect(text).toContain('1. B x 6');
  });

  test('wraps the last hour of the day', () => {
    const late = summarise('d', [order('Placed', 1, '2026-11-28T17:30:00Z', [line('a', 1)])]);
    expect(formatSummary(late)).toContain('23:00 to 00:00, 1 order');
  });
});

describe('handler', () => {
  function setup({ orders = ORDERS, env = { TOPIC_ARN: 'arn:topic' }, snsError, query } = {}) {
    const db = fakeClient({ QueryCommand: query ?? (() => ({ Items: orders })) });
    const sns = fakeClient({
      PublishCommand: () => { if (snsError) throw snsError; return {}; },
    });
    // 20:00 UTC on the 27th is already the 28th in Thimphu.
    const now = () => new Date('2026-11-27T20:00:00Z');
    return { db, sns, run: createHandler({ env, db, sns, now, logger: silentLogger }) };
  }

  test('queries today in Thimphu, saves a DATE# row and publishes', async () => {
    const t = setup();
    const result = await t.run({});
    const query = t.db.of('QueryCommand')[0].input;
    expect(query.IndexName).toBe('byDate');
    expect(query.ExpressionAttributeValues).toEqual({ ':date': '2026-11-28' });
    const put = t.db.of('PutCommand')[0].input;
    expect(put.TableName).toBe('cafe-summaries');
    expect(put.Item).toMatchObject({ summaryId: 'DATE#2026-11-28', ...result });
    expect(t.sns.calls[0].input).toMatchObject({
      TopicArn: 'arn:topic', Subject: 'Cafe daily summary 2026-11-28',
    });
    expect(t.sns.calls[0].input.Message).toContain('Revenue (collected orders only): Nu 150');
  });

  test('event.date overrides today', async () => {
    const t = setup();
    await t.run({ date: '2026-01-05' });
    expect(t.db.of('PutCommand')[0].input.Item.summaryId).toBe('DATE#2026-01-05');
  });

  test('reads every page of orders', async () => {
    const t = setup({
      query: (input) => (input.ExclusiveStartKey
        ? { Items: [ORDERS[1]] }
        : { Items: [ORDERS[0]], LastEvaluatedKey: { orderId: 'x' } }),
    });
    await expect(t.run({})).resolves.toMatchObject({ totalOrders: 2, revenueNu: 150 });
  });

  test('handles a day with no orders', async () => {
    const t = setup({ orders: [] });
    await expect(t.run({})).resolves.toEqual({
      date: '2026-11-28', totalOrders: 0, collectedOrders: 0, revenueNu: 0,
      topItems: [], busiestHour: null,
    });
    expect(t.sns.calls[0].input.Message).toContain('No orders were placed.');
  });

  test.each(['yesterday', '2026-13-01', '2026-02-30', '', 20261128])(
    'rejects the date %j before doing anything', async (date) => {
      const t = setup();
      await expect(t.run({ date })).rejects.toThrow('YYYY-MM-DD');
      expect(t.db.calls).toHaveLength(0);
    },
  );

  test('fails without TOPIC_ARN', async () => {
    const t = setup({ env: {} });
    await expect(t.run({})).rejects.toThrow('TOPIC_ARN');
    expect(t.db.calls).toHaveLength(0);
  });

  test('fails when the query fails, sending nothing', async () => {
    const t = setup({ query: () => { throw new Error('query failed'); } });
    await expect(t.run({})).rejects.toThrow('query failed');
    expect(t.sns.calls).toHaveLength(0);
  });

  test('fails when SNS fails', async () => {
    const t = setup({ snsError: new Error('sns down') });
    await expect(t.run({})).rejects.toThrow('sns down');
  });
});
