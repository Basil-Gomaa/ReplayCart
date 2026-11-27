import { describe, expect, it } from "vitest";
import { CheckoutService } from "../src/domain/checkout-service.js";
import {
  IdempotencyConflictError,
  InsufficientInventoryError,
  PaymentDeclinedError,
  PaymentUncertainError,
} from "../src/domain/errors.js";
import { SimulatedPaymentGateway } from "../src/domain/payment-gateway.js";
import { InMemoryStore, seedProducts } from "../src/domain/store.js";
import type { CheckoutInput } from "../src/domain/types.js";

const input = (overrides: Partial<CheckoutInput> = {}): CheckoutInput => ({
  productId: "starter-mug",
  quantity: 1,
  customerEmail: "merchant@example.com",
  paymentScenario: "success",
  ...overrides,
});

const setup = () => {
  const store = new InMemoryStore(seedProducts());
  const service = new CheckoutService(store, new SimulatedPaymentGateway());
  return { store, service };
};

describe("CheckoutService", () => {
  it("returns the original paid order when an identical request is replayed", async () => {
    const { store, service } = setup();

    const first = await service.checkout("checkout-key-001", input());
    const replay = await service.checkout("checkout-key-001", input());

    expect(first.replayed).toBe(false);
    expect(replay.replayed).toBe(true);
    expect(replay.order.id).toBe(first.order.id);
    expect(store.listOrders()).toHaveLength(1);
    expect(store.getProduct("starter-mug")?.inventory).toBe(7);
  });

  it("rejects reuse of a key for different request data", async () => {
    const { service } = setup();
    await service.checkout("checkout-key-002", input());

    await expect(
      service.checkout("checkout-key-002", input({ quantity: 2 })),
    ).rejects.toBeInstanceOf(IdempotencyConflictError);
  });

  it("recovers a captured payment after a simulated timeout", async () => {
    const { store, service } = setup();
    const uncertain = input({ paymentScenario: "timeout_after_capture" });

    await expect(service.checkout("checkout-key-003", uncertain)).rejects.toBeInstanceOf(
      PaymentUncertainError,
    );

    const recovered = await service.checkout("checkout-key-003", uncertain);
    expect(recovered.replayed).toBe(true);
    expect(recovered.order.status).toBe("paid");
    expect(recovered.order.events.map((item) => item.type)).toContain("payment.recovered");
    expect(store.listOrders()).toHaveLength(1);
    expect(store.getProduct("starter-mug")?.inventory).toBe(7);
  });

  it("releases inventory when payment is declined", async () => {
    const { store, service } = setup();

    await expect(
      service.checkout("checkout-key-004", input({ paymentScenario: "decline" })),
    ).rejects.toBeInstanceOf(PaymentDeclinedError);

    expect(store.getProduct("starter-mug")?.inventory).toBe(8);
    expect(store.listOrders()[0]?.status).toBe("declined");
  });

  it("allows only one concurrent purchase of the last unit", async () => {
    const { store, service } = setup();
    const lastUnit = input({ productId: "last-unit-pin" });

    const results = await Promise.allSettled([
      service.checkout("checkout-key-005", lastUnit),
      service.checkout("checkout-key-006", lastUnit),
    ]);

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const rejection = results.find((result) => result.status === "rejected");
    expect(rejection).toMatchObject({ reason: expect.any(InsufficientInventoryError) });
    expect(store.getProduct("last-unit-pin")?.inventory).toBe(0);
  });
});

