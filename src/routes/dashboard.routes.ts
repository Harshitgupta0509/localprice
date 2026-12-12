import { Router } from 'express';
import * as authController from '../controllers/dashboard-auth.controller.js';
import * as dashboardController from '../controllers/dashboard.controller.js';
import { requireCsrf, requireDashboardSession } from '../middleware/dashboard-auth.js';
import { requireOrganizationRole, requireProjectInOrganization } from '../middleware/dashboard-authorization.js';
import { validate } from '../middleware/validate.js';
import {
  apiKeyCreateSchema,
  apiKeyRestrictionsSchema,
  liveDecisionSchema,
  liveRequestSchema,
  projectSecuritySchema,
  apiKeyParamsSchema,
  dashboardQuoteParamsSchema,
  loginSchema,
  membershipCreateSchema,
  membershipParamsSchema,
  membershipUpdateSchema,
  organizationParamsSchema,
  organizationUpdateSchema,
  pricingRulesSchema,
  projectCreateSchema,
  projectParamsSchema,
  projectUpdateSchema,
  quoteHistoryQuerySchema,
  platformAccessSchema,
  platformOrganizationQuerySchema,
  platformProjectAccessSchema,
  platformQuotaSchema,
  signupSchema,
  usageQuerySchema,
} from '../schemas/dashboard.schema.js';
import { asyncHandler } from '../utils/async-handler.js';
import { enforceDashboardAuthRateLimit } from '../middleware/dashboard-auth-rate-limit.js';
import { getAnalytics } from '../services/analytics.service.js';
import { getQuota } from '../services/early-access.service.js';
import { feedbackSchema, submitFeedback } from '../services/feedback.service.js';
import { requirePlatformAdmin } from '../middleware/platform-admin.js';
import { createQuoteSchema } from '../schemas/quote.schema.js';
import { publishPriceListSchema, rollbackStrategySchema, saveStrategySchema, strategyInputSchema } from '../schemas/strategy.schema.js';

export const dashboardRouter = Router();

dashboardRouter.post('/auth/signup', validate(signupSchema, 'body'), enforceDashboardAuthRateLimit, asyncHandler(authController.signup));
dashboardRouter.post('/auth/login', validate(loginSchema, 'body'), enforceDashboardAuthRateLimit, asyncHandler(authController.login));
dashboardRouter.get('/auth/google', authController.googleStatus);
dashboardRouter.get('/auth/google/start', enforceDashboardAuthRateLimit, authController.googleStart);
dashboardRouter.get('/auth/google/callback', asyncHandler(authController.googleCallback));
dashboardRouter.post('/auth/owner-login', validate(loginSchema, 'body'), enforceDashboardAuthRateLimit, asyncHandler(authController.ownerLogin));

dashboardRouter.use(requireDashboardSession);
dashboardRouter.get('/auth/session', asyncHandler(authController.currentSession));
dashboardRouter.post('/auth/logout', requireCsrf, asyncHandler(authController.logout));
dashboardRouter.get('/organizations', asyncHandler(dashboardController.listOrganizations));

// Platform-owner routes remain separate from customer organization authorization.
dashboardRouter.get('/admin/overview', requirePlatformAdmin, asyncHandler(dashboardController.platformOverview));
dashboardRouter.get('/admin/feedback', requirePlatformAdmin, asyncHandler(dashboardController.platformFeedback));
dashboardRouter.get('/admin/organizations', requirePlatformAdmin, validate(platformOrganizationQuerySchema, 'query'), asyncHandler(dashboardController.platformOrganizations));
dashboardRouter.get('/admin/organizations/:organizationId', requirePlatformAdmin, validate(organizationParamsSchema, 'params'), asyncHandler(dashboardController.platformOrganization));
dashboardRouter.post('/admin/organizations/:organizationId/access', requirePlatformAdmin, requireCsrf, validate(organizationParamsSchema, 'params'), validate(platformAccessSchema, 'body'), asyncHandler(dashboardController.platformOrganizationAccess));
dashboardRouter.patch('/admin/organizations/:organizationId/quota', requirePlatformAdmin, requireCsrf, validate(organizationParamsSchema, 'params'), validate(platformQuotaSchema, 'body'), asyncHandler(dashboardController.platformOrganizationQuota));
dashboardRouter.post('/admin/organizations/:organizationId/projects/:projectId/access', requirePlatformAdmin, requireCsrf, validate(projectParamsSchema, 'params'), validate(platformProjectAccessSchema, 'body'), asyncHandler(dashboardController.platformProjectAccess));
dashboardRouter.patch('/admin/organizations/:organizationId/projects/:projectId/quota', requirePlatformAdmin, requireCsrf, validate(projectParamsSchema, 'params'), validate(platformQuotaSchema, 'body'), asyncHandler(dashboardController.platformProjectQuota));
dashboardRouter.post('/admin/organizations/:organizationId/projects/:projectId/api-keys', requirePlatformAdmin, requireCsrf, validate(projectParamsSchema, 'params'), validate(apiKeyCreateSchema, 'body'), asyncHandler(dashboardController.platformApiKeyCreate));
dashboardRouter.get('/admin/live-requests', requirePlatformAdmin, asyncHandler(dashboardController.platformLiveRequests));
dashboardRouter.post('/admin/organizations/:organizationId/projects/:projectId/live', requirePlatformAdmin, requireCsrf, validate(projectParamsSchema, 'params'), validate(liveDecisionSchema, 'body'), asyncHandler(dashboardController.platformLiveDecision));
dashboardRouter.post('/admin/organizations/:organizationId/projects/:projectId/api-keys/:apiKeyId/revoke', requirePlatformAdmin, requireCsrf, validate(apiKeyParamsSchema, 'params'), asyncHandler(dashboardController.platformApiKeyRevoke));

const organizationRead = [validate(organizationParamsSchema, 'params'), requireOrganizationRole()] as const;
const organizationWrite = [validate(organizationParamsSchema, 'params'), requireOrganizationRole('OWNER', 'ADMIN'), requireCsrf] as const;
dashboardRouter.post('/organizations/:organizationId/access-request', ...organizationWrite, asyncHandler(dashboardController.requestEarlyAccess));
dashboardRouter.get('/organizations/:organizationId/analytics', ...organizationRead, asyncHandler(async (req, res) => {
  res.json({ data: await getAnalytics(req.dashboardOrganization.organizationId) });
}));
dashboardRouter.get('/organizations/:organizationId/quota', ...organizationRead, asyncHandler(async (req, res) => {
  res.json({ data: await getQuota(req.dashboardOrganization.organizationId) });
}));
dashboardRouter.post('/organizations/:organizationId/feedback', ...organizationRead, requireCsrf, validate(feedbackSchema, 'body'), asyncHandler(async (req, res) => {
  res.status(201).json({ data: await submitFeedback(req.dashboardOrganization.organizationId, req.dashboardAuth.userId, req.body) });
}));

dashboardRouter.get('/organizations/:organizationId/overview', ...organizationRead, asyncHandler(dashboardController.overview));
dashboardRouter.get('/organizations/:organizationId/projects', ...organizationRead, asyncHandler(dashboardController.listProjects));
dashboardRouter.post('/organizations/:organizationId/projects', ...organizationWrite, validate(projectCreateSchema, 'body'), asyncHandler(dashboardController.createProject));
dashboardRouter.patch('/organizations/:organizationId', ...organizationWrite, validate(organizationUpdateSchema, 'body'), asyncHandler(dashboardController.updateOrganization));
dashboardRouter.get('/organizations/:organizationId/activity', ...organizationRead, asyncHandler(dashboardController.activity));
dashboardRouter.get('/organizations/:organizationId/members', ...organizationRead, asyncHandler(dashboardController.listMembers));
dashboardRouter.post('/organizations/:organizationId/members',
  validate(organizationParamsSchema, 'params'), requireOrganizationRole('OWNER'), requireCsrf,
  validate(membershipCreateSchema, 'body'), asyncHandler(dashboardController.addMember));
dashboardRouter.patch('/organizations/:organizationId/members/:userId',
  validate(membershipParamsSchema, 'params'), requireOrganizationRole('OWNER'), requireCsrf,
  validate(membershipUpdateSchema, 'body'), asyncHandler(dashboardController.updateMemberRole));

dashboardRouter.patch('/organizations/:organizationId/projects/:projectId',
  validate(projectParamsSchema, 'params'), requireOrganizationRole('OWNER', 'ADMIN'), requireProjectInOrganization, requireCsrf,
  validate(projectUpdateSchema, 'body'), asyncHandler(dashboardController.updateProject));

dashboardRouter.get('/organizations/:organizationId/projects/:projectId/api-keys',
  validate(projectParamsSchema, 'params'), requireOrganizationRole(), requireProjectInOrganization,
  asyncHandler(dashboardController.listApiKeys));
dashboardRouter.post('/organizations/:organizationId/projects/:projectId/api-keys',
  validate(projectParamsSchema, 'params'), requireOrganizationRole('OWNER', 'ADMIN'), requireProjectInOrganization, requireCsrf,
  validate(apiKeyCreateSchema, 'body'), asyncHandler(dashboardController.createApiKey));
dashboardRouter.post('/organizations/:organizationId/projects/:projectId/api-keys/:apiKeyId/revoke',
  validate(apiKeyParamsSchema, 'params'), requireOrganizationRole('OWNER', 'ADMIN'), requireProjectInOrganization, requireCsrf,
  asyncHandler(dashboardController.revokeApiKey));
dashboardRouter.post('/organizations/:organizationId/projects/:projectId/api-keys/:apiKeyId/rotate',
  validate(apiKeyParamsSchema, 'params'), requireOrganizationRole('OWNER', 'ADMIN'), requireProjectInOrganization, requireCsrf,
  asyncHandler(dashboardController.rotateApiKey));

dashboardRouter.post('/organizations/:organizationId/projects/:projectId/playground',
  validate(projectParamsSchema, 'params'), requireOrganizationRole(), requireProjectInOrganization, requireCsrf,
  validate(createQuoteSchema, 'body'), asyncHandler(dashboardController.previewQuote));

dashboardRouter.get('/organizations/:organizationId/projects/:projectId/pricing-rules',
  validate(projectParamsSchema, 'params'), requireOrganizationRole(), requireProjectInOrganization,
  asyncHandler(dashboardController.getPricingRules));
dashboardRouter.put('/organizations/:organizationId/projects/:projectId/pricing-rules',
  validate(projectParamsSchema, 'params'), requireOrganizationRole('OWNER', 'ADMIN'), requireProjectInOrganization, requireCsrf,
  validate(pricingRulesSchema, 'body'), asyncHandler(dashboardController.updatePricingRules));

dashboardRouter.get('/organizations/:organizationId/quotes',
  ...organizationRead, validate(quoteHistoryQuerySchema, 'query'), asyncHandler(dashboardController.listQuotes));
dashboardRouter.get('/organizations/:organizationId/quotes/:quoteId',
  validate(dashboardQuoteParamsSchema, 'params'), requireOrganizationRole(), asyncHandler(dashboardController.quoteDetail));
dashboardRouter.get('/organizations/:organizationId/usage',
  ...organizationRead, validate(usageQuerySchema, 'query'), asyncHandler(dashboardController.usage));

// Pricing strategy (v2). Anyone in the workspace can read and preview; owners and admins change it.
const projectRead = [validate(projectParamsSchema, 'params'), requireOrganizationRole(), requireProjectInOrganization] as const;
const projectWrite = [validate(projectParamsSchema, 'params'), requireOrganizationRole('OWNER', 'ADMIN'), requireProjectInOrganization, requireCsrf] as const;
dashboardRouter.get('/organizations/:organizationId/projects/:projectId/strategy', ...projectRead, asyncHandler(dashboardController.getStrategy));
dashboardRouter.post('/organizations/:organizationId/projects/:projectId/strategy/preview', ...projectRead, requireCsrf,
  validate(strategyInputSchema, 'body'), asyncHandler(dashboardController.previewStrategy));
dashboardRouter.put('/organizations/:organizationId/projects/:projectId/strategy', ...projectWrite,
  validate(saveStrategySchema, 'body'), asyncHandler(dashboardController.saveStrategy));
dashboardRouter.post('/organizations/:organizationId/projects/:projectId/strategy/rollback', ...projectWrite,
  validate(rollbackStrategySchema, 'body'), asyncHandler(dashboardController.rollbackStrategy));
dashboardRouter.post('/organizations/:organizationId/projects/:projectId/price-list/publish', ...projectWrite,
  validate(publishPriceListSchema, 'body'), asyncHandler(dashboardController.publishPriceList));
dashboardRouter.get('/organizations/:organizationId/projects/:projectId/price-list/drift', ...projectRead,
  asyncHandler(dashboardController.priceListDrift));

// Going LIVE and project protection. Anyone in the workspace can read; owners and admins change.
dashboardRouter.get('/organizations/:organizationId/projects/:projectId/live', ...projectRead, asyncHandler(dashboardController.getLiveAccess));
dashboardRouter.post('/organizations/:organizationId/projects/:projectId/live/request', ...projectWrite,
  validate(liveRequestSchema, 'body'), asyncHandler(dashboardController.requestLiveAccess));
dashboardRouter.put('/organizations/:organizationId/projects/:projectId/security', ...projectWrite,
  validate(projectSecuritySchema, 'body'), asyncHandler(dashboardController.updateProjectSecurity));
dashboardRouter.patch('/organizations/:organizationId/projects/:projectId/api-keys/:apiKeyId',
  validate(apiKeyParamsSchema, 'params'), requireOrganizationRole('OWNER', 'ADMIN'), requireProjectInOrganization, requireCsrf,
  validate(apiKeyRestrictionsSchema, 'body'), asyncHandler(dashboardController.updateApiKeyRestrictions));
