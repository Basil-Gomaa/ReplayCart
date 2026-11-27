import { createHash } from "node:crypto";
import type { CommerceBackend } from "../application/backend.js";
import {
  IdempotencyConflictError,
  InsufficientInventoryError,
  PaymentDeclinedError,
  PaymentUncertainError,
  ProductNotFoundError,
} from "../domain/errors.js";
import type {
  AuditEvent,
  CheckoutInput,
  CheckoutResult,
  Order,
  Product,
  WebhookDelivery,
  WebhookStatus,
} from "../domain/types.js";
import {
  transaction,
  type DatabaseClient,
  type DatabasePool,
} from "./database.js";

interface OrderRow {
  id: string;
  product_id: string;
  product_name: string;
  quantity: number;
  total_cents: number;
  customer_email: string;
  status: Order["status"];
  payment_id: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface EventRow {
  id: string;
  event_type: string;
  message: string;
  occurred_at: Date | string;
}

interface OutboxRow {
  id: string;
  event_type: string;
  aggregate_id: string;
  payload: unknown;
  status: WebhookStatus;
  attempts: number;
  next_attempt_at: Date | string;
  last_error: string | null;
  delivered_at: Date | string | null;
  created_at: Date | string;
  merchant_id?: string;
}

const iso = (value: Date | string): string =>
  value instanceof Date ? value.toISOString() : new Date(value).toISOString();

const hashRequest = (input: CheckoutInput): string =>
  createHash("sha256")
    .update(
      JSON.stringify({
        productId: input.productId,
        quantity: input.quantity,
        customerEmail: input.customerEmail.trim().toLowerCase(),
        paymentScenario: input.paymentScenario,
      }),
    )
    .digest("hex");

const mapOrder = (row: OrderRow, events: EventRow[]): Order => {
  const order: Order = {
    id: row.id,
    productId: row.product_id,
    productName: row.product_name,
    quantity: row.quantity,
    totalCents: row.total_cents,
    customerEmail: row.customer_email,
    status: row.status,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    events: events.map(
      (item): AuditEvent => ({
        id: item.id,
        type: item.event_type,
        message: item.message,
        occurredAt: iso(item.occurred_at),
      }),
    ),
  };
  if (row.payment_id) order.paymentId = row.payment_id;
  return order;
};

const loadOrder = async (
  queryable: DatabasePool | DatabaseClient,
  merchantId: string,
  id: string,
): Promise<Order | undefined> => {
  const orderResult = await queryable.query<OrderRow>(
    "SELECT * FROM orders WHERE id = $1 AND merchant_id = $2",
    [id, merchantId],
  );
  const row = orderResult.rows[0];
  if (!row) return undefined;
  const eventResult = await queryable.query<EventRow>(
    "SELECT id, event_type, message, occurred_at FROM order_events WHERE order_id = $1 ORDER BY occurred_at, id",
    [id],
  );
  return mapOrder(row, eventResult.rows);
};

class DurablePaymentGateway {
  constructor(private readonly pool: DatabasePool) {}

  async capture(
    merchantId: string,
    operationKey: string,
    scenario: CheckoutInput["paymentScenario"],
  ): Promise<{ kind: "captured"; paymentId: string } | { kind: "declined" }> {
    const outcome = await transaction(this.pool, async (client) => {
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtext($1))",
        ["payment:" + merchantId + ":" + operationKey],
      );
      const existing = await client.query<{
        outcome: "captured" | "declined";
        payment_id: string | null;
      }>(
        "SELECT outcome, payment_id FROM simulated_payments WHERE merchant_id = $1 AND operation_key = $2",
        [merchantId, operationKey],
      );
      const payment = existing.rows[0];
      if (payment) {
        return {
          result:
            payment.outcome === "captured"
              ? { kind: "captured" as const, paymentId: payment.payment_id as string }
              : { kind: "declined" as const },
          shouldTimeout: false,
        };
      }

      if (scenario === "decline") {
        await client.query(
          "INSERT INTO simulated_payments (merchant_id, operation_key, outcome, scenario) VALUES ($1, $2, 'declined', $3)",
          [merchantId, operationKey, scenario],
        );
        return { result: { kind: "declined" as const }, shouldTimeout: false };
      }

      const paymentId = "pay_" + crypto.randomUUID();
      await client.query(
        "INSERT INTO simulated_payments (merchant_id, operation_key, outcome, payment_id, scenario) VALUES ($1, $2, 'captured', $3, $4)",
        [merchantId, operationKey, paymentId, scenario],
      );

      return {
        result: { kind: "captured" as const, paymentId },
        shouldTimeout: scenario === "timeout_after_capture",
      };
    });

    // The transaction has committed the capture before this response is lost.
    if (outcome.shouldTimeout) throw new Error("SIMULATED_TIMEOUT_AFTER_CAPTURE");
    return outcome.result;
  }
}

export class DurableBackend implements CommerceBackend {
  private readonly payments: DurablePaymentGateway;

  constructor(private readonly pool: DatabasePool) {
    this.payments = new DurablePaymentGateway(pool);
  }

  async checkout(
    merchantId: string,
    idempotencyKey: string,
    input: CheckoutInput,
  ): Promise<CheckoutResult> {
    const requestHash = hashRequest(input);
    const prepared = await transaction(this.pool, async (client) => {
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
        "checkout:" + merchantId + ":" + idempotencyKey,
      ]);
      const existing = await client.query<{
        request_hash: string;
        order_id: string;
        completed: boolean;
      }>(
        "SELECT request_hash, order_id, completed FROM idempotency_keys WHERE merchant_id = $1 AND key = $2",
        [merchantId, idempotencyKey],
      );
      const record = existing.rows[0];
      if (record) {
        if (record.request_hash !== requestHash) throw new IdempotencyConflictError();
        const order = await loadOrder(client, merchantId, record.order_id);
        if (!order) throw new Error("Invariant violated: idempotency order is missing.");
        if (order.status === "declined") throw new PaymentDeclinedError(order.id);
        return {
          order,
          replayed: true,
          needsPayment: !record.completed || order.status !== "paid",
        };
      }

      const productResult = await client.query<{
        id: string;
        name: string;
        price_cents: number;
        inventory: number;
      }>(
        "SELECT id, name, price_cents, inventory FROM products WHERE id = $1 AND merchant_id = $2 FOR UPDATE",
        [input.productId, merchantId],
      );
      const product = productResult.rows[0];
      if (!product) throw new ProductNotFoundError(input.productId);
      if (product.inventory < input.quantity) {
        throw new InsufficientInventoryError(input.productId);
      }

      await client.query(
        "UPDATE products SET inventory = inventory - $1, updated_at = now() WHERE id = $2 AND merchant_id = $3",
        [input.quantity, input.productId, merchantId],
      );
      const orderId = "ord_" + crypto.randomUUID();
      const eventId = crypto.randomUUID();
      await client.query(
        "INSERT INTO orders (id, merchant_id, product_id, product_name, quantity, total_cents, customer_email, status) VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending')",
        [
          orderId,
          merchantId,
          product.id,
          product.name,
          input.quantity,
          product.price_cents * input.quantity,
          input.customerEmail.trim().toLowerCase(),
        ],
      );
      await client.query(
        "INSERT INTO order_events (id, order_id, event_type, message) VALUES ($1, $2, 'order.created', 'Order created and inventory reserved.')",
        [eventId, orderId],
      );
      await client.query(
        "INSERT INTO idempotency_keys (merchant_id, key, request_hash, order_id) VALUES ($1, $2, $3, $4)",
        [merchantId, idempotencyKey, requestHash, orderId],
      );
      const order = await loadOrder(client, merchantId, orderId);
      if (!order) throw new Error("Invariant violated: new order is missing.");
      return { order, replayed: false, needsPayment: true };
    });

    if (!prepared.needsPayment) return prepared;

    try {
      const payment = await this.payments.capture(
        merchantId,
        idempotencyKey,
        input.paymentScenario,
      );
      if (payment.kind === "declined") {
        await this.finalizeDecline(merchantId, idempotencyKey, prepared.order.id);
        throw new PaymentDeclinedError(prepared.order.id);
      }
      const order = await this.finalizeCapture(
        merchantId,
        idempotencyKey,
        prepared.order.id,
        payment.paymentId,
        prepared.replayed,
      );
      return { order, replayed: prepared.replayed };
    } catch (error) {
      if (error instanceof PaymentDeclinedError) throw error;
      if (error instanceof Error && error.message === "SIMULATED_TIMEOUT_AFTER_CAPTURE") {
        await this.markPaymentUnknown(merchantId, prepared.order.id);
        throw new PaymentUncertainError(prepared.order.id);
      }
      throw error;
    }
  }

  async listProducts(merchantId: string): Promise<Product[]> {
    const result = await this.pool.query<{
      id: string;
      name: string;
      price_cents: number;
      inventory: number;
    }>(
      "SELECT id, name, price_cents, inventory FROM products WHERE merchant_id = $1 ORDER BY created_at, id",
      [merchantId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      name: row.name,
      priceCents: row.price_cents,
      inventory: row.inventory,
    }));
  }

  async listOrders(merchantId: string): Promise<Order[]> {
    const result = await this.pool.query<{ id: string }>(
      "SELECT id FROM orders WHERE merchant_id = $1 ORDER BY created_at DESC, id DESC",
      [merchantId],
    );
    const orders = await Promise.all(
      result.rows.map((row) => loadOrder(this.pool, merchantId, row.id)),
    );
    return orders.filter((order): order is Order => order !== undefined);
  }

  getOrder(merchantId: string, id: string): Promise<Order | undefined> {
    return loadOrder(this.pool, merchantId, id);
  }

  async listWebhookDeliveries(merchantId: string): Promise<WebhookDelivery[]> {
    const result = await this.pool.query<OutboxRow>(
      "SELECT id, event_type, aggregate_id, payload, status, attempts, next_attempt_at, last_error, delivered_at, created_at FROM outbox_events WHERE merchant_id = $1 ORDER BY created_at DESC LIMIT 100",
      [merchantId],
    );
    return result.rows.map((row) => {
      const delivery: WebhookDelivery = {
        id: row.id,
        eventType: row.event_type,
        aggregateId: row.aggregate_id,
        status: row.status,
        attempts: row.attempts,
        nextAttemptAt: iso(row.next_attempt_at),
        createdAt: iso(row.created_at),
      };
      if (row.last_error) delivery.lastError = row.last_error;
      if (row.delivered_at) delivery.deliveredAt = iso(row.delivered_at);
      return delivery;
    });
  }

  async replayWebhook(merchantId: string, id: string): Promise<boolean> {
    const result = await this.pool.query(
      "UPDATE outbox_events SET status = 'pending', attempts = 0, next_attempt_at = now(), last_error = NULL, updated_at = now() WHERE id = $1 AND merchant_id = $2 AND status = 'dead'",
      [id, merchantId],
    );
    return result.rowCount === 1;
  }

  async recoverStaleWebhookClaims(): Promise<number> {
    const result = await this.pool.query(
      "UPDATE outbox_events SET status = 'pending', next_attempt_at = now(), updated_at = now() WHERE status = 'processing' AND updated_at < now() - interval '1 minute'",
    );
    return result.rowCount ?? 0;
  }

  async dispatchWebhookOnce(targetUrl: string): Promise<boolean> {
    const claimed = await transaction(this.pool, async (client) => {
      const result = await client.query<OutboxRow>(
        "SELECT id, event_type, aggregate_id, payload, status, attempts, next_attempt_at, last_error, delivered_at, created_at FROM outbox_events WHERE status = 'pending' AND next_attempt_at <= now() ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1",
      );
      const row = result.rows[0];
      if (!row) return undefined;
      const updated = await client.query<OutboxRow>(
        "UPDATE outbox_events SET status = 'processing', attempts = attempts + 1, updated_at = now() WHERE id = $1 RETURNING id, event_type, aggregate_id, payload, status, attempts, next_attempt_at, last_error, delivered_at, created_at",
        [row.id],
      );
      return updated.rows[0];
    });
    if (!claimed) return false;

    try {
      const response = await fetch(targetUrl, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-replaycart-event-id": claimed.id,
        },
        body: JSON.stringify(claimed.payload),
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) throw new Error("Webhook target returned HTTP " + response.status);
      await this.pool.query(
        "UPDATE outbox_events SET status = 'delivered', delivered_at = now(), last_error = NULL, updated_at = now() WHERE id = $1",
        [claimed.id],
      );
    } catch (error) {
      const dead = claimed.attempts >= 5;
      const delaySeconds = Math.min(300, 2 ** claimed.attempts);
      const nextAttempt = new Date(Date.now() + delaySeconds * 1000);
      await this.pool.query(
        "UPDATE outbox_events SET status = $2, next_attempt_at = $3, last_error = $4, updated_at = now() WHERE id = $1",
        [
          claimed.id,
          dead ? "dead" : "pending",
          nextAttempt,
          error instanceof Error ? error.message.slice(0, 500) : String(error).slice(0, 500),
        ],
      );
    }
    return true;
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  private async finalizeCapture(
    merchantId: string,
    key: string,
    orderId: string,
    paymentId: string,
    replayed: boolean,
  ): Promise<Order> {
    return transaction(this.pool, async (client) => {
      const current = await client.query<OrderRow>(
        "SELECT * FROM orders WHERE id = $1 AND merchant_id = $2 FOR UPDATE",
        [orderId, merchantId],
      );
      const row = current.rows[0];
      if (!row) throw new Error("Invariant violated: order is missing.");
      if (row.status !== "paid") {
        await client.query(
          "UPDATE orders SET status = 'paid', payment_id = $2, updated_at = now() WHERE id = $1 AND merchant_id = $3",
          [orderId, paymentId, merchantId],
        );
        await client.query(
          "INSERT INTO order_events (id, order_id, event_type, message) VALUES ($1, $2, $3, $4)",
          [
            crypto.randomUUID(),
            orderId,
            replayed ? "payment.recovered" : "payment.captured",
            replayed
              ? "Recovered the original captured payment after a retry."
              : "Payment captured successfully.",
          ],
        );
        await client.query(
          "UPDATE idempotency_keys SET completed = true, updated_at = now() WHERE merchant_id = $1 AND key = $2",
          [merchantId, key],
        );
        await this.insertOutbox(client, merchantId, "order.paid", orderId, {
          eventType: "order.paid",
          orderId,
          paymentId,
        });
      }
      const order = await loadOrder(client, merchantId, orderId);
      if (!order) throw new Error("Invariant violated: paid order is missing.");
      return order;
    });
  }

  private async finalizeDecline(
    merchantId: string,
    key: string,
    orderId: string,
  ): Promise<void> {
    await transaction(this.pool, async (client) => {
      const result = await client.query<OrderRow>(
        "SELECT * FROM orders WHERE id = $1 AND merchant_id = $2 FOR UPDATE",
        [orderId, merchantId],
      );
      const order = result.rows[0];
      if (!order || order.status === "declined") return;
      await client.query(
        "UPDATE products SET inventory = inventory + $1, updated_at = now() WHERE id = $2 AND merchant_id = $3",
        [order.quantity, order.product_id, merchantId],
      );
      await client.query(
        "UPDATE orders SET status = 'declined', updated_at = now() WHERE id = $1 AND merchant_id = $2",
        [orderId, merchantId],
      );
      await client.query(
        "INSERT INTO order_events (id, order_id, event_type, message) VALUES ($1, $2, 'payment.declined', 'Payment declined; inventory released.')",
        [crypto.randomUUID(), orderId],
      );
      await client.query(
        "UPDATE idempotency_keys SET completed = true, updated_at = now() WHERE merchant_id = $1 AND key = $2",
        [merchantId, key],
      );
      await this.insertOutbox(client, merchantId, "order.declined", orderId, {
        eventType: "order.declined",
        orderId,
      });
    });
  }

  private async markPaymentUnknown(merchantId: string, orderId: string): Promise<void> {
    await transaction(this.pool, async (client) => {
      const result = await client.query<OrderRow>(
        "SELECT * FROM orders WHERE id = $1 AND merchant_id = $2 FOR UPDATE",
        [orderId, merchantId],
      );
      const order = result.rows[0];
      if (!order || order.status !== "pending") return;
      await client.query(
        "UPDATE orders SET status = 'payment_unknown', updated_at = now() WHERE id = $1 AND merchant_id = $2",
        [orderId, merchantId],
      );
      await client.query(
        "INSERT INTO order_events (id, order_id, event_type, message) VALUES ($1, $2, 'payment.timeout', 'Provider timed out after capture; retry with the same idempotency key.')",
        [crypto.randomUUID(), orderId],
      );
      await this.insertOutbox(client, merchantId, "order.payment_unknown", orderId, {
        eventType: "order.payment_unknown",
        orderId,
      });
    });
  }

  private async insertOutbox(
    client: DatabaseClient,
    merchantId: string,
    eventType: string,
    aggregateId: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    await client.query(
      "INSERT INTO outbox_events (id, merchant_id, event_type, aggregate_id, payload) VALUES ($1, $2, $3, $4, $5::jsonb)",
      [crypto.randomUUID(), merchantId, eventType, aggregateId, JSON.stringify(payload)],
    );
  }
}

