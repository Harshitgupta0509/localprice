import type { RequestHandler } from 'express';
import { checkReadiness } from '../services/readiness.service.js';

export const getReadiness: RequestHandler = async (request, response, next) => {
  try {
    const ready = await checkReadiness();
    if (!ready) {
      response.status(503).json({
        status: 'not_ready',
        requestId: request.id,
      });
      return;
    }
    response.status(200).json({ status: 'ready' });
  } catch (error) {
    next(error);
  }
};
