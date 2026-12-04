import { SUPPORTED_DEXES, isSupportedDex } from "@shear/core";
import { CG_CACHE_TTLS, createCacheAdapterFromEnv } from "./cache.js";
import {
  CoinGeckoApiError,
  InvalidTimeRangeError,
  ServerOnlyError,
  UnsupportedDexError
} from "./errors.js";
import { TokenBucketRateLimiter } from "./rate-limiter.js";
import type {
  ApiKeyUsageResponse,
  CacheAdapter,
  CoinGeckoClientConfig,
  CreditBudgetStatus,
  GetLiquidityEventsOptions,
  GetPoolTradesRangeOptions,
  GetStonkPoolsOptions,
  GetTopHoldersOptions,
  GetWalletTradesOptions,
  LiquidityEventsResponse,
  PoolTradesRangeResponse,
  RateLimiter,
  StonkPoolsResponse,
  TokenInfoResponse,
  TopHoldersResponse,
  WalletBalancesResponse,
  WalletPnlResponse,
  WalletTradesResponse
} from "./types.js";

export const DEFAULT_CG_PRO_BASE_URL = "https://pro-api.coingecko.com/api/v3";
export const MAX_TRADES_RANGE_WINDOW_SECONDS = 30 * 86_400; // 30 days

export function assertServerEnvironment(): void {
  if (typeof window !== "undefined") {
    throw new ServerOnlyError();
  }
}

export class CoinGeckoClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly cache: CacheAdapter;
  private readonly rateLimiter: RateLimiter;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;

  constructor(config: CoinGeckoClientConfig = {}) {
    assertServerEnvironment();

    const apiKey = (config.apiKey ?? process.env.CG_PRO_API_KEY ?? "").trim();
    if (!apiKey) {
      throw new Error(
        "CG_PRO_API_KEY is required to instantiate CoinGeckoClient (pass config.apiKey or set process.env.CG_PRO_API_KEY)."
      );
    }

    this.apiKey = apiKey;
    this.baseUrl = (config.baseUrl ?? process.env.CG_API_BASE_URL ?? DEFAULT_CG_PRO_BASE_URL).replace(
      /\/+$/,
      ""
    );
    this.cache = config.cache ?? createCacheAdapterFromEnv();
    this.rateLimiter = config.rateLimiter ?? new TokenBucketRateLimiter({ maxRequestsPerMinute: 450 });
    this.fetchFn = config.fetchFn ?? fetch;
    this.timeoutMs = config.timeoutMs ?? 15_000;
  }

  private buildUrl(path: string, params?: Record<string, string | number | boolean | undefined>): string {
    const url = new URL(`${this.baseUrl}${path.startsWith("/") ? path : `/${path}`}`);
    if (params) {
      const sortedKeys = Object.keys(params).sort();
      for (const key of sortedKeys) {
        const value = params[key];
        if (value !== undefined && value !== "") {
          url.searchParams.set(key, String(value));
        }
      }
    }
    return url.toString();
  }

  private async request<T>(
    path: string,
    params?: Record<string, string | number | boolean | undefined>,
    ttlSeconds = 0
  ): Promise<T> {
    const url = this.buildUrl(path, params);
    const cacheKey = url.slice(this.baseUrl.length);

    if (ttlSeconds > 0) {
      const cached = await this.cache.get<T>(cacheKey);
      if (cached !== null) {
        return cached;
      }
    }

    await this.rateLimiter.acquire();

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetchFn(url, {
        method: "GET",
        headers: {
          Accept: "application/json",
          "x-cg-pro-api-key": this.apiKey
        },
        signal: controller.signal
      });

      if (!response.ok) {
        const body = await response.text().catch(() => "");
        throw new CoinGeckoApiError(response.status, path, body);
      }

      const data = (await response.json()) as T;

      if (ttlSeconds > 0) {
        await this.cache.set(cacheKey, data, ttlSeconds);
      }

      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * GET /onchain/wallets/{address}/balances (60s cache)
   */
  async getWalletBalances(walletAddress: string): Promise<WalletBalancesResponse> {
    const addr = encodeURIComponent(walletAddress.trim());
    return this.request<WalletBalancesResponse>(
      `/onchain/wallets/${addr}/balances`,
      { networks: "solana" },
      CG_CACHE_TTLS.walletBalances
    );
  }

  /**
   * GET /onchain/networks/solana/tokens/{addr}/info (1h cache)
   */
  async getTokenInfo(tokenAddress: string): Promise<TokenInfoResponse> {
    const addr = encodeURIComponent(tokenAddress.trim());
    return this.request<TokenInfoResponse>(
      `/onchain/networks/solana/tokens/${addr}/info`,
      undefined,
      CG_CACHE_TTLS.tokenInfo
    );
  }

  /**
   * GET /onchain/wallets/{address}/pnl (1h cache)
   */
  async getWalletPnl(walletAddress: string): Promise<WalletPnlResponse> {
    const addr = encodeURIComponent(walletAddress.trim());
    return this.request<WalletPnlResponse>(
      `/onchain/wallets/${addr}/pnl`,
      { networks: "solana" },
      CG_CACHE_TTLS.walletPnl
    );
  }

  /**
   * GET /onchain/networks/solana/wallets/{address}/trades (1h cache)
   */
  async getWalletTrades(
    walletAddress: string,
    opts: GetWalletTradesOptions = {}
  ): Promise<WalletTradesResponse> {
    const addr = encodeURIComponent(walletAddress.trim());
    return this.request<WalletTradesResponse>(
      `/onchain/networks/solana/wallets/${addr}/trades`,
      {
        cursor: opts.cursor,
        page: opts.page
      },
      CG_CACHE_TTLS.walletTrades
    );
  }

  /**
   * GET /onchain/networks/solana/tokens/{addr}/top_holders (15m cache)
   * Defaults to include_pnl_details=true per blueprint.
   */
  async getTopHolders(
    tokenAddress: string,
    opts: GetTopHoldersOptions = {}
  ): Promise<TopHoldersResponse> {
    const addr = encodeURIComponent(tokenAddress.trim());
    const includePnlDetails = opts.includePnlDetails ?? true;
    return this.request<TopHoldersResponse>(
      `/onchain/networks/solana/tokens/${addr}/top_holders`,
      { include_pnl_details: includePnlDetails },
      CG_CACHE_TTLS.topHolders
    );
  }

  /**
   * GET /onchain/networks/solana/pools/{pool}/liquidity_events (CACHELESS)
   * HARD GATE (FL-001): Only "pumpswap" and "meteora-damm-v2" are allowed.
   * Throws UnsupportedDexError before making any HTTP call for any other DEX.
   */
  async getLiquidityEvents(
    poolAddress: string,
    dex: string,
    opts: GetLiquidityEventsOptions = {}
  ): Promise<LiquidityEventsResponse> {
    const normalizedDex = dex.trim().toLowerCase();
    if (!isSupportedDex(normalizedDex)) {
      throw new UnsupportedDexError(dex);
    }

    const pool = encodeURIComponent(poolAddress.trim());
    return this.request<LiquidityEventsResponse>(
      `/onchain/networks/solana/pools/${pool}/liquidity_events`,
      {
        kind: opts.kind,
        volume_in_usd_greater_than: opts.volumeInUsdGreaterThan,
        cursor: opts.cursor
      },
      CG_CACHE_TTLS.liquidityEvents // strictly 0 (cacheless)
    );
  }

  /**
   * GET /onchain/pools/megafilter (5m cache)
   * HARD CONSTRAINT (FL-002): NEVER passes checks=no_honeypot for Solana.
   */
  async getStonkPools(opts: GetStonkPoolsOptions = {}): Promise<StonkPoolsResponse> {
    const dexList = (opts.dexes && opts.dexes.length > 0 ? opts.dexes : ["meteora-damm-v2", "pumpswap"])
      .filter((d) => isSupportedDex(d));

    const dexesParam = dexList.length > 0 ? dexList.join(",") : SUPPORTED_DEXES.join(",");

    return this.request<StonkPoolsResponse>(
      "/onchain/pools/megafilter",
      {
        networks: "solana",
        quote_token_preset: "rwa_stock",
        dexes: dexesParam,
        page: opts.page,
        sort: opts.sort
        // Intentionally NEVER passes checks=no_honeypot (unsupported on Solana per FL-002)
      },
      CG_CACHE_TTLS.stonkPools
    );
  }

  /**
   * GET /onchain/networks/solana/pools/{pool}/trades/range (NO REDIS CACHE)
   * Enforces max 30-day window and include_anomalous=false.
   */
  async getPoolTradesRange(
    poolAddress: string,
    fromUnix: number,
    toUnix: number,
    opts: GetPoolTradesRangeOptions = {}
  ): Promise<PoolTradesRangeResponse> {
    if (!Number.isFinite(fromUnix) || !Number.isFinite(toUnix)) {
      throw new InvalidTimeRangeError(
        fromUnix,
        toUnix,
        MAX_TRADES_RANGE_WINDOW_SECONDS,
        "fromUnix and toUnix must be finite Unix timestamps in seconds."
      );
    }
    if (toUnix <= fromUnix) {
      throw new InvalidTimeRangeError(
        fromUnix,
        toUnix,
        MAX_TRADES_RANGE_WINDOW_SECONDS,
        "toUnix must be strictly greater than fromUnix."
      );
    }
    if (toUnix - fromUnix > MAX_TRADES_RANGE_WINDOW_SECONDS) {
      throw new InvalidTimeRangeError(
        fromUnix,
        toUnix,
        MAX_TRADES_RANGE_WINDOW_SECONDS,
        `window exceeds maximum 30 days (${MAX_TRADES_RANGE_WINDOW_SECONDS}s).`
      );
    }

    const pool = encodeURIComponent(poolAddress.trim());
    return this.request<PoolTradesRangeResponse>(
      `/onchain/networks/solana/pools/${pool}/trades/range`,
      {
        from: Math.floor(fromUnix),
        to: Math.floor(toUnix),
        include_anomalous: false,
        cursor: opts.cursor,
        trade_volume_in_usd_greater_than: opts.tradeVolumeInUsdGreaterThan
      },
      CG_CACHE_TTLS.poolTradesRange // strictly 0 (persisted in Postgres by Phase 5)
    );
  }

  /**
   * GET /key (uncached — designed for 10-minute credit budget monitoring)
   */
  async getApiKeyUsage(): Promise<ApiKeyUsageResponse> {
    return this.request<ApiKeyUsageResponse>("/key", undefined, 0);
  }

  /**
   * Helper for 10-minute credit budget monitoring (Rule 4).
   */
  async checkCreditBudget(warnThresholdPct = 80): Promise<CreditBudgetStatus> {
    const raw = await this.getApiKeyUsage();
    const monthlyLimit = Number(raw.monthly_call_credit ?? 500_000);
    const used = Number(raw.current_total_monthly_calls ?? 0);
    const remaining =
      raw.current_remaining_monthly_calls !== undefined
        ? Number(raw.current_remaining_monthly_calls)
        : Math.max(0, monthlyLimit - used);
    const usagePct = monthlyLimit > 0 ? (used / monthlyLimit) * 100 : 0;

    return {
      used,
      remaining,
      monthlyLimit,
      usagePct: Number(usagePct.toFixed(2)),
      warnThresholdPct,
      warn: usagePct >= warnThresholdPct,
      checkedAtIso: new Date().toISOString(),
      raw
    };
  }
}

export function createCoinGeckoClient(config?: CoinGeckoClientConfig): CoinGeckoClient {
  return new CoinGeckoClient(config);
}
