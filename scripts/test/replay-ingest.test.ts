import { describe, expect, it } from "vitest";
import {
  ManifestValidationError,
  normalizeTradesAndLiquidityEvents,
  validateReplayManifest
} from "../ingest-replay-lib.js";

describe("Phase 5 — Replay Lab ingestion manifest & normalization", () => {
  it("validates valid PumpSwap & Meteora DAMM v2 entries and rejects unsupported DEXes or >30d windows", () => {
    const valid = validateReplayManifest([
      {
        slug: "rug-1",
        label: "rug",
        poolAddress: "PoolA",
        tokenMint: "MintA",
        tokenSymbol: "RUGA",
        dex: "pumpswap",
        windowFromUnix: 1_764_200_000,
        windowToUnix: 1_764_286_400
      }
    ]);
    expect(valid).toHaveLength(1);
    expect(valid[0]?.dex).toBe("pumpswap");

    // Rejects unsupported DEX (FL-001)
    expect(() =>
      validateReplayManifest([
        {
          slug: "bad-dex",
          label: "rug",
          poolAddress: "PoolRay",
          tokenMint: "MintRay",
          tokenSymbol: "RAY",
          dex: "raydium",
          windowFromUnix: 1_764_200_000,
          windowToUnix: 1_764_286_400
        }
      ])
    ).toThrow(ManifestValidationError);

    // Rejects >30-day window
    expect(() =>
      validateReplayManifest([
        {
          slug: "too-long",
          label: "healthy",
          poolAddress: "PoolB",
          tokenMint: "MintB",
          tokenSymbol: "SAFE",
          dex: "meteora-damm-v2",
          windowFromUnix: 1_764_200_000,
          windowToUnix: 1_764_200_000 + 31 * 86_400
        }
      ])
    ).toThrow(ManifestValidationError);
  });

  it("normalizes and chronologically sorts trades and liquidity_events into replay_events rows", () => {
    const rows = normalizeTradesAndLiquidityEvents(
      "rug-1",
      [
        {
          id: "t2",
          attributes: {
            kind: "sell",
            tx_from_address: "Dev1",
            tx_hash: "tx_t2",
            volume_in_usd: "14200",
            block_number: 457_610_200,
            block_timestamp: "2026-12-01T00:05:00Z"
          }
        }
      ],
      [
        {
          id: "lp1",
          attributes: {
            kind: "remove",
            tx_from_address: "Dev1",
            tx_hash: "tx_lp1",
            volume_in_usd: "95000",
            block_number: 457_610_150,
            block_timestamp: "2026-12-01T00:02:00Z"
          }
        }
      ],
      1_764_200_000
    );

    expect(rows).toHaveLength(2);
    expect(rows[0]?.eventType).toBe("liquidity_remove");
    expect(rows[1]?.eventType).toBe("trade");
    expect(rows[0]!.timestampUnix).toBeLessThan(rows[1]!.timestampUnix);
  });
});
