import { useEffect, useMemo, useState } from "react";

type Scenario = "success" | "decline" | "timeout_after_capture";
type Status = "pending" | "paid" | "declined" | "payment_unknown";

interface Product {
  id: string;
  name: string;
  priceCents: number;
  inventory: number;
}

interface AuditEvent {
  id: string;
  type: string;
  message: string;
  occurredAt: string;
}

interface Order {
  id: string;
  productName: string;
  quantity: number;
  totalCents: number;
  customerEmail: string;
  status: Status;
  paymentId?: string;
  createdAt: string;
  events: AuditEvent[];
}

interface ApiError {
  code: string;
  message: string;
  details?: Record<string, unknown>;
  requestId?: string;
}

interface WebhookDelivery {
  id: string;
  eventType: string;
  aggregateId: string;
  status: "pending" | "processing" | "delivered" | "dead";
  attempts: number;
  nextAttemptAt: string;
  lastError?: string;
  deliveredAt?: string;
  createdAt: string;
}

const API = import.meta.env.VITE_API_URL ?? "http://localhost:3001";
const configuredMerchantKey = import.meta.env.VITE_MERCHANT_KEY as string | undefined;
const money = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" });
const time = new Intl.DateTimeFormat("en-CA", { hour: "numeric", minute: "2-digit" });

const shortId = (id: string): string => id.slice(0, 12);
const newKey = (): string => "checkout-" + crypto.randomUUID();

export function App() {
  const [credential, setCredential] = useState(
    () => configuredMerchantKey ?? sessionStorage.getItem("replaycart:merchant-key") ?? "",
  );
  const [credentialDraft, setCredentialDraft] = useState("");
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [deliveries, setDeliveries] = useState<WebhookDelivery[]>([]);
  const [merchantName, setMerchantName] = useState("Merchant workspace");
  const [selectedId, setSelectedId] = useState<string>();
  const [productId, setProductId] = useState("starter-mug");
  const [email, setEmail] = useState("merchant@example.com");
  const [scenario, setScenario] = useState<Scenario>("success");
  const [key, setKey] = useState(newKey);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [error, setError] = useState<ApiError>();

  const selected = useMemo(
    () => orders.find((order) => order.id === selectedId) ?? orders[0],
    [orders, selectedId],
  );

  const apiFetch = (path: string, init: RequestInit = {}): Promise<Response> => {
    const headers = new Headers(init.headers);
    headers.set("x-merchant-key", credential);
    return fetch(API + path, { ...init, headers });
  };

  const refresh = async () => {
    const [productResponse, orderResponse, webhookResponse, sessionResponse] = await Promise.all([
      apiFetch("/api/products"),
      apiFetch("/api/orders"),
      apiFetch("/api/webhooks"),
      apiFetch("/api/session"),
    ]);
    if (
      !productResponse.ok ||
      !orderResponse.ok ||
      !webhookResponse.ok ||
      !sessionResponse.ok
    ) {
      throw new Error("The operations API is unavailable.");
    }
    const productData = (await productResponse.json()) as { products: Product[] };
    const orderData = (await orderResponse.json()) as { orders: Order[] };
    const webhookData = (await webhookResponse.json()) as {
      deliveries: WebhookDelivery[];
    };
    const sessionData = (await sessionResponse.json()) as {
      merchant: { id: string; name: string };
    };
    setProducts(productData.products);
    setOrders(orderData.orders);
    setDeliveries(webhookData.deliveries);
    setMerchantName(sessionData.merchant.name);
  };

  useEffect(() => {
    if (!credential) return;
    refresh().catch((reason: unknown) => {
      setError({ code: "API_UNAVAILABLE", message: String(reason) });
    });
  }, [credential]);

  const submit = async () => {
    setBusy(true);
    setError(undefined);
    setNotice(undefined);
    try {
      const response = await apiFetch("/api/checkouts", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": key,
        },
        body: JSON.stringify({
          productId,
          quantity: 1,
          customerEmail: email,
          paymentScenario: scenario,
        }),
      });
      const data = (await response.json()) as
        | { order: Order; replayed: boolean }
        | { error: ApiError };

      if ("error" in data) {
        setError(data.error);
        const orderId = data.error.details?.orderId;
        if (typeof orderId === "string") setSelectedId(orderId);
      } else {
        setSelectedId(data.order.id);
        setNotice(data.replayed ? "Original result recovered. No duplicate order created." : "Order created.");
      }
      await refresh();
    } catch (reason) {
      setError({ code: "NETWORK_ERROR", message: String(reason) });
    } finally {
      setBusy(false);
    }
  };

  const beginNewAttempt = () => {
    setKey(newKey());
    setError(undefined);
    setNotice("New idempotency key generated.");
  };

  const replayWebhook = async (id: string) => {
    setError(undefined);
    const response = await apiFetch("/api/webhooks/" + id + "/replay", {
      method: "POST",
    });
    if (!response.ok) {
      const data = (await response.json()) as { error: ApiError };
      setError(data.error);
    }
    await refresh();
  };

  const signIn = () => {
    const value = credentialDraft.trim();
    if (!value) return;
    sessionStorage.setItem("replaycart:merchant-key", value);
    setCredential(value);
    setCredentialDraft("");
  };

  const signOut = () => {
    sessionStorage.removeItem("replaycart:merchant-key");
    setCredential("");
    setProducts([]);
    setOrders([]);
    setDeliveries([]);
  };

  if (!credential) {
    return (
      <main className="login-shell">
        <section className="login-panel">
          <p className="eyebrow">REPLAY/CART / MERCHANT ACCESS</p>
          <h1>Open the operations console.</h1>
          <p>
            Enter a merchant API key. It stays in this browser tab and is never
            included in the application bundle.
          </p>
          <label>
            MERCHANT API KEY
            <input
              type="password"
              value={credentialDraft}
              onChange={(event) => setCredentialDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") signIn();
              }}
              autoComplete="off"
            />
          </label>
          <button className="submit" type="button" onClick={signIn}>
            OPEN CONSOLE
          </button>
        </section>
      </main>
    );
  }

  return (
    <main>
      <header className="masthead">
        <div>
          <a className="wordmark" href="/">REPLAY/CART</a>
          <span className="environment">{merchantName.toUpperCase()} / SIMULATION</span>
        </div>
        <div className="system-state"><i /> API CONNECTED <button type="button" onClick={signOut}>SIGN OUT</button></div>
      </header>

      <section className="intro">
        <p className="eyebrow">MERCHANT OPERATIONS / CHECKOUT RELIABILITY</p>
        <h1>Failures should be<br />recoverable, not mysterious.</h1>
        <p className="lede">
          Reproduce payment ambiguity, retry safely, and inspect every state
          transition without moving real money.
        </p>
      </section>

      <section className="workspace">
        <aside className="simulator">
          <div className="section-heading">
            <span>01</span>
            <div><h2>Checkout simulator</h2><p>Submit or replay one operation.</p></div>
          </div>

          <label>
            PRODUCT
            <select value={productId} onChange={(event) => setProductId(event.target.value)}>
              {products.map((product) => (
                <option value={product.id} key={product.id}>
                  {product.name} — {product.inventory} available
                </option>
              ))}
            </select>
          </label>

          <label>
            CUSTOMER EMAIL
            <input value={email} onChange={(event) => setEmail(event.target.value)} type="email" />
          </label>

          <fieldset>
            <legend>PAYMENT BEHAVIOUR</legend>
            {([
              ["success", "Capture succeeds"],
              ["decline", "Payment declined"],
              ["timeout_after_capture", "Timeout after capture"],
            ] as const).map(([value, label]) => (
              <label className="radio" key={value}>
                <input
                  type="radio"
                  checked={scenario === value}
                  onChange={() => setScenario(value)}
                />
                <span>{label}</span>
              </label>
            ))}
          </fieldset>

          <div className="key-block">
            <span>IDEMPOTENCY KEY</span>
            <code title={key}>{shortId(key)}…</code>
            <button type="button" onClick={beginNewAttempt}>NEW KEY</button>
          </div>

          <button className="submit" type="button" onClick={submit} disabled={busy}>
            {busy ? "PROCESSING" : error?.code === "PAYMENT_OUTCOME_UNKNOWN" ? "RETRY SAME REQUEST" : "SUBMIT CHECKOUT"}
          </button>

          {notice && <div className="notice success">{notice}</div>}
          {error && (
            <div className="notice failure">
              <strong>{error.code.replaceAll("_", " ")}</strong>
              <span>{error.message}</span>
              {error.requestId && <small>Request {shortId(error.requestId)}</small>}
            </div>
          )}
        </aside>

        <section className="ledger">
          <div className="section-heading">
            <span>02</span>
            <div><h2>Order ledger</h2><p>{orders.length} recorded operations</p></div>
            <button className="refresh" type="button" onClick={() => refresh()}>REFRESH</button>
          </div>

          <div className="order-layout">
            <div className="order-list">
              {orders.length === 0 && <p className="empty">No orders yet. Run a checkout scenario.</p>}
              {orders.map((order) => (
                <button
                  type="button"
                  className={selected?.id === order.id ? "order selected" : "order"}
                  key={order.id}
                  onClick={() => setSelectedId(order.id)}
                >
                  <span className={"status " + order.status}>{order.status.replace("_", " ")}</span>
                  <strong>{order.productName}</strong>
                  <small>{shortId(order.id)} · {time.format(new Date(order.createdAt))}</small>
                  <b>{money.format(order.totalCents / 100)}</b>
                </button>
              ))}
            </div>

            <article className="order-detail">
              {!selected ? (
                <div className="empty-detail">Select an order to inspect its processing history.</div>
              ) : (
                <>
                  <div className="detail-head">
                    <div>
                      <p>ORDER / {shortId(selected.id)}</p>
                      <h3>{selected.productName}</h3>
                    </div>
                    <span className={"status " + selected.status}>
                      {selected.status.replace("_", " ")}
                    </span>
                  </div>
                  <dl>
                    <div><dt>Customer</dt><dd>{selected.customerEmail}</dd></div>
                    <div><dt>Quantity</dt><dd>{selected.quantity}</dd></div>
                    <div><dt>Total</dt><dd>{money.format(selected.totalCents / 100)}</dd></div>
                    <div><dt>Payment</dt><dd>{selected.paymentId ? shortId(selected.paymentId) : "Not confirmed"}</dd></div>
                  </dl>
                  <h4>PROCESSING HISTORY</h4>
                  <ol className="timeline">
                    {selected.events.map((item) => (
                      <li key={item.id}>
                        <i />
                        <div>
                          <strong>{item.type}</strong>
                          <p>{item.message}</p>
                          <time>{time.format(new Date(item.occurredAt))}</time>
                        </div>
                      </li>
                    ))}
                  </ol>
                </>
              )}
            </article>
          </div>
        </section>
      </section>

      <section className="delivery-console">
        <div className="section-heading">
          <span>03</span>
          <div>
            <h2>Webhook delivery</h2>
            <p>Transactional outbox, exponential backoff, and dead-letter replay.</p>
          </div>
        </div>
        <div className="delivery-table" role="table" aria-label="Webhook deliveries">
          <div className="delivery-row delivery-header" role="row">
            <span>EVENT</span><span>ORDER</span><span>STATE</span><span>ATTEMPTS</span><span>ACTION</span>
          </div>
          {deliveries.length === 0 && (
            <p className="empty">Durable mode records webhook events here. Start with DATABASE_URL to enable it.</p>
          )}
          {deliveries.map((delivery) => (
            <div className="delivery-row" role="row" key={delivery.id}>
              <code>{delivery.eventType}</code>
              <span>{shortId(delivery.aggregateId)}</span>
              <span className={"status " + delivery.status}>{delivery.status}</span>
              <span>{delivery.attempts}</span>
              {delivery.status === "dead" ? (
                <button type="button" onClick={() => void replayWebhook(delivery.id)}>REPLAY</button>
              ) : (
                <small>
                  {delivery.lastError ??
                    (delivery.status === "delivered" ? "Delivered" : "Awaiting worker")}
                </small>
              )}
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}

