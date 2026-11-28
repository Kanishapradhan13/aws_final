'use strict';

const request = require('supertest');
const { loadConfig } = require('../src/config');
const { fakeDb, buildApp, student, staff, token } = require('./helpers');

const staffRoutes = [
  ['get', '/api/orders'],
  ['patch', '/api/orders/o1/status'],
];
const allRoutes = [...staffRoutes, ['post', '/api/orders'], ['get', '/api/orders/mine']];

describe('staff only checks', () => {
  test.each(staffRoutes)('a student gets 403 on %s %s', async (method, path) => {
    const db = fakeDb();
    const res = await request(buildApp({ db }))[method](path).set(student)
      .send({ status: 'Preparing' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('forbidden');
    expect(db.send).not.toHaveBeenCalled();
  });

  test('a group that only resembles staff is refused', async () => {
    const res = await request(buildApp()).get('/api/orders')
      .set({ 'x-test-user': 'u', 'x-test-groups': 'staff-intern,students' });
    expect(res.status).toBe(403);
  });

  test('the staff group name comes from STAFF_GROUP', async () => {
    const app = buildApp({ env: { AUTH_MODE: 'local', STAFF_GROUP: 'canteen' } });
    await request(app).get('/api/orders').set(staff).expect(403);
    await request(app).get('/api/orders').set({ ...staff, 'x-test-groups': 'canteen' }).expect(200);
  });

  test('staff see today\'s orders from the byDate index', async () => {
    const db = fakeDb({ openOrders: [{ orderId: 'o1' }] });
    const now = () => new Date('2026-11-28T20:00:00Z');
    const res = await request(buildApp({ db, now })).get('/api/orders').set(staff);
    expect(res.body.orders).toEqual([{ orderId: 'o1' }]);
    const [{ input }] = db.of('QueryCommand');
    expect(input.IndexName).toBe('byDate');
    expect(input.ExpressionAttributeValues).toEqual({ ':orderDate': '2026-11-29' });
  });

  test('students see their own orders, newest first', async () => {
    const db = fakeDb();
    await request(buildApp({ db })).get('/api/orders/mine').set(student).expect(200);
    const [{ input }] = db.of('QueryCommand');
    expect(input.IndexName).toBe('byStudent');
    expect(input.ExpressionAttributeValues).toEqual({ ':studentId': 'student-1' });
    expect(input.ScanIndexForward).toBe(false);
  });
});

describe('bearer tokens (default mode)', () => {
  const app = (db) => buildApp({ db, env: {} });
  const bearer = (claims) => ({ authorization: `Bearer ${token(claims)}` });

  test('the default mode is the real one', () => {
    expect(loadConfig({}).authMode).toBe('jwt');
    expect(loadConfig({ AUTH_MODE: 'LOCAL' }).authMode).toBe('jwt');
  });

  test.each(allRoutes)('%s %s without a token gives 401', async (method, path) => {
    const res = await request(app())[method](path);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('unauthorized');
  });

  test('test headers are ignored', async () => {
    await request(app()).get('/api/orders').set(staff).expect(401);
  });

  test.each([
    ['Basic abc'],
    ['Bearer abc'],
    ['Bearer a.!!!.c'],
    [`Bearer ${token(null)}`],
    [`Bearer ${token({ email: 'x@rub.edu.bt' })}`],
  ])('rejects the header %s', async (authorization) => {
    await request(app()).get('/api/orders/mine').set({ authorization }).expect(401);
  });

  test('reads sub and email from the token', async () => {
    const db = fakeDb();
    await request(app(db)).post('/api/orders')
      .set(bearer({ sub: 'abc', email: 'a@rub.edu.bt' }))
      .send({ items: [{ itemId: 'suja', qty: 1 }] })
      .expect(201);
    expect(db.of('PutCommand')[0].input.Item).toMatchObject({
      studentId: 'abc', studentEmail: 'a@rub.edu.bt',
    });
  });

  test('reads cognito:groups for staff routes', async () => {
    await request(app()).get('/api/orders')
      .set(bearer({ sub: 's', 'cognito:groups': ['staff'] })).expect(200);
    await request(app()).get('/api/orders').set(bearer({ sub: 's' })).expect(403);
  });
});

describe('local mode', () => {
  test('needs x-test-user', async () => {
    await request(buildApp()).get('/api/orders/mine').expect(401);
  });

  test('refuses to start on ECS', () => {
    expect(() => loadConfig({ AUTH_MODE: 'local', ECS_CONTAINER_METADATA_URI_V4: 'http://x' }))
      .toThrow(/not allowed/);
  });
});

test('health needs no sign in', async () => {
  const res = await request(buildApp({ env: {} })).get('/health');
  expect(res.status).toBe(200);
  expect(res.body).toEqual({ status: 'ok' });
});

test('an unknown route gives JSON 404', async () => {
  const res = await request(buildApp()).get('/api/nope');
  expect(res.status).toBe(404);
  expect(res.body.error.code).toBe('not_found');
});
