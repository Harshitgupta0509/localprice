import type { ApiMode } from '../domain/auth/api-key.js';

export type AuthContext = {
  organizationId: string;
  projectId: string;
  apiKeyId: string;
  apiMode: ApiMode;
};
