import { Router } from 'express';
import * as authController from '../controllers/dashboard-auth.controller.js';
import * as dashboardController from '../controllers/dashboard.controller.js';
import { requireCsrf, requireDashboardSession } from '../middleware/dashboard-auth.js';
import { requireOrganizationRole, requireProjectInOrganization } from '../middleware/dashboard-authorization.js';
import { validate } from '../middleware/validate.js';
import {
  apiKeyCreateSchema,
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
  signupSchema,
  usageQuerySchema,
} from '../schemas/dashboard.schema.js';
import { asyncHandler } from '../utils/async-handler.js';
import { enforceDashboardAuthRateLimit } from '../middleware/dashboard-auth-rate-limit.js';
import { getAnalytics } from '../services/analytics.service.js';
import { getQuota } from '../services/early-access.service.js';
import { feedbackSchema, submitFeedback } from '../services/feedback.service.js';

export const dashboardRouter = Router();

dashboardRouter.post('/auth/signup', validate(signupSchema, 'body'), enforceDashboardAuthRateLimit, asyncHandler(authController.signup));
dashboardRouter.post('/auth/login', validate(loginSchema, 'body'), enforceDashboardAuthRateLimit, asyncHandler(authController.login));

dashboardRouter.use(requireDashboardSession);
dashboardRouter.get('/auth/session', asyncHandler(authController.currentSession));
dashboardRouter.post('/auth/logout', requireCsrf, asyncHandler(authController.logout));
dashboardRouter.get('/organizations', asyncHandler(dashboardController.listOrganizations));

const organizationRead = [validate(organizationParamsSchema, 'params'), requireOrganizationRole()] as const;
const organizationWrite = [validate(organizationParamsSchema, 'params'), requireOrganizationRole('OWNER', 'ADMIN'), requireCsrf] as const;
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
