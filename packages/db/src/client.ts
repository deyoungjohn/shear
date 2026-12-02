import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema.js";

export interface DatabaseConfig {
  connectionString: string;
}

export type ShearDb = PostgresJsDatabase<typeof schema>;

export function getDatabaseUrlFromEnv(
  env: Record<string, string | undefined> = process.env
): string | undefined {
  const url = env.DATABASE_URL?.trim();
  if (!url) return undefined;
  if (url.includes("user:password@host:5432")) return undefined;
  return url;
}

export function createDb(databaseUrl?: string): ShearDb {
  const url = databaseUrl ?? getDatabaseUrlFromEnv();
  if (!url) {
    throw new Error(
      "DATABASE_URL is required to create a Postgres client (pass databaseUrl or set process.env.DATABASE_URL)."
    );
  }
  const sql = postgres(url, {
    max: 10,
    idle_timeout: 20,
    connect_timeout: 10
  });
  return drizzle(sql, { schema });
}
