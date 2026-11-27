import type { CommerceBackend } from "../application/backend.js";

export interface WebhookWorker {
  stop(): void;
}

export const startWebhookWorker = async (
  backend: CommerceBackend,
  targetUrl: string,
  intervalMs = 1_000,
): Promise<WebhookWorker> => {
  await backend.recoverStaleWebhookClaims();
  let stopped = false;
  let running = false;

  const work = async (): Promise<void> => {
    if (stopped || running) return;
    running = true;
    try {
      while (!stopped && (await backend.dispatchWebhookOnce(targetUrl))) {
        // Drain currently eligible events before waiting for the next interval.
      }
    } finally {
      running = false;
    }
  };

  const timer = setInterval(() => void work(), intervalMs);
  timer.unref();
  void work();

  return {
    stop() {
      stopped = true;
      clearInterval(timer);
    },
  };
};

