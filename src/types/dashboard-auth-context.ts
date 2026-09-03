export type DashboardRole = 'OWNER' | 'ADMIN' | 'MEMBER';

export type DashboardAuthContext = {
  sessionId: string;
  userId: string;
  email: string;
  name: string;
  csrfHash: string;
  expiresAt: Date;
};

export type DashboardOrganizationAccess = {
  organizationId: string;
  role: DashboardRole;
};
