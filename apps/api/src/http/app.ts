import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyInstance } from "fastify";
import { z } from "zod";
import {
  StaticAuthService,
  type AuthService,
  type MerchantPrincipal,
} from "../application/auth.js";
import {
  MemoryBackend,
  type CommerceBackend,
} from "../application/backend.js";
import { DomainError } from "../domain/errors.js";
import { SimulatedPaymentGateway } from "../domain/payment-gateway.js";
import { InMemoryStore, seedProducts } from "../domain/store.js";
import { Metrics } from "../observability/metrics.js";

const checkoutSchema = z.object({
  productId: z.string().min(1).max(80),
  quantity: z.number().int().min(1).max(20),
  customerEmail: z.email(),
  paymentScenario: z.enum(["success", "decline", "timeout_after_capture"]),
});

const keySchema = z.string().min(8).max(128);

export interface AppDependencies {
  backend?: CommerceBackend;
  store?: InMemoryStore;
  payments?: SimulatedPaymentGateway;
  auth?: AuthService;
  metrics?: Metrics;
  logger?: boolean;
  metricsToken?: string;
  allowedOrigin?: string | boolean;
  rateLimitMax?: number;
}

export const buildApp = async (dependencies: AppDependencies = {}): Promise<FastifyInstance> => {
  const store = dependencies.store ?? new InMemoryStore(seedProducts());
  const payments = dependencies.payments ?? new SimulatedPaymentGateway();
  const backend = dependencies.backend ?? new MemoryBackend(store, payments);
  const auth =
    dependencies.auth ??
    new StaticAuthService(process.env.DEV_MERCHANT_KEY ?? "replaycart-demo-key");
  const metrics = dependencies.metrics ?? new Metrics();
  const principals = new WeakMap<object, MerchantPrincipal>();
  const requestStarts = new WeakMap<object, number>();
  const app = Fastify({
    logger:
      dependencies.logger === true
        ? {
            redact: {
              paths: ["req.headers.x-merchant-key", "req.headers.authorization"],
              censor: "[REDACTED]",
            },
          }
        : false,
    genReqId: () => crypto.randomUUID(),
  });

  await app.register(cors, {
    origin: dependencies.allowedOrigin ?? true,
    allowedHeaders: ["content-type", "idempotency-key", "x-merchant-key"],
    exposedHeaders: ["x-request-id"],
  });
  await app.register(rateLimit, {
    global: true,
    max: dependencies.rateLimitMax ?? 300,
    timeWindow: "1 minute",
  });
  app.addHook("onClose", async () => backend.close());
  app.addHook("onRequest", async (request, reply) => {
    requestStarts.set(request, performance.now());
    reply.header("x-request-id", request.id);
    if (
      request.url === "/api/health" ||
      request.url === "/api/metrics" ||
      request.url === "/api/webhook-sink"
    ) {
      return;
    }
    const rawKey = request.headers["x-merchant-key"];
    const principal =
      typeof rawKey === "string" ? await auth.authenticate(rawKey) : undefined;
    if (!principal) {
      return reply.status(401).send({
        error: {
          code: "UNAUTHORIZED",
          message: "A valid merchant API key is required.",
          requestId: request.id,
        },
      });
    }
    principals.set(request, principal);
  });
  app.addHook("onResponse", async (request, reply) => {
    const start = requestStarts.get(request) ?? performance.now();
    const route = request.routeOptions.url ?? request.url.split("?")[0] ?? "unknown";
    metrics.observe(request.method, route, reply.statusCode, performance.now() - start);
  });
  app.addHook("onSend", async (_request, reply, payload) => {
    reply.header("x-content-type-options", "nosniff");
    reply.header("x-frame-options", "DENY");
    reply.header("referrer-policy", "no-referrer");
    return payload;
  });

  const merchant = (request: object): MerchantPrincipal => {
    const principal = principals.get(request);
    if (!principal) throw new Error("Invariant violated: authenticated merchant is missing.");
    return principal;
  };

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof DomainError) {
      return reply.status(error.statusCode).send({
        error: {
          code: error.code,
          message: error.message,
          details: error.details,
          requestId: request.id,
        },
      });
    }
    if (error instanceof z.ZodError) {
      return reply.status(400).send({
        error: {
          code: "INVALID_REQUEST",
          message: "The request did not match the API contract.",
          details: z.flattenError(error),
          requestId: request.id,
        },
      });
    }
    request.log.error(error);
    return reply.status(500).send({
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected error occurred.",
        requestId: request.id,
      },
    });
  });

  app.get("/api/health", async () => ({ status: "ok" }));
  app.get("/api/metrics", async (request, reply) => {
    if (dependencies.metricsToken) {
      const authorization = request.headers.authorization;
      if (authorization !== "Bearer " + dependencies.metricsToken) {
        return reply.status(401).send("Unauthorized\n");
      }
    }
    return reply.type("text/plain; version=0.0.4").send(metrics.render());
  });
  app.get("/api/session", async (request) => ({ merchant: merchant(request) }));
  app.get("/api/products", async (request) => ({
    products: await backend.listProducts(merchant(request).id),
  }));
  app.get("/api/orders", async (request) => ({
    orders: await backend.listOrders(merchant(request).id),
  }));

  app.get("/api/orders/:id", async (request, reply) => {
    const { id } = z.object({ id: z.string().min(1) }).parse(request.params);
    const order = await backend.getOrder(merchant(request).id, id);
    if (!order) {
      return reply.status(404).send({
        error: {
          code: "ORDER_NOT_FOUND",
          message: "The requested order does not exist.",
          requestId: request.id,
        },
      });
    }
    return { order };
  });

  app.post("/api/checkouts", async (request, reply) => {
    const key = keySchema.parse(request.headers["idempotency-key"]);
    const input = checkoutSchema.parse(request.body);
    const result = await backend.checkout(merchant(request).id, key, input);
    return reply.status(result.replayed ? 200 : 201).send(result);
  });

  app.get("/api/webhooks", async (request) => ({
    deliveries: await backend.listWebhookDeliveries(merchant(request).id),
  }));

  app.post("/api/webhook-sink", async (_request, reply) => reply.status(204).send());

  app.post("/api/webhooks/:id/replay", async (request, reply) => {
    const { id } = z.object({ id: z.string().min(1) }).parse(request.params);
    const replayed = await backend.replayWebhook(merchant(request).id, id);
    if (!replayed) {
      return reply.status(409).send({
        error: {
          code: "WEBHOOK_NOT_REPLAYABLE",
          message: "Only dead-lettered webhook events can be replayed.",
          requestId: request.id,
        },
      });
    }
    return reply.status(202).send({ replayed: true });
  });

  return app;
};

