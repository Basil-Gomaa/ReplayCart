# Deployment

## Required configuration

- POSTGRES_DB
- POSTGRES_USER
- POSTGRES_PASSWORD
- DATABASE_URL
- DEV_MERCHANT_KEY
- METRICS_TOKEN
- ALLOWED_ORIGIN
- WEBHOOK_TARGET_URL

Use independently generated secrets. Do not use values from .env.example outside
local development.

## Containers

The production composition contains:

- PostgreSQL 17 with a persistent volume and health check.
- A non-root Node.js API image that runs migrations before accepting traffic.
- An Nginx frontend with a same-origin API proxy and restrictive security headers.

~~~bash
docker compose -f compose.production.yml up --build
~~~

The console is exposed on port 8080. Enter DEV_MERCHANT_KEY in the login gate.

## Operational checks

~~~bash
curl http://localhost:8080/api/health

curl -H "Authorization: Bearer $METRICS_TOKEN" \
  http://localhost:8080/api/metrics
~~~

The deployment should not be considered production-ready until TLS terminates at a
trusted edge, backups are tested, webhook signing is implemented, and secrets come
from a managed secret store.

## Rollback

Application containers are stateless and can be rolled back independently. Database
migrations are forward-only. A schema rollback requires a reviewed compensating
migration rather than deleting migration records or editing an applied file.

