import type { ErrorRequestHandler } from 'express';
import { Prisma } from '@prisma/client';
import { AppError } from '../utils/app-error.js';

export const errorHandler: ErrorRequestHandler = (error, request, response, _next) => {
  const requestId = request.id;
  response.locals.errorCode = error instanceof AppError ? error.code : 'INTERNAL_SERVER_ERROR';

  if (error instanceof AppError) {
    response.status(error.statusCode).json({
      requestId,
      error: {
        code: error.code,
        message: error.message,
        ...(error.details === undefined ? {} : { details: error.details }),
      },
    });
    return;
  }

  if (typeof error === 'object' && error !== null && 'type' in error && error.type === 'entity.too.large') {
    response.status(413).json({
      requestId,
      error: { code: 'REQUEST_TOO_LARGE', message: 'Request body exceeds the allowed size' },
    });
    return;
  }

  if (error instanceof SyntaxError && 'status' in error && error.status === 400) {
    response.status(400).json({
      requestId,
      error: { code: 'INVALID_JSON', message: 'Request body contains invalid JSON' },
    });
    return;
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    request.log.error({ err: error, prismaCode: error.code }, 'Database request failed');
    response.status(500).json({
      requestId,
      error: { code: 'DATABASE_ERROR', message: 'A database error occurred' },
    });
    return;
  }


  if (error instanceof Prisma.PrismaClientInitializationError) {
    request.log.error({ err: error }, 'Database unavailable');
    response.status(503).json({
      requestId,
      error: { code: 'DATABASE_UNAVAILABLE', message: 'Database is temporarily unavailable' },
    });
    return;
  }

  request.log.error({ err: error }, 'Unhandled request error');
  response.status(500).json({
    requestId,
    error: { code: 'INTERNAL_SERVER_ERROR', message: 'An unexpected error occurred' },
  });
};
