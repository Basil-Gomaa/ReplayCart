export class DomainError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly statusCode: number,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "DomainError";
  }
}

export class IdempotencyConflictError extends DomainError {
  constructor() {
    super(
      "This idempotency key was already used for a different checkout.",
      "IDEMPOTENCY_CONFLICT",
      409,
    );
  }
}

export class InsufficientInventoryError extends DomainError {
  constructor(productId: string) {
    super("There is not enough inventory for this order.", "INSUFFICIENT_INVENTORY", 409, {
      productId,
    });
  }
}

export class ProductNotFoundError extends DomainError {
  constructor(productId: string) {
    super("The requested product does not exist.", "PRODUCT_NOT_FOUND", 404, { productId });
  }
}

export class PaymentDeclinedError extends DomainError {
  constructor(orderId: string) {
    super("The simulated payment was declined.", "PAYMENT_DECLINED", 422, { orderId });
  }
}

export class PaymentUncertainError extends DomainError {
  constructor(orderId: string) {
    super(
      "The payment provider timed out after capture. Retry with the same idempotency key.",
      "PAYMENT_OUTCOME_UNKNOWN",
      503,
      { orderId, retryable: true },
    );
  }
}

