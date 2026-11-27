# Load-test baseline

Date: 2026-11-27  
Tool: autocannon 9  
Runtime: Node.js 24.22.1 on local Apple Silicon  
Profile: 25 concurrent connections for 10 seconds

## Scenario

The script repeatedly requests the authenticated product-list endpoint. This
exercises API-key hashing, authentication, routing, JSON serialization, and—when
enabled—the PostgreSQL connection pool and tenant-scoped product query.

Run it with:

~~~bash
npm run load:test

LOAD_DATABASE_URL=postgres://127.0.0.1:5432/replaycart \
  npm run load:test
~~~

## Results

| Storage path | Requests | Average req/s | Average latency | p99 latency | Errors |
| --- | ---: | ---: | ---: | ---: | ---: |
| In-memory | 529,346 | 48,120.73 | 0.01 ms | 0 ms | 0 |
| PostgreSQL 17 | 257,471 | 23,405.82 | 0.69 ms | 1 ms | 0 |

## Interpretation

These are local loopback baselines, not production capacity claims. They exclude
network latency, TLS, container limits, multi-host database latency, and write
contention. Their purpose is to make performance work reproducible and to catch
large regressions in request overhead.

The next meaningful benchmark should run the deployed containers and include a
mixed workload of checkout writes, idempotent replays, order reads, and webhook
delivery while collecting database saturation and tail-latency metrics.

