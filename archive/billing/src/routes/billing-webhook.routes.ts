import express, { Router } from 'express';
import { env } from '../config/env.js';
import { webhook } from '../controllers/billing.controller.js';
import { asyncHandler } from '../utils/async-handler.js';

export const billingWebhookRouter = Router();
billingWebhookRouter.post('/', express.raw({ type: 'application/json', limit: env.REQUEST_BODY_LIMIT }), asyncHandler(webhook));
