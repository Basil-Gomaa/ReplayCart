# Threat model

## Scope

ReplayCart protects merchant operations, order history, webhook delivery state,
and inventory. It does not process real payment credentials.

## Trust boundaries

- Browser to edge proxy over HTTPS.
- Edge proxy to the API container.
- API to PostgreSQL.
- Webhook worker to merchant-configured HTTPS endpoints.

## Threats and controls

### Cross-merchant data access

Every protected request resolves a high-entropy API key to one merchant principal.
Database queries include merchant_id, and integration tests prove that one merchant
cannot list or fetch another merchant's orders. Idempotency and simulated payment
keys are composite merchant-scoped keys.

### Credential disclosure

API keys are stored as SHA-256 hashes because they are generated high-entropy
secrets rather than human passwords. Structured logs redact merchant and monitoring
credentials. The production frontend accepts a key at runtime and keeps it in
sessionStorage instead of compiling it into the bundle or persisting it indefinitely.

Production must use HTTPS. A browser API key remains accessible to JavaScript in
that tab, so preventing cross-site scripting is critical. The edge configuration
uses a restrictive Content Security Policy and loads no third-party scripts or fonts.

### Brute force and resource exhaustion

The API applies a global per-client rate limit. Production CORS accepts only the
configured frontend origin. PostgreSQL pools and webhook request timeouts bound
resource use. These controls should be tuned from production traffic rather than
treated as final values.

### Duplicate or forged webhook processing

Outbox events use stable event IDs, and consumers are expected to deduplicate them.
The current simulator does not sign webhook bodies. HMAC signing and per-merchant
webhook secrets remain required before connecting real external consumers.

### Lost or stuck background work

Workers claim rows with FOR UPDATE SKIP LOCKED. A claim older than one minute is
returned to pending at worker startup. Five failed attempts enter a visible
dead-letter state that requires explicit replay.

## Known limitations

- No user accounts, roles, or key-rotation interface yet.
- Webhooks are not signed.
- The demo provisions one development key from environment configuration.
- Rate limiting is process-local; a distributed deployment needs a shared store.
- Audit events are append-only by application convention, not database permissions.

