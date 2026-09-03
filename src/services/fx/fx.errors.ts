import { AppError } from '../../utils/app-error.js';

export class FxProviderError extends AppError {
  constructor(code: string, message: string, public readonly retryable = false) {
    super(502, code, message);
    this.name = 'FxProviderError';
  }
}
