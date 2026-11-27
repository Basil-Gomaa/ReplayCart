import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PaymentUncertainError } from "../src/domain/errors.js";
import {
  PostgresAuthService,
  provisionMerchantKey,
} from "../src/application/auth.js";
import { createPool, type DatabasePool } from "../src/postgres/database.js";
import { DurableBackend } from "../src/postgres/durable-backend.js";
import { runMigrations } from "../src/postgres/migrate.js";

const connectionString = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const suite = connectionString ? describe : describe.skip;
const merchantId = "merchant_demo";
let pool: DatabasePool;

suite("PostgreSQL recovery", () => {
  beforeAll(async () => {
    pool = createPool(connectionString as string);
    await runMigrations(pool);
    await pool.query(
      "TRUNCATE outbox_events, simulated_payments, idempotency_keys, order_events, orders, products RESTART IDENTITY CASCADE",
    );
    await pool.query(
      "INSERT INTO products (id, merchant_id, name, price_cents, inventory) VALUES ('starter-mug', 'merchant_demo', 'Starter Mug', 2400, 8), ('last-unit-pin', 'merchant_demo', 'Last Unit Pin', 900, 1)",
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
      firstBackend.checkout(merchantId, "restart-safe-checkout", input),
    ).rejects.toBeInstanceOf(PaymentUncertainError);

    // A new service object represents a restarted application using the same database.
    const restartedBackend = new DurableBackend(pool);
    const recovered = await restartedBackend.checkout(
      merchantId,
      "restart-safe-checkout",
      input,
    );

    expect(recovered.replayed).toBe(true);
    expect(recovered.order.status).toBe("paid");
    expect((await restartedBackend.listOrders(merchantId))).toHaveLength(1);
    expect((await restartedBackend.listProducts(merchantId)).find((item) => item.id === "starter-mug")?.inventory).toBe(7);
    expect((await restartedBackend.listWebhookDeliveries(merchantId)).map((item) => item.eventType)).toEqual(
      expect.arrayContaining(["order.payment_unknown", "order.paid"]),
    );
  });

  it("moves a fifth failed webhook attempt to the dead-letter state", async () => {
    const backend = new DurableBackend(pool);
    const delivery = (await backend.listWebhookDeliveries(merchantId))[0];
    expect(delivery).toBeDefined();
    await pool.query("UPDATE outbox_events SET status = 'delivered'");
    await pool.query(
      "UPDATE outbox_events SET status = 'pending', attempts = 4, next_attempt_at = now() WHERE id = $1",
      [delivery?.id],
    );

    await backend.dispatchWebhookOnce("http://127.0.0.1:1/unreachable");
    const failed = (await backend.listWebhookDeliveries(merchantId)).find(
      (item) => item.id === delivery?.id,
    );
    expect(failed?.status).toBe("dead");
    expect(failed?.attempts).toBe(5);
    expect(await backend.replayWebhook(merchantId, delivery?.id ?? "")).toBe(true);
  });

  it("isolates orders, idempotency keys, and credentials by merchant", async () => {
    await provisionMerchantKey(
      pool,
      { id: "merchant_second", name: "Second Merchant" },
      "second-merchant-secret",
      "integration test",
    );
    await pool.query(
      "INSERT INTO products (id, merchant_id, name, price_cents, inventory) VALUES ('second-product', 'merchant_second', 'Second Product', 1500, 2) ON CONFLICT (id) DO NOTHING",
    );

    const backend = new DurableBackend(pool);
    const first = await backend.checkout(merchantId, "shared-operation-key", {
      productId: "starter-mug",
      quantity: 1,
      customerEmail: "first@example.com",
      paymentScenario: "success",
    });
    const second = await backend.checkout("merchant_second", "shared-operation-key", {
      productId: "second-product",
      quantity: 1,
      customerEmail: "second@example.com",
      paymentScenario: "success",
    });

    expect((await backend.listOrders(merchantId)).some((item) => item.id === second.order.id)).toBe(false);
    expect((await backend.listOrders("merchant_second")).map((item) => item.id)).toEqual([
      second.order.id,
    ]);
    expect(await backend.getOrder(merchantId, second.order.id)).toBeUndefined();
    expect(first.order.paymentId).not.toBe(second.order.paymentId);

    const auth = new PostgresAuthService(pool);
    expect(await auth.authenticate("second-merchant-secret")).toEqual({
      id: "merchant_second",
      name: "Second Merchant",
    });
    expect(await auth.authenticate("wrong-secret")).toBeUndefined();
  });
});

