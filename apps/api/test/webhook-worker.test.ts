import { describe, expect, it, vi } from "vitest";
import type { CommerceBackend } from "../src/application/backend.js";
import { startWebhookWorker } from "../src/webhooks/worker.js";

const fakeBackend = (): CommerceBackend => ({
  checkout: vi.fn(),
  listProducts: vi.fn(),
  listOrders: vi.fn(),
  getOrder: vi.fn(),
  listWebhookDeliveries: vi.fn(),
  replayWebhook: vi.fn(),
  dispatchWebhookOnce: vi
    .fn<CommerceBackend["dispatchWebhookOnce"]>()
    .mockResolvedValueOnce(true)
    .mockResolvedValue(false),
  recoverStaleWebhookClaims: vi.fn().mockResolvedValue(2),
  close: vi.fn(),
});

describe("webhook worker", () => {
  it("recovers stale claims and drains eligible events", async () => {
    const backend = fakeBackend();
    const worker = await startWebhookWorker(backend, "https://example.test/webhooks", 60_000);
    await vi.waitFor(() => {
      expect(backend.dispatchWebhookOnce).toHaveBeenCalledTimes(2);
    });

    expect(backend.recoverStaleWebhookClaims).toHaveBeenCalledOnce();
    expect(backend.dispatchWebhookOnce).toHaveBeenCalledWith(
      "https://example.test/webhooks",
    );
    worker.stop();
  });
});

