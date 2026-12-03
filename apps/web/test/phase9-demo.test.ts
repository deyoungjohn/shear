import { describe, expect, it } from "vitest";
import { DrainVelocityTracker } from "@shear/core/engine";
import { AgentSafetyGuard } from "@shear/core/policy";
import { USDC_MINT } from "@shear/core/memo";
import {
  SPL_TOKEN_INSTRUCTION,
  buildSplApproveInstruction,
  deriveAssociatedTokenAddress
} from "@shear/core/spl-delegate";

const SIM_USER_A = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const SIM_AGENT_B = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const SIM_MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const SIM_POOL = "G9YxfMcZQiW7EmsU1Asxuomcm5iQrBDKpbozuTM2iwne";

describe("Phase 9 — Interactive /demo Deterministic Engine & SPL Approve Flow", () => {
  it("builds valid 9-byte SPL Approve wire bytes and fires EXIT on simulated LP rug", () => {
    const sourceAta = deriveAssociatedTokenAddress(SIM_USER_A, SIM_MINT);
    const ix = buildSplApproveInstruction({
      sourceAta,
      delegate: SIM_AGENT_B,
      owner: SIM_USER_A,
      amountRaw: 1_250_000_000n
    });
    expect(ix.data.length).toBe(9);
    expect(ix.data[0]).toBe(SPL_TOKEN_INSTRUCTION.APPROVE);

    const tracker = new DrainVelocityTracker();
    const baseTime = 1_764_820_000_000;
    tracker.setPoolContext(SIM_POOL, {
      dex: "pumpswap",
      developerAddress: "DevRugger11111111111111111111111111111111111",
      totalSupply: 1_000_000_000,
      isSerialRugger: true,
      serialRugCount: 4
    });
    tracker.ingestReserveUpdate(SIM_POOL, {
      reserveUsd: 480_000,
      timestampMs: baseTime,
      dex: "pumpswap"
    });

    tracker.ingestLiquidityRemove(SIM_POOL, {
      eventId: "demo-lp-1",
      volumeUsd: 165_120,
      txHash: "sim_lp_1",
      blockNumber: 457_610_388,
      timestampMs: baseTime + 20_000,
      dex: "pumpswap"
    });

    const evalRes = tracker.evaluate(SIM_POOL, baseTime + 20_000);
    expect(evalRes.action).toBe("EXIT");
    expect(evalRes.instantExitOverride).toBe(true);
  });

  it("downgrades high-impact trap scenario (> 15% price impact) to urgent Ask Blink", () => {
    const guard = new AgentSafetyGuard({ maxPriceImpactPct: 15 });
    const decision = guard.checkAndReserveExecution({
      guardId: "demo-high-impact",
      receiptHash: "a".repeat(64),
      poolAddress: SIM_POOL,
      mode: "auto",
      status: "active",
      exitTarget: "USDC",
      outputMint: USDC_MINT,
      ownerWallet: SIM_USER_A,
      destinationOwner: SIM_USER_A,
      slippageBps: 150,
      priceImpactPct: 28.4,
      nowMs: 1_764_820_090_000
    });

    expect(decision.allowed).toBe(false);
    if (!decision.allowed) {
      expect(decision.code).toBe("PRICE_IMPACT_EXCEEDED");
      expect(decision.recommendAskBlink).toBe(true);
    }
  });
});
