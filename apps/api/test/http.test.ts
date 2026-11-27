import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/http/app.js";

let app: FastifyInstance | undefined;
const merchantHeaders = { "x-merchant-key": "replaycart-demo-key" };

afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe("checkout HTTP contract", () => {
  it("creates and then safely replays a checkout", async () => {
    app = await buildApp();
    const request = {
      method: "POST" as const,
      url: "/api/checkouts",
      headers: {
        ...merchantHeaders,
        "idempotency-key": "http-checkout-001",
      },
      payload: {
        productId: "starter-mug",
        quantity: 1,
        customerEmail: "merchant@example.com",
        paymentScenario: "success",
      },
    };

    const created = await app.inject(request);
    const replayed = await app.inject(request);

    expect(created.statusCode).toBe(201);
    expect(replayed.statusCode).toBe(200);
    expect(replayed.json().replayed).toBe(true);
    expect(replayed.json().order.id).toBe(created.json().order.id);
  });

  it("returns a structured validation error", async () => {
    app = await buildApp();
    const response = await app.inject({
      method: "POST",
      url: "/api/checkouts",
      headers: { ...merchantHeaders, "idempotency-key": "short" },
      payload: { productId: "", quantity: 0, customerEmail: "not-an-email" },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe("INVALID_REQUEST");
    expect(response.json().error.requestId).toBeTypeOf("string");
  });

  it("exposes the uncertain order for merchant investigation", async () => {
    app = await buildApp();
    const response = await app.inject({
      method: "POST",
      url: "/api/checkouts",
      headers: {
        ...merchantHeaders,
        "idempotency-key": "http-timeout-001",
      },
      payload: {
        productId: "starter-mug",
        quantity: 1,
        customerEmail: "merchant@example.com",
        paymentScenario: "timeout_after_capture",
      },
    });

    expect(response.statusCode).toBe(503);
    const orderId = response.json().error.details.orderId;
    const detail = await app.inject({
      method: "GET",
      url: "/api/orders/" + orderId,
      headers: merchantHeaders,
    });
    expect(detail.statusCode).toBe(200);
    expect(detail.json().order.status).toBe("payment_unknown");
  });

  it("returns an empty delivery queue in ephemeral mode", async () => {
    app = await buildApp();
    const response = await app.inject({
      method: "GET",
      url: "/api/webhooks",
      headers: merchantHeaders,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ deliveries: [] });
  });

  it("rejects missing merchant credentials and returns a trace ID", async () => {
    app = await buildApp();
    const response = await app.inject({ method: "GET", url: "/api/orders" });
    expect(response.statusCode).toBe(401);
    expect(response.headers["x-request-id"]).toBeTypeOf("string");
    expect(response.json().error.code).toBe("UNAUTHORIZED");
  });

  it("publishes Prometheus-compatible request metrics", async () => {
    app = await buildApp();
    await app.inject({ method: "GET", url: "/api/health" });
    const response = await app.inject({ method: "GET", url: "/api/metrics" });
    expect(response.statusCode).toBe(200);
    expect(response.body).toContain("replaycart_http_requests_total");
    expect(response.body).toContain('route="/api/health"');
  });
});

