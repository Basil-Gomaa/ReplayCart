# ADR 0003: Merchant-scoped high-entropy API keys

Date: 2026-11-27  
Status: Accepted for the portfolio milestone

## Context

ReplayCart needs to prove tenant isolation without adding an unrelated identity
provider or pretending that a complete customer identity system exists.

## Decision

Authenticate requests with high-entropy merchant API keys. Store only SHA-256 key
hashes, support revocation in the schema, and resolve every protected request to a
merchant principal. Pass merchant_id explicitly through the application boundary
and include it in every durable query.

The browser accepts the key at runtime and stores it for the current tab only. It
is not embedded into the production bundle.

## Consequences

- Server-to-server and demonstration clients have a small, auditable mechanism.
- Cross-merchant access can be tested directly.
- API keys do not provide users, roles, MFA, or delegated access.
- A real merchant product should add key rotation and an identity layer without
  weakening the database tenant boundary.

