import type { CoinGeckoClient, LiquidityEventItem } from "@shear/cg";
import { isSupportedDex } from "@shear/core";
import type { EventBus, LiquidityRemoveEvent, ShearLiveEvent } from "./event-bus.js";

export interface ReactiveTriggerInput {
  reserveDropPct: number;
  currentScore: number;
}

/**
 * Rule 4: Poll liquidity_events reactively ONLY when G1 reserve drops >5%
 * or current Drain Velocity Score >= 20. Never on a blind tight interval.
 */
export function shouldTriggerReactivePoll(input: ReactiveTriggerInput): boolean {
  return input.reserveDropPct > 5 || input.currentScore >= 20;
}

export interface ReactivePollerOptions {
  client: Pick<CoinGeckoClient, "getLiquidityEvents">;
  eventBus: EventBus;
  onNormalizedEvent?: (event: ShearLiveEvent) => void | Promise<void>;
  /** Minimum ms between reactive REST polls for the same pool (default: 10s) */
  minCooldownMs?: number;
  /** Quiet window after which an active pool returns to dormant state (default: 60s) */
  quietWindowMs?: number;
  /** Optional minimum USD volume filter passed to CoinGecko */
  volumeInUsdGreaterThan?: number;
  /** Maximum deduplicated event IDs kept per pool (default: 500) */
  maxSeenPerPool?: number;
  nowFn?: () => number;
  logger?: Pick<Console, "debug" | "warn" | "error">;
}

interface PoolPollState {
  active: boolean;
  lastTriggeredMs: number;
  lastPolledMs: number;
  lastCursor?: string;
  seenIds: Set<string>;
}

function toNumber(val: unknown): number {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string" && val.trim() !== "") {
    const n = Number(val);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

function extractDedupeKey(item: LiquidityEventItem): string | null {
  if (typeof item.id === "string" && item.id.trim()) return item.id.trim();
  const tx = item.attributes?.tx_hash;
  if (typeof tx === "string" && tx.trim()) {
    const blk = item.attributes?.block_number ?? "";
    return `${tx.trim()}:${blk}`;
  }
  return null;
}

export class ReactiveLiquidityPoller {
  private readonly client: Pick<CoinGeckoClient, "getLiquidityEvents">;
  private readonly eventBus: EventBus;
  private readonly onNormalizedEvent?: (event: ShearLiveEvent) => void | Promise<void>;
  private readonly minCooldownMs: number;
  private readonly quietWindowMs: number;
  private readonly volumeInUsdGreaterThan?: number;
  private readonly maxSeenPerPool: number;
  private readonly nowFn: () => number;
  private readonly logger: Pick<Console, "debug" | "warn" | "error">;

  private readonly states = new Map<string, PoolPollState>();

  constructor(options: ReactivePollerOptions) {
    this.client = options.client;
    this.eventBus = options.eventBus;
    this.onNormalizedEvent = options.onNormalizedEvent;
    this.minCooldownMs = options.minCooldownMs ?? 10_000;
    this.quietWindowMs = options.quietWindowMs ?? 60_000;
    this.volumeInUsdGreaterThan = options.volumeInUsdGreaterThan;
    this.maxSeenPerPool = options.maxSeenPerPool ?? 500;
    this.nowFn = options.nowFn ?? Date.now;
    this.logger = options.logger ?? console;
  }

  getActiveReactivePollCount(): number {
    const now = this.nowFn();
    let count = 0;
    for (const state of this.states.values()) {
      if (state.active && now - state.lastTriggeredMs <= this.quietWindowMs) {
        count += 1;
      } else if (state.active) {
        state.active = false;
      }
    }
    return count;
  }

  async evaluateTrigger(
    poolAddress: string,
    dex: string,
    trigger: ReactiveTriggerInput
  ): Promise<{ polled: boolean; emittedCount: number; skippedReason?: string }> {
    const now = this.nowFn();
    let state = this.states.get(poolAddress);

    if (!shouldTriggerReactivePoll(trigger)) {
      if (state?.active && now - state.lastTriggeredMs > this.quietWindowMs) {
        state.active = false;
      }
      return { polled: false, emittedCount: 0, skippedReason: "below_threshold" };
    }

    const normalizedDex = dex.trim().toLowerCase();
    // FL-001: Strictly skip non-supported DEXes before making any HTTP call
    if (!isSupportedDex(normalizedDex)) {
      this.logger.debug(
        `[reactive-poller] Skipping unsupported DEX "${dex}" for pool ${poolAddress} (FL-001).`
      );
      return { polled: false, emittedCount: 0, skippedReason: "unsupported_dex" };
    }

    if (!state) {
      state = {
        active: true,
        lastTriggeredMs: now,
        lastPolledMs: 0,
        seenIds: new Set<string>()
      };
      this.states.set(poolAddress, state);
    } else {
      state.active = true;
      state.lastTriggeredMs = now;
    }

    if (state.lastPolledMs > 0 && now - state.lastPolledMs < this.minCooldownMs) {
      return { polled: false, emittedCount: 0, skippedReason: "cooldown" };
    }

    state.lastPolledMs = now;

    const response = await this.client.getLiquidityEvents(poolAddress, normalizedDex, {
      kind: "remove",
      volumeInUsdGreaterThan: this.volumeInUsdGreaterThan,
      cursor: state.lastCursor
    });

    if (response.meta?.next_cursor) {
      state.lastCursor = response.meta.next_cursor;
    }

    const items = response.data ?? [];
    let emittedCount = 0;

    for (const item of items) {
      const dedupeKey = extractDedupeKey(item);
      if (!dedupeKey || state.seenIds.has(dedupeKey)) {
        continue;
      }

      state.seenIds.add(dedupeKey);
      if (state.seenIds.size > this.maxSeenPerPool) {
        const oldest = state.seenIds.values().next().value;
        if (oldest !== undefined) state.seenIds.delete(oldest);
      }

      const event: LiquidityRemoveEvent = {
        type: "liquidity_remove",
        poolAddress,
        dex: normalizedDex,
        eventId: dedupeKey,
        txHash: typeof item.attributes?.tx_hash === "string" ? item.attributes.tx_hash : null,
        txFromAddress:
          typeof item.attributes?.tx_from_address === "string"
            ? item.attributes.tx_from_address
            : null,
        volumeUsd: toNumber(item.attributes?.volume_in_usd),
        blockNumber:
          typeof item.attributes?.block_number === "number"
            ? item.attributes.block_number
            : null,
        blockTimestamp:
          typeof item.attributes?.block_timestamp === "string"
            ? item.attributes.block_timestamp
            : null,
        timestampMs: now
      };

      await this.eventBus.publish(event);
      if (this.onNormalizedEvent) {
        await this.onNormalizedEvent(event);
      }
      emittedCount += 1;
    }

    return { polled: true, emittedCount };
  }
}
