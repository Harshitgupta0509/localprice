# Support and incident information

When reporting a LocalPrice problem, provide:

- LocalPrice `requestId` from the response header/body;
- public `quoteId`, when relevant;
- UTC timestamp and endpoint;
- TEST or LIVE mode;
- safe machine-readable error code;
- expected versus observed behavior, with sensitive values removed.

Never send the complete LocalPrice API key, dashboard password/session cookie, database or Redis URL, FX credential, Stripe secret, webhook signature, or card information. LocalPrice support should never ask for these values.

If a key may have been exposed, revoke and rotate it in the dashboard before continuing investigation.
