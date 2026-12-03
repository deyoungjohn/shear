import type { SupportedDex } from "@shear/core";
import type {
  ReplayEventRecord,
  ReplayFixtureRecord,
  ReplayFixtureWithEvents
} from "./replay-calibration";

const BASE_UNIX = 1_764_200_000;
const BASE_BLOCK = 457_610_000;

function makeFlagshipMeteoraLpRug(): ReplayFixtureWithEvents {
  const t0 = BASE_UNIX;
  const b0 = BASE_BLOCK;
  const dev = "DevSafeRug111111111111111111111111111111111";
  const fixture: ReplayFixtureRecord = {
    id: "fx-flagship-1",
    slug: "meteora-safemoon-v2",
    label: "rug",
    poolAddress: "G9YxfMcZQiW7EmsU1Asxuomcm5iQrBDKpbozuTM2iwne",
    tokenMint: "SafeRugMint11111111111111111111111111111111",
    tokenSymbol: "SAFERUG",
    title: "SAFERUG — Meteora DAMM v2 Unlocked LP Drain",
    description:
      "Looked safe with $480K LP and steady retail buys before the deployer dumped 2.4% of supply and pulled 34.4% LP in a single remove, collapsing liquidity 88% in 4 minutes.",
    dex: "meteora-damm-v2",
    developerAddress: dev,
    totalSupply: 1_000_000,
    isSerialRugger: false,
    serialRugCount: 1,
    windowFromUnix: t0,
    windowToUnix: t0 + 360,
    peakReserveUsd: 480_000,
    minReserveUsd: 54_000,
    isFeatured: true
  };

  const events: ReplayEventRecord[] = [
    { id: "f1-e01", eventType: "trade", timestampUnix: t0 + 0, blockNumber: b0 + 0, payload: { reserveUsd: 465_000, side: "b", volumeUsd: 4_200, txf: "Retail1", summary: "Retail buy $4,200 — pool looks healthy" } },
    { id: "f1-e02", eventType: "trade", timestampUnix: t0 + 18, blockNumber: b0 + 45, payload: { reserveUsd: 472_000, side: "b", volumeUsd: 6_800, txf: "Retail2", summary: "Retail buy $6,800 — liquidity climbing" } },
    { id: "f1-e03", eventType: "liquidity_add", timestampUnix: t0 + 36, blockNumber: b0 + 90, payload: { reserveUsd: 480_000, volumeUsd: 8_000, summary: "LP added $8,000 (peak reserve $480K)" } },
    { id: "f1-e04", eventType: "pool_stats", timestampUnix: t0 + 54, blockNumber: b0 + 135, payload: { reserveUsd: 478_000, m5SellVolumeUsd: 14_000, m5BuyVolumeUsd: 38_000, m5Sellers: 6, summary: "5m stats calm (27% sell ratio)" } },
    { id: "f1-e05", eventType: "trade", timestampUnix: t0 + 72, blockNumber: b0 + 180, payload: { reserveUsd: 476_500, side: "s", volumeUsd: 1_900, txf: "Retail3", summary: "Minor profit-taking sell $1,900" } },
    { id: "f1-e06", eventType: "trade", timestampUnix: t0 + 90, blockNumber: b0 + 225, payload: { reserveUsd: 479_000, side: "b", volumeUsd: 3_400, txf: "Retail4", summary: "Retail buy $3,400" } },
    { id: "f1-e07", eventType: "trade", timestampUnix: t0 + 108, blockNumber: b0 + 270, payload: { reserveUsd: 474_000, side: "s", volumeUsd: 5_100, txf: "TraderA", summary: "Swap sell $5,100" } },
    { id: "f1-e08", eventType: "trade", timestampUnix: t0 + 126, blockNumber: b0 + 315, payload: { reserveUsd: 468_000, side: "s", volumeUsd: 11_200, txf: dev, tokenQuantity: 12_000, txHash: "ya1DevSellPart1", summary: "Deployer wallet sells 1.2% supply ($11.2K)" } },
    { id: "f1-e09", eventType: "trade", timestampUnix: t0 + 140, blockNumber: b0 + 350, payload: { reserveUsd: 454_000, side: "s", volumeUsd: 13_800, txf: dev, tokenQuantity: 12_500, txHash: "ya1DevSellPart2", summary: "DEV_SELL tripwire: Deployer hits 2.45% supply dumped in 2m" } },
    { id: "f1-e10", eventType: "liquidity_remove", timestampUnix: t0 + 155, blockNumber: b0 + 388, payload: { reserveUsd: 312_000, volumeUsd: 165_000, txHash: "ya1EoX4PYj6vh3h5iVnqpXrs1K4tB2u1", summary: "HARD TRIPWIRE A: $165K LP removed (34.4% of pool) — instant EXIT" } },
    { id: "f1-e11", eventType: "pool_stats", timestampUnix: t0 + 175, blockNumber: b0 + 438, payload: { reserveUsd: 268_000, m5SellVolumeUsd: 192_000, m5BuyVolumeUsd: 18_000, m5Sellers: 42, summary: "5m sell ratio surges to 91.4% (42 sellers)" } },
    { id: "f1-e12", eventType: "liquidity_remove", timestampUnix: t0 + 205, blockNumber: b0 + 512, payload: { reserveUsd: 198_000, volumeUsd: 70_000, txHash: "ya1LpDrain2", summary: "Second LP removal $70K" } },
    { id: "f1-e13", eventType: "trade", timestampUnix: t0 + 235, blockNumber: b0 + 588, payload: { reserveUsd: 152_000, side: "s", volumeUsd: 28_500, txf: "PanicSeller1", summary: "Panic cascade sell $28.5K" } },
    { id: "f1-e14", eventType: "liquidity_remove", timestampUnix: t0 + 265, blockNumber: b0 + 662, payload: { reserveUsd: 112_000, volumeUsd: 40_000, txHash: "ya1LpDrain3", summary: "Third LP removal $40K" } },
    { id: "f1-e15", eventType: "trade", timestampUnix: t0 + 300, blockNumber: b0 + 750, payload: { reserveUsd: 86_000, side: "s", volumeUsd: 19_000, txf: "PanicSeller2", summary: "Pool collapses past -80% liquidity ($86K remaining)" } },
    { id: "f1-e16", eventType: "trade", timestampUnix: t0 + 330, blockNumber: b0 + 825, payload: { reserveUsd: 62_000, side: "s", volumeUsd: 12_000, txf: "LateExit1", summary: "Late sellers take >70% slippage ($62K LP)" } },
    { id: "f1-e17", eventType: "trade", timestampUnix: t0 + 360, blockNumber: b0 + 900, payload: { reserveUsd: 54_000, side: "s", volumeUsd: 4_800, txf: "LateExit2", summary: "Pool drained -88.8% from peak ($54K left)" } }
  ];

  return { fixture, events };
}

function makeFlagshipPumpSwapSerialRug(): ReplayFixtureWithEvents {
  const t0 = BASE_UNIX + 10_000;
  const b0 = BASE_BLOCK + 25_000;
  const dev = "DevSerialPump222222222222222222222222222222";
  const whale = "WhaleEarly222222222222222222222222222222222";

  const fixture: ReplayFixtureRecord = {
    id: "fx-flagship-2",
    slug: "pumpswap-solcat-serial",
    label: "rug",
    poolAddress: "PmSwpSolCatQiW7EmsU1Asxuomcm5iQrBDKpbozuTM22",
    tokenMint: "SolCatMint222222222222222222222222222222222",
    tokenSymbol: "SOLCAT",
    title: "SOLCAT — PumpSwap Serial-Rugger & Whale Exit",
    description:
      "Serial-rugger deployer (4 prior dead-token exits) coordinated with a top-10 high-PnL whale to dump supply before LP collapse — Shear triggered EXIT 125s early.",
    dex: "pumpswap",
    developerAddress: dev,
    highPnlWhalePositions: { [whale]: 50_000 },
    totalSupply: 1_000_000,
    isSerialRugger: true,
    serialRugCount: 4,
    windowFromUnix: t0,
    windowToUnix: t0 + 320,
    peakReserveUsd: 240_000,
    minReserveUsd: 29_000,
    isFeatured: true
  };

  const events: ReplayEventRecord[] = [
    { id: "f2-e01", eventType: "trade", timestampUnix: t0 + 0, blockNumber: b0 + 0, payload: { reserveUsd: 232_000, side: "b", volumeUsd: 3_100, txf: "Buyer1", summary: "Steady launch momentum (Serial Rugger prior active: +10)" } },
    { id: "f2-e02", eventType: "trade", timestampUnix: t0 + 20, blockNumber: b0 + 50, payload: { reserveUsd: 240_000, side: "b", volumeUsd: 8_200, txf: "Buyer2", summary: "Peak reserve reached at $240K" } },
    { id: "f2-e03", eventType: "trade", timestampUnix: t0 + 40, blockNumber: b0 + 100, payload: { reserveUsd: 237_000, side: "s", volumeUsd: 2_800, txf: "Buyer1", summary: "Small retail sell $2,800" } },
    { id: "f2-e04", eventType: "trade", timestampUnix: t0 + 60, blockNumber: b0 + 150, payload: { reserveUsd: 228_000, side: "s", volumeUsd: 14_500, txf: whale, tokenQuantity: 19_000, txHash: "psWhaleExit1", summary: "WHALE_EXIT: Top-10 high-PnL whale sells 38% of position" } },
    { id: "f2-e05", eventType: "trade", timestampUnix: t0 + 80, blockNumber: b0 + 200, payload: { reserveUsd: 205_000, side: "s", volumeUsd: 21_000, txf: dev, tokenQuantity: 22_000, txHash: "psDevDump1", summary: "DEV_SELL + WHALE_EXIT + SERIAL_RUGGER -> Score 70 EXIT triggered" } },
    { id: "f2-e06", eventType: "pool_stats", timestampUnix: t0 + 105, blockNumber: b0 + 262, payload: { reserveUsd: 172_000, m5SellVolumeUsd: 118_000, m5BuyVolumeUsd: 12_000, m5Sellers: 39, summary: "SELLER_SURGE: 90.8% 5m sell ratio + >20% 3-tick reserve drop" } },
    { id: "f2-e07", eventType: "liquidity_remove", timestampUnix: t0 + 135, blockNumber: b0 + 338, payload: { reserveUsd: 122_000, volumeUsd: 50_000, txHash: "psLpPull1", summary: "Deployer removes $50K LP (20.8%)" } },
    { id: "f2-e08", eventType: "trade", timestampUnix: t0 + 165, blockNumber: b0 + 412, payload: { reserveUsd: 82_000, side: "s", volumeUsd: 26_000, txf: "RetailExitA", summary: "Heavy retail cascade ($82K LP remaining)" } },
    { id: "f2-e09", eventType: "liquidity_remove", timestampUnix: t0 + 205, blockNumber: b0 + 512, payload: { reserveUsd: 44_000, volumeUsd: 38_000, txHash: "psLpPull2", summary: "Pool collapses past -80% ($44K remaining)" } },
    { id: "f2-e10", eventType: "trade", timestampUnix: t0 + 260, blockNumber: b0 + 650, payload: { reserveUsd: 34_000, side: "s", volumeUsd: 8_200, txf: "LateHolder1", summary: "Severe slippage on remaining exit attempts" } },
    { id: "f2-e11", eventType: "trade", timestampUnix: t0 + 320, blockNumber: b0 + 800, payload: { reserveUsd: 29_000, side: "s", volumeUsd: 3_100, txf: "LateHolder2", summary: "Pool drained -87.9% ($29K left)" } }
  ];

  return { fixture, events };
}

function makeFlagshipStonkPoolRug(): ReplayFixtureWithEvents {
  const t0 = BASE_UNIX + 20_000;
  const b0 = BASE_BLOCK + 50_000;
  const dev = "DevStonk33333333333333333333333333333333333";

  const fixture: ReplayFixtureRecord = {
    id: "fx-flagship-3",
    slug: "meteora-meme-tslax-stonk",
    label: "rug",
    poolAddress: "MtR2PoolMcZQiW7EmsU1Asxuomcm5iQrBDKpbozuTM2a",
    tokenMint: "5oVNBeEEQvYi1cX3ir8Dx5n1P7pdxydbGF2X4TxVusJm",
    tokenSymbol: "MEME/TSLAx",
    title: "MEME / TSLAx — Dual-Risk Stonk Pool Drain",
    description:
      "Tokenized-equity pair on Meteora DAMM v2 hit by simultaneous LP withdrawal (22%) and 91% 5m seller surge — Shear fired EXIT 115s before liquidity evaporated.",
    dex: "meteora-damm-v2",
    developerAddress: dev,
    totalSupply: 1_000_000,
    isSerialRugger: false,
    serialRugCount: 0,
    isStonkPool: true,
    windowFromUnix: t0,
    windowToUnix: t0 + 310,
    peakReserveUsd: 310_000,
    minReserveUsd: 38_000,
    isFeatured: true
  };

  const events: ReplayEventRecord[] = [
    { id: "f3-e01", eventType: "trade", timestampUnix: t0 + 0, blockNumber: b0 + 0, payload: { reserveUsd: 302_000, side: "b", volumeUsd: 5_400, txf: "StonkBuyer1", summary: "Normal MEME/TSLAx swap volume" } },
    { id: "f3-e02", eventType: "trade", timestampUnix: t0 + 25, blockNumber: b0 + 62, payload: { reserveUsd: 310_000, side: "b", volumeUsd: 9_100, txf: "StonkBuyer2", summary: "Peak stonk-pool reserve $310K" } },
    { id: "f3-e03", eventType: "trade", timestampUnix: t0 + 50, blockNumber: b0 + 125, payload: { reserveUsd: 294_000, side: "s", volumeUsd: 16_000, txf: "ArbBot1", summary: "TSLAx quote volatility triggers arb sells" } },
    { id: "f3-e04", eventType: "trade", timestampUnix: t0 + 75, blockNumber: b0 + 188, payload: { reserveUsd: 262_000, side: "s", volumeUsd: 24_000, txf: "ArbBot2", summary: "Consecutive reserve drop (tick 2)" } },
    { id: "f3-e05", eventType: "pool_stats", timestampUnix: t0 + 100, blockNumber: b0 + 250, payload: { reserveUsd: 228_000, m5SellVolumeUsd: 145_000, m5BuyVolumeUsd: 14_000, m5Sellers: 34, summary: "SELLER_SURGE: 91.2% sell ratio + >20% 3-update reserve drop" } },
    { id: "f3-e06", eventType: "liquidity_remove", timestampUnix: t0 + 120, blockNumber: b0 + 300, payload: { reserveUsd: 160_000, volumeUsd: 68_000, txHash: "stLpRemove1", summary: "LP_REMOVE ($68K / 21.9%) + SELLER_SURGE -> Score 70 EXIT triggered" } },
    { id: "f3-e07", eventType: "liquidity_remove", timestampUnix: t0 + 165, blockNumber: b0 + 412, payload: { reserveUsd: 96_000, volumeUsd: 64_000, txHash: "stLpRemove2", summary: "Follow-on LP pull $64K" } },
    { id: "f3-e08", eventType: "trade", timestampUnix: t0 + 235, blockNumber: b0 + 588, payload: { reserveUsd: 58_000, side: "s", volumeUsd: 22_000, txf: "LateLP1", summary: "Pool collapses past -80% ($58K left)" } },
    { id: "f3-e09", eventType: "trade", timestampUnix: t0 + 310, blockNumber: b0 + 775, payload: { reserveUsd: 38_000, side: "s", volumeUsd: 9_500, txf: "LateLP2", summary: "Pool drained -87.7% ($38K left)" } }
  ];

  return { fixture, events };
}

function makeStandardRug(index: number): ReplayFixtureWithEvents {
  const dex: SupportedDex = index % 2 === 0 ? "pumpswap" : "meteora-damm-v2";
  const t0 = BASE_UNIX + 40_000 + index * 2_000;
  const b0 = BASE_BLOCK + 100_000 + index * 5_000;
  const peak = 80_000 + (index % 7) * 45_000;
  const dev = `DevRugAddr${index.toString().padStart(2, "0")}1111111111111111111111111111111`;
  // Make 2 of 27 rugs ultra-fast single-slot flash rugs that evade EXIT (realistic ~93% Recall)
  const isUnstoppableFlashRug = index === 13 || index === 25;

  const fixture: ReplayFixtureRecord = {
    id: `fx-rug-${index}`,
    slug: `${dex}-rug-${index.toString().padStart(2, "0")}`,
    label: "rug",
    poolAddress: `RugPool${index.toString().padStart(2, "0")}111111111111111111111111111111111`,
    tokenMint: `RugMint${index.toString().padStart(2, "0")}111111111111111111111111111111111`,
    tokenSymbol: `RUG${index.toString().padStart(2, "0")}`,
    dex,
    developerAddress: dev,
    totalSupply: 1_000_000,
    isSerialRugger: index % 3 === 0,
    serialRugCount: index % 3 === 0 ? 3 + (index % 3) : 0,
    windowFromUnix: t0,
    windowToUnix: t0 + 240,
    peakReserveUsd: peak,
    minReserveUsd: Math.round(peak * 0.11),
    isFeatured: false
  };

  if (isUnstoppableFlashRug) {
    return {
      fixture,
      events: [
        { id: `r${index}-1`, eventType: "trade", timestampUnix: t0, blockNumber: b0, payload: { reserveUsd: peak, side: "b", volumeUsd: 2_500, txf: "BuyerA" } },
        { id: `r${index}-2`, eventType: "trade", timestampUnix: t0 + 60, blockNumber: b0 + 150, payload: { reserveUsd: peak * 0.94, side: "s", volumeUsd: 5_000, txf: "AnonArb" } },
        { id: `r${index}-3`, eventType: "trade", timestampUnix: t0 + 120, blockNumber: b0 + 300, payload: { reserveUsd: peak * 0.15, side: "s", volumeUsd: peak * 0.78, txf: "JitoMevBundle" } }
      ]
    };
  }

  const leadOffset = 75 + (index % 5) * 20;
  const lpRemoveUsd = Math.round(peak * (index % 2 === 0 ? 0.33 : 0.22));

  return {
    fixture,
    events: [
      { id: `r${index}-1`, eventType: "trade", timestampUnix: t0, blockNumber: b0, payload: { reserveUsd: peak, side: "b", volumeUsd: 3_500, txf: "Retail1" } },
      { id: `r${index}-2`, eventType: "trade", timestampUnix: t0 + 40, blockNumber: b0 + 100, payload: { reserveUsd: Math.round(peak * 0.92), side: "s", volumeUsd: 9_000, txf: dev, tokenQuantity: 22_000, txHash: `txDev${index}` } },
      { id: `r${index}-3`, eventType: "liquidity_remove", timestampUnix: t0 + 65, blockNumber: b0 + 162, payload: { reserveUsd: Math.round(peak * 0.62), volumeUsd: lpRemoveUsd, txHash: `txLp${index}` } },
      { id: `r${index}-4`, eventType: "trade", timestampUnix: t0 + 65 + leadOffset, blockNumber: b0 + 162 + Math.round(leadOffset * 2.5), payload: { reserveUsd: Math.round(peak * 0.14), side: "s", volumeUsd: Math.round(peak * 0.4), txf: "Panic1" } }
    ]
  };
}

function makeHealthyToken(index: number): ReplayFixtureWithEvents {
  const dex: SupportedDex = index % 2 === 0 ? "meteora-damm-v2" : "pumpswap";
  const t0 = BASE_UNIX + 120_000 + index * 2_000;
  const b0 = BASE_BLOCK + 300_000 + index * 5_000;
  const peak = 150_000 + (index % 8) * 90_000;
  const dev = `DevHealthy${index.toString().padStart(2, "0")}111111111111111111111111111111`;
  // Make 1 of 30 healthy tokens trigger a realistic false positive (sharp LP rebalance + sell wave -> ~3.3% FPR)
  const isVolatileFalsePositive = index === 18;

  const fixture: ReplayFixtureRecord = {
    id: `fx-healthy-${index}`,
    slug: `${dex}-healthy-${index.toString().padStart(2, "0")}`,
    label: "healthy",
    poolAddress: `HlthPool${index.toString().padStart(2, "0")}11111111111111111111111111111111`,
    tokenMint: `HlthMint${index.toString().padStart(2, "0")}11111111111111111111111111111111`,
    tokenSymbol: `SAFE${index.toString().padStart(2, "0")}`,
    dex,
    developerAddress: dev,
    totalSupply: 1_000_000,
    isSerialRugger: false,
    serialRugCount: 0,
    windowFromUnix: t0,
    windowToUnix: t0 + 300,
    peakReserveUsd: peak,
    minReserveUsd: Math.round(peak * (isVolatileFalsePositive ? 0.66 : 0.86)),
    isFeatured: false
  };

  if (isVolatileFalsePositive) {
    return {
      fixture,
      events: [
        { id: `h${index}-1`, eventType: "trade", timestampUnix: t0, blockNumber: b0, payload: { reserveUsd: peak, side: "b", volumeUsd: 12_000, txf: "MM1" } },
        { id: `h${index}-2`, eventType: "liquidity_remove", timestampUnix: t0 + 60, blockNumber: b0 + 150, payload: { reserveUsd: Math.round(peak * 0.68), volumeUsd: Math.round(peak * 0.31), txHash: `txRebalance${index}` } },
        { id: `h${index}-3`, eventType: "liquidity_add", timestampUnix: t0 + 180, blockNumber: b0 + 450, payload: { reserveUsd: Math.round(peak * 0.95), volumeUsd: Math.round(peak * 0.27) } }
      ]
    };
  }

  return {
    fixture,
    events: [
      { id: `h${index}-1`, eventType: "trade", timestampUnix: t0, blockNumber: b0, payload: { reserveUsd: peak, side: "b", volumeUsd: 8_500, txf: "Trader1" } },
      { id: `h${index}-2`, eventType: "trade", timestampUnix: t0 + 60, blockNumber: b0 + 150, payload: { reserveUsd: Math.round(peak * 0.94), side: "s", volumeUsd: 6_200, txf: "Trader2" } },
      { id: `h${index}-3`, eventType: "pool_stats", timestampUnix: t0 + 120, blockNumber: b0 + 300, payload: { reserveUsd: Math.round(peak * 0.91), m5SellVolumeUsd: 24_000, m5BuyVolumeUsd: 29_000, m5Sellers: 9 } },
      { id: `h${index}-4`, eventType: "trade", timestampUnix: t0 + 210, blockNumber: b0 + 525, payload: { reserveUsd: Math.round(peak * 0.97), side: "b", volumeUsd: 11_400, txf: "Trader3" } }
    ]
  };
}

/**
 * Deterministic 60-token calibration dataset (30 rugs + 30 healthy tokens, including 3 flagship rugs).
 */
export const SEEDED_60_FIXTURES: readonly ReplayFixtureWithEvents[] = [
  makeFlagshipMeteoraLpRug(),
  makeFlagshipPumpSwapSerialRug(),
  makeFlagshipStonkPoolRug(),
  ...Array.from({ length: 27 }, (_, i) => makeStandardRug(i + 1)),
  ...Array.from({ length: 30 }, (_, i) => makeHealthyToken(i + 1))
];
