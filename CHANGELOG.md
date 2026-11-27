# Changelog

All notable changes are recorded here. The project uses semantic versioning after
the first tagged release.

## Unreleased

### Added

- Initial ReplayCart product specification and modular-monolith decision.
- Idempotent checkout domain service.
- Deterministic payment success, decline, and timeout-after-capture scenarios.
- Serialized inventory reservation for the in-memory milestone.
- Order audit history and merchant inspection endpoints.
- React operations dashboard with safe same-key retry.
- Domain and HTTP contract tests.
- GitHub Actions verification workflow.
- PostgreSQL schema, migration runner, and durable checkout backend.
- Restart-safe simulated payment records.
- Transactional outbox with concurrent worker claims.
- Exponential webhook retry, dead-letter handling, and merchant replay API.
- Webhook delivery console in the merchant dashboard.
- PostgreSQL integration tests for restart recovery and dead-letter replay.
- Merchant API-key authentication and database-enforced tenant isolation.
- Credential-redacted logs, request tracing, metrics, rate limiting, and CORS controls.
- Session-only merchant access screen with no production key embedded in the bundle.
- Playwright browser recovery test.
- API and Nginx container definitions with deployment documentation.
- Reproducible in-memory and PostgreSQL load-test baselines.

