'use strict';

const request = require('supertest');
const { fakeDb, buildApp, student } = require('./helpers');

const place = (app, body) => request(app).post('/api/orders').set(student).send(body);
const oneItem = { items: [{ itemId: 'ema-datshi', qty: 1 }] };

describe('price lookup', () => {
  test('prices, names and total come from cafe-menu, not the request', async () => {
    const db = fakeDb();
    const res = await place(buildApp({ db }), {
      totalNu: 1,
      items: [
        { itemId: 'ema-datshi', qty: 2, priceNu: 1, name: 'Free lunch' },
        { itemId: 'suja', qty: 1, priceNu: 0 },
      ],
    });

    expect(res.status).toBe(201);
    const saved = db.of('PutCommand')[0].input.Item;
    expect(saved.items).toEqual([
      { itemId: 'ema-datshi', name: 'Ema Datshi', qty: 2, priceNu: 80 },
      { itemId: 'suja', name: 'Suja', qty: 1, priceNu: 25 },
    ]);
    expect(saved.totalNu).toBe(185);
    expect(db.of('GetCommand', 'cafe-menu')).toHaveLength(2);
  });

  test('repeated items are merged', async () => {
    const db = fakeDb();
    await place(buildApp({ db }), {
      items: [{ itemId: 'suja', qty: 1 }, { itemId: 'suja', qty: 2 }],
    });
    expect(db.of('PutCommand')[0].input.Item.items).toEqual([
      { itemId: 'suja', name: 'Suja', qty: 3, priceNu: 25 },
    ]);
  });

  test.each([
    ['an unavailable item', 'sold-out', 409],
    ['an unknown item', 'pizza', 400],
  ])('rejects %s and writes nothing', async (_label, itemId, status) => {
    const db = fakeDb();
    const res = await place(buildApp({ db }), { items: [{ itemId, qty: 1 }] });
    expect(res.status).toBe(status);
    expect(db.of('PutCommand')).toHaveLength(0);
    expect(db.of('UpdateCommand')).toHaveLength(0);
  });

  test.each([
    [{}],
    [{ items: [] }],
    [{ items: [null] }],
    [{ items: [{ itemId: 'suja', qty: 0 }] }],
    [{ items: [{ itemId: 'suja', qty: 1.5 }] }],
    [{ items: [{ itemId: 'suja', qty: '1' }] }],
    [{ items: [{ itemId: 'suja', qty: 21 }] }],
    [{ items: [{ qty: 1 }] }],
  ])('rejects the invalid body %j with 400', async (body) => {
    const db = fakeDb();
    const res = await place(buildApp({ db }), body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('bad_request');
    expect(db.send).not.toHaveBeenCalled();
  });

  test('rejects malformed JSON with 400', async () => {
    const res = await request(buildApp()).post('/api/orders').set(student)
      .set('content-type', 'application/json').send('{"items":');
    expect(res.status).toBe(400);
  });
});

describe('open order limit', () => {
  const open = (n) => Array.from({ length: n }, (_, i) => ({ orderId: `o${i}`, status: 'Placed' }));

  test('allows a third open order', async () => {
    const res = await place(buildApp({ db: fakeDb({ openOrders: open(2) }) }), oneItem);
    expect(res.status).toBe(201);
  });

  test('rejects a fourth open order without using a pickup number', async () => {
    const db = fakeDb({ openOrders: open(3) });
    const res = await place(buildApp({ db }), oneItem);
    expect(res.status).toBe(409);
    expect(res.body.error).toEqual({ code: 'conflict', message: 'You already have 3 open orders' });
    expect(db.of('UpdateCommand')).toHaveLength(0);
    expect(db.of('PutCommand')).toHaveLength(0);
  });

  test('queries byStudent for Placed, Preparing and Ready only', async () => {
    const db = fakeDb();
    await place(buildApp({ db }), oneItem);
    const { input } = db.of('QueryCommand')[0];
    expect(input.IndexName).toBe('byStudent');
    expect(input.ExpressionAttributeValues).toEqual({
      ':studentId': 'student-1', ':s0': 'Placed', ':s1': 'Preparing', ':s2': 'Ready',
    });
  });

  test('counts open orders across every page of results', async () => {
    const db = fakeDb({
      overrides: {
        QueryCommand: (input) => (input.ExclusiveStartKey
          ? { Items: open(2) }
          : { Items: open(1), LastEvaluatedKey: { orderId: 'o0' } }),
      },
    });
    const res = await place(buildApp({ db }), oneItem);
    expect(res.status).toBe(409);
    expect(db.of('QueryCommand')).toHaveLength(2);
  });
});

describe('simultaneous orders', () => {
  /** A mocked orders table that remembers what was written. */
  function statefulDb({ failFirstPut = false } = {}) {
    const saved = [];
    let puts = 0;
    return fakeDb({
      overrides: {
        QueryCommand: (input) => ({
          Items: saved.filter((o) => o.studentId === input.ExpressionAttributeValues[':studentId']),
        }),
        PutCommand: (input) => {
          puts += 1;
          if (failFirstPut && puts === 1) throw new Error('write failed');
          saved.push(input.Item);
          return {};
        },
      },
    });
  }
  const burst = (app, who, count) => Promise.all(Array.from({ length: count }, () =>
    request(app).post('/api/orders').set({ 'x-test-user': who }).send(oneItem)));
  const statuses = (results) => results.map((r) => r.status).sort();

  test('only 3 of 10 parallel requests from one student succeed', async () => {
    const db = statefulDb();
    const results = await burst(buildApp({ db }), 'student-1', 10);
    expect(statuses(results)).toEqual([...Array(3).fill(201), ...Array(7).fill(409)]);
    expect(db.of('PutCommand')).toHaveLength(3);
  });

  test('each student has their own limit', async () => {
    const app = buildApp({ db: statefulDb() });
    const [a, b] = await Promise.all([burst(app, 'a', 4), burst(app, 'b', 4)]);
    for (const results of [a, b]) expect(statuses(results)).toEqual([201, 201, 201, 409]);
  });

  test('a failed write does not block the requests behind it', async () => {
    const app = buildApp({ db: statefulDb({ failFirstPut: true }) });
    const results = await burst(app, 'student-1', 4);
    expect(statuses(results)).toEqual([201, 201, 201, 500]);
  });
});

describe('pickup code and the one write rule', () => {
  test('returns orderId and pickupCode from the atomic counter', async () => {
    const db = fakeDb({ counter: 47 });
    // 20:00 UTC on 28 November is already 29 November in Thimphu (UTC+6).
    const now = () => new Date('2026-11-28T20:00:00Z');
    const res = await place(buildApp({ db, now }), oneItem);

    expect(res.body).toEqual({ orderId: expect.any(String), pickupCode: 'A-047' });
    const [counter] = db.of('UpdateCommand', 'cafe-summaries');
    expect(counter.input.Key).toEqual({ summaryId: 'COUNTER#2026-11-29' });
    expect(counter.input.UpdateExpression).toBe('ADD #count :one');
    expect(db.of('PutCommand')[0].input.Item.orderDate).toBe('2026-11-29');
  });

  test('makes exactly one write to cafe-orders, a PutItem with status Placed', async () => {
    const db = fakeDb();
    const now = () => new Date('2026-11-28T04:00:00Z');
    const res = await place(buildApp({ db, now }), oneItem);

    const writes = db.calls.filter(
      (c) => c.input.TableName === 'cafe-orders' && c.type !== 'QueryCommand',
    );
    expect(writes).toHaveLength(1);
    expect(writes[0].type).toBe('PutCommand');
    expect(writes[0].input.Item).toEqual({
      orderId: res.body.orderId,
      studentId: 'student-1',
      studentEmail: 's1@cst.edu.bt',
      items: [{ itemId: 'ema-datshi', name: 'Ema Datshi', qty: 1, priceNu: 80 }],
      totalNu: 80,
      status: 'Placed',
      pickupCode: 'A-047',
      orderDate: '2026-11-28',
      createdAt: '2026-11-28T04:00:00.000Z',
    });
  });

  test('a database failure gives a 500 that hides the detail', async () => {
    const db = fakeDb({
      overrides: { PutCommand: () => { throw new Error('secret table detail'); } },
    });
    const res = await place(buildApp({ db }), oneItem);
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain('secret');
  });
});
