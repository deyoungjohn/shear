/**
 * @shear/db — Database package shell (Phase 1).
 * Phase 2 (Agent 2) will define the Drizzle ORM schema (guards, pool_profiles,
 * signals, exits, replay_fixtures, replay_events) and Postgres client here.
 */

export interface DatabaseConfig {
  connectionString: string;
}

export function getDatabaseUrlFromEnv(
  env: Record<string, string | undefined> = process.env
): string | undefined {
  return env.DATABASE_URL;
}
