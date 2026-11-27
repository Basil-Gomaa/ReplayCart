# ReplayCart Product Specification

Status: Draft for implementation  
Owner: Basil Gomaa  
Last updated: 2026-11-27

## 1. Problem

Checkout systems operate across unreliable boundaries. A payment can succeed while
the response times out, causing the client to retry. Webhooks can arrive more than
once or out of order. Inventory can be purchased concurrently.

ReplayCart is a merchant-facing system that demonstrates how to make those
failures visible and recoverable without producing duplicate orders or overselling.

## 2. Product goal

Give a merchant enough information and control to understand a checkout failure,
confirm whether money moved, and safely retry failed work.

## 3. Success criteria

- Repeating an identical checkout with the same idempotency key creates one order
  and returns the original result.
- Reusing an idempotency key for a different request is rejected.
- Two concurrent attempts to buy the last unit cannot both succeed.
- A payment timeout after capture does not create a second charge on retry.
- A merchant can inspect order state and its processing history.
- Automated tests prove the failure cases above.

## 4. Users

### Merchant operator

Needs to see orders, understand failures, and retry recoverable work safely.

### Customer application

Needs a stable checkout API that tolerates network retries.

### Developer

Needs request IDs, structured errors, and an audit trail to diagnose incidents.

## 5. Scope

### MVP

- Product catalogue with inventory.
- Checkout endpoint accepting an idempotency key.
- Deterministic payment simulator with success, decline, and timeout-after-capture modes.
- Inventory reservation protected from concurrent overselling.
- Order list and order-detail API.
- Merchant dashboard for submitting a checkout and inspecting orders.
- Audit events for meaningful state transitions.
- Unit and API-level tests.

### Follow-up

- Authentication and merchant isolation.
- Metrics and a deployable container image.

### Durable processing

- PostgreSQL persistence and migrations.
- Restart-safe idempotency and simulated payment records.
- Transactional outbox insertion with order-state changes.
- Webhook delivery with exponential backoff.
- Dead-letter state after five attempts and explicit merchant replay.

### Production boundary

- High-entropy merchant API keys stored only as hashes.
- Merchant-scoped products, orders, idempotency records, payments, and outbox events.
- Redacted structured logs and end-to-end request IDs.
- Prometheus-format HTTP request metrics.
- Rate limiting, restricted production CORS, and edge security headers.
- Playwright coverage of login and payment recovery.
- Reproducible container deployment and load-test scripts.

### Non-goals

- Processing real money.
- A consumer storefront or complete Shopify clone.
- Production-grade tax, shipping, discounts, or multi-currency support.

## 6. Domain rules

1. Money is represented as integer cents.
2. An idempotency key belongs to one normalized checkout request.
3. A captured payment has a stable payment ID.
4. Inventory cannot become negative.
5. Order state changes are recorded as append-only audit events.
6. Retrying an operation must not repeat an already-completed side effect.

## 7. API contract

### POST /api/checkouts

Required header: Idempotency-Key (8–128 characters).

Request:

~~~json
{
  "productId": "starter-mug",
  "quantity": 1,
  "customerEmail": "merchant@example.com",
  "paymentScenario": "success"
}
~~~

Responses:

- 201: checkout created.
- 200: an identical request was replayed.
- 409: key reused with different data, or insufficient inventory.
- 422: payment declined.
- 503: simulated timeout; retrying with the same key is safe.

### GET /api/orders

Returns newest orders first.

### GET /api/orders/:id

Returns the order and its audit events.

### GET /api/webhooks

Returns the latest transactional outbox delivery records.

### POST /api/webhooks/:id/replay

Moves a dead-lettered event back to the pending state with its attempt count reset.

## 8. Quality bar

- TypeScript strict mode.
- Domain behavior tested without HTTP.
- HTTP contracts tested through Fastify injection.
- No secrets committed.
- CI runs type checking, tests, and builds.
- Comments explain decisions, not syntax.
- Cross-merchant isolation is verified against PostgreSQL.
- Production frontend bundles contain no merchant credentials.

## 9. Delivery plan

1. Establish the specification, architecture, and test strategy.
2. Implement the in-memory domain slice and failure simulator.
3. Expose the HTTP API with validation and structured errors.
4. Build the merchant dashboard.
5. Add PostgreSQL, webhooks, observability, and deployment.

## 10. Open questions

- Should a declined payment release inventory immediately or after a reservation window?
- Which events should be visible to merchants versus developers?
- Should webhook replay retain the original signature and payload byte-for-byte?

