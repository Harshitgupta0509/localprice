import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { validate } from '../src/middleware/validate.js';
import { quoteHistoryQuerySchema, usageQuerySchema } from '../src/schemas/dashboard.schema.js';

describe('Express 5 query validation', () => {
  const app = express();
  app.get('/quotes', validate(quoteHistoryQuerySchema, 'query'), (req, res) => res.json(req.query));
  app.get('/usage', validate(usageQuerySchema, 'query'), (req, res) => res.json(req.query));

  it('preserves defaults and coerced pagination in downstream handlers', async () => {
    expect((await request(app).get('/quotes')).body).toEqual({ page: 1, pageSize: 25 });
    const response = await request(app).get('/quotes?page=2&pageSize=10&unknown=discard');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ page: 2, pageSize: 10 });
  });

  it('keeps parsed query values isolated between requests', async () => {
    expect((await request(app).get('/usage?month=2026-09')).body).toEqual({ month: '2026-09' });
    expect((await request(app).get('/usage')).body).toEqual({});
  });
});
