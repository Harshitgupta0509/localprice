# Inactive billing snapshot

Billing routes, controllers, services, plans, schemas, dashboard page, and obsolete
billing tests were moved here during the Early Access refactor. This is a reference
snapshot, excluded from the active builds/tests. Its original relative imports are
not intended to execute from this directory. Do not restore it without a new review.

Stripe was removed from dependencies. No billing modules are imported by the API,
dashboard, signup, quota, or analytics paths. Old database tables/migrations remain
to preserve history; Early Access neither reads nor updates subscription/usage rows.
Historical billing defects are not repaired by archiving and must be addressed if
monetization is ever reintroduced.
