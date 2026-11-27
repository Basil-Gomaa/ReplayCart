# ADR 0002: Use a transactional outbox for merchant webhooks

Date: 2026-11-27  
Status: Accepted

## Context

Updating an order and sending an HTTP webhook cannot be one atomic transaction. If
the process stops between those operations, sending first can publish uncommitted
state, while sending second can lose the notification.

## Decision

Insert an outbox row in the same PostgreSQL transaction that changes the order.
An asynchronous worker claims committed rows with FOR UPDATE SKIP LOCKED and sends
them with a stable event ID.

Failures use exponential backoff. After five attempts the event becomes dead and
requires explicit replay from the merchant console.

## Consequences

- A committed order transition always has a durable delivery record.
- Multiple workers can safely share the queue.
- Consumers must treat the stable event ID as idempotent because delivery is
  at-least-once rather than exactly-once.
- Operations staff gain visibility and control over failed events.

