export type PaymentScenario = "success" | "decline" | "timeout_after_capture";
export type OrderStatus = "pending" | "paid" | "declined" | "payment_unknown";

export interface CheckoutInput {
  productId: string;
  quantity: number;
  customerEmail: string;
  paymentScenario: PaymentScenario;
}

export interface Product {
  id: string;
  name: string;
  priceCents: number;
  inventory: number;
}

export interface AuditEvent {
  id: string;
  type: string;
  message: string;
  occurredAt: string;
}

export interface Order {
  id: string;
  productId: string;
  productName: string;
  quantity: number;
  totalCents: number;
  customerEmail: string;
  status: OrderStatus;
  paymentId?: string;
  createdAt: string;
  updatedAt: string;
  events: AuditEvent[];
}

export interface CheckoutResult {
  order: Order;
  replayed: boolean;
}

export interface IdempotencyRecord {
  key: string;
  requestHash: string;
  orderId: string;
  completed: boolean;
}

export type WebhookStatus = "pending" | "processing" | "delivered" | "dead";

export interface WebhookDelivery {
  id: string;
  eventType: string;
  aggregateId: string;
  status: WebhookStatus;
  attempts: number;
  nextAttemptAt: string;
  lastError?: string;
  deliveredAt?: string;
  createdAt: string;
}

