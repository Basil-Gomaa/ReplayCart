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

## Why this project exists

A payment provider may capture money and time out before the checkout service
receives the response. A naive retry can charge the customer twice. ReplayCart
makes that failure reproducible and demonstrates safe recovery.

No real payments or customer data are used.

