import { EventEmitter } from "node:events";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CoinGeckoWsManager,
  CreditBudgetMonitor,
  GuardSyncLoop,
  MAX_SUBS_PER_CHANNEL,
  MemoryEventBus,
  ReactiveLiquidityPoller,
  UpstashRedisEventBus,
  createHealthServer,
  parseEnvWatchPools,
  shouldTriggerReactivePoll,
  type ShearLiveEvent,
  type WsSocketLike
} from "../src/index.js";

class MockWebSocket extends EventEmitter implements WsSocketLike {
  public readyState = 1;
  public readonly sent: string[] = [];
  public pingCount = 0;
  public closed = false;

  send(data: string): void {
    this.sent.push(data);
  }

  ping(): void {
    this.pingCount += 1;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.readyState = 3;
    this.emit("close", 1000, Buffer.from("closed"));
  }

  triggerOpen(): void {
    this.emit("open");
  }

  triggerMessage(payload: unknown): void {
    this.emit("message", JSON.stringify(payload));
  }

  triggerDrop(): void {
    this.readyState = 3;
    this.emit("close", 1006, Buffer.from("dropped"));
  }
}

describe("@shear/worker — CoinGeckoWsManager", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("subscribes to G1/G2/G5, parses messages accurately, enforces 100-sub cap, and reconnects on drop", async () => {
    vi.useFakeTimers();
    const sockets: MockWebSocket[] = [];
    const bus = new MemoryEventBus();
    const received: ShearLiveEvent[] = [];

    const manager = new CoinGeckoWsManager({
      apiKey: "test-key",
      eventBus: bus,
      onNormalizedEvent: (ev) => {
        received.push(ev);
      },
      wsFactory: () => {
        const s = new MockWebSocket();
        sockets.push(s);
        return s;
      },
      baseReconnectMs: 500,
      maxReconnectMs: 5000,
      randomFn: () => 0,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
    });

    // Test MAX_SUBS_PER_CHANNEL = 100 enforcement
    const overflowPools = Array.from({ length: 120 }, (_, i) => ({
      poolAddress: `Pool_${i}`,
      dex: i % 2 === 0 ? "pumpswap" : "meteora-damm-v2"
    }));
    const syncRes = manager.syncPools(overflowPools);
    expect(syncRes.subscribed).toBe(MAX_SUBS_PER_CHANNEL);
    expect(syncRes.droppedOverflow).toBe(20);

    // Narrow to 2 pools for clean message test
    manager.syncPools([
      { poolAddress: "PoolPump1", dex: "pumpswap" },
      { poolAddress: "PoolMet1", dex: "meteora-damm-v2" }
    ]);

    manager.start();
    expect(sockets).toHaveLength(1);
    sockets[0]!.triggerOpen();

    // Verify subscribe + set_pools sent for all 3 channels (G1, G2, G5)
    expect(sockets[0]!.sent.some((m) => m.includes("OnchainSimpleTokenPrice"))).toBe(true);
    expect(sockets[0]!.sent.some((m) => m.includes("OnchainTrade"))).toBe(true);
    expect(sockets[0]!.sent.some((m) => m.includes("OnchainPoolStats"))).toBe(true);
    expect(sockets[0]!.sent.some((m) => m.includes("solana:PoolPump1"))).toBe(true);

    // Emit G1 baseline then 10% drop
    sockets[0]!.triggerMessage({ c: "G1", pa: "PoolPump1", r: 100_000, tr: 120_000 });
    sockets[0]!.triggerMessage({ c: "G1", pa: "PoolPump1", r: 90_000, tr: 110_000 });

    // Emit G2 sender-attributed trade (ActionCable envelope)
    sockets[0]!.triggerMessage({
      message: {
        c: "G2",
        pa: "PoolPump1",
        txf: "DevWallet999",
        bn: 350_000_001,
        ty: "s",
        vo: 14_500,
        toq: 2_000_000,
        tx: "sig_abc"
      }
    });

    // Emit G5 pool stats
    sockets[0]!.triggerMessage({
      c: "G5",
      pa: "PoolMet1",
      m5: { sl: 18, svo: 90_000, bvo: 10_000 },
      h1: { sl: 40, svo: 150_000, bvo: 80_000 }
    });

    await vi.advanceTimersByTimeAsync(10);

    const g1Events = received.filter((e) => e.type === "reserve_update");
    expect(g1Events).toHaveLength(2);
    expect(g1Events[1]?.type === "reserve_update" && g1Events[1].reserveDropPct).toBe(10);

    const g2Events = received.filter((e) => e.type === "trade");
    expect(g2Events).toHaveLength(1);
    if (g2Events[0]?.type === "trade") {
      expect(g2Events[0].txf).toBe("DevWallet999");
      expect(g2Events[0].side).toBe("s");
      expect(g2Events[0].volumeUsd).toBe(14_500);
    }

    const g5Events = received.filter((e) => e.type === "pool_stats");
    expect(g5Events).toHaveLength(1);
    if (g5Events[0]?.type === "pool_stats") {
      expect(g5Events[0].m5Sellers).toBe(18);
      expect(g5Events[0].m5SellRatio).toBe(0.9);
    }

    // Simulate socket drop -> verify backoff reconnect & automatic re-subscribe
    sockets[0]!.triggerDrop();
    expect(manager.getStats().connected).toBe(false);
    expect(manager.getStats().reconnectCount).toBe(1);

    await vi.advanceTimersByTimeAsync(500);
    expect(sockets).toHaveLength(2);
    sockets[1]!.triggerOpen();
    expect(manager.getStats().connected).toBe(true);
    expect(sockets[1]!.sent.some((m) => m.includes("solana:PoolPump1"))).toBe(true);

    manager.stop();
  });
});

describe("@shear/worker — ReactiveLiquidityPoller", () => {
  it("stays silent when calm, triggers on >5% drop or score>=20, enforces cooldown, skips unsupported DEX, and deduplicates", async () => {
    let nowMs = 1_000_000;
    const bus = new MemoryEventBus();
    const getLiquidityEvents = vi.fn().mockResolvedValue({
      data: [
        {
          id: "evt_1",
          attributes: {
            kind: "remove",
            tx_hash: "tx_1",
            tx_from_address: "Dev1",
            volume_in_usd: "42000",
            block_number: 400_000_001,
            block_timestamp: "2026-12-03T00:00:00Z"
          }
        }
      ],
      meta: { next_cursor: "cur_2" }
    });

    const poller = new ReactiveLiquidityPoller({
      client: { getLiquidityEvents },
      eventBus: bus,
      minCooldownMs: 10_000,
      nowFn: () => nowMs,
      logger: { debug: vi.fn(), warn: vi.fn(), error: vi.fn() }
    });

    expect(shouldTriggerReactivePoll({ reserveDropPct: 5, currentScore: 19 })).toBe(false);
    expect(shouldTriggerReactivePoll({ reserveDropPct: 5.1, currentScore: 0 })).toBe(true);
    expect(shouldTriggerReactivePoll({ reserveDropPct: 0, currentScore: 20 })).toBe(true);

    // Calm -> 0 HTTP calls
    const calm = await poller.evaluateTrigger("Pool1", "pumpswap", {
      reserveDropPct: 3.2,
      currentScore: 10
    });
    expect(calm.polled).toBe(false);
    expect(getLiquidityEvents).not.toHaveBeenCalled();

    // Unsupported DEX -> 0 HTTP calls (FL-001)
    const badDex = await poller.evaluateTrigger("PoolRay", "raydium", {
      reserveDropPct: 25,
      currentScore: 50
    });
    expect(badDex.polled).toBe(false);
    expect(badDex.skippedReason).toBe("unsupported_dex");
    expect(getLiquidityEvents).not.toHaveBeenCalled();

    // Trigger on reserve drop >5%
    const first = await poller.evaluateTrigger("Pool1", "pumpswap", {
      reserveDropPct: 8.5,
      currentScore: 0
    });
    expect(first.polled).toBe(true);
    expect(first.emittedCount).toBe(1);
    expect(getLiquidityEvents).toHaveBeenCalledTimes(1);

    // Within cooldown -> skipped
    nowMs += 4_000;
    const cooled = await poller.evaluateTrigger("Pool1", "pumpswap", {
      reserveDropPct: 12,
      currentScore: 30
    });
    expect(cooled.polled).toBe(false);
    expect(cooled.skippedReason).toBe("cooldown");
    expect(getLiquidityEvents).toHaveBeenCalledTimes(1);

    // After cooldown with same event ID -> polled, but deduplicated (0 newly emitted)
    nowMs += 7_000;
    const deduped = await poller.evaluateTrigger("Pool1", "pumpswap", {
      reserveDropPct: 0,
      currentScore: 25
    });
    expect(deduped.polled).toBe(true);
    expect(deduped.emittedCount).toBe(0);
    expect(getLiquidityEvents).toHaveBeenCalledTimes(2);
  });
});

describe("@shear/worker — CreditBudgetMonitor, EventBus, GuardSync & HealthServer", () => {
  it("polls checkCreditBudget and publishes warning event when threshold exceeded", async () => {
    const bus = new MemoryEventBus();
    const warn = vi.fn();
    const monitor = new CreditBudgetMonitor({
      client: {
        checkCreditBudget: vi.fn().mockResolvedValue({
          used: 450_000,
          remaining: 50_000,
          monthlyLimit: 500_000,
          usagePct: 90,
          warnThresholdPct: 80,
          warn: true,
          checkedAtIso: "2026-12-03T00:00:00.000Z",
          raw: {}
        })
      },
      eventBus: bus,
      warnThresholdPct: 80,
      logger: { info: vi.fn(), warn, error: vi.fn() }
    });

    const status = await monitor.checkOnce();
    expect(status.warn).toBe(true);
    expect(warn).toHaveBeenCalledTimes(1);

    const recent = await bus.getRecent();
    expect(recent).toHaveLength(1);
    expect(recent[0]?.type).toBe("credit_budget");
  });

  it("trims MemoryEventBus ring buffer and formats UpstashRedisEventBus REST pipeline calls", async () => {
    const memBus = new MemoryEventBus({ maxBufferSize: 2 });
    const seen: ShearLiveEvent[] = [];
    const unsub = memBus.subscribe((ev) => seen.push(ev));

    for (let i = 0; i < 3; i++) {
      await memBus.publish({
        type: "trade",
        poolAddress: "PoolX",
        dex: "pumpswap",
        txf: `W${i}`,
        blockNumber: i,
        side: "s",
        volumeUsd: 100 * i,
        tokenQuantity: 10,
        txHash: `tx${i}`,
        timestampMs: 1000 + i
      });
    }
    unsub();

    expect(seen).toHaveLength(3);
    const recent = await memBus.getRecent({ poolAddress: "PoolX", limit: 10 });
    expect(recent).toHaveLength(2);

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify([{ result: 1 }]), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      })
    );
    const upstashBus = new UpstashRedisEventBus({
      url: "https://example.upstash.io",
      token: "tok_123",
      maxBufferSize: 200,
      fetchFn: fetchMock
    });

    await upstashBus.publish(seen[0]!);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe("https://example.upstash.io/pipeline");
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as unknown[][];
    expect(body[0]?.[0]).toBe("LPUSH");
    expect(body[1]?.[0]).toBe("LTRIM");
    expect(body[2]?.[0]).toBe("PUBLISH");
    expect(body[3]?.[1]).toBe("shear:events:pool:PoolX");
  });

  it("parses WORKER_WATCH_POOLS and runs GuardSyncLoop + HealthServer /health", async () => {
    const parsed = parseEnvWatchPools("pumpswap:PoolA, meteora-damm-v2:PoolB");
    expect(parsed).toEqual([
      { dex: "pumpswap", poolAddress: "PoolA" },
      { dex: "meteora-damm-v2", poolAddress: "PoolB" }
    ]);

    const onSyncPools = vi.fn();
    const sync = new GuardSyncLoop({
      poolSource: async () => parsed,
      onSyncPools
    });
    await sync.syncOnce();
    expect(onSyncPools).toHaveBeenCalledWith(parsed);

    const server = createHealthServer(() => ({
      ok: true,
      wsConnected: true,
      subscribedPools: 2,
      reconnectCount: 1,
      activeReactivePolls: 0,
      lastCreditStatus: null
    }));

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    try {
      const addr = server.address() as AddressInfo;
      const res = await fetch(`http://127.0.0.1:${addr.port}/health`);
      expect(res.status).toBe(200);
      const json = (await res.json()) as Record<string, unknown>;
      expect(json.ok).toBe(true);
      expect(json.wsConnected).toBe(true);
      expect(json.subscribedPools).toBe(2);
      expect(json.reconnectCount).toBe(1);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
