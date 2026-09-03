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

    request[part] = result.data;
    next();
  };
