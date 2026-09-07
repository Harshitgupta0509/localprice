import type { RequestHandler } from 'express';
import type { ZodType } from 'zod';
import { AppError } from '../utils/app-error.js';

type RequestPart = 'body' | 'params' | 'query';

export const validate = (schema: ZodType, part: RequestPart): RequestHandler =>
  (request, _response, next) => {
    const result = schema.safeParse(request[part]);

    if (!result.success) {
      return next(new AppError(400, 'VALIDATION_ERROR', 'Request validation failed', result.error.issues));
    }

    // Express 5 exposes query as a getter without a setter. Shadow it on this
    // request so controllers receive Zod's defaults/coercions, without changing
    // Express's shared prototype or losing the parsed result on the next read.
    if (part === 'query') {
      Object.defineProperty(request, 'query', {
        value: result.data, writable: true, enumerable: true, configurable: true,
      });
    } else {
      request[part] = result.data;
    }
    next();
  };
