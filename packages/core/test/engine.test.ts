import { describe, expect, it, vi } from "vitest";
import {
  DECAY_HALF_LIFE_MS,
  DrainVelocityTracker,
  buildIncidentReceipt,
  canonicalizeReceipt,
  decayFactor,
  evaluatePoolRisk,
  generateIncidentRationale,
  hashIncidentReceipt,
  type PoolRiskSnapshot
} from "../src/index.js";

function baseSnapshot(overrides: Partial<PoolRiskSnapshot> = {}): PoolRiskSnapshot {
  return {
    poolAddress: "G9YxfMcZQiW7EmsU1Asxuomcm5iQrBDKpbozuTM2iwne",
    dex: "meteora-damm-v2",
    baselineReserveUsd: 100_000,
    currentReserveUsd: 100_000,
    lpRemovedUsd5m: 0,
    devSellSupplyFraction2m: 0,
    m5SellVolumeUsd: 0,
    m5BuyVolumeUsd: 0,
    reserveDropPct3Updates: 0,
    whaleSellPositionFraction: 0,
    isSerialRugger: false,
    ...overrides
  };
}

describe("@shear/core — Deterministic Drain Velocity Score Engine", () => {
  it("computes exact 3-minute half-life decay at 0s, 180s, and 360s", () => {
    expect(decayFactor(0)).toBe(1);
    expect(decayFactor(DECAY_HALF_LIFE_MS)).toBeCloseTo(0.5, 6);
    expect(decayFactor(DECAY_HALF_LIFE_MS * 2)).toBeCloseTo(0.25, 6);
  });

  it("evaluates each of the 5 tripwires independently", () => {
    const now = 1_000_000;

    // 1. LP_REMOVE (weight 50 -> WARN)
    const lp = evaluatePoolRisk(
      baseSnapshot({ lpRemovedUsd5m: 16_000, latestLpRemoveTimestampMs: now }),
      { lpRemoveThresholdPct: 15 },
      now
    );
    expect(lp.score).toBe(50);
    expect(lp.action).toBe("WARN");
    expect(lp.triggeredRules).toEqual(["LP_REMOVE"]);

    // 2. DEV_SELL (weight 45 -> WARN)
    const dev = evaluatePoolRisk(
      baseSnapshot({ devSellSupplyFraction2m: 0.02, latestDevSellTimestampMs: now }),
      {},
      now
    );
    expect(dev.score).toBe(45);
    expect(dev.action).toBe("WARN");
    expect(dev.triggeredRules).toEqual(["DEV_SELL"]);

    // 3. SELLER_SURGE (weight 20 -> OK)
    const surge = evaluatePoolRisk(
      baseSnapshot({
        m5SellVolumeUsd: 90_000,
        m5BuyVolumeUsd: 10_000,
        reserveDropPct3Updates: 25,
        latestSellerSurgeTimestampMs: now
      }),
      {},
      now
    );
    expect(surge.score).toBe(20);
    expect(surge.action).toBe("OK");
    expect(surge.triggeredRules).toEqual(["SELLER_SURGE"]);

    // 4. WHALE_EXIT (weight 15 -> OK)
    const whale = evaluatePoolRisk(
      baseSnapshot({ whaleSellPositionFraction: 0.3, latestWhaleExitTimestampMs: now }),
      {},
      now
    );
    expect(whale.score).toBe(15);
    expect(whale.triggeredRules).toEqual(["WHALE_EXIT"]);

    // 5. SERIAL_RUGGER (weight 10, static prior does not decay)
    const serial = evaluatePoolRisk(
      baseSnapshot({ isSerialRugger: true, serialRugCount: 4 }),
      {},
      now + 10_000_000
    );
    expect(serial.score).toBe(10);
    expect(serial.triggeredRules).toEqual(["SERIAL_RUGGER"]);
  });

  it("enforces Hard Tripwire A >=30% instant EXIT override even when score < 70", () => {
    const now = 1_000_000;
    const result = evaluatePoolRisk(
      baseSnapshot({
        lpRemovedUsd5m: 31_000, // 31% of 100k
        latestLpRemoveTimestampMs: now - DECAY_HALF_LIFE_MS // decayed score = 25 (< 70)
      }),
      {},
      now
    );

    expect(result.score).toBe(25);
    expect(result.instantExitOverride).toBe(true);
    expect(result.action).toBe("EXIT");
    expect(result.primaryRule).toBe("HARD_TRIPWIRE_A_LP_REMOVE");
  });

  it("respects exact WARN (40) and EXIT (70) action boundaries", () => {
    const now = 1_000_000;

    // LP_REMOVE(50) decayed slightly -> 39.9 => OK
    // 50 * 0.5^(t/180000) = 39.9 => t = 180000 * log2(50/39.9) ≈ 58594ms
    const justUnderWarn = evaluatePoolRisk(
      baseSnapshot({ lpRemovedUsd5m: 16_000, latestLpRemoveTimestampMs: now - 59_000 }),
      {},
      now
    );
    expect(justUnderWarn.score).toBeLessThan(40);
    expect(justUnderWarn.action).toBe("OK");

    // LP_REMOVE(50) + SERIAL_RUGGER(10) = 60 => WARN
    const warn = evaluatePoolRisk(
      baseSnapshot({
        lpRemovedUsd5m: 16_000,
        latestLpRemoveTimestampMs: now,
        isSerialRugger: true
      }),
      {},
      now
    );
    expect(warn.score).toBe(60);
    expect(warn.action).toBe("WARN");

    // LP_REMOVE(50) + SELLER_SURGE(20) = 70 => EXIT
    const exactExit = evaluatePoolRisk(
      baseSnapshot({
        lpRemovedUsd5m: 16_000,
        latestLpRemoveTimestampMs: now,
        m5SellVolumeUsd: 90_000,
        m5BuyVolumeUsd: 10_000,
        reserveDropPct3Updates: 22,
        latestSellerSurgeTimestampMs: now
      }),
      {},
      now
    );
    expect(exactExit.score).toBe(70);
    expect(exactExit.action).toBe("EXIT");
  });

  it("is safe against zero division when reserveUsd=0 and bvo+svo=0", () => {
    const res = evaluatePoolRisk(
      baseSnapshot({
        baselineReserveUsd: 0,
        currentReserveUsd: 0,
        lpRemovedUsd5m: 5000,
        m5SellVolumeUsd: 0,
        m5BuyVolumeUsd: 0
      })
    );
    expect(Number.isFinite(res.score)).toBe(true);
    expect(res.score).toBe(0);
    expect(res.action).toBe("OK");
  });

  it("tracks chronological events via DrainVelocityTracker", () => {
    const tracker = new DrainVelocityTracker();
    const pool = "PoolChrono1";
    const t0 = 1_764_700_000_000;

    tracker.setPoolContext(pool, {
      dex: "pumpswap",
      developerAddress: "Dev1",
      totalSupply: 1_000_000,
      isSerialRugger: true,
      serialRugCount: 3
    });

    tracker.ingestReserveUpdate(pool, { reserveUsd: 100_000, timestampMs: t0 });
    tracker.ingestTrade(pool, {
      txf: "Dev1",
      side: "s",
      tokenQuantity: 25_000, // 2.5% of supply
      txHash: "tx_dev_dump",
      blockNumber: 457_611_110,
      timestampMs: t0 + 10_000
    });
    tracker.ingestLiquidityRemove(pool, {
      eventId: "lp_1",
      volumeUsd: 20_000, // 20% of 100k
      txHash: "tx_lp_remove",
      blockNumber: 457_611_113,
      timestampMs: t0 + 20_000
    });

    const evaluation = tracker.evaluate(pool, t0 + 20_000);
    expect(evaluation.action).toBe("EXIT");
    expect(evaluation.score).toBeGreaterThanOrEqual(70);
    expect(evaluation.triggeredRules).toContain("LP_REMOVE");
    expect(evaluation.triggeredRules).toContain("DEV_SELL");
    expect(evaluation.triggeredRules).toContain("SERIAL_RUGGER");
  });
});

describe("@shear/core — Verifiable Incident Receipt & Advisory Rationale", () => {
  it("produces deterministic canonical JSON and reproducible 64-char SHA-256 hex digest", () => {
    const evaluation = evaluatePoolRisk(
      baseSnapshot({
        lpRemovedUsd5m: 30_100,
        latestLpRemoveTimestampMs: 1_000_000,
        triggerTx: "ya1EoX4PY",
        blockNumber: 457_611_113
      }),
      {},
      1_000_000
    );

    const receipt1 = buildIncidentReceipt(evaluation, { route: "JUPITER_TO_USDC" });
    const receipt2 = buildIncidentReceipt(evaluation, { route: "JUPITER_TO_USDC" });

    expect(canonicalizeReceipt(receipt1)).toBe(canonicalizeReceipt(receipt2));
    const hash1 = hashIncidentReceipt(receipt1);
    const hash2 = hashIncidentReceipt(receipt2);
    expect(hash1).toBe(hash2);
    expect(hash1).toMatch(/^[a-f0-9]{64}$/);
  });

  it("generates grounded template fallback and supports mocked OpenAI/Gemini without altering evaluation", async () => {
    const evaluation = evaluatePoolRisk(
      baseSnapshot({
        lpRemovedUsd5m: 32_000,
        latestLpRemoveTimestampMs: 1_000_000,
        blockNumber: 457_611_113
      }),
      {},
      1_000_000
    );
    const originalScore = evaluation.score;
    const originalAction = evaluation.action;

    const templateRes = await generateIncidentRationale(evaluation, { useLlm: false });
    expect(templateRes.source).toBe("template");
    expect(templateRes.rationale).toContain("EXIT");
    expect(templateRes.rationale).toContain("457611113");

    const openaiFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: "LP dropped 32.0% ($32K) at block 457611113, triggering EXIT." } }]
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
    const openaiRes = await generateIncidentRationale(evaluation, {
      openaiApiKey: "test-openai",
      fetchFn: openaiFetch
    });
    expect(openaiRes.source).toBe("openai");
    expect(openaiRes.rationale).toContain("32.0%");

    // Failed LLM call gracefully falls back to deterministic template
    const failingFetch = vi.fn<typeof fetch>().mockRejectedValue(new Error("timeout"));
    const fallbackRes = await generateIncidentRationale(evaluation, {
      geminiApiKey: "test-gemini",
      fetchFn: failingFetch
    });
    expect(fallbackRes.source).toBe("template");

    // Rule 5: evaluation is never mutated
    expect(evaluation.score).toBe(originalScore);
    expect(evaluation.action).toBe(originalAction);
  });
});
