import { MemoryBackend, type CommerceBackend } from "./application/backend.js";
import {
  PostgresAuthService,
  StaticAuthService,
  provisionMerchantKey,
  type AuthService,
} from "./application/auth.js";
import { buildApp } from "./http/app.js";
import { createPool } from "./postgres/database.js";
import { DurableBackend } from "./postgres/durable-backend.js";
import { runMigrations } from "./postgres/migrate.js";
import { startWebhookWorker, type WebhookWorker } from "./webhooks/worker.js";

const port = Number(process.env.PORT ?? 3001);
const host = process.env.HOST ?? "127.0.0.1";
const connectionString = process.env.DATABASE_URL;
let backend: CommerceBackend;
let auth: AuthService;
const developmentKey = process.env.DEV_MERCHANT_KEY ?? "replaycart-demo-key";

if (connectionString) {
  const pool = createPool(connectionString);
  await runMigrations(pool);
  await provisionMerchantKey(
    pool,
    { id: "merchant_demo", name: "Northline Goods" },
    developmentKey,
  );
  backend = new DurableBackend(pool);
  auth = new PostgresAuthService(pool);
} else {
  backend = new MemoryBackend();
  auth = new StaticAuthService(developmentKey);
}

const app = await buildApp({
  logger: true,
  backend,
  auth,
  ...(process.env.METRICS_TOKEN
    ? { metricsToken: process.env.METRICS_TOKEN }
    : {}),
  ...(process.env.ALLOWED_ORIGIN
    ? { allowedOrigin: process.env.ALLOWED_ORIGIN }
    : {}),
});
let worker: WebhookWorker | undefined;
if (process.env.WEBHOOK_TARGET_URL) {
  worker = await startWebhookWorker(backend, process.env.WEBHOOK_TARGET_URL);
}
app.addHook("onClose", async () => worker?.stop());

try {
  await app.listen({ port, host });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}

