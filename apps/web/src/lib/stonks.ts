import {
  createCoinGeckoClient,
  type CoinGeckoClient,
  type MegafilterPoolItem
} from "@shear/cg";
import { isSupportedDex, type SupportedDex } from "@shear/core";

export interface StonkPoolItem {
  poolAddress: string;
  tokenMint: string;
  pairName: string;
  baseSymbol: string;
  quoteSymbol: string;
  dex: string;
  isSupportedDex: boolean;
  supportedDex: SupportedDex | null;
  reserveUsd: number;
  volume24hUsd: number;
  priceChange24hPct: number | null;
  dualRiskSummary: string;
}

export interface StonkPoolsScanResult {
  source: "live" | "demo";
  notice?: string;
  scannedAtIso: string;
  pools: StonkPoolItem[];
}

function toNumber(val: unknown): number | null {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string" && val.trim() !== "") {
    const n = Number(val);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function parsePairSymbols(pairName: string): { baseSymbol: string; quoteSymbol: string } {
  const parts = pairName.split("/").map((p) => p.trim());
  if (parts.length >= 2 && parts[0] && parts[1]) {
    return { baseSymbol: parts[0], quoteSymbol: parts[1] };
  }
  return { baseSymbol: pairName || "MEME", quoteSymbol: "TSLAx" };
}

function buildDualRiskSummary(quoteSymbol: string, reserveUsd: number): string {
  const lpNote =
    reserveUsd < 50_000
      ? "Shallow LP amplifies single-block drain impact"
      : "Paired against tokenized equity quote";
  return `${lpNote}: exposed to both memecoin dev/LP rug risk and ${quoteSymbol} equity price swings.`;
}

function normalizeMegafilterPool(item: MegafilterPoolItem): StonkPoolItem | null {
  const attrs = item.attributes ?? {};
  const poolAddress =
    typeof attrs.address === "string" && attrs.address.trim()
      ? attrs.address.trim()
      : typeof item.id === "string"
        ? item.id.replace(/^solana_/, "")
        : "";
  if (!poolAddress) return null;

  const pairName = typeof attrs.name === "string" && attrs.name.trim() ? attrs.name.trim() : "MEME / TSLAx";
  const { baseSymbol, quoteSymbol } = parsePairSymbols(pairName);

  const rel = (item.relationships ?? {}) as Record<
    string,
    { data?: { id?: string } } | undefined
  >;
  const dexRaw = String(rel.dex?.data?.id ?? attrs.dex ?? "meteora-damm-v2")
    .trim()
    .toLowerCase();
  const supported = isSupportedDex(dexRaw);

  const baseTokenId = rel.base_token?.data?.id ?? poolAddress;
  const tokenMint = String(baseTokenId).replace(/^solana_/, "");

  const reserveUsd = toNumber(attrs.reserve_in_usd) ?? 0;
  const volObj = attrs.volume_usd as Record<string, unknown> | undefined;
  const volume24hUsd = toNumber(volObj?.h24 ?? attrs.volume_24h_usd) ?? 0;
  const pctObj = attrs.price_change_percentage as Record<string, unknown> | undefined;
  const priceChange24hPct = toNumber(pctObj?.h24 ?? attrs.price_change_24h_pct);

  return {
    poolAddress,
    tokenMint,
    pairName,
    baseSymbol,
    quoteSymbol,
    dex: dexRaw,
    isSupportedDex: supported,
    supportedDex: supported ? dexRaw : null,
    reserveUsd,
    volume24hUsd,
    priceChange24hPct,
    dualRiskSummary: buildDualRiskSummary(quoteSymbol, reserveUsd)
  };
}

export function buildDemoStonkPools(notice?: string): StonkPoolsScanResult {
  const pools: StonkPoolItem[] = [
    {
      poolAddress: "MtR2PoolMcZQiW7EmsU1Asxuomcm5iQrBDKpbozuTM2a",
      tokenMint: "5oVNBeEEQvYi1cX3ir8Dx5n1P7pdxydbGF2X4TxVusJm",
      pairName: "MEME / TSLAx",
      baseSymbol: "MEME",
      quoteSymbol: "TSLAx",
      dex: "meteora-damm-v2",
      isSupportedDex: true,
      supportedDex: "meteora-damm-v2",
      reserveUsd: 142_500,
      volume24hUsd: 618_200,
      priceChange24hPct: 24.8,
      dualRiskSummary: buildDualRiskSummary("TSLAx", 142_500)
    },
    {
      poolAddress: "PmSwpNvdaZQiW7EmsU1Asxuomcm5iQrBDKpbozuTM2nv",
      tokenMint: "7dHbWXmci3dT8UFYWYZweBLXgycu7Y3iL6trKn1Y7ARj",
      pairName: "DOGEAI / NVDAx",
      baseSymbol: "DOGEAI",
      quoteSymbol: "NVDAx",
      dex: "pumpswap",
      isSupportedDex: true,
      supportedDex: "pumpswap",
      reserveUsd: 38_900,
      volume24hUsd: 295_400,
      priceChange24hPct: -11.4,
      dualRiskSummary: buildDualRiskSummary("NVDAx", 38_900)
    },
    {
      poolAddress: "MtR2AaplZQiW7EmsU1Asxuomcm5iQrBDKpbozuTM2ap",
      tokenMint: "So11111111111111111111111111111111111111112",
      pairName: "PEPE2 / AAPLx",
      baseSymbol: "PEPE2",
      quoteSymbol: "AAPLx",
      dex: "meteora-damm-v2",
      isSupportedDex: true,
      supportedDex: "meteora-damm-v2",
      reserveUsd: 94_200,
      volume24hUsd: 412_000,
      priceChange24hPct: 6.3,
      dualRiskSummary: buildDualRiskSummary("AAPLx", 94_200)
    }
  ];

  return {
    source: "demo",
    notice:
      notice ??
      "Showing clearly labeled demo Stonk Pools (set CG_PRO_API_KEY on the server for live CoinGecko megafilter discovery).",
    scannedAtIso: new Date().toISOString(),
    pools
  };
}

export interface FetchStonkPoolsOptions {
  client?: CoinGeckoClient;
  demo?: boolean;
}

export async function fetchStonkPools(
  options: FetchStonkPoolsOptions = {}
): Promise<StonkPoolsScanResult> {
  if (options.demo) {
    return buildDemoStonkPools();
  }

  const envKey = (process.env.CG_PRO_API_KEY ?? "").trim();
  const hasRealEnvKey = Boolean(envKey) && envKey !== "your_coingecko_analyst_api_key_here";

  if (!options.client && !hasRealEnvKey) {
    return buildDemoStonkPools(
      "CG_PRO_API_KEY is not configured on the server; displaying labeled demo Stonk Pool fixtures."
    );
  }

  const client = options.client ?? createCoinGeckoClient({ apiKey: envKey });
  // FL-002: client.getStonkPools strictly omits checks=no_honeypot on Solana
  const response = await client.getStonkPools({
    dexes: ["meteora-damm-v2", "pumpswap"]
  });

  const pools = (response.data ?? [])
    .map(normalizeMegafilterPool)
    .filter((p): p is StonkPoolItem => p !== null);

  return {
    source: "live",
    scannedAtIso: new Date().toISOString(),
    pools
  };
}
