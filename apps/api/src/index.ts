import { MemoryBackend, type CommerceBackend } from "./application/backend.js";
import { buildApp } from "./http/app.js";
import { createPool } from "./postgres/database.js";
import { DurableBackend } from "./postgres/durable-backend.js";
import { runMigrations } from "./postgres/migrate.js";
import { startWebhookWorker, type WebhookWorker } from "./webhooks/worker.js";

const port = Number(process.env.PORT ?? 3001);
const host = process.env.HOST ?? "127.0.0.1";
const connectionString = process.env.DATABASE_URL;
let backend: CommerceBackend;

if (connectionString) {
  const pool = createPool(connectionString);
  await runMigrations(pool);
  backend = new DurableBackend(pool);
} else {
  backend = new MemoryBackend();
}

const app = await buildApp({ logger: true, backend });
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

