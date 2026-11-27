# Roadmap

This roadmap tracks demonstrable product capabilities, not arbitrary feature count.

## Milestone 1: Reliable checkout slice

Status: complete

- [x] Define the product specification and invariants.
- [x] Implement idempotent checkout.
- [x] Simulate decline and timeout-after-capture failures.
- [x] Prevent concurrent overselling.
- [x] Record order audit events.
- [x] Expose validated HTTP endpoints.
- [x] Build the merchant operations interface.
- [x] Verify timeout recovery in the browser.
- [x] Run type checks, eight automated tests, and production builds.

## Milestone 2: Durable processing

Status: complete

- [x] Add PostgreSQL migrations.
- [x] Add a transactional PostgreSQL backend.
- [x] Add a transactional outbox.
- [x] Add webhook delivery, backoff, and dead-letter handling.
- [x] Prove recovery after process restart using PostgreSQL 17.

## Milestone 3: Production boundaries

Status: complete

- [x] Add merchant authentication and PostgreSQL tenant isolation.
- [x] Add redacted structured logs, metrics, and request tracing.
- [x] Add a browser-level login and recovery test.
- [x] Add container and deployment configuration.
- [x] Document load-test results and operational limits.

## Future hardening

- [ ] Add webhook HMAC signatures and per-merchant endpoint configuration.
- [ ] Add human user accounts, roles, MFA, and API-key rotation.
- [ ] Use a shared rate-limit store for multiple API replicas.
- [ ] Run mixed read/write load tests in a deployed environment.

## Decision rule

A milestone is complete only when its acceptance criteria are executable and its
failure behavior is documented.

