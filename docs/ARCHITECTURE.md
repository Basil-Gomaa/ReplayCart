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

The first milestone serializes in-memory operations to prove behavior without
infrastructure. The PostgreSQL milestone will put inventory reservation, order
creation, and outbox insertion in one transaction. Payment remains an external
side effect protected by its own idempotency key.

## Testing

- Domain tests exercise retries, conflicts, declines, and concurrency.
- HTTP tests verify validation and status-code contracts.
- Browser tests will cover merchant recovery after the dashboard stabilizes.

