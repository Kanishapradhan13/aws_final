'use strict';

const { DeleteObjectCommand, S3Client } = require('@aws-sdk/client-s3');
const { createPresignedPost } = require('@aws-sdk/s3-presigned-post');
const { HttpError } = require('./errors');

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const UPLOAD_SECONDS = 300;
const CONTENT_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
/** Item ids become object names, so only plain characters are allowed. */
const ITEM_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** Where an item's photo is stored. One fixed key per item: a new photo replaces the old. */
const objectKey = (itemId) => `menu/${itemId}.jpg`;
/** The address the page loads it from. CloudFront removes the leading /images. */
const imageUrlFor = (itemId) => `/images/${objectKey(itemId)}`;

/** Check what the browser says it is about to upload. S3 enforces both again. */
function parseUploadRequest(body) {
  const { contentType, size } = body ?? {};
  if (!CONTENT_TYPES.includes(contentType)) {
    throw new HttpError(400, 'The photo must be a JPEG, PNG or WebP image');
  }
  if (!Number.isInteger(size) || size < 1) {
    throw new HttpError(400, 'size must be the photo size in bytes');
  }
  if (size > MAX_IMAGE_BYTES) throw new HttpError(413, 'The photo is larger than 2 MB');
  return { contentType, size };
}

/**
 * The menu photo bucket. Without a bucket name (local development) uploads are
 * refused and there is nothing to delete.
 */
function createImageStore({ region, imagesBucket }, { client, presign = createPresignedPost } = {}) {
  const s3 = imagesBucket ? client ?? new S3Client({ region }) : null;

  return {
    /** A short-lived form the browser can POST one photo to. */
    async createUpload(itemId, contentType) {
      if (!s3) throw new HttpError(503, 'Photo upload is not available here');
      if (!ITEM_ID.test(itemId)) throw new HttpError(400, 'This item cannot have a photo');
      const { url, fields } = await presign(s3, {
        Bucket: imagesBucket,
        Key: objectKey(itemId),
        Expires: UPLOAD_SECONDS,
        // The key lets browsers and CloudFront check for a newer photo each time.
        Fields: { 'Content-Type': contentType, 'Cache-Control': 'no-cache' },
        Conditions: [
          ['content-length-range', 1, MAX_IMAGE_BYTES],
          ['eq', '$Content-Type', contentType],
          ['eq', '$Cache-Control', 'no-cache'],
        ],
      });
      return {
        upload: { url, fields },
        imageUrl: imageUrlFor(itemId),
        expiresInSeconds: UPLOAD_SECONDS,
        maxBytes: MAX_IMAGE_BYTES,
      };
    },

    async remove(itemId) {
      if (!s3 || !ITEM_ID.test(itemId)) return;
      await s3.send(new DeleteObjectCommand({ Bucket: imagesBucket, Key: objectKey(itemId) }));
    },
  };
}

module.exports = {
  createImageStore, parseUploadRequest, imageUrlFor, objectKey, MAX_IMAGE_BYTES, UPLOAD_SECONDS, CONTENT_TYPES,
};
