export type LocalPriceErrorOptions = {
  code: string;
  status: number;
  requestId?: string;
  retryAfter?: number;
};

export class LocalPriceError extends Error {
  readonly code: string;
  readonly status: number;
  readonly requestId?: string;
  readonly retryAfter?: number;

  constructor(message: string, options: LocalPriceErrorOptions) {
    super(message);
    this.name = new.target.name;
    this.code = options.code;
    this.status = options.status;
    this.requestId = options.requestId;
    this.retryAfter = options.retryAfter;
  }
}

export class AuthenticationError extends LocalPriceError {}
export class RateLimitError extends LocalPriceError {}
export class ValidationError extends LocalPriceError {}
export class IdempotencyConflictError extends LocalPriceError {}
export class ServiceUnavailableError extends LocalPriceError {}
export class QuoteExpiredError extends LocalPriceError {}
export class TimeoutError extends ServiceUnavailableError {}
