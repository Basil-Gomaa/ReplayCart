import type { IdempotencyRecord, Order, Product } from "./types.js";

const clone = <T>(value: T): T => structuredClone(value);

export class InMemoryStore {
  private readonly products = new Map<string, Product>();
  private readonly orders = new Map<string, Order>();
  private readonly idempotency = new Map<string, IdempotencyRecord>();

  constructor(products: Product[]) {
    for (const product of products) this.products.set(product.id, clone(product));
  }

  getProduct(id: string): Product | undefined {
    const value = this.products.get(id);
    return value ? clone(value) : undefined;
  }

  saveProduct(product: Product): void {
    this.products.set(product.id, clone(product));
  }

  listProducts(): Product[] {
    return [...this.products.values()].map(clone);
  }

  getOrder(id: string): Order | undefined {
    const value = this.orders.get(id);
    return value ? clone(value) : undefined;
  }

  saveOrder(order: Order): void {
    this.orders.set(order.id, clone(order));
  }

  listOrders(): Order[] {
    return [...this.orders.values()]
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
      .map(clone);
  }

  getIdempotency(key: string): IdempotencyRecord | undefined {
    const value = this.idempotency.get(key);
    return value ? clone(value) : undefined;
  }

  saveIdempotency(record: IdempotencyRecord): void {
    this.idempotency.set(record.key, clone(record));
  }
}

export const seedProducts = (): Product[] => [
  { id: "starter-mug", name: "Starter Mug", priceCents: 2400, inventory: 8 },
  { id: "field-notes", name: "Merchant Field Notes", priceCents: 1200, inventory: 12 },
  { id: "last-unit-pin", name: "Last Unit Pin", priceCents: 900, inventory: 1 },
];

