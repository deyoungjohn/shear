export const SUPPORTED_DEXES = ["pumpswap", "meteora-damm-v2"] as const;

export type SupportedDex = (typeof SUPPORTED_DEXES)[number];

export type GuardMode = "watch" | "ask" | "auto";

export type ExitTarget = "USDC" | "SOL";

export type RiskAction = "OK" | "WARN" | "EXIT";

export function isSupportedDex(dex: string): dex is SupportedDex {
  return (SUPPORTED_DEXES as readonly string[]).includes(dex);
}

export type RiskRuleName =
  | "LP_REMOVE"
  | "DEV_SELL"
  | "SELLER_SURGE"
  | "WHALE_EXIT"
  | "SERIAL_RUGGER";

export const DECAY_HALF_LIFE_MS = 180_000; // 3 minutes
export const LP_REMOVE_WINDOW_MS = 300_000; // 5 minutes
export const DEV_SELL_WINDOW_MS = 120_000; // 2 minutes

export const SIGNAL_WEIGHTS: Readonly<Record<RiskRuleName, number>> = {
  LP_REMOVE: 50,
  DEV_SELL: 45,
  SELLER_SURGE: 20,
  WHALE_EXIT: 15,
  SERIAL_RUGGER: 10
};

export const WARN_THRESHOLD = 40;
export const EXIT_THRESHOLD = 70;
export const INSTANT_EXIT_LP_REMOVE_PCT = 30;
export const DEFAULT_LP_REMOVE_THRESHOLD_PCT = 15;
export const DEV_SELL_SUPPLY_THRESHOLD = 0.015; // 1.5%
export const SELLER_SURGE_RATIO_THRESHOLD = 0.85;
export const SELLER_SURGE_RESERVE_DROP_PCT = 20;
export const WHALE_EXIT_POSITION_THRESHOLD = 0.25; // 25%
export const SERIAL_RUGGER_MIN_EXITS = 3;

export function decayFactor(ageMs: number): number {
  if (!Number.isFinite(ageMs) || ageMs <= 0) return 1;
  return Math.pow(0.5, ageMs / DECAY_HALF_LIFE_MS);
}

export interface RiskEngineConfig {
  lpRemoveThresholdPct?: number;
}

export interface PoolRiskSnapshot {
  poolAddress: string;
  dex: string;
  /** Baseline reserve USD (0 or missing handled safely without division by zero) */
  baselineReserveUsd: number;
  /** Current reserve USD */
  currentReserveUsd?: number;
  /** Cumulative LP removed in USD over rolling 5m window */
  lpRemovedUsd5m: number;
  /** Timestamp of most recent LP removal event (ms) */
  latestLpRemoveTimestampMs?: number | null;
  /** Fraction of total token supply sold by dev or top-10 non-LP holder in rolling 2m (e.g., 0.02 = 2%) */
  devSellSupplyFraction2m: number;
  /** Timestamp of most recent qualifying dev/top-10 sell (ms) */
  latestDevSellTimestampMs?: number | null;
  /** G5 5m sell USD volume */
  m5SellVolumeUsd: number;
  /** G5 5m buy USD volume */
  m5BuyVolumeUsd: number;
  /** Percentage reserve drop across 3 consecutive G1 updates (e.g., 22 = 22%) */
  reserveDropPct3Updates: number;
  /** Timestamp of most recent seller-surge observation (ms) */
  latestSellerSurgeTimestampMs?: number | null;
  /** Highest fraction of position sold by a tracked high-PnL top-10 whale (e.g., 0.30 = 30%) */
  whaleSellPositionFraction: number;
  /** Timestamp of most recent qualifying whale exit (ms) */
  latestWhaleExitTimestampMs?: number | null;
  /** Static serial-rugger flag from developer /pnl */
  isSerialRugger: boolean;
  /** Number of prior profitable dead/illiquid exits by developer */
  serialRugCount?: number;
  /** Optional trigger tx & block number for evidence/receipts */
  triggerTx?: string | null;
  blockNumber?: number | null;
}

export interface SignalContribution {
  rule: RiskRuleName;
  triggered: boolean;
  baseWeight: number;
  decay: number;
  effectiveScore: number;
}

export interface PoolRiskEvidence {
  lp_removed_usd_5m: number;
  lp_removed_pct_5m: number;
  reserve_drop_pct: number;
  reserve_drop_pct_3_updates: number;
  dev_sell_supply_pct_2m: number;
  m5_sell_ratio: number;
  whale_sell_position_pct: number;
  serial_rug_count: number;
  trigger_tx: string | null;
  block_number: number | null;
}

export interface PoolRiskEvaluation {
  poolAddress: string;
  dex: string;
  score: number;
  action: RiskAction;
  instantExitOverride: boolean;
  primaryRule: RiskRuleName | "HARD_TRIPWIRE_A_LP_REMOVE" | "NONE";
  triggeredRules: RiskRuleName[];
  breakdown: SignalContribution[];
  evidence: PoolRiskEvidence;
  evaluatedAtMs: number;
}

function safePct(numerator: number, denominator: number): number {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) {
    return 0;
  }
  return Math.max(0, (numerator / denominator) * 100);
}

function round2(n: number): number {
  return Number(n.toFixed(2));
}

/**
 * Pure, 100% deterministic Drain Velocity Score evaluator (Rule 5 & DEC-004).
 */
export function evaluatePoolRisk(
  snapshot: PoolRiskSnapshot,
  config: RiskEngineConfig = {},
  nowMs = Date.now()
): PoolRiskEvaluation {
  const lpThresholdPct = config.lpRemoveThresholdPct ?? DEFAULT_LP_REMOVE_THRESHOLD_PCT;

  const lpRemovedPct5m = safePct(snapshot.lpRemovedUsd5m, snapshot.baselineReserveUsd);
  const reserveDropPct =
    snapshot.currentReserveUsd !== undefined && snapshot.baselineReserveUsd > 0
      ? Math.max(
          0,
          ((snapshot.baselineReserveUsd - snapshot.currentReserveUsd) /
            snapshot.baselineReserveUsd) *
            100
        )
      : Math.max(0, snapshot.reserveDropPct3Updates);

  const m5TotalVol = Math.max(0, snapshot.m5SellVolumeUsd) + Math.max(0, snapshot.m5BuyVolumeUsd);
  const m5SellRatio = m5TotalVol > 0 ? Math.max(0, snapshot.m5SellVolumeUsd) / m5TotalVol : 0;

  // 1. Hard Tripwire A — LP_REMOVE (weight 50, instant EXIT override >= 30%)
  const lpRemoveTriggered = lpRemovedPct5m >= lpThresholdPct;
  const instantExitOverride = lpRemovedPct5m >= INSTANT_EXIT_LP_REMOVE_PCT;
  const lpDecay =
    lpRemoveTriggered && snapshot.latestLpRemoveTimestampMs != null
      ? decayFactor(nowMs - snapshot.latestLpRemoveTimestampMs)
      : lpRemoveTriggered
        ? 1
        : 0;
  const lpScore = lpRemoveTriggered ? SIGNAL_WEIGHTS.LP_REMOVE * lpDecay : 0;

  // 2. Hard Tripwire B — DEV_SELL (weight 45)
  const devSellTriggered = snapshot.devSellSupplyFraction2m > DEV_SELL_SUPPLY_THRESHOLD;
  const devDecay =
    devSellTriggered && snapshot.latestDevSellTimestampMs != null
      ? decayFactor(nowMs - snapshot.latestDevSellTimestampMs)
      : devSellTriggered
        ? 1
        : 0;
  const devScore = devSellTriggered ? SIGNAL_WEIGHTS.DEV_SELL * devDecay : 0;

  // 3. Composite Tripwire C — SELLER_SURGE (weight 20)
  const sellerSurgeTriggered =
    m5SellRatio > SELLER_SURGE_RATIO_THRESHOLD &&
    snapshot.reserveDropPct3Updates > SELLER_SURGE_RESERVE_DROP_PCT;
  const surgeDecay =
    sellerSurgeTriggered && snapshot.latestSellerSurgeTimestampMs != null
      ? decayFactor(nowMs - snapshot.latestSellerSurgeTimestampMs)
      : sellerSurgeTriggered
        ? 1
        : 0;
  const surgeScore = sellerSurgeTriggered ? SIGNAL_WEIGHTS.SELLER_SURGE * surgeDecay : 0;

  // 4. Whale Exit — WHALE_EXIT (weight 15)
  const whaleTriggered = snapshot.whaleSellPositionFraction > WHALE_EXIT_POSITION_THRESHOLD;
  const whaleDecay =
    whaleTriggered && snapshot.latestWhaleExitTimestampMs != null
      ? decayFactor(nowMs - snapshot.latestWhaleExitTimestampMs)
      : whaleTriggered
        ? 1
        : 0;
  const whaleScore = whaleTriggered ? SIGNAL_WEIGHTS.WHALE_EXIT * whaleDecay : 0;

  // 5. Serial-Rugger Prior — SERIAL_RUGGER (weight 10, static prior — does not time-decay)
  const serialRugCount = snapshot.serialRugCount ?? (snapshot.isSerialRugger ? SERIAL_RUGGER_MIN_EXITS : 0);
  const serialRuggerTriggered =
    snapshot.isSerialRugger || serialRugCount >= SERIAL_RUGGER_MIN_EXITS;
  const serialScore = serialRuggerTriggered ? SIGNAL_WEIGHTS.SERIAL_RUGGER : 0;

  const breakdown: SignalContribution[] = [
    {
      rule: "LP_REMOVE",
      triggered: lpRemoveTriggered,
      baseWeight: SIGNAL_WEIGHTS.LP_REMOVE,
      decay: round2(lpDecay),
      effectiveScore: round2(lpScore)
    },
    {
      rule: "DEV_SELL",
      triggered: devSellTriggered,
      baseWeight: SIGNAL_WEIGHTS.DEV_SELL,
      decay: round2(devDecay),
      effectiveScore: round2(devScore)
    },
    {
      rule: "SELLER_SURGE",
      triggered: sellerSurgeTriggered,
      baseWeight: SIGNAL_WEIGHTS.SELLER_SURGE,
      decay: round2(surgeDecay),
      effectiveScore: round2(surgeScore)
    },
    {
      rule: "WHALE_EXIT",
      triggered: whaleTriggered,
      baseWeight: SIGNAL_WEIGHTS.WHALE_EXIT,
      decay: round2(whaleDecay),
      effectiveScore: round2(whaleScore)
    },
    {
      rule: "SERIAL_RUGGER",
      triggered: serialRuggerTriggered,
      baseWeight: SIGNAL_WEIGHTS.SERIAL_RUGGER,
      decay: serialRuggerTriggered ? 1 : 0,
      effectiveScore: round2(serialScore)
    }
  ];

  const rawSum = lpScore + devScore + surgeScore + whaleScore + serialScore;
  const score = round2(Math.min(100, rawSum));

  const action: RiskAction =
    instantExitOverride || score >= EXIT_THRESHOLD
      ? "EXIT"
      : score >= WARN_THRESHOLD
        ? "WARN"
        : "OK";

  const triggeredRules = breakdown.filter((b) => b.triggered).map((b) => b.rule);

  let primaryRule: PoolRiskEvaluation["primaryRule"] = "NONE";
  if (instantExitOverride) {
    primaryRule = "HARD_TRIPWIRE_A_LP_REMOVE";
  } else if (triggeredRules.length > 0) {
    const top = [...breakdown]
      .filter((b) => b.triggered)
      .sort((a, b) => b.effectiveScore - a.effectiveScore)[0];
    primaryRule = top ? top.rule : "NONE";
  }

  return {
    poolAddress: snapshot.poolAddress,
    dex: snapshot.dex,
    score,
    action,
    instantExitOverride,
    primaryRule,
    triggeredRules,
    breakdown,
    evidence: {
      lp_removed_usd_5m: round2(Math.max(0, snapshot.lpRemovedUsd5m)),
      lp_removed_pct_5m: round2(lpRemovedPct5m),
      reserve_drop_pct: round2(reserveDropPct),
      reserve_drop_pct_3_updates: round2(Math.max(0, snapshot.reserveDropPct3Updates)),
      dev_sell_supply_pct_2m: round2(Math.max(0, snapshot.devSellSupplyFraction2m * 100)),
      m5_sell_ratio: Number(m5SellRatio.toFixed(4)),
      whale_sell_position_pct: round2(Math.max(0, snapshot.whaleSellPositionFraction * 100)),
      serial_rug_count: serialRugCount,
      trigger_tx: snapshot.triggerTx ?? null,
      block_number: snapshot.blockNumber ?? null
    },
    evaluatedAtMs: nowMs
  };
}

export interface PoolTrackingContext {
  dex?: string;
  developerAddress?: string | null;
  top10NonLpHolders?: readonly string[];
  /** Map of high-PnL whale address -> tracked token balance */
  highPnlWhalePositions?: Readonly<Record<string, number>>;
  totalSupply?: number;
  isSerialRugger?: boolean;
  serialRugCount?: number;
  lpRemoveThresholdPct?: number;
}

interface TrackedLpRemove {
  eventId: string;
  volumeUsd: number;
  timestampMs: number;
  txHash: string | null;
  blockNumber: number | null;
}

interface TrackedSell {
  txf: string;
  tokenQuantity: number;
  timestampMs: number;
  txHash: string | null;
  blockNumber: number | null;
}

interface PoolRollingState {
  dex: string;
  context: PoolTrackingContext;
  baselineReserveUsd: number;
  currentReserveUsd: number;
  recentReserves: number[];
  lpRemoves: TrackedLpRemove[];
  seenLpEventIds: Set<string>;
  devSells: TrackedSell[];
  whaleSellsByAddress: Map<string, TrackedSell[]>;
  m5SellVolumeUsd: number;
  m5BuyVolumeUsd: number;
  latestSellerSurgeTimestampMs: number | null;
  lastTriggerTx: string | null;
  lastBlockNumber: number | null;
}

/**
 * Rolling chronological tracker shared identically by apps/worker (live) and
 * Phase 5 Replay Lab (historical 60-token calibration).
 */
export class DrainVelocityTracker {
  private readonly pools = new Map<string, PoolRollingState>();

  private getOrCreate(poolAddress: string, dex = "unknown"): PoolRollingState {
    let state = this.pools.get(poolAddress);
    if (!state) {
      state = {
        dex,
        context: {},
        baselineReserveUsd: 0,
        currentReserveUsd: 0,
        recentReserves: [],
        lpRemoves: [],
        seenLpEventIds: new Set<string>(),
        devSells: [],
        whaleSellsByAddress: new Map<string, TrackedSell[]>(),
        m5SellVolumeUsd: 0,
        m5BuyVolumeUsd: 0,
        latestSellerSurgeTimestampMs: null,
        lastTriggerTx: null,
        lastBlockNumber: null
      };
      this.pools.set(poolAddress, state);
    } else if (dex !== "unknown" && state.dex === "unknown") {
      state.dex = dex;
    }
    return state;
  }

  setPoolContext(poolAddress: string, context: PoolTrackingContext): void {
    const state = this.getOrCreate(poolAddress, context.dex ?? "unknown");
    state.context = { ...state.context, ...context };
    if (context.dex) state.dex = context.dex;
  }

  ingestReserveUpdate(
    poolAddress: string,
    input: { reserveUsd: number; timestampMs: number; dex?: string }
  ): void {
    const state = this.getOrCreate(poolAddress, input.dex);
    const r = Math.max(0, input.reserveUsd);
    state.currentReserveUsd = r;
    state.baselineReserveUsd = Math.max(state.baselineReserveUsd, r);
    state.recentReserves.push(r);
    if (state.recentReserves.length > 4) {
      state.recentReserves.shift();
    }

    const drop3 = this.computeReserveDropAcross3Updates(state.recentReserves);
    const totalVol = state.m5SellVolumeUsd + state.m5BuyVolumeUsd;
    const ratio = totalVol > 0 ? state.m5SellVolumeUsd / totalVol : 0;
    if (drop3 > SELLER_SURGE_RESERVE_DROP_PCT && ratio > SELLER_SURGE_RATIO_THRESHOLD) {
      state.latestSellerSurgeTimestampMs = input.timestampMs;
    }
  }

  ingestPoolStats(
    poolAddress: string,
    input: {
      m5SellVolumeUsd: number;
      m5BuyVolumeUsd: number;
      m5Sellers?: number;
      timestampMs: number;
      dex?: string;
    }
  ): void {
    const state = this.getOrCreate(poolAddress, input.dex);
    state.m5SellVolumeUsd = Math.max(0, input.m5SellVolumeUsd);
    state.m5BuyVolumeUsd = Math.max(0, input.m5BuyVolumeUsd);

    const drop3 = this.computeReserveDropAcross3Updates(state.recentReserves);
    const totalVol = state.m5SellVolumeUsd + state.m5BuyVolumeUsd;
    const ratio = totalVol > 0 ? state.m5SellVolumeUsd / totalVol : 0;
    if (drop3 > SELLER_SURGE_RESERVE_DROP_PCT && ratio > SELLER_SURGE_RATIO_THRESHOLD) {
      state.latestSellerSurgeTimestampMs = input.timestampMs;
    }
  }

  ingestTrade(
    poolAddress: string,
    input: {
      txf: string | null;
      side: "b" | "s" | "buy" | "sell" | "unknown";
      tokenQuantity: number | null;
      volumeUsd?: number | null;
      blockNumber?: number | null;
      txHash?: string | null;
      timestampMs: number;
      dex?: string;
    }
  ): void {
    const state = this.getOrCreate(poolAddress, input.dex);
    const isSell = input.side === "s" || input.side === "sell";
    if (!isSell || !input.txf) return;

    const qty = Math.max(0, input.tokenQuantity ?? 0);
    if (qty <= 0) return;

    const txf = input.txf.trim();
    const isDevOrTop10 =
      (state.context.developerAddress && state.context.developerAddress === txf) ||
      Boolean(state.context.top10NonLpHolders?.includes(txf));

    if (isDevOrTop10) {
      state.devSells.push({
        txf,
        tokenQuantity: qty,
        timestampMs: input.timestampMs,
        txHash: input.txHash ?? null,
        blockNumber: input.blockNumber ?? null
      });
      if (input.txHash) state.lastTriggerTx = input.txHash;
      if (input.blockNumber != null) state.lastBlockNumber = input.blockNumber;
    }

    const whalePos = state.context.highPnlWhalePositions?.[txf];
    if (whalePos !== undefined && whalePos > 0) {
      const list = state.whaleSellsByAddress.get(txf) ?? [];
      list.push({
        txf,
        tokenQuantity: qty,
        timestampMs: input.timestampMs,
        txHash: input.txHash ?? null,
        blockNumber: input.blockNumber ?? null
      });
      state.whaleSellsByAddress.set(txf, list);
      if (input.txHash) state.lastTriggerTx = input.txHash;
      if (input.blockNumber != null) state.lastBlockNumber = input.blockNumber;
    }
  }

  ingestLiquidityRemove(
    poolAddress: string,
    input: {
      eventId: string;
      volumeUsd: number;
      txHash?: string | null;
      blockNumber?: number | null;
      timestampMs: number;
      dex?: string;
    }
  ): void {
    const state = this.getOrCreate(poolAddress, input.dex);
    if (state.seenLpEventIds.has(input.eventId)) return;
    state.seenLpEventIds.add(input.eventId);

    state.lpRemoves.push({
      eventId: input.eventId,
      volumeUsd: Math.max(0, input.volumeUsd),
      timestampMs: input.timestampMs,
      txHash: input.txHash ?? null,
      blockNumber: input.blockNumber ?? null
    });

    if (input.txHash) state.lastTriggerTx = input.txHash;
    if (input.blockNumber != null) state.lastBlockNumber = input.blockNumber;
  }

  private computeReserveDropAcross3Updates(reserves: readonly number[]): number {
    if (reserves.length < 3) return 0;
    const window = reserves.slice(-3);
    const start = window[0]!;
    const mid = window[1]!;
    const end = window[2]!;
    // Require monotonic or net drop across 3 consecutive updates
    if (start <= 0 || end >= start || mid > start) return 0;
    return ((start - end) / start) * 100;
  }

  evaluate(poolAddress: string, nowMs = Date.now()): PoolRiskEvaluation {
    const state = this.getOrCreate(poolAddress);

    // Prune rolling windows
    state.lpRemoves = state.lpRemoves.filter((e) => nowMs - e.timestampMs <= LP_REMOVE_WINDOW_MS);
    state.devSells = state.devSells.filter((s) => nowMs - s.timestampMs <= DEV_SELL_WINDOW_MS);

    const lpRemovedUsd5m = state.lpRemoves.reduce((sum, e) => sum + e.volumeUsd, 0);
    const latestLpRemoveTimestampMs =
      state.lpRemoves.length > 0 ? state.lpRemoves[state.lpRemoves.length - 1]!.timestampMs : null;

    const totalSupply = state.context.totalSupply ?? 0;
    const devSellQty2m = state.devSells.reduce((sum, s) => sum + s.tokenQuantity, 0);
    const devSellSupplyFraction2m = totalSupply > 0 ? devSellQty2m / totalSupply : 0;
    const latestDevSellTimestampMs =
      state.devSells.length > 0 ? state.devSells[state.devSells.length - 1]!.timestampMs : null;

    let maxWhaleFraction = 0;
    let latestWhaleExitTimestampMs: number | null = null;
    for (const [addr, sells] of state.whaleSellsByAddress.entries()) {
      const recent = sells.filter((s) => nowMs - s.timestampMs <= LP_REMOVE_WINDOW_MS);
      state.whaleSellsByAddress.set(addr, recent);
      const pos = state.context.highPnlWhalePositions?.[addr] ?? 0;
      if (pos > 0 && recent.length > 0) {
        const sold = recent.reduce((sum, s) => sum + s.tokenQuantity, 0);
        const frac = sold / pos;
        if (frac > maxWhaleFraction) {
          maxWhaleFraction = frac;
          latestWhaleExitTimestampMs = recent[recent.length - 1]!.timestampMs;
        }
      }
    }

    const reserveDropPct3Updates = this.computeReserveDropAcross3Updates(state.recentReserves);

    return evaluatePoolRisk(
      {
        poolAddress,
        dex: state.dex,
        baselineReserveUsd: state.baselineReserveUsd,
        currentReserveUsd: state.currentReserveUsd,
        lpRemovedUsd5m,
        latestLpRemoveTimestampMs,
        devSellSupplyFraction2m,
        latestDevSellTimestampMs,
        m5SellVolumeUsd: state.m5SellVolumeUsd,
        m5BuyVolumeUsd: state.m5BuyVolumeUsd,
        reserveDropPct3Updates,
        latestSellerSurgeTimestampMs: state.latestSellerSurgeTimestampMs,
        whaleSellPositionFraction: maxWhaleFraction,
        latestWhaleExitTimestampMs,
        isSerialRugger: Boolean(state.context.isSerialRugger),
        serialRugCount: state.context.serialRugCount,
        triggerTx: state.lastTriggerTx,
        blockNumber: state.lastBlockNumber
      },
      { lpRemoveThresholdPct: state.context.lpRemoveThresholdPct },
      nowMs
    );
  }

  getCurrentScore(poolAddress: string, nowMs = Date.now()): number {
    if (!this.pools.has(poolAddress)) return 0;
    return this.evaluate(poolAddress, nowMs).score;
  }
}
