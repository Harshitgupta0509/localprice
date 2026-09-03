import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import express, { Router } from 'express';
import swaggerUi from 'swagger-ui-express';
import { parse } from 'yaml';

const specificationPath = resolve(process.cwd(), 'docs', 'openapi.yaml');
const specification = parse(readFileSync(specificationPath, 'utf8')) as Record<string, unknown>;
const guidesPath = resolve(process.cwd(), 'docs', 'developer');

export const docsRouter = Router();

docsRouter.get('/openapi.json', (_request, response) => response.json(specification));
docsRouter.get('/openapi.yaml', (_request, response) => response.sendFile(specificationPath));
docsRouter.use('/guides', express.static(guidesPath, { extensions: ['md'], index: 'README.md' }));
docsRouter.use('/', swaggerUi.serve, swaggerUi.setup(specification, {
  customSiteTitle: 'LocalPrice API Reference',
  swaggerOptions: {
    persistAuthorization: false,
    displayRequestDuration: true,
    tryItOutEnabled: true,
  },
}));
