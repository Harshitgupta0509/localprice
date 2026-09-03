import { randomUUID } from 'node:crypto';

const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{1,64}$/;

export const resolveRequestId = (supplied: string | undefined): string =>
  supplied && SAFE_REQUEST_ID.test(supplied) ? supplied : `req_${randomUUID()}`;
