'use strict';

const request = require('supertest');
const { S3Client } = require('@aws-sdk/client-s3');
const { fakeDb, buildApp, student, staff } = require('./helpers');
const { createImageStore, MAX_IMAGE_BYTES } = require('../src/images');
const { loadConfig } = require('../src/config');

const BUCKET = 'cafe-menu-images-test';
const config = { region: 'us-east-1', imagesBucket: BUCKET };
// Made-up credentials: signing happens locally and nothing is sent.
const signer = new S3Client({
  region: 'us-east-1', credentials: { accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'example' },
});
const route = '/api/menu/suja/image-upload';
const photo = { contentType: 'image/jpeg', size: 50_000 };
const upload = (app, body = photo, who = staff) => request(app).post(route).set(who).send(body);
const policyOf = (fields) => JSON.parse(Buffer.from(fields.Policy, 'base64').toString('utf8'));

describe('POST /api/menu/:itemId/image-upload', () => {
  test('staff get a five minute form for the item\'s own key', async () => {
    const res = await upload(buildApp({ images: createImageStore(config, { client: signer }) }));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      imageUrl: '/images/menu/suja.jpg', expiresInSeconds: 300, maxBytes: 2097152,
    });
    expect(res.body.upload.url).toBe(`https://${BUCKET}.s3.us-east-1.amazonaws.com/`);
    expect(res.body.upload.fields).toMatchObject({
      key: 'menu/suja.jpg', 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-cache',
    });
  });

  test('the signed policy limits size, type, key and time', async () => {
    const before = Date.now();
    const res = await upload(buildApp({ images: createImageStore(config, { client: signer }) }),
      { contentType: 'image/webp', size: 10 });
    const policy = policyOf(res.body.upload.fields);
    expect(policy.conditions).toEqual(expect.arrayContaining([
      ['content-length-range', 1, MAX_IMAGE_BYTES],
      ['eq', '$Content-Type', 'image/webp'],
      { bucket: BUCKET },
      { key: 'menu/suja.jpg' },
    ]));
    const lifetime = new Date(policy.expiration).getTime() - before;
    expect(lifetime).toBeGreaterThan(290_000);
    expect(lifetime).toBeLessThanOrEqual(302_000);
  });

  test.each(['image/jpeg', 'image/png', 'image/webp'])('accepts %s', async (contentType) => {
    await upload(buildApp({ images: createImageStore(config, { client: signer }) }),
      { contentType, size: MAX_IMAGE_BYTES }).expect(200);
  });

  test('a student gets 403 and nothing is read or signed', async () => {
    const db = fakeDb();
    const images = { createUpload: jest.fn(), remove: jest.fn() };
    await upload(buildApp({ db, images }), photo, student).expect(403);
    expect(db.send).not.toHaveBeenCalled();
    expect(images.createUpload).not.toHaveBeenCalled();
  });

  test.each([
    [{ contentType: 'image/gif', size: 10 }],
    [{ contentType: 'image/svg+xml', size: 10 }],
    [{ contentType: 'text/html', size: 10 }],
    [{ size: 10 }],
    [{ contentType: 'image/jpeg' }],
    [{ contentType: 'image/jpeg', size: 0 }],
    [{ contentType: 'image/jpeg', size: '10' }],
    [{}],
  ])('refuses %j with 400', async (body) => {
    const images = { createUpload: jest.fn() };
    await upload(buildApp({ images }), body).expect(400);
    expect(images.createUpload).not.toHaveBeenCalled();
  });

  test('refuses a photo over 2 MB with 413', async () => {
    const images = { createUpload: jest.fn() };
    const res = await upload(buildApp({ images }), { contentType: 'image/jpeg', size: MAX_IMAGE_BYTES + 1 });
    expect(res.status).toBe(413);
    expect(res.body.error.message).toMatch(/2 MB/);
    expect(images.createUpload).not.toHaveBeenCalled();
  });

  test('a missing item gives 404', async () => {
    const images = { createUpload: jest.fn() };
    await upload(buildApp({ db: fakeDb({ GetCommand: () => ({}) }), images })).expect(404);
    expect(images.createUpload).not.toHaveBeenCalled();
  });

  test('an id that is not a safe object name is refused', async () => {
    await expect(createImageStore(config, { client: signer }).createUpload('../x', 'image/jpeg'))
      .rejects.toMatchObject({ status: 400 });
  });

  test('without a bucket the route answers 503', async () => {
    expect(loadConfig({}).imagesBucket).toBeUndefined();
    await upload(buildApp()).expect(503);
  });
});

describe('imageUrl on the update route', () => {
  const item = { name: 'Suja', priceNu: 20 };

  test('saves the item\'s own photo address', async () => {
    const db = fakeDb();
    await request(buildApp({ db })).put('/api/menu/suja').set(staff)
      .send({ ...item, imageUrl: '/images/menu/suja.jpg' }).expect(200);
    expect(db.calls[0].input.ExpressionAttributeValues[':imageUrl']).toBe('/images/menu/suja.jpg');
  });

  test.each(['/images/menu/other.jpg', 'https://example.com/x.jpg', '', 7])('refuses %j', async (imageUrl) => {
    const db = fakeDb();
    await request(buildApp({ db })).put('/api/menu/suja').set(staff).send({ ...item, imageUrl }).expect(400);
    expect(db.send).not.toHaveBeenCalled();
  });

  test('an update without imageUrl leaves the stored one alone', async () => {
    const db = fakeDb();
    await request(buildApp({ db })).put('/api/menu/suja').set(staff).send(item).expect(200);
    expect(db.calls[0].input.UpdateExpression).not.toMatch(/imageUrl/);
  });

  test('create ignores imageUrl, because the item has no id yet', async () => {
    const res = await request(buildApp()).post('/api/menu').set(staff)
      .send({ ...item, imageUrl: '/images/menu/suja.jpg' });
    expect(res.body.item.imageUrl).toBeUndefined();
  });
});

describe('deleting an item', () => {
  test('also deletes its photo', async () => {
    const client = { send: jest.fn(async () => ({})) };
    await request(buildApp({ images: createImageStore(config, { client }) }))
      .delete('/api/menu/suja').set(staff).expect(204);
    expect(client.send.mock.calls[0][0].input).toEqual({ Bucket: BUCKET, Key: 'menu/suja.jpg' });
  });

  test('still succeeds, and logs it, when the photo cannot be deleted', async () => {
    const logger = { info() {}, warn: jest.fn(), error() {} };
    const images = { remove: async () => { throw new Error('denied'); } };
    await request(buildApp({ images, logger })).delete('/api/menu/suja').set(staff).expect(204);
    expect(logger.warn).toHaveBeenCalledWith('photo not deleted', expect.objectContaining({ itemId: 'suja' }));
  });

  test('keeps the photo when the item does not exist', async () => {
    const images = { remove: jest.fn() };
    const db = fakeDb({
      DeleteCommand: () => { throw Object.assign(new Error('no'), { name: 'ConditionalCheckFailedException' }); },
    });
    await request(buildApp({ db, images })).delete('/api/menu/nothing').set(staff).expect(404);
    expect(images.remove).not.toHaveBeenCalled();
  });
});
