import { describe, expect, it, vi } from "vitest";
import { CoinGeckoClient, MemoryCache } from "@shear/cg";
import { fetchStonkPools } from "@/lib/stonks";
import { GET as getStonksRoute } from "@/app/api/stonks/route";

describe("Phase 4 — /api/stonks & Stonk Pool Scanner", () => {
  it("fetches live Stonk Pools via @shear/cg omitting checks=no_honeypot and never leaking CG_PRO_API_KEY", async () => {
    const secret = "cg-secret-stonk-key";
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [
            {
              id: "solana_PoolStonkLive1",
              type: "pool",
              attributes: {
                address: "PoolStonkLive1",
                name: "MEME / TSLAx",
                reserve_in_usd: "180000",
                volume_usd: { h24: "420000" },
                price_change_percentage: { h24: "18.5" }
              },
              relationships: {
                dex: { data: { id: "meteora-damm-v2" } },
                base_token: { data: { id: "solana_MintMeme1" } }
              }
            }
          ]
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const client = new CoinGeckoClient({
      apiKey: secret,
      fetchFn: fetchMock,
      cache: new MemoryCache()
    });

    const result = await fetchStonkPools({ client });
    expect(result.source).toBe("live");
    expect(result.pools).toHaveLength(1);
    expect(result.pools[0]?.pairName).toBe("MEME / TSLAx");
    expect(result.pools[0]?.dex).toBe("meteora-damm-v2");
    expect(result.pools[0]?.isSupportedDex).toBe(true);
    expect(result.pools[0]?.reserveUsd).toBe(180_000);

    const calledUrl = String(fetchMock.mock.calls[0]?.[0]);
    expect(calledUrl).not.toContain("no_honeypot");
    expect(JSON.stringify(result)).not.toContain(secret);
  });

  it("GET /api/stonks returns labeled demo fixtures when demo=1 or CG_PRO_API_KEY is unset", async () => {
    const res = await getStonksRoute(new Request("http://localhost:3000/api/stonks?demo=1"));
    expect(res.status).toBe(200);
    const json = (await res.json()) as { source: string; pools: Array<{ pairName: string }> };
    expect(json.source).toBe("demo");
    expect(json.pools.length).toBeGreaterThanOrEqual(3);
    expect(json.pools.some((p) => p.pairName.includes("TSLAx"))).toBe(true);
  });
});
