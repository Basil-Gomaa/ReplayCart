import { createHash } from "node:crypto";
import {
  IdempotencyConflictError,
  InsufficientInventoryError,
  PaymentDeclinedError,
  PaymentUncertainError,
  ProductNotFoundError,
} from "./errors.js";
import { Mutex } from "./mutex.js";
import { SimulatedPaymentGateway } from "./payment-gateway.js";
import { InMemoryStore } from "./store.js";
import type { AuditEvent, CheckoutInput, CheckoutResult, Order } from "./types.js";

const timestamp = (): string => new Date().toISOString();

const event = (type: string, message: string): AuditEvent => ({
  id: crypto.randomUUID(),
  type,
  message,
  occurredAt: timestamp(),
});

const requestHash = (input: CheckoutInput): string =>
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

export class CheckoutService {
  private readonly mutex = new Mutex();

  constructor(
    private readonly store: InMemoryStore,
    private readonly payments: SimulatedPaymentGateway,
  ) {}

  checkout(idempotencyKey: string, input: CheckoutInput): Promise<CheckoutResult> {
    return this.mutex.runExclusive(async () => {
      const hash = requestHash(input);
      const existing = this.store.getIdempotency(idempotencyKey);

      if (existing && existing.requestHash !== hash) throw new IdempotencyConflictError();

      if (existing) {
        const order = this.requireOrder(existing.orderId);
        if (existing.completed && order.status === "paid") return { order, replayed: true };
        if (order.status === "declined") throw new PaymentDeclinedError(order.id);
        return this.finishPayment(idempotencyKey, order, input, true);
      }

      const product = this.store.getProduct(input.productId);
      if (!product) throw new ProductNotFoundError(input.productId);
      if (product.inventory < input.quantity) {
        throw new InsufficientInventoryError(input.productId);
      }

      product.inventory -= input.quantity;
      this.store.saveProduct(product);

      const now = timestamp();
      const order: Order = {
        id: "ord_" + crypto.randomUUID(),
        productId: product.id,
        productName: product.name,
        quantity: input.quantity,
        totalCents: product.priceCents * input.quantity,
        customerEmail: input.customerEmail.trim().toLowerCase(),
        status: "pending",
        createdAt: now,
        updatedAt: now,
        events: [event("order.created", "Order created and inventory reserved.")],
      };
      this.store.saveOrder(order);
      this.store.saveIdempotency({
        key: idempotencyKey,
        requestHash: hash,
        orderId: order.id,
        completed: false,
      });

      return this.finishPayment(idempotencyKey, order, input, false);
    });
  }

  private finishPayment(
    idempotencyKey: string,
    order: Order,
    input: CheckoutInput,
    replayed: boolean,
  ): CheckoutResult {
    try {
      const payment = this.payments.capture(idempotencyKey, input.paymentScenario);

      if (payment.kind === "declined") {
        if (order.status !== "declined") {
          this.releaseInventory(order);
          order.status = "declined";
          order.updatedAt = timestamp();
          order.events.push(event("payment.declined", "Payment declined; inventory released."));
          this.store.saveOrder(order);
        }
        throw new PaymentDeclinedError(order.id);
      }

      order.status = "paid";
      order.paymentId = payment.paymentId;
      order.updatedAt = timestamp();
      order.events.push(
        event(
          replayed ? "payment.recovered" : "payment.captured",
          replayed
            ? "Recovered the original captured payment after a retry."
            : "Payment captured successfully.",
        ),
      );
      this.store.saveOrder(order);

      const record = this.store.getIdempotency(idempotencyKey);
      if (record) this.store.saveIdempotency({ ...record, completed: true });
      return { order, replayed };
    } catch (error) {
      if (error instanceof PaymentDeclinedError) throw error;
      if (error instanceof Error && error.message === "SIMULATED_TIMEOUT_AFTER_CAPTURE") {
        order.status = "payment_unknown";
        order.updatedAt = timestamp();
        order.events.push(
          event(
            "payment.timeout",
            "Provider timed out after capture; retry with the same idempotency key.",
          ),
        );
        this.store.saveOrder(order);
        throw new PaymentUncertainError(order.id);
      }
      throw error;
    }
  }

  private releaseInventory(order: Order): void {
    const product = this.store.getProduct(order.productId);
    if (!product) return;
    product.inventory += order.quantity;
    this.store.saveProduct(product);
  }

  private requireOrder(id: string): Order {
    const order = this.store.getOrder(id);
    if (!order) throw new Error("Invariant violated: missing order " + id);
    return order;
  }
}

