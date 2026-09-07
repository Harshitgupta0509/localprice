import { randomUUID } from 'node:crypto';
import {
  AuthenticationError,
  IdempotencyConflictError,
  LocalPriceError,
  QuoteExpiredError,
  RateLimitError,
  ServiceUnavailableError,
  TimeoutError,
  ValidationError,
} from './errors.js';
import type {
  ApiQuote,
  LocalPriceConfig,
  Quote,
  QuoteCreateOptions,
  QuoteCreateParams,
  QuoteVerification,
  RequestOptions,
} from './types.js';

type ErrorPayload = { requestId?: string; error?: { code?: string; message?: string } };
type InternalConfig = Required<Pick<LocalPriceConfig, 'baseUrl' | 'timeout' | 'maxRetries'>> & Pick<LocalPriceConfig, 'requestId'>;

const sleep = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));
const parseRetryAfter = (value: string | null): number | undefined => {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, Math.ceil((date - Date.now()) / 1000)) : undefined;
};

const mapQuote = (quote: ApiQuote): Quote => ({
  id: quote.quoteId,
  status: quote.status,
  mode: quote.mode,
  pricingMode: quote.pricingMode,
  source: { amount: quote.sourceAmount, currency: quote.sourceCurrency },
  localized: { amount: quote.localizedAmount, currency: quote.localizedCurrency },
  targetMarket: quote.targetMarket,
  productType: quote.productType,
  pricingModelVersion: quote.pricingModelVersion,
  fx: quote.fx,
  adjustments: quote.adjustments,
  constraints: quote.constraints,
  recommendation: quote.recommendation,
  rounding: quote.rounding,
  createdAt: quote.createdAt,
  expiresAt: quote.expiresAt,
});

const toError = (status: number, payload: ErrorPayload, headers: Headers): LocalPriceError => {
  const code = payload.error?.code ?? `HTTP_${status}`;
  const message = payload.error?.message ?? 'LocalPrice request failed';
  const options = {
    code,
    status,
    requestId: payload.requestId ?? headers.get('x-request-id') ?? undefined,
    retryAfter: parseRetryAfter(headers.get('retry-after')),
  };
  if (status === 401 || code.startsWith('API_KEY_')) return new AuthenticationError(message, options);
  if (status === 429 || code === 'RATE_LIMIT_EXCEEDED') return new RateLimitError(message, options);
  if (code === 'IDEMPOTENCY_KEY_CONFLICT' || code === 'IDEMPOTENCY_REQUEST_IN_PROGRESS') return new IdempotencyConflictError(message, options);
  if (code === 'QUOTE_EXPIRED') return new QuoteExpiredError(message, options);
  if (status === 400 || status === 413 || status === 422 || code === 'VALIDATION_ERROR') return new ValidationError(message, options);
  if (status >= 500) return new ServiceUnavailableError(message, options);
  return new LocalPriceError(message, options);
};

class HttpClient {
  private readonly apiKey: string;
  private readonly config: InternalConfig;

  constructor(config: LocalPriceConfig) {
    if (!config.apiKey?.trim()) throw new TypeError('LocalPrice apiKey is required');
    if (config.timeout !== undefined && (!Number.isFinite(config.timeout) || config.timeout <= 0)) throw new TypeError('timeout must be positive');
    if (config.maxRetries !== undefined && (!Number.isInteger(config.maxRetries) || config.maxRetries < 0 || config.maxRetries > 5)) throw new TypeError('maxRetries must be an integer from 0 to 5');
    this.apiKey = config.apiKey;
    this.config = {
      baseUrl: (config.baseUrl ?? 'https://www.localpriceapi.online').replace(/\/$/, ''),
      timeout: config.timeout ?? 10_000,
      maxRetries: config.maxRetries ?? 2,
      requestId: config.requestId,
    };
  }

  async request<T>(method: 'GET' | 'POST', path: string, body: unknown, options: RequestOptions & { idempotencyKey?: string }, safeToRetry: boolean): Promise<T> {
    for (let attempt = 0; attempt <= this.config.maxRetries; attempt += 1) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), options.timeout ?? this.config.timeout);
      const headers = new Headers({ Authorization: `Bearer ${this.apiKey}`, Accept: 'application/json' });
      if (body !== undefined) headers.set('Content-Type', 'application/json');
      if (options.idempotencyKey) headers.set('Idempotency-Key', options.idempotencyKey);
      const requestId = options.requestId ?? this.config.requestId;
      if (requestId) headers.set('X-Request-Id', requestId);

      try {
        const response = await fetch(`${this.config.baseUrl}${path}`, {
          method,
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: controller.signal,
        });
        clearTimeout(timeout);
        const payload = await response.json().catch(() => ({})) as ErrorPayload & { data?: T };
        if (response.ok) return payload.data as T;

        const retryAfter = parseRetryAfter(response.headers.get('retry-after'));
        const retryableStatus = [500, 502, 503, 504].includes(response.status);
        const retryable = safeToRetry && (retryableStatus || (response.status === 429 && retryAfter !== undefined));
        if (retryable && attempt < this.config.maxRetries) {
          await sleep(retryAfter !== undefined ? Math.min(retryAfter * 1000, 30_000) : 100 * 2 ** attempt);
          continue;
        }
        throw toError(response.status, payload, response.headers);
      } catch (error) {
        clearTimeout(timeout);
        if (error instanceof LocalPriceError) throw error;
        const timedOut = controller.signal.aborted;
        if (safeToRetry && attempt < this.config.maxRetries) {
          await sleep(100 * 2 ** attempt);
          continue;
        }
        if (timedOut) throw new TimeoutError('LocalPrice request timed out', { code: 'REQUEST_TIMEOUT', status: 0 });
        throw new ServiceUnavailableError('Unable to reach LocalPrice', { code: 'NETWORK_ERROR', status: 0 });
      }
    }
    throw new ServiceUnavailableError('Unable to reach LocalPrice', { code: 'NETWORK_ERROR', status: 0 });
  }
}

export class LocalPrice {
  readonly quotes: {
    create: (params: QuoteCreateParams, options?: QuoteCreateOptions) => Promise<Quote>;
    retrieve: (quoteId: string, options?: RequestOptions) => Promise<Quote>;
    verify: (quoteId: string, options?: RequestOptions) => Promise<QuoteVerification>;
  };

  constructor(config: LocalPriceConfig) {
    const client = new HttpClient(config);
    this.quotes = {
      create: async (params, options = {}) => mapQuote(await client.request<ApiQuote>(
        'POST', '/v1/prices/quote', params, options, Boolean(options.idempotencyKey),
      )),
      retrieve: async (quoteId, options = {}) => mapQuote(await client.request<ApiQuote>(
        'GET', `/v1/prices/quotes/${encodeURIComponent(quoteId)}`, undefined, options, true,
      )),
      verify: (quoteId, options = {}) => client.request<QuoteVerification>(
        'POST', `/v1/prices/quotes/${encodeURIComponent(quoteId)}/verify`, undefined, options, true,
      ),
    };
  }
}

export const generateIdempotencyKey = (prefix = 'quote'): string => `${prefix}-${randomUUID()}`;
