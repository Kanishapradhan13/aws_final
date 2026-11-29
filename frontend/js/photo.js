/**
 * A staff member's photo: check it, shrink it in the browser and send it straight
 * to the photo bucket with the signed form the menu service hands out.
 */
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
/** Phone photos are well over the upload limit before they are shrunk. */
export const MAX_SOURCE_BYTES = 10 * 1024 * 1024;
const WIDTH = 640;
const QUALITY = 0.8;
const UPLOAD_TIMEOUT_MS = 30_000;

/** The photo as a JPEG at most 640 pixels wide, with a copy to show on the page. */
export async function preparePhoto(file) {
  if (!PHOTO_TYPES.includes(file.type)) {
    throw new Error('Wrong file type. Choose a JPEG, PNG or WebP photo.');
  }
  if (file.size > MAX_SOURCE_BYTES) {
    throw new Error('That photo is too large. Choose one under 10 MB.');
  }
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('That file could not be read as a photo.');
  }
  // A small photo keeps its size.
  const scale = Math.min(1, WIDTH / bitmap.width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const draw = canvas.getContext('2d');
  // JPEG has no transparency: see-through parts become white, not black.
  draw.fillStyle = '#fff';
  draw.fillRect(0, 0, canvas.width, canvas.height);
  draw.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', QUALITY));
  if (!blob) throw new Error('That photo could not be resized.');
  if (blob.size > MAX_UPLOAD_BYTES) {
    throw new Error('That photo is still over 2 MB after resizing. Choose another one.');
  }
  return {
    blob,
    width: canvas.width,
    height: canvas.height,
    preview: canvas.toDataURL('image/jpeg', QUALITY),
  };
}

/**
 * POST the photo with the signed fields. XMLHttpRequest is used because it
 * reports how much has been sent. onProgress is called with 0 to 100.
 */
export function uploadPhoto({ url, fields }, blob, onProgress) {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  // The file has to be the last field.
  form.append('file', blob);
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    const failed = (why) => reject(new Error(why));
    request.open('POST', url);
    request.timeout = UPLOAD_TIMEOUT_MS;
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    };
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) return resolve();
      if (request.responseText.includes('EntityTooLarge')) return failed('The photo is too large.');
      return failed(`The photo store refused the upload (${request.status}).`);
    };
    request.onerror = () => failed('Check your connection.');
    request.ontimeout = () => failed('It took too long.');
    request.send(form);
  });
}
