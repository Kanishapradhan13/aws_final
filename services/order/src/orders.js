'use strict';

const crypto = require('node:crypto');
const { GetCommand, PutCommand, QueryCommand, UpdateCommand } = require('@aws-sdk/lib-dynamodb');
const { thimphuDate } = require('./dates');
const { HttpError } = require('./errors');
const { STATUSES, OPEN_STATUSES, MAX_OPEN_ORDERS, previousStatus } = require('./status');

/** Format the day's counter value, for example 47 becomes A-047. */
function formatPickupCode(number) {
  // Past 999 orders in a day the code grows to 4 digits so that it stays unique.
  return `A-${String(number).padStart(3, '0')}`;
}

/**
 * Returns a function that runs tasks with the same key one after another, while
 * tasks with different keys still run in parallel.
 */
function createKeyedQueue() {
  const tails = new Map();
  return (key, task) => {
    const run = (tails.get(key) ?? Promise.resolve()).then(task);
    // The tail never rejects, so one failed task does not block the next.
    const tail = run.catch(() => {}).finally(() => {
      if (tails.get(key) === tail) tails.delete(key);
    });
    tails.set(key, tail);
    return run;
  };
}

/** Order business rules. `now` is injectable so tests can fix the time. */
function createOrderStore({ db, tables, now = () => new Date() }) {
  const oneAtATime = createKeyedQueue();

  /** Run a query and follow every page. */
  async function queryAll(input) {
    const items = [];
    let startKey;
    do {
      const page = await db.send(new QueryCommand({ ...input, ExclusiveStartKey: startKey }));
      items.push(...(page.Items ?? []));
      startKey = page.LastEvaluatedKey;
    } while (startKey);
    return items;
  }

  /** Build order lines using names and prices from cafe-menu only. */
  async function priceItems(requested) {
    return Promise.all(requested.map(async ({ itemId, qty }) => {
      const { Item } = await db.send(new GetCommand({
        TableName: tables.menu,
        Key: { itemId },
        ConsistentRead: true,
      }));
      if (!Item) throw new HttpError(400, `Unknown menu item: ${itemId}`);
      if (Item.available !== true) throw new HttpError(409, `${Item.name} is not available`);
      return { itemId, name: Item.name, qty, priceNu: Item.priceNu };
    }));
  }

  /** Enforce the open order limit with the byStudent index. */
  async function assertBelowOpenLimit(studentId) {
    const placeholders = OPEN_STATUSES.map((_, i) => `:s${i}`);
    const open = await queryAll({
      TableName: tables.orders,
      IndexName: 'byStudent',
      KeyConditionExpression: 'studentId = :studentId',
      FilterExpression: `#status IN (${placeholders.join(', ')})`,
      ExpressionAttributeNames: { '#status': 'status' },
      ExpressionAttributeValues: {
        ':studentId': studentId,
        ...Object.fromEntries(OPEN_STATUSES.map((s, i) => [`:s${i}`, s])),
      },
    });
    if (open.length >= MAX_OPEN_ORDERS) {
      throw new HttpError(409, `You already have ${MAX_OPEN_ORDERS} open orders`);
    }
  }

  /** Atomically take the next pickup number for the day. */
  async function nextPickupCode(orderDate) {
    const { Attributes } = await db.send(new UpdateCommand({
      TableName: tables.summaries,
      Key: { summaryId: `COUNTER#${orderDate}` },
      UpdateExpression: 'ADD #count :one',
      ExpressionAttributeNames: { '#count': 'count' },
      ExpressionAttributeValues: { ':one': 1 },
      ReturnValues: 'UPDATED_NEW',
    }));
    return formatPickupCode(Attributes.count);
  }

  return {
    async create(student, requested) {
      const items = await priceItems(requested);

      // The limit check and the write are separate steps, so one student's
      // requests are queued to stop parallel requests passing the check together.
      // Known limit: the queue is per task and byStudent is eventually
      // consistent, so with several tasks the limit can still be exceeded.
      return oneAtATime(student.sub, async () => {
        await assertBelowOpenLimit(student.sub);

        // Taken after the checks so that rejected orders use no pickup number.
        const createdAt = now();
        const orderDate = thimphuDate(createdAt);
        const order = {
          orderId: crypto.randomUUID(),
          studentId: student.sub,
          studentEmail: student.email,
          items,
          totalNu: items.reduce((sum, i) => sum + i.priceNu * i.qty, 0),
          status: STATUSES[0],
          pickupCode: await nextPickupCode(orderDate),
          orderDate,
          createdAt: createdAt.toISOString(),
        };

        // The one and only write to cafe-orders. DynamoDB Streams drives the rest.
        await db.send(new PutCommand({
          TableName: tables.orders,
          Item: order,
          ConditionExpression: 'attribute_not_exists(orderId)',
        }));
        return order;
      });
    },

    /** A student's orders, newest first. */
    listForStudent(studentId) {
      return queryAll({
        TableName: tables.orders,
        IndexName: 'byStudent',
        KeyConditionExpression: 'studentId = :studentId',
        ExpressionAttributeValues: { ':studentId': studentId },
        ScanIndexForward: false,
      });
    },

    /** Today's orders for the staff board, oldest first (queue order). */
    listToday() {
      return queryAll({
        TableName: tables.orders,
        IndexName: 'byDate',
        KeyConditionExpression: 'orderDate = :orderDate',
        ExpressionAttributeValues: { ':orderDate': thimphuDate(now()) },
        ScanIndexForward: true,
      });
    },

    /** Move an order forward exactly one step. */
    async updateStatus(orderId, next) {
      if (!STATUSES.includes(next)) {
        throw new HttpError(400, `status must be one of ${STATUSES.join(', ')}`);
      }
      const previous = previousStatus(next);
      if (!previous) throw new HttpError(409, `An order cannot be moved back to ${next}`);

      try {
        const { Attributes } = await db.send(new UpdateCommand({
          TableName: tables.orders,
          Key: { orderId },
          UpdateExpression: 'SET #status = :next',
          // Fails for a missing order as well as for a wrong current status.
          ConditionExpression: '#status = :previous',
          ExpressionAttributeNames: { '#status': 'status' },
          ExpressionAttributeValues: { ':next': next, ':previous': previous },
          ReturnValues: 'ALL_NEW',
          ReturnValuesOnConditionCheckFailure: 'ALL_OLD',
        }));
        return Attributes;
      } catch (err) {
        if (err.name !== 'ConditionalCheckFailedException') throw err;
        if (!err.Item) throw new HttpError(404, 'Order not found');
        throw new HttpError(409, `Only an order that is ${previous} can be moved to ${next}`);
      }
    },
  };
}

module.exports = { createOrderStore, formatPickupCode };
