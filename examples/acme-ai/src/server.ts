import 'dotenv/config';
import { LocalPrice, generateIdempotencyKey } from '@localprice/node';
import { z } from 'zod';
import { createDemoApp } from './app.js';

const config = z.object({
  ACMEAI_PORT: z.coerce.number().int().positive().default(4100),
  LOCALPRICE_API_URL: z.url().default('http://localhost:3000'),
  LOCALPRICE_API_KEY: z.string().min(20, 'LOCALPRICE_API_KEY is required'),
  LOCALPRICE_TIMEOUT_MS: z.coerce.number().int().min(500).max(30_000).default(5_000),
}).parse(process.env);

const client = new LocalPrice({ apiKey: config.LOCALPRICE_API_KEY, baseUrl: config.LOCALPRICE_API_URL, timeout: config.LOCALPRICE_TIMEOUT_MS });
createDemoApp(client, generateIdempotencyKey).listen(config.ACMEAI_PORT, () => {
  console.log(`AcmeAI demo listening on http://localhost:${config.ACMEAI_PORT}`);
});
