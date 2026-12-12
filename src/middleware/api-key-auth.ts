import type { RequestHandler } from 'express';
import { authenticateApiKey, updateLastUsedAt } from '../services/api-key.service.js';
import { AppError } from '../utils/app-error.js';

export const requireApiKey: RequestHandler = async (request, _response, next) => {
  try {
    const authorization = request.get('authorization');
    if (!authorization) {
      return next(new AppError(401, 'API_KEY_MISSING', 'Authorization Bearer API key is required'));
    }

    const match = /^Bearer ([^\s]+)$/i.exec(authorization);
    if (!match) return next(new AppError(401, 'API_KEY_INVALID', 'Authorization header is malformed'));

    request.auth = await authenticateApiKey(match[1] as string, request.ip);
    request.log = request.log.child({
      organizationId: request.auth.organizationId,
      projectId: request.auth.projectId,
      apiKeyId: request.auth.apiKeyId,
      mode: request.auth.apiMode,
    });

    try {
      await updateLastUsedAt(request.auth.apiKeyId);
    } catch (error) {
      request.log.warn({ err: error }, 'Unable to update API key last-used timestamp');
    }

    next();
  } catch (error) {
    next(error);
  }
};
