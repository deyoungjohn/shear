import {
  createCoinGeckoClient,
  type CoinGeckoClient,
  type TopHoldersResponse,
  type WalletBalanceItem,
  type WalletPnlResponse
} from "@shear/cg";
import { isSupportedDex, type SupportedDex } from "@shear/core";
import { isValidSolanaAddress } from "./validation";

export const DEMO_WALLET_ADDRESS = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const MAX_HOLDINGS_PER_SCAN = 15;
const SCAN_CONCURRENCY = 5;
const MIN_DUST_USD = 0.01;
const SERIAL_RUG_THRESHOLD = 3;
const HIGH_PNL_WHALE_USD = 10_000;

export type StaticRiskLevel = "high" | "medium" | "low";

export interface WalletHoldingRisk {
  tokenMint: string;
  symbol: string;
  name: string;
  balance: number;
  valueUsd: number;
  poolAddress: string;
  dex: string;
  isSupportedDex: boolean;
  supportedDex: SupportedDex | null;
  reserveUsd: number;
  developerAddress: string | null;
  developerHoldingPct: number | null;
  isSerialRugger: boolean;
  serialRugCount: number;
  top10ConcentrationPct: number | null;
  highPnlWhaleCount: number;
  gtVerified: boolean | null;
  isHoneypot: boolean | null;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  isStonkPool: boolean;
  riskLevel: StaticRiskLevel;
  riskFlags: string[];
}

export interface WalletScanResult {
  walletAddress: string;
  source: "live" | "demo";
  notice?: string;
  scannedAtIso: string;
  totalValueUsd: number;
  supportedPoolCount: number;
  highRiskCount: number;
  holdings: WalletHoldingRisk[];
}

export interface DeveloperPnlAnalysis {
  isSerialRugger: boolean;
  serialRugCount: number;
  realizedProfitUsd: number | null;
}

export interface TopHoldersAnalysis {
  top10ConcentrationPct: number | null;
  highPnlWhaleCount: number;
}

function toFiniteNumber(val: unknown): number | null {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string" && val.trim() !== "") {
    const parsed = Number(val);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function analyzeDeveloperPnl(pnl: WalletPnlResponse | null): DeveloperPnlAnalysis {
  if (!pnl || !pnl.data || typeof pnl.data !== "object") {
    return { isSerialRugger: false, serialRugCount: 0, realizedProfitUsd: null };
  }

  const data = pnl.data as Record<string, unknown>;
  const realizedProfitUsd =
    toFiniteNumber(data.realized_pnl_usd) ??
    toFiniteNumber(data.total_realized_profit_usd) ??
    null;

  // Direct counter if provided by CoinGecko PnL summary
  const explicitDeadProfitCount =
    toFiniteNumber(data.profitable_dead_tokens) ??
    toFiniteNumber(data.dead_tokens_profit_count);
  if (explicitDeadProfitCount !== null) {
    const count = Math.max(0, Math.floor(explicitDeadProfitCount));
    return {
      isSerialRugger: count >= SERIAL_RUG_THRESHOLD,
      serialRugCount: count,
      realizedProfitUsd
    };
  }

  // Otherwise inspect per-token PnL breakdown for profitable exits on dead/illiquid tokens
  const tokens = Array.isArray(data.tokens) ? data.tokens : [];
  let count = 0;
  for (const item of tokens) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const realized = toFiniteNumber(rec.realized_pnl_usd) ?? 0;
    const reserve = toFiniteNumber(rec.reserve_in_usd) ?? toFiniteNumber(rec.liquidity_usd);
    const isDead =
      rec.is_dead === true ||
      rec.is_illiquid === true ||
      (reserve !== null && reserve < 1_000);

    if (realized > 0 && isDead) {
      count += 1;
    }
  }

  return {
    isSerialRugger: count >= SERIAL_RUG_THRESHOLD,
    serialRugCount: count,
    realizedProfitUsd
  };
}

export function computeTop10Concentration(
  holdersResp: TopHoldersResponse | null
): TopHoldersAnalysis {
  const holders = holdersResp?.data?.attributes?.holders;
  if (!Array.isArray(holders) || holders.length === 0) {
    return { top10ConcentrationPct: null, highPnlWhaleCount: 0 };
  }

  const top10 = holders.slice(0, 10);
  let sumPct = 0;
  let pctFound = false;
  let highPnlWhaleCount = 0;

  for (const h of top10) {
    const pct = toFiniteNumber(h.percentage);
    if (pct !== null) {
      sumPct += pct;
      pctFound = true;
    }
    const unrealized = toFiniteNumber(h.unrealized_pnl_usd);
    if (unrealized !== null && unrealized >= HIGH_PNL_WHALE_USD) {
      highPnlWhaleCount += 1;
    }
  }

  return {
    top10ConcentrationPct: pctFound ? Number(Math.min(100, sumPct).toFixed(2)) : null,
    highPnlWhaleCount
  };
}

function detectStonkPool(item: WalletBalanceItem): boolean {
  if (item.is_stonk_pool === true) return true;
  const text = `${item.symbol ?? ""} ${item.name ?? ""} ${String(item.quote_symbol ?? "")}`;
  return /\b(TSLAx|NVDAx|AAPLx|AMZNx|MSFTx|METAx|GOOGLx|SPYx|QQQx|COINx)\b/i.test(text);
}

function classifyStaticRisk(holding: Omit<WalletHoldingRisk, "riskLevel" | "riskFlags">): {
  riskLevel: StaticRiskLevel;
  riskFlags: string[];
} {
  const flags: string[] = [];

  if (holding.isHoneypot === true) flags.push("Honeypot flagged");
  if (holding.isSerialRugger) flags.push(`Serial rugger (${holding.serialRugCount} prior exits)`);
  if (holding.developerHoldingPct !== null && holding.developerHoldingPct >= 5) {
    flags.push(`High dev holding (${holding.developerHoldingPct.toFixed(1)}%)`);
  }
  if (holding.top10ConcentrationPct !== null && holding.top10ConcentrationPct >= 40) {
    flags.push(`Concentrated top-10 (${holding.top10ConcentrationPct.toFixed(1)}%)`);
  }
  if (holding.mintAuthority) flags.push("Mint authority enabled");
  if (holding.freezeAuthority) flags.push("Freeze authority enabled");
  if (holding.isStonkPool) flags.push("Stonk pool dual volatility");
  if (holding.reserveUsd > 0 && holding.reserveUsd < 25_000) flags.push("Shallow LP (<$25k)");

  const isHigh =
    holding.isHoneypot === true ||
    holding.isSerialRugger ||
    (holding.developerHoldingPct !== null && holding.developerHoldingPct >= 10) ||
    (holding.top10ConcentrationPct !== null && holding.top10ConcentrationPct >= 60);

  const isMedium = !isHigh && flags.length > 0;

  return {
    riskLevel: isHigh ? "high" : isMedium ? "medium" : "low",
    riskFlags: flags
  };
}

export function buildDemoWalletScan(walletAddress: string, notice?: string): WalletScanResult {
  const rawHoldings: Array<Omit<WalletHoldingRisk, "riskLevel" | "riskFlags">> = [
    {
      tokenMint: "9vMJfxuKxXBoEa7rM12mYLMwTacLMLDJqHozw96WQL8i",
      symbol: "RUGZ",
      name: "Rugzilla Pump",
      balance: 1_450_000,
      valueUsd: 2_840.5,
      poolAddress: "G9YxfMcZQiW7EmsU1Asxuomcm5iQrBDKpbozuTM2iwne",
      dex: "pumpswap",
      isSupportedDex: true,
      supportedDex: "pumpswap",
      reserveUsd: 18_400,
      developerAddress: "DevRug1111111111111111111111111111111111111",
      developerHoldingPct: 14.2,
      isSerialRugger: true,
      serialRugCount: 4,
      top10ConcentrationPct: 68.4,
      highPnlWhaleCount: 3,
      gtVerified: false,
      isHoneypot: false,
      mintAuthority: null,
      freezeAuthority: "FrzAuth11111111111111111111111111111111111",
      isStonkPool: false
    },
    {
      tokenMint: "5oVNBeEEQvYi1cX3ir8Dx5n1P7pdxydbGF2X4TxVusJm",
      symbol: "MEME/TSLAx",
      name: "CyberMeme Stonk Pool",
      balance: 42_000,
      valueUsd: 4_120.0,
      poolAddress: "MtR2PoolMcZQiW7EmsU1Asxuomcm5iQrBDKpbozuTM2a",
      dex: "meteora-damm-v2",
      isSupportedDex: true,
      supportedDex: "meteora-damm-v2",
      reserveUsd: 142_500,
      developerAddress: "DevStonk22222222222222222222222222222222222",
      developerHoldingPct: 6.1,
      isSerialRugger: false,
      serialRugCount: 1,
      top10ConcentrationPct: 44.2,
      highPnlWhaleCount: 2,
      gtVerified: true,
      isHoneypot: false,
      mintAuthority: null,
      freezeAuthority: null,
      isStonkPool: true
    },
    {
      tokenMint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
      symbol: "BONK",
      name: "Bonk",
      balance: 85_000_000,
      valueUsd: 1_950.25,
      poolAddress: "PmSwpBonkZQiW7EmsU1Asxuomcm5iQrBDKpbozuTM2bn",
      dex: "pumpswap",
      isSupportedDex: true,
      supportedDex: "pumpswap",
      reserveUsd: 1_850_000,
      developerAddress: null,
      developerHoldingPct: 0.4,
      isSerialRugger: false,
      serialRugCount: 0,
      top10ConcentrationPct: 21.5,
      highPnlWhaleCount: 1,
      gtVerified: true,
      isHoneypot: false,
      mintAuthority: null,
      freezeAuthority: null,
      isStonkPool: false
    },
    {
      tokenMint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm",
      symbol: "WIF",
      name: "dogwifhat",
      balance: 320,
      valueUsd: 896.0,
      poolAddress: "RaydiumPool11111111111111111111111111111111",
      dex: "raydium",
      isSupportedDex: false,
      supportedDex: null,
      reserveUsd: 4_200_000,
      developerAddress: null,
      developerHoldingPct: 0.0,
      isSerialRugger: false,
      serialRugCount: 0,
      top10ConcentrationPct: 19.8,
      highPnlWhaleCount: 0,
      gtVerified: true,
      isHoneypot: false,
      mintAuthority: null,
      freezeAuthority: null,
      isStonkPool: false
    }
  ];

  const holdings: WalletHoldingRisk[] = rawHoldings.map((h) => ({
    ...h,
    ...classifyStaticRisk(h)
  }));

  return {
    walletAddress,
    source: "demo",
    notice:
      notice ??
      "Showing clearly labeled demo fixture holdings (set CG_PRO_API_KEY on the server for live CoinGecko Analyst API scans).",
    scannedAtIso: new Date().toISOString(),
    totalValueUsd: Number(holdings.reduce((sum, h) => sum + h.valueUsd, 0).toFixed(2)),
    supportedPoolCount: holdings.filter((h) => h.isSupportedDex).length,
    highRiskCount: holdings.filter((h) => h.riskLevel === "high").length,
    holdings
  };
}

async function mapWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;

  async function worker() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await fn(items[idx]!);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

export interface ScanWalletOptions {
  client?: CoinGeckoClient;
  demo?: boolean;
}

export async function scanWalletHoldings(
  walletAddress: string,
  options: ScanWalletOptions = {}
): Promise<WalletScanResult> {
  const normalizedWallet = walletAddress.trim();
  if (!isValidSolanaAddress(normalizedWallet)) {
    throw new Error("Invalid Solana wallet address (expected 32–44 base58 characters).");
  }

  if (options.demo) {
    return buildDemoWalletScan(normalizedWallet);
  }

  const envKey = (process.env.CG_PRO_API_KEY ?? "").trim();
  const hasRealEnvKey = Boolean(envKey) && envKey !== "your_coingecko_analyst_api_key_here";

  if (!options.client && !hasRealEnvKey) {
    return buildDemoWalletScan(
      normalizedWallet,
      "CG_PRO_API_KEY is not configured on the server; displaying labeled demo fixture data."
    );
  }

  const client = options.client ?? createCoinGeckoClient({ apiKey: envKey });
  const balancesResp = await client.getWalletBalances(normalizedWallet);
  const rawItems: WalletBalanceItem[] = Array.isArray(balancesResp.data) ? balancesResp.data : [];

  // Filter out zero-liquidity dust holdings and cap at top 15 by USD value
  const qualifying = rawItems
    .map((item) => ({
      item,
      valueUsd: toFiniteNumber(item.value_usd) ?? 0,
      reserveUsd: toFiniteNumber(item.reserve_in_usd) ?? 0,
      balance: toFiniteNumber(item.balance) ?? 0
    }))
    .filter(
      (entry) =>
        Boolean(entry.item.token_address) &&
        entry.reserveUsd > 0 &&
        entry.valueUsd >= MIN_DUST_USD
    )
    .sort((a, b) => b.valueUsd - a.valueUsd)
    .slice(0, MAX_HOLDINGS_PER_SCAN);

  const holdings = await mapWithConcurrency(qualifying, SCAN_CONCURRENCY, async (entry) => {
    const tokenMint = String(entry.item.token_address);
    const dexRaw = String(entry.item.dex ?? "unknown").trim().toLowerCase();
    const supported = isSupportedDex(dexRaw);
    const poolAddress = String(entry.item.pool_address ?? tokenMint);

    const [tokenInfoResp, topHoldersResp] = await Promise.all([
      client.getTokenInfo(tokenMint).catch(() => null),
      client.getTopHolders(tokenMint, { includePnlDetails: true }).catch(() => null)
    ]);

    const attrs = tokenInfoResp?.data?.attributes;
    const developerAddress =
      typeof attrs?.developer_address === "string" && attrs.developer_address.trim()
        ? attrs.developer_address.trim()
        : null;

    const devPnlResp = developerAddress
      ? await client.getWalletPnl(developerAddress).catch(() => null)
      : null;

    const devAnalysis = analyzeDeveloperPnl(devPnlResp);
    const holdersAnalysis = computeTop10Concentration(topHoldersResp);

    const base: Omit<WalletHoldingRisk, "riskLevel" | "riskFlags"> = {
      tokenMint,
      symbol: String(entry.item.symbol ?? attrs?.symbol ?? "UNKNOWN"),
      name: String(entry.item.name ?? attrs?.name ?? "Unknown Token"),
      balance: entry.balance,
      valueUsd: Number(entry.valueUsd.toFixed(2)),
      poolAddress,
      dex: dexRaw,
      isSupportedDex: supported,
      supportedDex: supported ? dexRaw : null,
      reserveUsd: entry.reserveUsd,
      developerAddress,
      developerHoldingPct: toFiniteNumber(attrs?.developer_holding_percentage),
      isSerialRugger: devAnalysis.isSerialRugger,
      serialRugCount: devAnalysis.serialRugCount,
      top10ConcentrationPct: holdersAnalysis.top10ConcentrationPct,
      highPnlWhaleCount: holdersAnalysis.highPnlWhaleCount,
      gtVerified: typeof attrs?.gt_verified === "boolean" ? attrs.gt_verified : null,
      isHoneypot: typeof attrs?.is_honeypot === "boolean" ? attrs.is_honeypot : null,
      mintAuthority: typeof attrs?.mint_authority === "string" ? attrs.mint_authority : null,
      freezeAuthority: typeof attrs?.freeze_authority === "string" ? attrs.freeze_authority : null,
      isStonkPool: detectStonkPool(entry.item)
    };

    return {
      ...base,
      ...classifyStaticRisk(base)
    };
  });

  return {
    walletAddress: normalizedWallet,
    source: "live",
    scannedAtIso: new Date().toISOString(),
    totalValueUsd: Number(holdings.reduce((sum, h) => sum + h.valueUsd, 0).toFixed(2)),
    supportedPoolCount: holdings.filter((h) => h.isSupportedDex).length,
    highRiskCount: holdings.filter((h) => h.riskLevel === "high").length,
    holdings
  };
}
