import { getTableName } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  GuardValidationError,
  MemoryGuardRepository,
  exits,
  guards,
  poolProfiles,
  replayEvents,
  replayFixtures,
  signals,
  validateCreateGuardInput,
  validateUpdateGuardInput
} from "../src/index.js";

describe("@shear/db schema exports", () => {
  it("exports all 6 Shear tables with expected SQL names", () => {
    expect(getTableName(guards)).toBe("guards");
    expect(getTableName(poolProfiles)).toBe("pool_profiles");
    expect(getTableName(signals)).toBe("signals");
    expect(getTableName(exits)).toBe("exits");
    expect(getTableName(replayFixtures)).toBe("replay_fixtures");
    expect(getTableName(replayEvents)).toBe("replay_events");
  });
});

describe("@shear/db MemoryGuardRepository & validation", () => {
  it("creates, upserts uniquely on (wallet, pool), updates, lists, and deletes guards", async () => {
    const repo = new MemoryGuardRepository();

    const first = await repo.upsert({
      walletAddress: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
      poolAddress: "G9YxfMcZQiW7EmsU1Asxuomcm5iQrBDKpbozuTM2iwne",
      tokenMint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
      tokenSymbol: "BONK",
      dex: "pumpswap"
    });

    expect(first.mode).toBe("ask");
    expect(first.slippageBps).toBe(150);
    expect(first.exitTarget).toBe("USDC");
    expect(first.lpRemoveThresholdPct).toBe(15);
    expect(first.status).toBe("active");

    // Upsert same (walletAddress, poolAddress) should keep same ID and update settings
    const upserted = await repo.upsert({
      walletAddress: first.walletAddress,
      poolAddress: first.poolAddress,
      tokenMint: first.tokenMint,
      tokenSymbol: "BONK",
      dex: "pumpswap",
      mode: "auto",
      slippageBps: 250,
      exitTarget: "SOL",
      lpRemoveThresholdPct: 12
    });

    expect(upserted.id).toBe(first.id);
    expect(upserted.mode).toBe("auto");
    expect(upserted.slippageBps).toBe(250);
    expect(upserted.exitTarget).toBe("SOL");
    expect(upserted.lpRemoveThresholdPct).toBe(12);

    const listed = await repo.listByWallet(first.walletAddress);
    expect(listed).toHaveLength(1);

    const patched = await repo.update(first.id, { status: "paused", mode: "watch" });
    expect(patched?.status).toBe("paused");
    expect(patched?.mode).toBe("watch");

    const deleted = await repo.delete(first.id);
    expect(deleted).toBe(true);
    expect(await repo.getById(first.id)).toBeNull();
    expect(await repo.delete(first.id)).toBe(false);
  });

  it("rejects unsupported DEX, invalid mode, and out-of-range slippage or threshold", () => {
    const base = {
      walletAddress: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
      poolAddress: "G9YxfMcZQiW7EmsU1Asxuomcm5iQrBDKpbozuTM2iwne",
      tokenMint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
      tokenSymbol: "BONK",
      dex: "pumpswap"
    };

    expect(() => validateCreateGuardInput({ ...base, dex: "raydium" })).toThrow(
      GuardValidationError
    );
    expect(() => validateCreateGuardInput({ ...base, mode: "yolo" })).toThrow(GuardValidationError);
    expect(() => validateCreateGuardInput({ ...base, slippageBps: 5 })).toThrow(
      GuardValidationError
    );
    expect(() => validateCreateGuardInput({ ...base, slippageBps: 6000 })).toThrow(
      GuardValidationError
    );
    expect(() => validateCreateGuardInput({ ...base, exitTarget: "ETH" })).toThrow(
      GuardValidationError
    );
    expect(() => validateCreateGuardInput({ ...base, lpRemoveThresholdPct: 0 })).toThrow(
      GuardValidationError
    );
    expect(() => validateCreateGuardInput({ ...base, lpRemoveThresholdPct: 95 })).toThrow(
      GuardValidationError
    );

    expect(() => validateUpdateGuardInput({})).toThrow(GuardValidationError);
    expect(() => validateUpdateGuardInput({ slippageBps: 9999 })).toThrow(GuardValidationError);
  });
});
