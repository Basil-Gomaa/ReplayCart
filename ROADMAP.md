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

Status: planned

- [ ] Add PostgreSQL migrations.
- [ ] Replace in-memory repositories with transactional adapters.
- [ ] Add a transactional outbox.
- [ ] Add webhook delivery, backoff, and dead-letter handling.
- [ ] Prove recovery after process restart.

## Milestone 3: Production boundaries

Status: planned

- [ ] Add merchant authentication and authorization.
- [ ] Add structured logs, metrics, and request tracing.
- [ ] Add browser-level recovery tests.
- [ ] Add container and deployment configuration.
- [ ] Document load-test results and operational limits.

## Decision rule

A milestone is complete only when its acceptance criteria are executable and its
failure behavior is documented.

