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
npm run test:e2e
~~~

The local merchant key is replaycart-demo-key. Production builds do not contain a
key; the operator enters one through the session-only access screen.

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

## Production boundary

Milestone 3 adds merchant-scoped authentication, database tenant isolation,
redacted structured logs, request IDs, Prometheus-format metrics, rate limiting,
browser tests, container definitions, and reproducible load tests.

- [Threat model](./docs/THREAT_MODEL.md)
- [Deployment guide](./docs/DEPLOYMENT.md)
- [Load-test baseline](./docs/LOAD_TEST.md)

~~~bash
POSTGRES_DB=replaycart \
POSTGRES_USER=replaycart \
POSTGRES_PASSWORD=replace-me \
DATABASE_URL=postgres://replaycart:replace-me@postgres:5432/replaycart \
DEV_MERCHANT_KEY=replace-me \
METRICS_TOKEN=replace-me \
ALLOWED_ORIGIN=http://localhost:8080 \
docker compose -f compose.production.yml up --build
~~~

## Why this project exists

A payment provider may capture money and time out before the checkout service
receives the response. A naive retry can charge the customer twice. ReplayCart
makes that failure reproducible and demonstrates safe recovery.

No real payments or customer data are used.

