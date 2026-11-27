import autocannon from "autocannon";
import {
  PostgresAuthService,
  StaticAuthService,
  provisionMerchantKey,
} from "../apps/api/src/application/auth.js";
import { buildApp } from "../apps/api/src/http/app.js";
import { createPool } from "../apps/api/src/postgres/database.js";
import { DurableBackend } from "../apps/api/src/postgres/durable-backend.js";
import { runMigrations } from "../apps/api/src/postgres/migrate.js";

const databaseUrl = process.env.LOAD_DATABASE_URL;
const apiKey = "replaycart-load-test-key";
const app = databaseUrl
  ? await (async () => {
      const pool = createPool(databaseUrl);
      await runMigrations(pool);
      await provisionMerchantKey(
        pool,
        { id: "merchant_demo", name: "Northline Goods" },
        apiKey,
        "load test",
      );
      return buildApp({
        backend: new DurableBackend(pool),
        auth: new PostgresAuthService(pool),
        rateLimitMax: 1_000_000,
      });
    })()
  : await buildApp({
      auth: new StaticAuthService(apiKey),
      rateLimitMax: 1_000_000,
    });
const address = await app.listen({ host: "127.0.0.1", port: 0 });

try {
  const result = await autocannon({
    url: address + "/api/products",
    connections: 25,
    duration: 10,
    headers: {
      "x-merchant-key": apiKey,
    },
  });

  console.log(
    JSON.stringify(
      {
        target: databaseUrl
          ? "authenticated PostgreSQL product read"
          : "authenticated in-memory product read",
        connections: 25,
        durationSeconds: 10,
        requests: result.requests.total,
        requestsPerSecond: result.requests.average,
        latencyAverageMs: result.latency.average,
        latencyP99Ms: result.latency.p99,
        errors: result.errors,
        timeouts: result.timeouts,
        non2xx: result.non2xx,
      },
      null,
      2,
    ),
  );
} finally {
  await app.close();
}

