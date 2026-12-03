import { afterEach, describe, expect, it, vi } from "vitest";
import {
  evaluateFixtureWithCore,
  runCalibrationSuite
} from "@/lib/replay-calibration";
import { SEEDED_60_FIXTURES } from "@/lib/replay-fixtures";
import { GET as getReplayFixtures } from "@/app/api/replay/fixtures/route";
import { GET as getReplayBySlug } from "@/app/api/replay/[slug]/route";

describe("Phase 5 — Replay Lab Calibration & Zero-Live-Call API", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("evaluates all 60 fixtures with @shear/core, achieving >=0.85 precision/recall and early EXIT on all 3 flagship rugs", () => {
    expect(SEEDED_60_FIXTURES).toHaveLength(60);

    const suite = runCalibrationSuite(SEEDED_60_FIXTURES);
    const m = suite.metrics;

    expect(m.totalFixtures).toBe(60);
    expect(m.rugCount).toBe(30);
    expect(m.healthyCount).toBe(30);
    expect(m.precision).toBeGreaterThanOrEqual(0.85);
    expect(m.recall).toBeGreaterThanOrEqual(0.85);
    expect(m.medianLeadTimeSec).not.toBeNull();
    expect(m.medianLeadTimeSec!).toBeGreaterThan(0);

    expect(suite.featuredSlugs).toHaveLength(3);
    for (const slug of suite.featuredSlugs) {
      const item = SEEDED_60_FIXTURES.find((f) => f.fixture.slug === slug)!;
      const playback = evaluateFixtureWithCore(item.fixture, item.events);
      expect(playback.summary.triggeredAction).toBe("EXIT");
      expect(playback.summary.firstExitTickIndex).not.toBeNull();
      expect(playback.summary.collapseTickIndex).not.toBeNull();
      expect(playback.summary.firstExitTickIndex!).toBeLessThan(
        playback.summary.collapseTickIndex!
      );
      expect(playback.triggerReceiptHash).toMatch(/^[a-f0-9]{64}$/);
      expect(playback.triggerRationale).toContain("EXIT");
    }
  });

  it("GET /api/replay/fixtures returns 60 results and makes ZERO fetch calls to CoinGecko", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const res = await getReplayFixtures();
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      source: string;
      results: unknown[];
      featuredSlugs: string[];
    };
    expect(body.source).toBe("seeded-fixtures");
    expect(body.results).toHaveLength(60);
    expect(body.featuredSlugs).toHaveLength(3);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("GET /api/replay/[slug] returns chronological ticks for featured slug and 404 for unknown slug", async () => {
    const okRes = await getReplayBySlug(
      new Request("http://localhost:3000/api/replay/meteora-safemoon-v2"),
      { params: Promise.resolve({ slug: "meteora-safemoon-v2" }) }
    );
    expect(okRes.status).toBe(200);
    const body = (await okRes.json()) as {
      ticks: Array<{ timestampUnix: number }>;
      triggerReceiptHash: string;
    };
    expect(body.ticks.length).toBeGreaterThan(10);
    for (let i = 1; i < body.ticks.length; i++) {
      expect(body.ticks[i]!.timestampUnix).toBeGreaterThanOrEqual(
        body.ticks[i - 1]!.timestampUnix
      );
    }
    expect(body.triggerReceiptHash).toMatch(/^[a-f0-9]{64}$/);

    const missingRes = await getReplayBySlug(
      new Request("http://localhost:3000/api/replay/does-not-exist"),
      { params: Promise.resolve({ slug: "does-not-exist" }) }
    );
    expect(missingRes.status).toBe(404);
  });
});
