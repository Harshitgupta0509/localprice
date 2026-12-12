export class DashboardApiError extends Error {
  constructor(public status: number, public code: string, message: string, public requestId?: string, public details?: unknown) { super(message); }
}

const csrfToken = () => document.cookie.split('; ').find((entry) => entry.startsWith('localprice_csrf='))
  ?.split('=').slice(1).join('=');

export const api = async <T>(path: string, options: RequestInit = {}): Promise<T> => {
  const method = options.method ?? 'GET';
  const headers = new Headers(options.headers);
  if (options.body) headers.set('Content-Type', 'application/json');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase())) {
    const token = csrfToken();
    if (token) headers.set('X-CSRF-Token', decodeURIComponent(token));
  }
  let response: Response;
  try {
    response = await fetch(`/v1/dashboard${path}`, { ...options, headers, credentials: 'include' });
  } catch {
    throw new DashboardApiError(0, 'NETWORK_ERROR', 'Unable to reach LocalPrice. Check your connection and try again.');
  }
  if (response.status === 204) return undefined as T;
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new DashboardApiError(
    response.status,
    payload.error?.code ?? 'REQUEST_FAILED',
    payload.error?.message ?? 'The request could not be completed.',
    payload.requestId,
    payload.error?.details,
  );
  return payload.data as T;
};
