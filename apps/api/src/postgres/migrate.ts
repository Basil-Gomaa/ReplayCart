import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createPool, transaction, type DatabasePool } from "./database.js";

const migrationDirectory = (): string => {
  const candidates = [
    resolve(process.cwd(), "apps/api/migrations"),
    resolve(process.cwd(), "migrations"),
  ];
  const found = candidates.find(existsSync);
  if (!found) throw new Error("Could not locate the migrations directory.");
  return found;
};

export const runMigrations = async (pool: DatabasePool): Promise<void> => {
  await pool.query(
    "CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())",
  );

  const directory = migrationDirectory();
  const files = (await readdir(directory))
    .filter((name) => /^\d+.*\.sql$/.test(name))
    .sort();

  for (const name of files) {
    const applied = await pool.query<{ name: string }>(
      "SELECT name FROM schema_migrations WHERE name = $1",
      [name],
    );
    if (applied.rowCount) continue;

    const sql = await readFile(resolve(directory, name), "utf8");
    await transaction(pool, async (client) => {
      await client.query("SELECT pg_advisory_xact_lock(hashtext('replaycart:migrations'))");
      const secondCheck = await client.query(
        "SELECT 1 FROM schema_migrations WHERE name = $1",
        [name],
      );
      if (secondCheck.rowCount) return;
      await client.query(sql);
      await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [name]);
    });
  }
};

const isEntrypoint =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isEntrypoint) {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is required.");
  const pool = createPool(connectionString);
  try {
    await runMigrations(pool);
    console.log("Database migrations are current.");
  } finally {
    await pool.end();
  }
}

