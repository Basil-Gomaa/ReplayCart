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
  checkout(merchantId: string, idempotencyKey: string, input: CheckoutInput): Promise<CheckoutResult>;
  listProducts(merchantId: string): Promise<Product[]>;
  listOrders(merchantId: string): Promise<Order[]>;
  getOrder(merchantId: string, id: string): Promise<Order | undefined>;
  listWebhookDeliveries(merchantId: string): Promise<WebhookDelivery[]>;
  replayWebhook(merchantId: string, id: string): Promise<boolean>;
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

  checkout(_merchantId: string, idempotencyKey: string, input: CheckoutInput): Promise<CheckoutResult> {
    return this.checkoutService.checkout(idempotencyKey, input);
  }

  async listProducts(_merchantId: string): Promise<Product[]> {
    return this.store.listProducts();
  }

  async listOrders(_merchantId: string): Promise<Order[]> {
    return this.store.listOrders();
  }

  async getOrder(_merchantId: string, id: string): Promise<Order | undefined> {
    return this.store.getOrder(id);
  }

  async listWebhookDeliveries(_merchantId: string): Promise<WebhookDelivery[]> {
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

