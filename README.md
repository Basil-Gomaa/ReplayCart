# ReplayCart

ReplayCart is a fault-tolerant checkout simulator for demonstrating reliable
commerce engineering. It focuses on idempotency, inventory concurrency, payment
ambiguity, auditability, and safe recovery.

The project deliberately uses a small domain rather than imitating an entire
storefront. The interesting work is what happens when external systems fail.

## Current milestone

- Idempotent checkout
- Inventory protection
- Deterministic payment failures
- Order audit history
- Merchant-facing dashboard
- Automated domain and HTTP tests

Read [SPEC.md](./SPEC.md) and [the architecture](./docs/ARCHITECTURE.md).

## Local development

Prerequisites: Node.js 22+ and npm 10+.

~~~bash
npm install
npm run dev
~~~

The API runs at http://localhost:3001 and the web app at http://localhost:5173.

~~~bash
npm test
npm run typecheck
npm run build
~~~

## Durable mode

The default command uses ephemeral storage so the project is easy to explore.
Durable mode runs the same API against PostgreSQL:

~~~bash
cp .env.example .env
npm run db:up
npm run db:migrate
set -a && source .env && set +a
npm run dev
~~~

When WEBHOOK_TARGET_URL is configured, the worker drains the transactional outbox,
retries failed deliveries with exponential backoff, and moves the fifth failure to
the dead-letter state. The operations dashboard can replay dead-lettered events.

Run the database-backed verification separately:

~~~bash
TEST_DATABASE_URL=postgres://replaycart:replaycart@127.0.0.1:5432/replaycart \
  npm run test:integration --workspace @replaycart/api
~~~

## Why this project exists

A payment provider may capture money and time out before the checkout service
receives the response. A naive retry can charge the customer twice. ReplayCart
makes that failure reproducible and demonstrates safe recovery.

No real payments or customer data are used.

