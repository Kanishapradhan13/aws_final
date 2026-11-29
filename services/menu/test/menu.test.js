'use strict';

const request = require('supertest');
const { fakeDb, buildApp, student, staff, token } = require('./helpers');
const { ITEMS } = require('../scripts/seed-menu');

const valid = { name: 'Suja', priceNu: 20 };
const missing = () => {
  const err = new Error('The conditional request failed');
  err.name = 'ConditionalCheckFailedException';
  throw err;
};
const staffRoutes = [
  ['post', '/api/menu'],
  ['put', '/api/menu/suja'],
  ['delete', '/api/menu/suja'],
  ['post', '/api/menu/suja/image-upload'],
];

describe('access', () => {
  test.each(staffRoutes)('a student gets 403 on %s %s', async (method, path) => {
    const db = fakeDb();
    const res = await request(buildApp({ db }))[method](path).set(student).send(valid);
    expect(res.status).toBe(403);
    expect(db.send).not.toHaveBeenCalled();
  });

  test.each([['get', '/api/menu'], ...staffRoutes])(
    '%s %s without a token gives 401', async (method, path) => {
      await request(buildApp({ env: {} }))[method](path).set(staff).expect(401);
    },
  );

  test('a staff token works in the default mode', async () => {
    await request(buildApp({ env: {} })).post('/api/menu')
      .set('authorization', `Bearer ${token({ sub: 's', 'cognito:groups': ['staff'] })}`)
      .send(valid).expect(201);
  });

  test('health needs no sign in', async () => {
    await request(buildApp({ env: {} })).get('/health').expect(200);
  });
});

describe('GET /api/menu', () => {
  test('returns every page sorted by name to any signed-in user', async () => {
    const db = fakeDb({
      ScanCommand: (input) => (input.ExclusiveStartKey
        ? { Items: [{ itemId: 'a', name: 'Ema Datshi' }] }
        : { Items: [{ itemId: 'b', name: 'Suja' }], LastEvaluatedKey: { itemId: 'b' } }),
    });
    const res = await request(buildApp({ db })).get('/api/menu').set(student);
    expect(res.body.items.map((i) => i.name)).toEqual(['Ema Datshi', 'Suja']);
  });
});

describe('changing the menu', () => {
  test('creates an item that is available by default', async () => {
    const db = fakeDb();
    const res = await request(buildApp({ db })).post('/api/menu').set(staff)
      .send({ name: '  Suja ', priceNu: 20, itemId: 'chosen-by-caller', extra: 1 });
    expect(res.status).toBe(201);
    expect(res.body.item).toEqual({
      itemId: expect.any(String), name: 'Suja', priceNu: 20, available: true,
    });
    expect(res.body.item.itemId).not.toBe('chosen-by-caller');
  });

  test.each([
    [{}],
    [{ priceNu: 20 }],
    [{ name: '   ', priceNu: 20 }],
    [{ name: 'x'.repeat(81), priceNu: 20 }],
    [{ name: 'Suja' }],
    [{ name: 'Suja', priceNu: 0 }],
    [{ name: 'Suja', priceNu: -5 }],
    [{ name: 'Suja', priceNu: 2.5 }],
    [{ name: 'Suja', priceNu: '20' }],
    [{ name: 'Suja', priceNu: 10001 }],
    [{ name: 'Suja', priceNu: 20, available: 'yes' }],
    [{ name: 'Suja', priceNu: 20, photoKey: '' }],
  ])('rejects %j with 400 on create and update', async (body) => {
    const db = fakeDb();
    const app = buildApp({ db });
    await request(app).post('/api/menu').set(staff).send(body).expect(400);
    await request(app).put('/api/menu/suja').set(staff).send(body).expect(400);
    expect(db.send).not.toHaveBeenCalled();
  });

  test('update changes only the fields that were sent', async () => {
    const db = fakeDb();
    await request(buildApp({ db })).put('/api/menu/suja').set(staff).send(valid).expect(200);
    const [{ input }] = db.calls;
    expect(input.UpdateExpression).toBe('SET #name = :name, #priceNu = :priceNu');
    expect(input.ConditionExpression).toBe('attribute_exists(itemId)');
  });

  test('delete returns 204', async () => {
    await request(buildApp()).delete('/api/menu/suja').set(staff).expect(204);
  });

  test.each([['put', 'UpdateCommand'], ['delete', 'DeleteCommand']])(
    '%s of an unknown item gives 404', async (method, command) => {
      const db = fakeDb({ [command]: missing });
      const res = await request(buildApp({ db }))[method]('/api/menu/nope').set(staff).send(valid);
      expect(res.status).toBe(404);
    },
  );
});

test('the seed data has unique ids and valid prices', () => {
  expect(ITEMS.length).toBeGreaterThanOrEqual(8);
  expect(new Set(ITEMS.map((i) => i.itemId)).size).toBe(ITEMS.length);
  for (const item of ITEMS) expect(Number.isInteger(item.priceNu) && item.priceNu > 0).toBe(true);
});
