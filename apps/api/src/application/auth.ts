import { createHash, timingSafeEqual } from "node:crypto";
import type { DatabasePool } from "../postgres/database.js";

export interface MerchantPrincipal {
  id: string;
  name: string;
}

export interface AuthService {
  authenticate(apiKey: string): Promise<MerchantPrincipal | undefined>;
}

export const hashApiKey = (apiKey: string): string =>
  createHash("sha256").update(apiKey).digest("hex");

export class StaticAuthService implements AuthService {
  private readonly expected: Buffer;

  constructor(
    apiKey: string,
    private readonly principal: MerchantPrincipal = {
      id: "merchant_demo",
      name: "Northline Goods",
    },
  ) {
    this.expected = Buffer.from(hashApiKey(apiKey), "hex");
  }

  async authenticate(apiKey: string): Promise<MerchantPrincipal | undefined> {
    const candidate = Buffer.from(hashApiKey(apiKey), "hex");
    return timingSafeEqual(this.expected, candidate) ? this.principal : undefined;
  }
}

export class PostgresAuthService implements AuthService {
  constructor(private readonly pool: DatabasePool) {}

  async authenticate(apiKey: string): Promise<MerchantPrincipal | undefined> {
    const result = await this.pool.query<{ id: string; name: string }>(
      "SELECT m.id, m.name FROM merchant_api_keys k JOIN merchants m ON m.id = k.merchant_id WHERE k.key_hash = $1 AND k.revoked_at IS NULL",
      [hashApiKey(apiKey)],
    );
    return result.rows[0];
  }
}

export const provisionMerchantKey = async (
  pool: DatabasePool,
  merchant: MerchantPrincipal,
  apiKey: string,
  label = "local development",
): Promise<void> => {
  await pool.query(
    "INSERT INTO merchants (id, name) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name",
    [merchant.id, merchant.name],
  );
  await pool.query(
    "INSERT INTO merchant_api_keys (id, merchant_id, key_hash, label) VALUES ($1, $2, $3, $4) ON CONFLICT (key_hash) DO UPDATE SET revoked_at = NULL, label = EXCLUDED.label",
    ["key_" + crypto.randomUUID(), merchant.id, hashApiKey(apiKey), label],
  );
};

