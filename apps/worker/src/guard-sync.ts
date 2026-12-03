import { eq } from "drizzle-orm";
import { createDb, getDatabaseUrlFromEnv, guards } from "@shear/db";
import type { WatchedPool } from "./ws-manager.js";

export type PoolSource = () => Promise<WatchedPool[]>;

/**
 * Parses WORKER_WATCH_POOLS env var formatted as "pumpswap:<pool1>,meteora-damm-v2:<pool2>"
 */
export function parseEnvWatchPools(raw: string | undefined): WatchedPool[] {
  if (!raw?.trim()) return [];
  const pools: WatchedPool[] = [];
  for (const token of raw.split(",")) {
    const trimmed = token.trim();
    if (!trimmed) continue;
    const colonIdx = trimmed.indexOf(":");
    if (colonIdx > 0) {
      const dex = trimmed.slice(0, colonIdx).trim().toLowerCase();
      const poolAddress = trimmed.slice(colonIdx + 1).trim();
      if (poolAddress) pools.push({ dex, poolAddress });
    } else {
      pools.push({ dex: "pumpswap", poolAddress: trimmed });
    }
  }
  return pools;
}

export function createPoolSourceFromEnv(
  env: Record<string, string | undefined> = process.env
): PoolSource {
  const dbUrl = getDatabaseUrlFromEnv(env);
  if (dbUrl) {
    const db = createDb(dbUrl);
    return async () => {
      const rows = await db
        .select({
          poolAddress: guards.poolAddress,
          dex: guards.dex
        })
        .from(guards)
        .where(eq(guards.status, "active"));
      return rows.map((r) => ({ poolAddress: r.poolAddress, dex: r.dex }));
    };
  }

  const fallbackPools = parseEnvWatchPools(env.WORKER_WATCH_POOLS);
  return async () => fallbackPools;
}

export interface GuardSyncOptions {
  poolSource: PoolSource;
  onSyncPools: (pools: WatchedPool[]) => void;
  intervalMs?: number;
  logger?: Pick<Console, "info" | "warn" | "error">;
}

export class GuardSyncLoop {
  private readonly poolSource: PoolSource;
  private readonly onSyncPools: (pools: WatchedPool[]) => void;
  private readonly intervalMs: number;
  private readonly logger: Pick<Console, "info" | "warn" | "error">;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(options: GuardSyncOptions) {
    this.poolSource = options.poolSource;
    this.onSyncPools = options.onSyncPools;
    this.intervalMs = options.intervalMs ?? 15_000;
    this.logger = options.logger ?? console;
  }

  async syncOnce(): Promise<WatchedPool[]> {
    const pools = await this.poolSource();
    this.onSyncPools(pools);
    return pools;
  }

  start(): void {
    void this.syncOnce().catch((err) => {
      this.logger.error(
        `[guard-sync] Initial sync failed: ${err instanceof Error ? err.message : String(err)}`
      );
    });

    this.timer = setInterval(() => {
      void this.syncOnce().catch((err) => {
        this.logger.error(
          `[guard-sync] Periodic sync failed: ${err instanceof Error ? err.message : String(err)}`
        );
      });
    }, this.intervalMs);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
