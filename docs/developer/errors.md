# Errors

The REST API returns a stable envelope:

```json
{
  "requestId": "req_...",
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "details": {}
  }
}
```

Branch on HTTP status and `error.code`, not `error.message`. Record `requestId` for support without logging the API key.

| HTTP | Code | Action |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | Correct the request; do not retry unchanged. |
| 400 | `PRODUCT_TYPE_REQUIRED` | Supply a supported product type or configure a project default. |
| 400 | `CONSTRAINT_NOT_SUPPORTED_FOR_FX_MODE` | Remove seller constraints or use localized mode. |
| 401 | `API_KEY_MISSING` | Send the project key as a Bearer token from the backend. |
| 401 | `API_KEY_INVALID` | Correct or replace the key. |
| 401 | `API_KEY_REVOKED` | Generate a replacement key if access is still approved. |
| 401/403 | `PROJECT_ARCHIVED` | Restore the project through the permitted dashboard/operator flow. |
| 403 | `EARLY_ACCESS_REQUIRED` | Wait for LocalPrice operator approval or resolve disabled access. |
| 404 | `RESOURCE_NOT_FOUND` | Check quote ID, project, and TEST/LIVE key mode. |
| 409 | `IDEMPOTENCY_KEY_CONFLICT` | Reuse the original payload or use a new key for a new operation. |
| 409 | `QUOTE_INVALIDATED` | Create and display a fresh quote. |
| 410 | `QUOTE_EXPIRED` | Create and display a fresh quote. |
| 413 | `REQUEST_TOO_LARGE` | Reduce the request body. |
| 422 | `CONSTRAINT_CONFLICT` | Correct incompatible seller constraints. |
| 422 | `PRICE_BELOW_MINIMUM` | Use an amount that can produce at least INR 0.01. |
| 429 | `QUOTA_EXCEEDED` | Wait until `resetsAt` or contact the operator about quota. |
| 429 | `RATE_LIMIT_EXCEEDED` | Wait for `Retry-After`; this is separate from monthly quota. |
| 502 | `FX_PROVIDER_UNAVAILABLE`, `FX_PROVIDER_TIMEOUT`, `FX_PROVIDER_ERROR`, `FX_PROVIDER_INVALID_RESPONSE` | Retry later with the same idempotency key and payload. |
| 503 | `REDIS_UNAVAILABLE`, `DATABASE_UNAVAILABLE`, `IDEMPOTENCY_RECOVERY_REQUIRED` | Retry later where the operation is safe to retry. |

The Node SDK maps these responses to `LocalPriceError` subclasses. Developers can inspect `error.name`, `error.message`, `error.code`, `error.status`, `error.requestId`, and optional `error.retryAfter`. Authentication, validation, expiry, and idempotency-conflict errors should not be retried unchanged.
