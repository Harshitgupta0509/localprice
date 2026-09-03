import { Router } from 'express';
import { getReadiness } from '../controllers/readiness.controller.js';

export const readinessRouter = Router();
readinessRouter.get('/', getReadiness);
