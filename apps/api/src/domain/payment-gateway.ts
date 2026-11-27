import type { PaymentScenario } from "./types.js";

export type PaymentResult =
  | { kind: "captured"; paymentId: string }
  | { kind: "declined" };

export class SimulatedPaymentGateway {
  private readonly payments = new Map<string, PaymentResult>();

  capture(operationKey: string, scenario: PaymentScenario): PaymentResult {
    const existing = this.payments.get(operationKey);
    if (existing) return existing;

    if (scenario === "decline") {
      const result: PaymentResult = { kind: "declined" };
      this.payments.set(operationKey, result);
      return result;
    }

    const result: PaymentResult = {
      kind: "captured",
      paymentId: "pay_" + crypto.randomUUID(),
    };
    this.payments.set(operationKey, result);

    if (scenario === "timeout_after_capture") {
      throw new Error("SIMULATED_TIMEOUT_AFTER_CAPTURE");
    }

    return result;
  }
}

