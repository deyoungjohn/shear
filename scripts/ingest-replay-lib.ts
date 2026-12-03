import { MAX_TRADES_RANGE_WINDOW_SECONDS, type LiquidityEventItem, type PoolTradeItem } from "@shear/cg";
import { isSupportedDex, type SupportedDex } from "@shear/core";

export interface ReplayManifestEntry {
  slug: string;
  label: "rug" | "healthy";
  poolAddress: string;
  tokenMint: string;
  tokenSymbol: string;
  dex: SupportedDex;
  developerAddress?: string;
  totalSupply?: number;
  windowFromUnix: number;
  windowToUnix: number;
  isFeatured?: boolean;
}

export interface NormalizedReplayEventInsert {
  id: string;
  eventType: "trade" | "liquidity_remove" | "liquidity_add" | "pool_stats";
  timestampUnix: number;
  blockNumber: number | null;
  payload: Record<string, unknown>;
}

export class ManifestValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ManifestValidationError";
  }
}

export function validateReplayManifest(raw: unknown): ReplayManifestEntry[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new ManifestValidationError("Replay manifest must be a non-empty JSON array.");
  }

  const seenSlugs = new Set<string>();
  const entries: ReplayManifestEntry[] = [];

  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== "object") {
      throw new ManifestValidationError(`Manifest entry #${i} must be an object.`);
    }
    const rec = item as Record<string, unknown>;
    const slug = typeof rec.slug === "string" ? rec.slug.trim() : "";
    const label = rec.label;
    const poolAddress = typeof rec.poolAddress === "string" ? rec.poolAddress.trim() : "";
    const tokenMint = typeof rec.tokenMint === "string" ? rec.tokenMint.trim() : "";
    const tokenSymbol = typeof rec.tokenSymbol === "string" ? rec.tokenSymbol.trim() : "";
    const dex = typeof rec.dex === "string" ? rec.dex.trim().toLowerCase() : "";
    const windowFromUnix = Number(rec.windowFromUnix);
    const windowToUnix = Number(rec.windowToUnix);

    if (!slug) throw new ManifestValidationError(`Entry #${i}: slug is required.`);
    if (seenSlugs.has(slug)) throw new ManifestValidationError(`Duplicate manifest slug "${slug}".`);
    seenSlugs.add(slug);

    if (label !== "rug" && label !== "healthy") {
      throw new ManifestValidationError(`Entry "${slug}": label must be "rug" or "healthy".`);
    }
    if (!poolAddress || !tokenMint || !tokenSymbol) {
      throw new ManifestValidationError(
        `Entry "${slug}": poolAddress, tokenMint, and tokenSymbol are required.`
      );
    }
    // FL-001: Hard DEX gate before any network call
    if (!isSupportedDex(dex)) {
      throw new ManifestValidationError(
        `Entry "${slug}": unsupported dex "${dex}". Only "pumpswap" and "meteora-damm-v2" are supported (FL-001).`
      );
    }
    if (!Number.isFinite(windowFromUnix) || !Number.isFinite(windowToUnix) || windowToUnix <= windowFromUnix) {
      throw new ManifestValidationError(
        `Entry "${slug}": windowFromUnix and windowToUnix must be valid ascending Unix timestamps.`
      );
    }
    if (windowToUnix - windowFromUnix > MAX_TRADES_RANGE_WINDOW_SECONDS) {
      throw new ManifestValidationError(
        `Entry "${slug}": window exceeds CoinGecko /trades/range maximum of 30 days.`
      );
    }

    entries.push({
      slug,
      label,
      poolAddress,
      tokenMint,
      tokenSymbol,
      dex,
      developerAddress: typeof rec.developerAddress === "string" ? rec.developerAddress.trim() : undefined,
      totalSupply: typeof rec.totalSupply === "number" ? rec.totalSupply : undefined,
      windowFromUnix: Math.floor(windowFromUnix),
      windowToUnix: Math.floor(windowToUnix),
      isFeatured: Boolean(rec.isFeatured)
    });
  }

  return entries;
}

function parseTimestampUnix(isoOrNum: unknown, fallbackUnix: number): number {
  if (typeof isoOrNum === "number" && Number.isFinite(isoOrNum)) {
    return isoOrNum > 1e12 ? Math.floor(isoOrNum / 1000) : Math.floor(isoOrNum);
  }
  if (typeof isoOrNum === "string" && isoOrNum.trim()) {
    const ms = Date.parse(isoOrNum);
    if (Number.isFinite(ms)) return Math.floor(ms / 1000);
  }
  return fallbackUnix;
}

function toFiniteNumber(val: unknown): number {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string" && val.trim() !== "") {
    const n = Number(val);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

export function normalizeTradesAndLiquidityEvents(
  slug: string,
  trades: readonly PoolTradeItem[],
  liquidityEvents: readonly LiquidityEventItem[],
  fallbackUnix: number
): NormalizedReplayEventInsert[] {
  const normalized: NormalizedReplayEventInsert[] = [];

  for (let i = 0; i < trades.length; i++) {
    const t = trades[i]!;
    const attrs = t.attributes ?? {};
    const side = attrs.kind === "sell" ? "s" : attrs.kind === "buy" ? "b" : "unknown";
    normalized.push({
      id: t.id ? `${slug}:tr:${t.id}` : `${slug}:tr:${i}`,
      eventType: "trade",
      timestampUnix: parseTimestampUnix(attrs.block_timestamp, fallbackUnix),
      blockNumber: typeof attrs.block_number === "number" ? attrs.block_number : null,
      payload: {
        txf: typeof attrs.tx_from_address === "string" ? attrs.tx_from_address : null,
        side,
        volumeUsd: toFiniteNumber(attrs.volume_in_usd),
        txHash: typeof attrs.tx_hash === "string" ? attrs.tx_hash : null
      }
    });
  }

  for (let i = 0; i < liquidityEvents.length; i++) {
    const le = liquidityEvents[i]!;
    const attrs = le.attributes ?? {};
    const eventType = attrs.kind === "add" ? "liquidity_add" : "liquidity_remove";
    normalized.push({
      id: le.id ? `${slug}:lp:${le.id}` : `${slug}:lp:${i}`,
      eventType,
      timestampUnix: parseTimestampUnix(attrs.block_timestamp, fallbackUnix),
      blockNumber: typeof attrs.block_number === "number" ? attrs.block_number : null,
      payload: {
        txf: typeof attrs.tx_from_address === "string" ? attrs.tx_from_address : null,
        volumeUsd: toFiniteNumber(attrs.volume_in_usd),
        txHash: typeof attrs.tx_hash === "string" ? attrs.tx_hash : null
      }
    });
  }

  return normalized.sort((a, b) => a.timestampUnix - b.timestampUnix);
}
