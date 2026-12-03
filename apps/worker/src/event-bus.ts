import type { PoolRiskEvidence, RationaleSource, RiskAction } from "@shear/core";

export interface ReserveUpdateEvent {
  type: "reserve_update";
  poolAddress: string;
  dex: string;
  reserveUsd: number;
  totalReserveUsd: number | null;
  baselineReserveUsd: number;
  reserveDropPct: number;
  timestampMs: number;
}

export interface TradeEvent {
  type: "trade";
  poolAddress: string;
  dex: string;
  txf: string | null;
  blockNumber: number | null;
  side: "b" | "s" | "unknown";
  volumeUsd: number | null;
  tokenQuantity: number | null;
  txHash: string | null;
  timestampMs: number;
}

export interface PoolStatsEvent {
  type: "pool_stats";
  poolAddress: string;
  dex: string;
  m5Sellers: number;
  m5SellVolumeUsd: number;
  m5BuyVolumeUsd: number;
  m5SellRatio: number;
  h1Sellers: number;
  h1SellVolumeUsd: number;
  h1BuyVolumeUsd: number;
  timestampMs: number;
}

export interface LiquidityRemoveEvent {
  type: "liquidity_remove";
  poolAddress: string;
  dex: string;
  eventId: string;
  txHash: string | null;
  txFromAddress: string | null;
  volumeUsd: number;
  blockNumber: number | null;
  blockTimestamp: string | null;
  timestampMs: number;
}

export interface RiskSignalEvent {
  type: "risk_signal";
  poolAddress: string;
  dex: string;
  score: number;
  action: RiskAction;
  primaryRule: string;
  triggeredRules: string[];
  instantExitOverride: boolean;
  rationale: string;
  rationaleSource: RationaleSource;
  evidence: PoolRiskEvidence;
  receiptHash: string;
  blockNumber: number | null;
  timestampMs: number;
}

export interface CreditBudgetEvent {
  type: "credit_budget";
  used: number;
  remaining: number;
  monthlyLimit: number;
  usagePct: number;
  warnThresholdPct: number;
  warn: boolean;
  timestampMs: number;
}

export interface WorkerStatusEvent {
  type: "worker_status";
  wsConnected: boolean;
  subscribedPools: number;
  reconnectCount: number;
  activeReactivePolls: number;
  message: string;
  timestampMs: number;
}

export type ShearLiveEvent =
  | ReserveUpdateEvent
  | TradeEvent
  | PoolStatsEvent
  | LiquidityRemoveEvent
  | RiskSignalEvent
  | CreditBudgetEvent
  | WorkerStatusEvent;

export interface EventBus {
  publish(event: ShearLiveEvent): Promise<void>;
  getRecent(opts?: { poolAddress?: string; limit?: number }): Promise<ShearLiveEvent[]>;
  subscribe(listener: (event: ShearLiveEvent) => void): () => void;
}

export const GLOBAL_EVENTS_KEY = "shear:events:global";
export const EVENTS_PUBSUB_CHANNEL = "shear:events:channel";

export function poolEventsKey(poolAddress: string): string {
  return `shear:events:pool:${poolAddress}`;
}

export function extractEventPool(event: ShearLiveEvent): string | null {
  if ("poolAddress" in event && typeof event.poolAddress === "string") {
    return event.poolAddress;
  }
  return null;
}

export interface MemoryEventBusOptions {
  maxBufferSize?: number;
}

export class MemoryEventBus implements EventBus {
  private readonly maxBufferSize: number;
  private readonly globalBuffer: ShearLiveEvent[] = [];
  private readonly poolBuffers = new Map<string, ShearLiveEvent[]>();
  private readonly listeners = new Set<(event: ShearLiveEvent) => void>();

  constructor(options: MemoryEventBusOptions = {}) {
    this.maxBufferSize = Math.max(1, options.maxBufferSize ?? 200);
  }

  async publish(event: ShearLiveEvent): Promise<void> {
    this.globalBuffer.unshift(event);
    if (this.globalBuffer.length > this.maxBufferSize) {
      this.globalBuffer.length = this.maxBufferSize;
    }

    const pool = extractEventPool(event);
    if (pool) {
      let buf = this.poolBuffers.get(pool);
      if (!buf) {
        buf = [];
        this.poolBuffers.set(pool, buf);
      }
      buf.unshift(event);
      if (buf.length > this.maxBufferSize) {
        buf.length = this.maxBufferSize;
      }
    }

    for (const listener of this.listeners) {
      listener(event);
    }
  }

  async getRecent(opts: { poolAddress?: string; limit?: number } = {}): Promise<ShearLiveEvent[]> {
    const limit = Math.max(1, opts.limit ?? 50);
    const source = opts.poolAddress
      ? (this.poolBuffers.get(opts.poolAddress) ?? [])
      : this.globalBuffer;
    return source.slice(0, limit);
  }

  subscribe(listener: (event: ShearLiveEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

export interface UpstashRedisEventBusConfig {
  url: string;
  token: string;
  maxBufferSize?: number;
  fetchFn?: typeof fetch;
}

export class UpstashRedisEventBus implements EventBus {
  private readonly url: string;
  private readonly token: string;
  private readonly maxBufferSize: number;
  private readonly fetchFn: typeof fetch;
  private readonly listeners = new Set<(event: ShearLiveEvent) => void>();

  constructor(config: UpstashRedisEventBusConfig) {
    this.url = config.url.replace(/\/+$/, "");
    this.token = config.token;
    this.maxBufferSize = Math.max(1, config.maxBufferSize ?? 200);
    this.fetchFn = config.fetchFn ?? fetch;
  }

  private async pipeline(commands: Array<Array<string | number>>): Promise<unknown[]> {
    const res = await this.fetchFn(`${this.url}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(commands)
    });
    if (!res.ok) {
      throw new Error(`Upstash Redis pipeline error: HTTP ${res.status}`);
    }
    return (await res.json()) as unknown[];
  }

  private async command<T>(args: Array<string | number>): Promise<T | null> {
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

  async publish(event: ShearLiveEvent): Promise<void> {
    const serialized = JSON.stringify(event);
    const maxIdx = this.maxBufferSize - 1;
    const commands: Array<Array<string | number>> = [
      ["LPUSH", GLOBAL_EVENTS_KEY, serialized],
      ["LTRIM", GLOBAL_EVENTS_KEY, 0, maxIdx],
      ["PUBLISH", EVENTS_PUBSUB_CHANNEL, serialized]
    ];

    const pool = extractEventPool(event);
    if (pool) {
      const key = poolEventsKey(pool);
      commands.push(["LPUSH", key, serialized], ["LTRIM", key, 0, maxIdx]);
    }

    await this.pipeline(commands);

    for (const listener of this.listeners) {
      listener(event);
    }
  }

  async getRecent(opts: { poolAddress?: string; limit?: number } = {}): Promise<ShearLiveEvent[]> {
    const limit = Math.max(1, opts.limit ?? 50);
    const key = opts.poolAddress ? poolEventsKey(opts.poolAddress) : GLOBAL_EVENTS_KEY;
    const rawList = await this.command<string[]>(["LRANGE", key, 0, limit - 1]);
    if (!Array.isArray(rawList)) return [];

    const parsed: ShearLiveEvent[] = [];
    for (const entry of rawList) {
      try {
        parsed.push(JSON.parse(entry) as ShearLiveEvent);
      } catch {
        // Ignore malformed entries
      }
    }
    return parsed;
  }

  subscribe(listener: (event: ShearLiveEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

export function createEventBusFromEnv(
  env: Record<string, string | undefined> = process.env
): EventBus {
  const url = env.UPSTASH_REDIS_REST_URL?.trim();
  const token = env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (
    url &&
    token &&
    !url.includes("your-instance.upstash.io") &&
    !token.includes("your_upstash_redis_rest_token")
  ) {
    return new UpstashRedisEventBus({ url, token });
  }
  return new MemoryEventBus();
}
