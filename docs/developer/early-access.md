# Early Access: approval, quotas, and feedback

Early access is currently available to selected early users while we are validating the pricing engine.

Access is selected, finite, and subject to review—not a promise of permanent or unlimited access.

## Onboarding

1. Sign up; your organization starts `PENDING` with a finite configured quota.
2. Create a project and configure its pricing rules while awaiting approval.
3. A **LocalPrice operator**, not your organization's OWNER/ADMIN, explicitly approves access.
4. An organization OWNER/ADMIN can then create TEST/LIVE keys. Keep secrets server-side.
5. Test both `localized` and `fx` modes, retrieve the quote, and verify it on your backend.
6. Use only the stored verified INR amount in your own payment integration.
7. Monitor Usage & Analytics and send dashboard feedback.

PENDING, DISABLED, and REVOKED organizations cannot create, rotate, or use API keys.
Their dashboard stays available so they can see status and contact the operator.
Revoking organization access permanently revokes its existing keys. Re-approval
does not resurrect them. There is no public approval or quota-adjustment endpoint.

## Monthly quota

Each organization and project has an explicit integer `monthlyRequestLimit`.
`EARLY_ACCESS_MONTHLY_REQUEST_LIMIT=1000` is the free default for newly created records;
operator overrides are stored in PostgreSQL. Zero is a valid operator-set stop limit.

When usage reaches 80% and again at 100% of either limit, workspace owners and admins get one email per period, and the dashboard shows a banner. The platform owner is also emailed
when a workspace reaches 100%, so a raised limit can start as a conversation.

Both the organization-wide and project-specific limit must have capacity. TEST and
LIVE consume the same monthly quota, but keep separate quote ownership, API keys,
idempotency namespaces, and Redis rate-limit buckets. Creating more projects/keys
does not increase an organization's allocation.

The period is the UTC calendar month, starting on day 1 at 00:00 UTC. No cron reset
is required: counters are unique per scope and period. Quota edits take effect
immediately without resetting consumed usage. Limits do not roll over.

One successful quote creation or verification consumes one operation. Each repeated
successful verification is a separate operation. Idempotent create replays,
retrievals, rejected/failed operations, login, dashboard, docs, health and readiness
do not consume quota. Verification itself does not charge a customer.

Exhaustion returns `429 QUOTA_EXCEEDED` with `scope`, `limit`, `used`, `remaining`,
and `resetsAt` in error details. Wait for that reset or contact the operator; do not
retry rapidly. This differs from `429 RATE_LIMIT_EXCEEDED` with `Retry-After` for
the short-term Redis limit.

## Durable quote identity

Use `Idempotency-Key` for every logical quote creation. PostgreSQL uniquely scopes
its SHA-256 key hash by project, TEST/LIVE mode and endpoint. The normalized input
fingerprint includes pricingMode. Changed input with the same key returns 409.

Quote, quota increments, successful-operation ledger, and completed response commit
together. A crash after commit or Redis response-cache failure cannot create a second
quote when the same key is retried. Replay remains available at exhausted quota,
but still requires active organization/project/key access. It returns the original
response; verification checks current expiry, so create a new logical quote when needed.

Redis response-cache TTL is not the durable identity lifetime. Completed database
identities are not automatically purged in this release. Never reuse keys across
logical operations. Requests without a key cannot be deduplicated after an ambiguous
network failure; the SDK only retries creates when a key is supplied.

## Consistency and privacy

Successful-operation analytics derive from the transactionally committed ledger.
If its insert fails, the entire transaction rolls back. There is no committed quote
followed by a fallible post-commit usage-completion step. Secondary HTTP outcome/latency
aggregates run after response completion; their failures are logged and never change
a successful response. Such failure-only metrics may have gaps during database outages.

No analytics payload contains API secrets, raw bodies, card details, browsing
history, or client IPs. Feedback is optional, at most 2,000 characters; do not submit
credentials or customer personal data. Quote/project feedback references are scoped
to the organization. LocalPrice never processes your customers' payments.
