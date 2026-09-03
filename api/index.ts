import { createApp } from '../src/app.js';

/**
 * Vercel's serverless entry point. Express is itself a compatible Node request
 * handler, so it must be exported without calling `listen()`.
 */
const app = createApp();

export default app;
