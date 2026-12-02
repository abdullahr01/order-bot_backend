import express from 'express';
import { apiError } from '../shared/error-codes.js';

// A photo is about 8 MB at most, which is roughly 11 MB as base64 text.
const PHOTO_BODY_LIMIT = '12mb';

/** The routes whose body is a photo: `app.js` leaves them to `photoBody()`, never its 1 MB parser. */
export const PHOTO_UPLOAD_PATHS = new Set(['/portal/menu/photos', '/portal/logo']);

/** Parses a photo upload only after sign-in and permission checks, with its own limit. */
export function photoBody() {
  const parse = express.json({ limit: PHOTO_BODY_LIMIT });
  return (request, response, next) => parse(request, response, (error) => {
    if (error?.type === 'entity.too.large') return next(apiError('photo_too_large', 'That photo is too large. Try a smaller one.'));
    return next(error);
  });
}
