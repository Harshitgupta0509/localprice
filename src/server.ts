import { createApp } from './app.js';
import { env } from './config/env.js';
import { logger } from './lib/logger.js';
import { prisma } from './lib/prisma.js';
import { disconnectRedis } from './lib/redis.js';
import { gracefulShutdown } from './server-lifecycle.js';
import { flushRequestMetrics } from './middleware/request-metrics.js';

const app = createApp();
const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT, environment: env.NODE_ENV }, 'LocalPrice API is listening');
});

let shutdownStarted = false;

const shutdown = async (signal: string): Promise<void> => {
  if (shutdownStarted) return;
  shutdownStarted = true;
  logger.info({ signal }, 'Shutting down LocalPrice API');

  try {
    await gracefulShutdown(server, {
      disconnectDatabase: async () => { await flushRequestMetrics(); await prisma.$disconnect(); },
      disconnectRedis,
    });
    logger.info('LocalPrice API shutdown complete');
    process.exitCode = 0;
  } catch (error) {
    logger.error({ err: error }, 'LocalPrice API shutdown failed');
    process.exitCode = 1;
  }
};

process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));
