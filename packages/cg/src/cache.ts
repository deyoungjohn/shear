import type { CacheAdapter } from "./types.js";

/**
 * Blueprint Section 4 cache TTLs (in seconds).
 * 0 indicates strictly uncached (cacheless) endpoints.
 */
export const CG_CACHE_TTLS = {
  walletBalances: 60,
  tokenInfo: 3600,
  walletPnl: 3600,
  walletTrades: 3600,
  topHolders: 900,
  stonkPools: 300,
  liquidityEvents: 0,
  poolTradesRange: 0
} as const;

interface MemoryEntry {
  value: unknown;
  expiresAtMs: number;
}

export interface MemoryCacheOptions {
  now?: () => number;
}

export class MemoryCache implements CacheAdapter {
  private readonly store = new Map<string, MemoryEntry>();
  private readonly now: () => number;

  constructor(options: MemoryCacheOptions = {}) {
    this.now = options.now ?? (() => Date.now());
  }

  async get<T>(key: string): Promise<T | null> {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (this.now() >= entry.expiresAtMs) {
      this.store.delete(key);
      return null;
    }
    return entry.value as T;
  }

  async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    if (ttlSeconds <= 0) return;
    this.store.set(key, {
      value,
      expiresAtMs: this.now() + ttlSeconds * 1000
    });
  }

  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }
}

export interface UpstashRedisCacheConfig {
  url: string;
  token: string;
  fetchFn?: typeof fetch;
  keyPrefix?: string;
}

/**
 * Lightweight Upstash Redis REST cache adapter (zero extra runtime dependencies).
 */
export class UpstashRedisCache implements CacheAdapter {
  private readonly url: string;
  private readonly token: string;
  private readonly fetchFn: typeof fetch;
  private readonly keyPrefix: string;

  constructor(config: UpstashRedisCacheConfig) {
    this.url = config.url.replace(/\/+$/, "");
    this.token = config.token;
    this.fetchFn = config.fetchFn ?? fetch;
    this.keyPrefix = config.keyPrefix ?? "shear:cg:";
  }

  private prefix(key: string): string {
    return `${this.keyPrefix}${key}`;
  }

  private async command<T>(args: (string | number)[]): Promise<T | null> {
    const res = await this.fetchFn(this.url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(args)
    });
    if (!res.ok) {
      throw new Error(`Upstash Redis REST error: HTTP ${res.status}`);
    }
    const payload = (await res.json()) as { result?: T | null; error?: string };
    if (payload.error) {
      throw new Error(`Upstash Redis error: ${payload.error}`);
    }
    return payload.result ?? null;
  }

  async get<T>(key: string): Promise<T | null> {
    const raw = await this.command<string>(["GET", this.prefix(key)]);
    if (raw === null || raw === undefined) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    if (ttlSeconds <= 0) return;
    await this.command(["SET", this.prefix(key), JSON.stringify(value), "EX", Math.floor(ttlSeconds)]);
  }

  async delete(key: string): Promise<void> {
    await this.command(["DEL", this.prefix(key)]);
  }
}

export function createCacheAdapterFromEnv(
  env: Record<string, string | undefined> = process.env
): CacheAdapter {
  const url = env.UPSTASH_REDIS_REST_URL?.trim();
  const token = env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (
    url &&
    token &&
    !url.includes("your-instance.upstash.io") &&
    !token.includes("your_upstash_redis_rest_token")
  ) {
    return new UpstashRedisCache({ url, token });
  }
  return new MemoryCache();
}
