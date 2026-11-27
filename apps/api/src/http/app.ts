import cors from "@fastify/cors";
import Fastify, { type FastifyInstance } from "fastify";
import { z } from "zod";
import { CheckoutService } from "../domain/checkout-service.js";
import { DomainError } from "../domain/errors.js";
import { SimulatedPaymentGateway } from "../domain/payment-gateway.js";
import { InMemoryStore, seedProducts } from "../domain/store.js";

const checkoutSchema = z.object({
  productId: z.string().min(1).max(80),
  quantity: z.number().int().min(1).max(20),
  customerEmail: z.email(),
  paymentScenario: z.enum(["success", "decline", "timeout_after_capture"]),
});

const keySchema = z.string().min(8).max(128);

export interface AppDependencies {
  store?: InMemoryStore;
  payments?: SimulatedPaymentGateway;
  logger?: boolean;
}

export const buildApp = async (dependencies: AppDependencies = {}): Promise<FastifyInstance> => {
  const store = dependencies.store ?? new InMemoryStore(seedProducts());
  const payments = dependencies.payments ?? new SimulatedPaymentGateway();
  const checkout = new CheckoutService(store, payments);
  const app = Fastify({
    logger: dependencies.logger ?? false,
    genReqId: () => crypto.randomUUID(),
  });

  await app.register(cors, { origin: true });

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
  app.get("/api/products", async () => ({ products: store.listProducts() }));
  app.get("/api/orders", async () => ({ orders: store.listOrders() }));

  app.get("/api/orders/:id", async (request, reply) => {
    const { id } = z.object({ id: z.string().min(1) }).parse(request.params);
    const order = store.getOrder(id);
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
    const result = await checkout.checkout(key, input);
    return reply.status(result.replayed ? 200 : 201).send(result);
  });

  return app;
};

