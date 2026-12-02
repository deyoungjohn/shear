import { describe, expect, it } from "vitest";
import {
  computeLatencyStats,
  formatLatencyReportMarkdown,
  parseOnchainTradePayload
} from "../spike-latency-lib.js";

describe("spike-latency-lib", () => {
  it("computes p50, p95, max, mean and GO verdict under 10s threshold", () => {
    const samples = [800, 1200, 1500, 1900, 2100, 2400, 2600, 3100, 4200, 5500];
    const stats = computeLatencyStats(samples, 10_000);

    expect(stats.count).toBe(10);
    expect(stats.minMs).toBe(800);
    expect(stats.p50Ms).toBe(2100);
    expect(stats.p95Ms).toBe(5500);
    expect(stats.maxMs).toBe(5500);
    expect(stats.passesThreshold).toBe(true);
    expect(stats.verdict).toBe("GO");
  });

  it("returns NO_GO when p95 exceeds or equals 10s threshold", () => {
    const samples = [1000, 2000, 3000, 11_500];
    const stats = computeLatencyStats(samples, 10_000);

    expect(stats.p95Ms).toBe(11_500);
    expect(stats.passesThreshold).toBe(false);
    expect(stats.verdict).toBe("NO_GO");
  });

  it("returns INSUFFICIENT_DATA for empty sample arrays", () => {
    const stats = computeLatencyStats([]);
    expect(stats.count).toBe(0);
    expect(stats.p50Ms).toBeNull();
    expect(stats.p95Ms).toBeNull();
    expect(stats.verdict).toBe("INSUFFICIENT_DATA");
  });

  it("parses direct and ActionCable-wrapped OnchainTrade (G2) payloads", () => {
    const direct = parseOnchainTradePayload(
      {
        c: "G2",
        pa: "Pool123",
        txf: "DevWalletABC",
        bn: 300_000_001,
        ty: "s",
        vo: 12500.5,
        toq: 500_000,
        t: 1_764_696_000 // unix seconds
      },
      1_764_696_002_350
    );

    expect(direct).not.toBeNull();
    expect(direct?.txf).toBe("DevWalletABC");
    expect(direct?.ty).toBe("s");
    expect(direct?.wsLatencyMs).toBe(2350);

    const wrapped = parseOnchainTradePayload(
      {
        identifier: '{"channel":"OnchainTrade"}',
        message: { c: "G2", pa: "Pool456", txf: "Whale1", ty: "b", vo: 500, t: 1_764_696_000_000 }
      },
      1_764_696_001_200
    );
    expect(wrapped?.poolAddress).toBe("Pool456");
    expect(wrapped?.wsLatencyMs).toBe(1200);

    // Non-G2 messages are ignored
    expect(parseOnchainTradePayload({ c: "G1", r: 1000 }, 1_764_696_001_200)).toBeNull();
  });

  it("formats a clean Markdown summary report", () => {
    const md = formatLatencyReportMarkdown({
      timestampIso: "2026-12-02T18:00:00.000Z",
      durationSec: 60,
      pools: [{ dex: "pumpswap", poolAddress: "Pool123" }],
      wsTradesObserved: 5,
      wsLatency: computeLatencyStats([1000, 2000, 3000, 4000, 5000]),
      liquidityEventsProbes: [
        {
          dex: "pumpswap",
          poolAddress: "Pool123",
          restLatencyMs: 240,
          eventCount: 2,
          latestEventAgeMs: 12_000
        }
      ]
    });

    expect(md).toContain("Shear Day 1 Latency Benchmark Summary");
    expect(md).toContain("**GO**");
    expect(md).toContain("Pool123");
    expect(md).toContain("240 ms");
  });
});
