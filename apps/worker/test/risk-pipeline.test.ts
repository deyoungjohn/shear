import { describe, expect, it, vi } from "vitest";
import {
  MemoryEventBus,
  ReactiveLiquidityPoller,
  WorkerRiskPipeline,
  type RiskSignalEvent
} from "../src/index.js";

describe("@shear/worker — WorkerRiskPipeline integration", () => {
  it("ingests live events through DrainVelocityTracker, wakes ReactiveLiquidityPoller at score>=20, and emits/persists risk_signal on WARN/EXIT", async () => {
    const bus = new MemoryEventBus();
    const persisted: RiskSignalEvent[] = [];
    const pipeline = new WorkerRiskPipeline({
      eventBus: bus,
      persistSignal: async (sig) => {
        persisted.push(sig);
      },
      rationaleOptions: { useLlm: false },
      signalCooldownMs: 30_000
    });

    const pool = "PoolLiveRisk1";
    const t0 = 1_764_700_000_000;

    pipeline.setPoolContext(pool, {
      dex: "pumpswap",
      developerAddress: "DevRugger1",
      totalSupply: 1_000_000,
      isSerialRugger: true,
      serialRugCount: 3
    });

    const getLiquidityEvents = vi.fn().mockResolvedValue({
      data: [
        {
          id: "lp_rem_1",
          attributes: {
            kind: "remove",
            tx_hash: "tx_lp_1",
            tx_from_address: "DevRugger1",
            volume_in_usd: "35000", // 35% of 100k -> instant EXIT override!
            block_number: 457_611_113,
            block_timestamp: "2026-12-03T10:00:00Z"
          }
        }
      ]
    });

    const poller = new ReactiveLiquidityPoller({
      client: { getLiquidityEvents },
      eventBus: bus,
      onNormalizedEvent: async (ev) => {
        await pipeline.handleEvent(ev);
      },
      nowFn: () => t0 + 10_000
    });

    // 1. Baseline reserve update (no drop yet)
    await pipeline.handleEvent({
      type: "reserve_update",
      poolAddress: pool,
      dex: "pumpswap",
      reserveUsd: 100_000,
      totalReserveUsd: 100_000,
      baselineReserveUsd: 100_000,
      reserveDropPct: 0,
      timestampMs: t0
    });
    expect(pipeline.getCurrentScore(pool, t0)).toBe(10); // serial rugger prior only

    // 2. Dev sell (>1.5% supply) pushes score to 55 (WARN, >= 20 -> wakes reactive poller!)
    const warnEval = await pipeline.handleEvent({
      type: "trade",
      poolAddress: pool,
      dex: "pumpswap",
      txf: "DevRugger1",
      blockNumber: 457_611_110,
      side: "s",
      volumeUsd: 12_000,
      tokenQuantity: 20_000,
      txHash: "tx_dev_1",
      timestampMs: t0 + 5_000
    });
    expect(warnEval?.action).toBe("WARN");
    expect(warnEval?.score).toBe(55);
    expect(persisted).toHaveLength(1);
    expect(persisted[0]?.action).toBe("WARN");

    // 3. Reactive poller wakes on score >= 20 (even with 0% G1 reserve drop!) and feeds 35% LP removal -> instant EXIT
    const pollRes = await poller.evaluateTrigger(pool, "pumpswap", {
      reserveDropPct: 0,
      currentScore: pipeline.getCurrentScore(pool, t0 + 10_000)
    });
    expect(pollRes.polled).toBe(true);
    expect(getLiquidityEvents).toHaveBeenCalledTimes(1);

    // Escalation WARN -> EXIT emits immediately despite cooldown
    expect(persisted).toHaveLength(2);
    expect(persisted[1]?.action).toBe("EXIT");
    expect(persisted[1]?.instantExitOverride).toBe(true);
    expect(persisted[1]?.receiptHash).toMatch(/^[a-f0-9]{64}$/);
  });
});
