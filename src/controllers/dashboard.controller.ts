import type { RequestHandler } from 'express';
import type { PricingRulesInput } from '../schemas/dashboard.schema.js';
import * as dashboardService from '../services/dashboard.service.js';
import { getAnalytics } from '../services/analytics.service.js';
import * as platformAdmin from '../services/platform-admin.service.js';

export const listOrganizations: RequestHandler = async (request, response) => {
  response.json({ data: await dashboardService.listOrganizations(request.dashboardAuth.userId) });
};

export const requestEarlyAccess: RequestHandler = async (request, response) => {
  response.json({ data: await dashboardService.requestEarlyAccess(
    request.dashboardOrganization.organizationId,
    request.dashboardAuth.userId,
  ) });
};

export const overview: RequestHandler = async (request, response) => {
  response.json({ data: await dashboardService.getOverview(request.dashboardOrganization.organizationId) });
};

export const listProjects: RequestHandler = async (request, response) => {
  response.json({ data: await dashboardService.listProjects(request.dashboardOrganization.organizationId) });
};

export const createProject: RequestHandler = async (request, response) => {
  const project = await dashboardService.createProject(
    request.dashboardOrganization.organizationId,
    request.body.name as string,
    request.dashboardAuth.userId,
  );
  response.status(201).json({ data: project });
};

export const updateProject: RequestHandler = async (request, response) => {
  const project = await dashboardService.updateProject(
    request.dashboardOrganization.organizationId,
    request.params.projectId as string,
    request.body,
    request.dashboardAuth.userId,
  );
  response.json({ data: project });
};

export const listApiKeys: RequestHandler = async (request, response) => {
  response.json({ data: await dashboardService.listApiKeys(request.params.projectId as string) });
};

export const createApiKey: RequestHandler = async (request, response) => {
  const key = await dashboardService.createDashboardApiKey(
    request.dashboardOrganization.organizationId,
    request.params.projectId as string,
    request.body.mode,
    request.dashboardAuth.userId,
  );
  response.status(201).json({ data: key });
};

export const revokeApiKey: RequestHandler = async (request, response) => {
  const key = await dashboardService.revokeDashboardApiKey(
    request.dashboardOrganization.organizationId,
    request.params.projectId as string,
    request.params.apiKeyId as string,
    request.dashboardAuth.userId,
  );
  response.json({ data: key });
};

export const rotateApiKey: RequestHandler = async (request, response) => {
  const key = await dashboardService.rotateDashboardApiKey(
    request.dashboardOrganization.organizationId,
    request.params.projectId as string,
    request.params.apiKeyId as string,
    request.dashboardAuth.userId,
  );
  response.status(201).json({ data: key });
};

export const getPricingRules: RequestHandler = async (request, response) => {
  response.json({ data: await dashboardService.getPricingRules(request.params.projectId as string) });
};

export const updatePricingRules: RequestHandler = async (request, response) => {
  const rules = await dashboardService.updatePricingRules(
    request.dashboardOrganization.organizationId,
    request.params.projectId as string,
    request.body as PricingRulesInput,
    request.dashboardAuth.userId,
  );
  response.json({ data: rules });
};

export const listQuotes: RequestHandler = async (request, response) => {
  response.json({ data: await dashboardService.listQuotes(request.dashboardOrganization.organizationId, request.query as never) });
};

export const quoteDetail: RequestHandler = async (request, response) => {
  response.json({ data: await dashboardService.getQuoteDetail(request.dashboardOrganization.organizationId, request.params.quoteId as string) });
};

export const usage: RequestHandler = async (request, response) => {
  response.json({ data: await getAnalytics(request.dashboardOrganization.organizationId) });
};

export const updateOrganization: RequestHandler = async (request, response) => {
  response.json({ data: await dashboardService.updateOrganization(
    request.dashboardOrganization.organizationId,
    request.body.name as string,
    request.dashboardAuth.userId,
  ) });
};

export const activity: RequestHandler = async (request, response) => {
  response.json({ data: await dashboardService.listAuditEvents(request.dashboardOrganization.organizationId) });
};

export const listMembers: RequestHandler = async (request, response) => {
  response.json({ data: await dashboardService.listMembers(request.dashboardOrganization.organizationId) });
};

export const addMember: RequestHandler = async (request, response) => {
  response.status(201).json({ data: await dashboardService.addMember(
    request.dashboardOrganization.organizationId, request.body.email, request.body.role, request.dashboardAuth.userId,
  ) });
};

export const updateMemberRole: RequestHandler = async (request, response) => {
  response.json({ data: await dashboardService.updateMemberRole(
    request.dashboardOrganization.organizationId, request.params.userId as string, request.body.role, request.dashboardAuth.userId,
  ) });
};

const platformOperator = (request: Parameters<RequestHandler>[0]) => request.dashboardAuth.email;
export const platformOverview: RequestHandler = async (_request, response) => { response.json({ data: await platformAdmin.getPlatformOverview() }); };
export const platformOrganizations: RequestHandler = async (request, response) => { response.json({ data: await platformAdmin.listPlatformOrganizations(request.query.status as 'PENDING' | 'APPROVED' | 'DISABLED' | 'REVOKED' | undefined) }); };
export const platformOrganization: RequestHandler = async (request, response) => { response.json({ data: await platformAdmin.getPlatformOrganization(request.params.organizationId as string) }); };
export const platformOrganizationAccess: RequestHandler = async (request, response) => { response.json({ data: await platformAdmin.changeOrganizationAccess(request.params.organizationId as string, request.body.status, platformOperator(request)) }); };
export const platformOrganizationQuota: RequestHandler = async (request, response) => { response.json({ data: await platformAdmin.changeOrganizationQuota(request.params.organizationId as string, request.body.monthlyRequestLimit, platformOperator(request)) }); };
export const platformProjectAccess: RequestHandler = async (request, response) => { response.json({ data: await platformAdmin.changeProjectAccess(request.params.projectId as string, request.body.status, platformOperator(request)) }); };
export const platformProjectQuota: RequestHandler = async (request, response) => { response.json({ data: await platformAdmin.changeProjectQuota(request.params.organizationId as string, request.params.projectId as string, request.body.monthlyRequestLimit, platformOperator(request)) }); };
export const platformApiKeyCreate: RequestHandler = async (request, response) => { response.status(201).json({ data: await platformAdmin.createPlatformApiKey(request.params.organizationId as string, request.params.projectId as string, request.body.mode, platformOperator(request)) }); };
export const platformApiKeyRevoke: RequestHandler = async (request, response) => { response.json({ data: await platformAdmin.revokePlatformApiKey(request.params.organizationId as string, request.params.projectId as string, request.params.apiKeyId as string, platformOperator(request)) }); };

export const previewQuote: RequestHandler = async (request, response) => {
  response.json({ data: await dashboardService.previewQuote(request.dashboardOrganization.organizationId, request.params.projectId as string, request.body) });
};
export const platformFeedback: RequestHandler = async (_request, response) => { response.json({ data: await platformAdmin.listPlatformFeedback() }); };
