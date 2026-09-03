import type { AuthContext } from './auth-context.js';
import type { DashboardAuthContext, DashboardOrganizationAccess } from './dashboard-auth-context.js';

declare global {
  namespace Express {
    interface Request {
      auth: AuthContext;
      dashboardAuth: DashboardAuthContext;
      dashboardOrganization: DashboardOrganizationAccess;
    }
  }
}

export {};
