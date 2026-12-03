import WebSocket from "ws";
import type {
  OnchainPoolStatsMessage,
  OnchainSimpleTokenPriceMessage,
  OnchainTradeMessage
} from "@shear/cg";
import type {
  EventBus,
  PoolStatsEvent,
  ReserveUpdateEvent,
  ShearLiveEvent,
  TradeEvent
} from "./event-bus.js";

export const MAX_WS_CONNECTIONS = 10;
export const MAX_SUBS_PER_CHANNEL = 100;
export const DEFAULT_CG_WS_URL = "wss://stream.coingecko.com/v1";
/** FL-011: Ignore OnchainTrade (G2) snapshot messages predating subscription by >15s */
export const STALE_TRADE_SNAPSHOT_GRACE_MS = 15_000;

export interface WatchedPool {
  poolAddress: string;
  dex: string;
}

export interface WsSocketLike {
  readyState: number;
  send(data: string): void;
  ping?: () => void;
  close(code?: number, reason?: string): void;
  on(event: "open", listener: () => void): this;
  on(event: "message", listener: (data: WebSocket.RawData | string) => void): this;
  on(event: "pong", listener: () => void): this;
  on(event: "close", listener: (code: number, reason: Buffer) => void): this;
  on(event: "error", listener: (err: Error) => void): this;
}

export type WebSocketFactory = (url: string) => WsSocketLike;

export interface WsManagerStats {
  connected: boolean;
  subscribedPools: number;
  reconnectCount: number;
  activeConnections: number;
  ignoredStaleTrades: number;
}

export interface WsManagerOptions {
  apiKey: string;
  wsUrl?: string;
  eventBus: EventBus;
  onNormalizedEvent?: (event: ShearLiveEvent) => void | Promise<void>;
  wsFactory?: WebSocketFactory;
  heartbeatIntervalMs?: number;
  pongTimeoutMs?: number;
  baseReconnectMs?: number;
  maxReconnectMs?: number;
  randomFn?: () => number;
  nowFn?: () => number;
  logger?: Pick<Console, "info" | "warn" | "error">;
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function normalizeTradeTimestampMs(rawTs: number): number {
  return rawTs < 1e12 ? Math.round(rawTs * 1000) : Math.round(rawTs);
}

export function computeBackoffMs(
  attempt: number,
  baseMs = 1_000,
  maxMs = 30_000,
  randomFn: () => number = Math.random
): number {
  const exp = Math.min(maxMs, baseMs * 2 ** Math.max(0, attempt));
  const jitter = exp * 0.25 * randomFn();
  return Math.min(maxMs, Math.round(exp + jitter));
}

export class CoinGeckoWsManager {
  private readonly apiKey: string;
  private readonly wsUrl: string;
  private readonly eventBus: EventBus;
  private readonly onNormalizedEvent?: (event: ShearLiveEvent) => void | Promise<void>;
  private readonly wsFactory: WebSocketFactory;
  private readonly heartbeatIntervalMs: number;
  private readonly pongTimeoutMs: number;
  private readonly baseReconnectMs: number;
  private readonly maxReconnectMs: number;
  private readonly randomFn: () => number;
  private readonly nowFn: () => number;
  private readonly logger: Pick<Console, "info" | "warn" | "error">;

  private socket: WsSocketLike | null = null;
  private connected = false;
  private stopped = false;
  private reconnectAttempt = 0;
  private reconnectCount = 0;
  private subscribedAtMs = 0;
  private ignoredStaleTrades = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private pongTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly watchedPools = new Map<string, WatchedPool>();
  private readonly baselineReserves = new Map<string, number>();

  constructor(options: WsManagerOptions) {
    this.apiKey = options.apiKey;
    this.wsUrl = (options.wsUrl ?? DEFAULT_CG_WS_URL).trim();
    this.eventBus = options.eventBus;
    this.onNormalizedEvent = options.onNormalizedEvent;
    this.wsFactory = options.wsFactory ?? ((url) => new WebSocket(url));
    this.heartbeatIntervalMs = options.heartbeatIntervalMs ?? 25_000;
    this.pongTimeoutMs = options.pongTimeoutMs ?? 10_000;
    this.baseReconnectMs = options.baseReconnectMs ?? 1_000;
    this.maxReconnectMs = options.maxReconnectMs ?? 30_000;
    this.randomFn = options.randomFn ?? Math.random;
    this.nowFn = options.nowFn ?? Date.now;
    this.logger = options.logger ?? console;
  }

  getStats(): WsManagerStats {
    return {
      connected: this.connected,
      subscribedPools: this.watchedPools.size,
      reconnectCount: this.reconnectCount,
      activeConnections: this.socket && this.connected ? 1 : 0,
      ignoredStaleTrades: this.ignoredStaleTrades
    };
  }

  getSubscribedPools(): WatchedPool[] {
    return Array.from(this.watchedPools.values());
  }

  /**
   * Reconciles active guarded pools while strictly enforcing MAX_SUBS_PER_CHANNEL = 100.
   */
  syncPools(pools: readonly WatchedPool[]): {
    subscribed: number;
    droppedOverflow: number;
  } {
    const deduped = new Map<string, WatchedPool>();
    for (const p of pools) {
      const addr = p.poolAddress.trim();
      if (!addr) continue;
      if (!deduped.has(addr)) {
        deduped.set(addr, { poolAddress: addr, dex: p.dex.trim().toLowerCase() });
      }
    }

    const allUnique = Array.from(deduped.values());
    let droppedOverflow = 0;
    const capped =
      allUnique.length > MAX_SUBS_PER_CHANNEL
        ? ((droppedOverflow = allUnique.length - MAX_SUBS_PER_CHANNEL),
          this.logger.warn(
            `[ws-manager] Analyst plan cap (${MAX_SUBS_PER_CHANNEL} subs/channel) reached; capping ${allUnique.length} pools to ${MAX_SUBS_PER_CHANNEL} (${droppedOverflow} deferred).`
          ),
          allUnique.slice(0, MAX_SUBS_PER_CHANNEL))
        : allUnique;

    const nextSet = new Set(capped.map((p) => p.poolAddress));
    let changed = nextSet.size !== this.watchedPools.size;
    if (!changed) {
      for (const addr of nextSet) {
        if (!this.watchedPools.has(addr)) {
          changed = true;
          break;
        }
      }
    }

    if (changed) {
      this.watchedPools.clear();
      for (const p of capped) {
        this.watchedPools.set(p.poolAddress, p);
      }
      for (const addr of Array.from(this.baselineReserves.keys())) {
        if (!this.watchedPools.has(addr)) {
          this.baselineReserves.delete(addr);
        }
      }
      if (this.connected) {
        this.sendChannelSubscriptions();
      }
    }

    return { subscribed: this.watchedPools.size, droppedOverflow };
  }

  start(): void {
    this.stopped = false;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    this.clearTimers();
    if (this.socket) {
      try {
        this.socket.close(1000, "Worker shutdown");
      } catch {
        // Ignore close errors during shutdown
      }
      this.socket = null;
    }
    this.connected = false;
  }

  private clearTimers(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.pongTimer) {
      clearTimeout(this.pongTimer);
      this.pongTimer = null;
    }
  }

  private buildWsUrl(): string {
    const url = new URL(this.wsUrl);
    url.searchParams.set("x_cg_pro_api_key", this.apiKey);
    return url.toString();
  }

  private connect(): void {
    if (this.stopped) return;

    const activeCount = this.socket ? 1 : 0;
    if (activeCount >= MAX_WS_CONNECTIONS) {
      this.logger.warn(`[ws-manager] MAX_WS_CONNECTIONS (${MAX_WS_CONNECTIONS}) reached.`);
      return;
    }

    const ws = this.wsFactory(this.buildWsUrl());
    this.socket = ws;

    ws.on("open", () => {
      this.connected = true;
      this.reconnectAttempt = 0;
      this.subscribedAtMs = this.nowFn();
      this.startHeartbeat(ws);
      this.subscribeBaseChannels(ws);
      if (this.watchedPools.size > 0) {
        this.sendChannelSubscriptions();
      }
      void this.emitEvent({
        type: "worker_status",
        wsConnected: true,
        subscribedPools: this.watchedPools.size,
        reconnectCount: this.reconnectCount,
        activeReactivePolls: 0,
        message: "CoinGecko WS connected",
        timestampMs: this.nowFn()
      });
    });

    ws.on("pong", () => {
      if (this.pongTimer) {
        clearTimeout(this.pongTimer);
        this.pongTimer = null;
      }
    });

    ws.on("message", (raw) => {
      this.handleRawMessage(typeof raw === "string" ? raw : raw.toString());
    });

    ws.on("error", (err) => {
      this.logger.error(`[ws-manager] WebSocket error: ${err.message}`);
    });

    ws.on("close", () => {
      this.connected = false;
      this.socket = null;
      this.clearTimers();

      if (!this.stopped) {
        this.reconnectCount += 1;
        const delayMs = computeBackoffMs(
          this.reconnectAttempt,
          this.baseReconnectMs,
          this.maxReconnectMs,
          this.randomFn
        );
        this.reconnectAttempt += 1;
        this.logger.warn(
          `[ws-manager] Disconnected; scheduling reconnect #${this.reconnectCount} in ${delayMs}ms.`
        );
        this.reconnectTimer = setTimeout(() => {
          this.reconnectTimer = null;
          this.connect();
        }, delayMs);
      }
    });
  }

  private startHeartbeat(ws: WsSocketLike): void {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = setInterval(() => {
      if (!this.connected || this.socket !== ws) return;
      if (typeof ws.ping === "function") {
        ws.ping();
        if (this.pongTimer) clearTimeout(this.pongTimer);
        this.pongTimer = setTimeout(() => {
          this.logger.warn("[ws-manager] Heartbeat pong timeout; forcing socket reconnect.");
          ws.close(4000, "Pong timeout");
        }, this.pongTimeoutMs);
      }
    }, this.heartbeatIntervalMs);
  }

  private subscribeBaseChannels(ws: WsSocketLike): void {
    const channels = [
      "OnchainSimpleTokenPrice",
      "OnchainTrade",
      "OnchainPoolStats"
    ];
    for (const channel of channels) {
      ws.send(
        JSON.stringify({
          command: "subscribe",
          identifier: JSON.stringify({ channel })
        })
      );
    }
  }

  private sendChannelSubscriptions(): void {
    if (!this.socket || !this.connected) return;
    this.subscribedAtMs = this.nowFn();
    const poolKeys = Array.from(this.watchedPools.keys()).map((addr) => `solana:${addr}`);

    const channels = [
      "OnchainSimpleTokenPrice",
      "OnchainTrade",
      "OnchainPoolStats"
    ];

    for (const channel of channels) {
      this.socket.send(
        JSON.stringify({
          command: "message",
          identifier: JSON.stringify({ channel }),
          data: JSON.stringify({
            "network_id:pool_addresses": poolKeys,
            action: "set_pools"
          })
        })
      );
    }
  }

  private handleRawMessage(rawText: string): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return;
    }

    if (!parsed || typeof parsed !== "object") return;
    const envelope = parsed as Record<string, unknown>;
    const payload =
      envelope.message && typeof envelope.message === "object"
        ? (envelope.message as Record<string, unknown>)
        : envelope;

    const channelCode = payload.c;
    if (channelCode === "G1") {
      this.handleG1(payload as unknown as OnchainSimpleTokenPriceMessage);
    } else if (channelCode === "G2") {
      this.handleG2(payload as unknown as OnchainTradeMessage);
    } else if (channelCode === "G5") {
      this.handleG5(payload as unknown as OnchainPoolStatsMessage);
    }
  }

  private resolveDex(poolAddress: string): string {
    return this.watchedPools.get(poolAddress)?.dex ?? "unknown";
  }

  private handleG1(msg: OnchainSimpleTokenPriceMessage): void {
    const poolAddress = typeof msg.pa === "string" ? msg.pa : "";
    const reserveUsd = toFiniteNumber(msg.r);
    if (!poolAddress || reserveUsd === null) return;

    const prevBaseline = this.baselineReserves.get(poolAddress);
    const baselineReserveUsd =
      prevBaseline === undefined ? reserveUsd : Math.max(prevBaseline, reserveUsd);
    this.baselineReserves.set(poolAddress, baselineReserveUsd);

    const reserveDropPct =
      baselineReserveUsd > 0
        ? Number(Math.max(0, ((baselineReserveUsd - reserveUsd) / baselineReserveUsd) * 100).toFixed(2))
        : 0;

    const event: ReserveUpdateEvent = {
      type: "reserve_update",
      poolAddress,
      dex: this.resolveDex(poolAddress),
      reserveUsd,
      totalReserveUsd: toFiniteNumber(msg.tr),
      baselineReserveUsd,
      reserveDropPct,
      timestampMs: this.nowFn()
    };

    void this.emitEvent(event);
  }

  private handleG2(msg: OnchainTradeMessage): void {
    const poolAddress = typeof msg.pa === "string" ? msg.pa : "";
    if (!poolAddress) return;

    // FL-011: Ignore CoinGecko's initial stale last-trade snapshot upon set_pools subscribe
    const rawTs = toFiniteNumber(msg.t);
    if (rawTs !== null && this.subscribedAtMs > 0) {
      const tradeTsMs = normalizeTradeTimestampMs(rawTs);
      if (tradeTsMs < this.subscribedAtMs - STALE_TRADE_SNAPSHOT_GRACE_MS) {
        this.ignoredStaleTrades += 1;
        return;
      }
    }

    const side: "b" | "s" | "unknown" =
      msg.ty === "b" ? "b" : msg.ty === "s" ? "s" : "unknown";

    const event: TradeEvent = {
      type: "trade",
      poolAddress,
      dex: this.resolveDex(poolAddress),
      txf: typeof msg.txf === "string" ? msg.txf : null,
      blockNumber: toFiniteNumber(msg.bn),
      side,
      volumeUsd: toFiniteNumber(msg.vo),
      tokenQuantity: toFiniteNumber(msg.toq),
      txHash: typeof msg.tx === "string" ? msg.tx : null,
      timestampMs: this.nowFn()
    };

    void this.emitEvent(event);
  }

  private handleG5(msg: OnchainPoolStatsMessage): void {
    const poolAddress = typeof msg.pa === "string" ? msg.pa : "";
    if (!poolAddress) return;

    const m5Sellers = toFiniteNumber(msg.m5?.sl) ?? 0;
    const m5SellVolumeUsd = toFiniteNumber(msg.m5?.svo) ?? 0;
    const m5BuyVolumeUsd = toFiniteNumber(msg.m5?.bvo) ?? 0;
    const m5Total = m5SellVolumeUsd + m5BuyVolumeUsd;
    const m5SellRatio = m5Total > 0 ? Number((m5SellVolumeUsd / m5Total).toFixed(4)) : 0;

    const event: PoolStatsEvent = {
      type: "pool_stats",
      poolAddress,
      dex: this.resolveDex(poolAddress),
      m5Sellers,
      m5SellVolumeUsd,
      m5BuyVolumeUsd,
      m5SellRatio,
      h1Sellers: toFiniteNumber(msg.h1?.sl) ?? 0,
      h1SellVolumeUsd: toFiniteNumber(msg.h1?.svo) ?? 0,
      h1BuyVolumeUsd: toFiniteNumber(msg.h1?.bvo) ?? 0,
      timestampMs: this.nowFn()
    };

    void this.emitEvent(event);
  }

  private async emitEvent(event: ShearLiveEvent): Promise<void> {
    try {
      await this.eventBus.publish(event);
    } catch (err) {
      this.logger.error(
        `[ws-manager] Failed to publish ${event.type}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
    if (this.onNormalizedEvent) {
      try {
        await this.onNormalizedEvent(event);
      } catch (err) {
        this.logger.error(
          `[ws-manager] onNormalizedEvent hook error: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }
  }
}
