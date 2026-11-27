# Architecture

## Context

ReplayCart has a checkout form and a merchant order console. Both use one HTTP API.
The payment provider is simulated so failure modes are deterministic and safe.

~~~text
React dashboard
      |
      v
Fastify HTTP adapter
      |
      v
Checkout service ---- Payment gateway
      |
      +---- Order repository
      +---- Inventory repository
      +---- Idempotency repository
~~~

## Boundaries

The domain service knows nothing about HTTP or React. Repositories and the payment
gateway are interfaces. This keeps domain tests fast and makes PostgreSQL an
adapter rather than a rewrite.

## Checkout algorithm

1. Validate and normalize the request at the HTTP boundary.
2. Hash the normalized request.
3. Reserve the idempotency key for that request hash.
4. Reserve inventory atomically.
5. Create a pending order.
6. Capture payment using the same operation key.
7. Mark the order paid, declined, or payment-unknown.
8. Store the completed response for safe replay.

The timeout-after-capture scenario leaves the order in payment_unknown. A retry
asks the gateway about the same operation and receives the original capture.

## Consistency

Ephemeral mode serializes in-memory operations for a zero-setup demonstration.
Durable mode uses PostgreSQL row locks and advisory locks:

1. Inventory reservation, pending-order creation, and idempotency-key insertion
   commit in one transaction.
2. The simulated external payment capture commits separately under the same
   operation key.
3. Final order state, audit history, and an outbox event commit together.

If the process stops after payment capture but before order finalization, a retry
reads the stored capture and completes the original order. It does not charge again
or reserve inventory again.

## Webhook delivery

Workers claim eligible outbox rows with FOR UPDATE SKIP LOCKED. Failed requests use
exponential backoff capped at five minutes. The fifth failure moves the event to
the dead-letter state. A merchant can reset a dead event through the replay API.

A processing claim older than one minute is returned to pending during worker
startup, covering a process stop while a delivery is in flight.

## Authentication and tenant isolation

The HTTP boundary hashes a high-entropy merchant API key and resolves it to a
merchant principal. The application passes merchant_id explicitly to its backend.
PostgreSQL queries scope products, orders, idempotency keys, simulated payments,
and outbox events to that principal. Keys and operation IDs can safely overlap
between merchants.

The production browser bundle contains no key. An operator enters it into a
session-only access screen.

## Observability

Every response carries x-request-id. Fastify emits structured logs with merchant
and monitoring credentials redacted. The metrics endpoint exports request totals
and latency aggregates in Prometheus text format. A separate bearer token protects
metrics in configured environments.

## Testing

- Domain tests exercise retries, conflicts, declines, and concurrency.
- HTTP tests verify validation and status-code contracts.
- PostgreSQL integration tests prove restart recovery and dead-letter replay.
- PostgreSQL integration tests prove cross-merchant isolation.
- Playwright covers merchant login and uncertain-payment recovery.

