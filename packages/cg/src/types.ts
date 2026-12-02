import type { SupportedDex } from "@shear/core";

export interface CacheAdapter {
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T, ttlSeconds: number): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface RateLimiter {
  acquire(): Promise<void>;
}

export interface CoinGeckoClientConfig {
  /** Server-side CoinGecko Analyst/Pro API key (defaults to process.env.CG_PRO_API_KEY) */
  apiKey?: string;
  /** Base URL for CoinGecko Pro API (defaults to https://pro-api.coingecko.com/api/v3) */
  baseUrl?: string;
  /** Pluggable cache adapter (defaults to UpstashRedisCache if env vars present, else MemoryCache) */
  cache?: CacheAdapter;
  /** Pluggable rate limiter (defaults to TokenBucketRateLimiter at 450 RPM) */
  rateLimiter?: RateLimiter;
  /** Optional custom fetch implementation (useful for testing) */
  fetchFn?: typeof fetch;
  /** Request timeout in milliseconds (default: 15000) */
  timeoutMs?: number;
}

export interface GetTopHoldersOptions {
  /** Defaults to true per blueprint */
  includePnlDetails?: boolean;
}

export interface GetWalletTradesOptions {
  cursor?: string;
  page?: number;
}

export interface GetLiquidityEventsOptions {
  kind?: "add" | "remove";
  volumeInUsdGreaterThan?: number;
  cursor?: string;
}

export interface GetStonkPoolsOptions {
  dexes?: readonly SupportedDex[];
  page?: number;
  sort?: string;
  /** Explicitly disallowed on Solana (FL-002); stripped if passed via loose types */
  checks?: never;
}

export interface GetPoolTradesRangeOptions {
  cursor?: string;
  tradeVolumeInUsdGreaterThan?: number;
}

export interface ApiKeyUsageResponse {
  plan?: string;
  rate_limit_request_per_minute?: number;
  monthly_call_credit?: number;
  current_total_monthly_calls?: number;
  current_remaining_monthly_calls?: number;
  [key: string]: unknown;
}

export interface CreditBudgetStatus {
  used: number;
  remaining: number;
  monthlyLimit: number;
  usagePct: number;
  warnThresholdPct: number;
  warn: boolean;
  checkedAtIso: string;
  raw: ApiKeyUsageResponse;
}

export interface WalletBalanceItem {
  token_address?: string;
  symbol?: string;
  name?: string;
  balance?: string | number;
  value_usd?: string | number;
  pool_address?: string;
  dex?: string;
  reserve_in_usd?: string | number;
  [key: string]: unknown;
}

export interface WalletBalancesResponse {
  data?: WalletBalanceItem[] | Record<string, unknown>;
  [key: string]: unknown;
}

export interface TokenInfoAttributes {
  address?: string;
  name?: string;
  symbol?: string;
  developer_address?: string | null;
  developer_holding_percentage?: string | number | null;
  gt_verified?: boolean;
  is_honeypot?: boolean | null;
  mint_authority?: string | null;
  freeze_authority?: string | null;
  [key: string]: unknown;
}

export interface TokenInfoResponse {
  data?: {
    id?: string;
    type?: string;
    attributes?: TokenInfoAttributes;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface WalletPnlResponse {
  data?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface WalletTradesResponse {
  data?: unknown[];
  meta?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface TopHolderItem {
  address?: string;
  balance?: string | number;
  percentage?: string | number;
  unrealized_pnl_usd?: string | number;
  realized_pnl_usd?: string | number;
  [key: string]: unknown;
}

export interface TopHoldersResponse {
  data?: {
    id?: string;
    type?: string;
    attributes?: {
      holders?: TopHolderItem[];
      [key: string]: unknown;
    };
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface LiquidityEventItem {
  id?: string;
  type?: string;
  attributes?: {
    kind?: "add" | "remove" | string;
    tx_hash?: string;
    tx_from_address?: string;
    block_number?: number;
    block_timestamp?: string;
    volume_in_usd?: string | number;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface LiquidityEventsResponse {
  data?: LiquidityEventItem[];
  meta?: {
    next_cursor?: string | null;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface MegafilterPoolItem {
  id?: string;
  type?: string;
  attributes?: {
    address?: string;
    name?: string;
    reserve_in_usd?: string | number;
    [key: string]: unknown;
  };
  relationships?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface StonkPoolsResponse {
  data?: MegafilterPoolItem[];
  included?: unknown[];
  meta?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface PoolTradeItem {
  id?: string;
  type?: string;
  attributes?: {
    block_number?: number;
    tx_hash?: string;
    tx_from_address?: string;
    kind?: "buy" | "sell" | string;
    volume_in_usd?: string | number;
    block_timestamp?: string;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface PoolTradesRangeResponse {
  data?: PoolTradeItem[];
  meta?: {
    next_cursor?: string | null;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

/**
 * CoinGecko Analyst WebSocket channel payloads (shared with scripts & Phase 3 apps/worker)
 */

/** G1: OnchainSimpleTokenPrice */
export interface OnchainSimpleTokenPriceMessage {
  c: "G1";
  n?: string;
  pa?: string;
  /** Top pool reserve USD */
  r?: number;
  /** Total reserve USD */
  tr?: number;
  p?: number;
  t?: number;
  [key: string]: unknown;
}

/** G2: OnchainTrade (txf added Nov 18, 2026) */
export interface OnchainTradeMessage {
  c: "G2";
  n?: string;
  pa?: string;
  /** Sender wallet address (tx_from_address) */
  txf?: string;
  /** Block / slot number */
  bn?: number;
  /** Trade type: "b" (buy) | "s" (sell) */
  ty?: "b" | "s" | string;
  /** Volume in USD */
  vo?: number;
  /** Token quantity */
  toq?: number;
  /** Transaction hash */
  tx?: string;
  /** Unix timestamp (seconds or ms) */
  t?: number;
  [key: string]: unknown;
}

/** G5: OnchainPoolStats */
export interface OnchainPoolStatsWindow {
  /** Unique sellers */
  sl?: number;
  /** Unique buyers */
  by?: number;
  /** Sell volume USD */
  svo?: number;
  /** Buy volume USD */
  bvo?: number;
  [key: string]: unknown;
}

export interface OnchainPoolStatsMessage {
  c: "G5";
  n?: string;
  pa?: string;
  m5?: OnchainPoolStatsWindow;
  h1?: OnchainPoolStatsWindow;
  t?: number;
  [key: string]: unknown;
}
