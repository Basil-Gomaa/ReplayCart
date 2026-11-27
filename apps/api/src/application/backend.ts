import { CheckoutService } from "../domain/checkout-service.js";
import { SimulatedPaymentGateway } from "../domain/payment-gateway.js";
import { InMemoryStore, seedProducts } from "../domain/store.js";
import type {
  CheckoutInput,
  CheckoutResult,
  Order,
  Product,
  WebhookDelivery,
} from "../domain/types.js";

export interface CommerceBackend {
  checkout(idempotencyKey: string, input: CheckoutInput): Promise<CheckoutResult>;
  listProducts(): Promise<Product[]>;
  listOrders(): Promise<Order[]>;
  getOrder(id: string): Promise<Order | undefined>;
  listWebhookDeliveries(): Promise<WebhookDelivery[]>;
  replayWebhook(id: string): Promise<boolean>;
  dispatchWebhookOnce(targetUrl: string): Promise<boolean>;
  recoverStaleWebhookClaims(): Promise<number>;
  close(): Promise<void>;
}

export class MemoryBackend implements CommerceBackend {
  readonly store: InMemoryStore;
  private readonly checkoutService: CheckoutService;

  constructor(
    store = new InMemoryStore(seedProducts()),
    payments = new SimulatedPaymentGateway(),
  ) {
    this.store = store;
    this.checkoutService = new CheckoutService(store, payments);
  }

  checkout(idempotencyKey: string, input: CheckoutInput): Promise<CheckoutResult> {
    return this.checkoutService.checkout(idempotencyKey, input);
  }

  async listProducts(): Promise<Product[]> {
    return this.store.listProducts();
  }

  async listOrders(): Promise<Order[]> {
    return this.store.listOrders();
  }

  async getOrder(id: string): Promise<Order | undefined> {
    return this.store.getOrder(id);
  }

  async listWebhookDeliveries(): Promise<WebhookDelivery[]> {
    return [];
  }

  async replayWebhook(): Promise<boolean> {
    return false;
  }

  async dispatchWebhookOnce(): Promise<boolean> {
    return false;
  }

  async recoverStaleWebhookClaims(): Promise<number> {
    return 0;
  }

  async close(): Promise<void> {}
}

