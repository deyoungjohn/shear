import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CG_CACHE_TTLS,
  CoinGeckoApiError,
  CoinGeckoClient,
  InvalidTimeRangeError,
  MAX_TRADES_RANGE_WINDOW_SECONDS,
  MemoryCache,
  ServerOnlyError,
  TokenBucketRateLimiter,
  UnsupportedDexError,
  UpstashRedisCache
} from "../src/index.js";

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

describe("@shear/cg CoinGeckoClient", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    // Clean up any simulated window property
    if ("window" in globalThis) {
      delete (globalThis as Record<string, unknown>).window;
    }
  });

  it("throws ServerOnlyError when instantiated in a browser environment", () => {
    (globalThis as Record<string, unknown>).window = {};
    expect(() => new CoinGeckoClient({ apiKey: "test-key" })).toThrow(ServerOnlyError);
  });

  it("throws UnsupportedDexError for unsupported DEXes on getLiquidityEvents with zero HTTP calls (FL-001)", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new CoinGeckoClient({
      apiKey: "test-key",
      fetchFn: fetchMock,
      cache: new MemoryCache()
    });

    for (const badDex of ["raydium", "orca", "meteora-dlmm", "jupiter", ""]) {
      await expect(client.getLiquidityEvents("PoolAddr123", badDex)).rejects.toThrow(
        UnsupportedDexError
      );
    }

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("allows pumpswap and meteora-damm-v2 on getLiquidityEvents and never caches responses", async () => {
    let callCount = 0;
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => {
      callCount += 1;
      return makeJsonResponse({ data: [{ id: `evt-${callCount}` }] });
    });

    const client = new CoinGeckoClient({
      apiKey: "test-key",
      fetchFn: fetchMock,
      cache: new MemoryCache()
    });

    const first = await client.getLiquidityEvents("PoolA", "pumpswap", {
      kind: "remove",
      volumeInUsdGreaterThan: 5000
    });
    const second = await client.getLiquidityEvents("PoolA", "pumpswap", {
      kind: "remove",
      volumeInUsdGreaterThan: 5000
    });
    await client.getLiquidityEvents("PoolB", "meteora-damm-v2", { cursor: "cur_1" });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(first.data?.[0]?.id).toBe("evt-1");
    expect(second.data?.[0]?.id).toBe("evt-2");

    const firstUrl = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(firstUrl.pathname).toContain("/onchain/networks/solana/pools/PoolA/liquidity_events");
    expect(firstUrl.searchParams.get("kind")).toBe("remove");
    expect(firstUrl.searchParams.get("volume_in_usd_greater_than")).toBe("5000");

    const headers = fetchMock.mock.calls[0]?.[1]?.headers as Record<string, string>;
    expect(headers["x-cg-pro-api-key"]).toBe("test-key");
  });

  it("omits checks=no_honeypot on getStonkPools for Solana (FL-002)", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      makeJsonResponse({ data: [{ id: "pool-1" }] })
    );
    const client = new CoinGeckoClient({
      apiKey: "test-key",
      fetchFn: fetchMock,
      cache: new MemoryCache()
    });

    await client.getStonkPools();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const calledUrl = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(calledUrl.pathname).toBe("/api/v3/onchain/pools/megafilter");
    expect(calledUrl.searchParams.get("networks")).toBe("solana");
    expect(calledUrl.searchParams.get("quote_token_preset")).toBe("rwa_stock");
    expect(calledUrl.searchParams.get("dexes")).toBe("meteora-damm-v2,pumpswap");
    expect(calledUrl.searchParams.has("checks")).toBe(false);
    expect(calledUrl.toString()).not.toContain("no_honeypot");
  });

  it("rejects >30-day windows and enforces include_anomalous=false on getPoolTradesRange", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () =>
      makeJsonResponse({ data: [] })
    );
    const client = new CoinGeckoClient({
      apiKey: "test-key",
      fetchFn: fetchMock,
      cache: new MemoryCache()
    });

    const from = 1_700_000_000;
    await expect(
      client.getPoolTradesRange("PoolX", from, from + MAX_TRADES_RANGE_WINDOW_SECONDS + 1)
    ).rejects.toThrow(InvalidTimeRangeError);

    await expect(client.getPoolTradesRange("PoolX", from, from)).rejects.toThrow(
      InvalidTimeRangeError
    );

    expect(fetchMock).not.toHaveBeenCalled();

    // Valid 7-day range
    await client.getPoolTradesRange("PoolX", from, from + 7 * 86_400);
    await client.getPoolTradesRange("PoolX", from, from + 7 * 86_400);

    // Must not cache trades/range in Redis/MemoryCache
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const calledUrl = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(calledUrl.searchParams.get("include_anomalous")).toBe("false");
    expect(calledUrl.searchParams.get("from")).toBe(String(from));
  });

  it("enforces blueprint cache TTLs and hits cache before TTL expiration", async () => {
    let nowMs = 1_000_000;
    const cache = new MemoryCache({ now: () => nowMs });
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () =>
      makeJsonResponse({ ok: true, ts: nowMs })
    );

    const client = new CoinGeckoClient({
      apiKey: "test-key",
      fetchFn: fetchMock,
      cache
    });

    // Wallet balances: 60s TTL
    await client.getWalletBalances("Wallet1");
    nowMs += 59_000;
    await client.getWalletBalances("Wallet1");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    nowMs += 2_000; // 61s elapsed -> expired
    await client.getWalletBalances("Wallet1");
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Top holders: 900s TTL and defaults include_pnl_details=true
    await client.getTopHolders("Mint1");
    nowMs += 899_000;
    await client.getTopHolders("Mint1");
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const topHoldersUrl = new URL(String(fetchMock.mock.calls[2]?.[0]));
    expect(topHoldersUrl.searchParams.get("include_pnl_details")).toBe("true");

    // Token info: 3600s TTL
    await client.getTokenInfo("Mint1");
    nowMs += 3_599_000;
    await client.getTokenInfo("Mint1");
    expect(fetchMock).toHaveBeenCalledTimes(4);

    // Verify exported TTL constants match blueprint
    expect(CG_CACHE_TTLS).toEqual({
      walletBalances: 60,
      tokenInfo: 3600,
      walletPnl: 3600,
      walletTrades: 3600,
      topHolders: 900,
      stonkPools: 300,
      liquidityEvents: 0,
      poolTradesRange: 0
    });
  });

  it("computes credit budget status via /key and throws CoinGeckoApiError on HTTP failures", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        makeJsonResponse({
          plan: "Analyst",
          monthly_call_credit: 500_000,
          current_total_monthly_calls: 425_000,
          current_remaining_monthly_calls: 75_000
        })
      )
      .mockResolvedValueOnce(new Response("rate limited", { status: 429 }));

    const client = new CoinGeckoClient({
      apiKey: "test-key",
      fetchFn: fetchMock,
      cache: new MemoryCache()
    });

    const status = await client.checkCreditBudget(80);
    expect(status.used).toBe(425_000);
    expect(status.remaining).toBe(75_000);
    expect(status.usagePct).toBe(85);
    expect(status.warn).toBe(true);

    await expect(client.getApiKeyUsage()).rejects.toThrow(CoinGeckoApiError);
  });
});

describe("TokenBucketRateLimiter", () => {
  it("throttles when burst capacity is exhausted and resumes after refill", async () => {
    let nowMs = 0;
    const sleeps: number[] = [];

    const limiter = new TokenBucketRateLimiter({
      maxRequestsPerMinute: 60, // 1 token per 1000ms
      burstCapacity: 2,
      now: () => nowMs,
      sleep: async (ms) => {
        sleeps.push(ms);
        nowMs += ms;
      }
    });

    await limiter.acquire();
    await limiter.acquire();
    expect(sleeps).toEqual([]);

    // 3rd call must wait ~1000ms for 1 token to refill
    await limiter.acquire();
    expect(sleeps).toEqual([1000]);
  });
});

describe("UpstashRedisCache", () => {
  it("sends authenticated GET/SET/DEL commands via Upstash REST API", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(makeJsonResponse({ result: "OK" }))
      .mockResolvedValueOnce(makeJsonResponse({ result: JSON.stringify({ hello: "world" }) }))
      .mockResolvedValueOnce(makeJsonResponse({ result: 1 }));

    const redis = new UpstashRedisCache({
      url: "https://example.upstash.io",
      token: "secret-token",
      fetchFn: fetchMock
    });

    await redis.set("k1", { hello: "world" }, 60);
    const val = await redis.get<{ hello: string }>("k1");
    await redis.delete("k1");

    expect(val).toEqual({ hello: "world" });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const firstBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(firstBody).toEqual(["SET", "shear:cg:k1", JSON.stringify({ hello: "world" }), "EX", 60]);
  });
});
