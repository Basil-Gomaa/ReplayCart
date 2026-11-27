import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PaymentUncertainError } from "../src/domain/errors.js";
import { createPool, type DatabasePool } from "../src/postgres/database.js";
import { DurableBackend } from "../src/postgres/durable-backend.js";
import { runMigrations } from "../src/postgres/migrate.js";

const connectionString = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const suite = connectionString ? describe : describe.skip;
let pool: DatabasePool;

suite("PostgreSQL recovery", () => {
  beforeAll(async () => {
    pool = createPool(connectionString as string);
    await runMigrations(pool);
    await pool.query(
      "TRUNCATE outbox_events, simulated_payments, idempotency_keys, order_events, orders, products RESTART IDENTITY CASCADE",
    );
    await pool.query(
      "INSERT INTO products (id, name, price_cents, inventory) VALUES ('starter-mug', 'Starter Mug', 2400, 8), ('last-unit-pin', 'Last Unit Pin', 900, 1)",
    );
  });

  afterAll(async () => {
    await pool?.end();
  });

  it("recovers a captured payment through a new backend instance", async () => {
    const firstBackend = new DurableBackend(pool);
    const input = {
      productId: "starter-mug",
      quantity: 1,
      customerEmail: "merchant@example.com",
      paymentScenario: "timeout_after_capture" as const,
    };

    await expect(
      firstBackend.checkout("restart-safe-checkout", input),
    ).rejects.toBeInstanceOf(PaymentUncertainError);

    // A new service object represents a restarted application using the same database.
    const restartedBackend = new DurableBackend(pool);
    const recovered = await restartedBackend.checkout("restart-safe-checkout", input);

    expect(recovered.replayed).toBe(true);
    expect(recovered.order.status).toBe("paid");
    expect((await restartedBackend.listOrders())).toHaveLength(1);
    expect((await restartedBackend.listProducts()).find((item) => item.id === "starter-mug")?.inventory).toBe(7);
    expect((await restartedBackend.listWebhookDeliveries()).map((item) => item.eventType)).toEqual(
      expect.arrayContaining(["order.payment_unknown", "order.paid"]),
    );
  });

  it("moves a fifth failed webhook attempt to the dead-letter state", async () => {
    const backend = new DurableBackend(pool);
    const delivery = (await backend.listWebhookDeliveries())[0];
    expect(delivery).toBeDefined();
    await pool.query("UPDATE outbox_events SET status = 'delivered'");
    await pool.query(
      "UPDATE outbox_events SET status = 'pending', attempts = 4, next_attempt_at = now() WHERE id = $1",
      [delivery?.id],
    );

    await backend.dispatchWebhookOnce("http://127.0.0.1:1/unreachable");
    const failed = (await backend.listWebhookDeliveries()).find(
      (item) => item.id === delivery?.id,
    );
    expect(failed?.status).toBe("dead");
    expect(failed?.attempts).toBe(5);
    expect(await backend.replayWebhook(delivery?.id ?? "")).toBe(true);
  });
});

