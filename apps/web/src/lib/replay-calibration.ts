import {
  DrainVelocityTracker,
  buildDeterministicRationale,
  buildIncidentReceipt,
  hashIncidentReceipt,
  type IncidentReceipt,
  type PoolRiskEvaluation,
  type RiskAction,
  type RiskRuleName,
  type SupportedDex
} from "@shear/core";

export type ReplayLabel = "rug" | "healthy";
export type ReplayEventKind = "trade" | "liquidity_remove" | "liquidity_add" | "pool_stats";
export type ConfusionClass = "TP" | "FP" | "TN" | "FN";

export interface ReplayFixtureRecord {
  id: string;
  slug: string;
  label: ReplayLabel;
  poolAddress: string;
  tokenMint: string;
  tokenSymbol: string;
  title?: string;
  description?: string;
  dex: SupportedDex;
  developerAddress: string | null;
  top10NonLpHolders?: string[];
  highPnlWhalePositions?: Record<string, number>;
  totalSupply?: number;
  isSerialRugger?: boolean;
  serialRugCount?: number;
  isStonkPool?: boolean;
  windowFromUnix: number;
  windowToUnix: number;
  peakReserveUsd: number;
  minReserveUsd: number;
  isFeatured: boolean;
}

export interface ReplayEventRecord {
  id: string;
  eventType: ReplayEventKind;
  timestampUnix: number;
  blockNumber: number | null;
  payload: {
    reserveUsd?: number;
    txf?: string | null;
    side?: "b" | "s" | "buy" | "sell" | "unknown";
    tokenQuantity?: number | null;
    volumeUsd?: number;
    txHash?: string | null;
    m5SellVolumeUsd?: number;
    m5BuyVolumeUsd?: number;
    m5Sellers?: number;
    summary?: string;
  };
}

export interface ReplayFixtureWithEvents {
  fixture: ReplayFixtureRecord;
  events: ReplayEventRecord[];
}

export interface ReplayTick {
  index: number;
  eventId: string;
  eventType: ReplayEventKind;
  timestampUnix: number;
  blockNumber: number | null;
  reserveUsd: number;
  score: number;
  action: RiskAction;
  triggeredRules: RiskRuleName[];
  instantExitOverride: boolean;
  primaryRule: PoolRiskEvaluation["primaryRule"];
  summary: string;
  volumeUsd: number | null;
  txHash: string | null;
}

export interface FixtureCalibrationResult {
  slug: string;
  tokenSymbol: string;
  title: string;
  dex: SupportedDex;
  label: ReplayLabel;
  isFeatured: boolean;
  isStonkPool: boolean;
  peakReserveUsd: number;
  minReserveUsd: number;
  peakScore: number;
  triggeredAction: RiskAction;
  predictedRug: boolean;
  classification: ConfusionClass;
  firstWarnTickIndex: number | null;
  firstExitTickIndex: number | null;
  collapseTickIndex: number | null;
  firstExitBlock: number | null;
  collapseBlock: number | null;
  leadTimeSec: number | null;
  leadBlocks: number | null;
  triggerPrimaryRule: PoolRiskEvaluation["primaryRule"];
  triggerReceiptHash: string | null;
  triggerRationale: string | null;
}

export interface ReplayPlaybackPayload {
  fixture: ReplayFixtureRecord;
  summary: FixtureCalibrationResult;
  ticks: ReplayTick[];
  triggerReceipt: IncidentReceipt | null;
  triggerReceiptHash: string | null;
  triggerRationale: string | null;
}

export interface CalibrationMetrics {
  totalFixtures: number;
  rugCount: number;
  healthyCount: number;
  tp: number;
  fp: number;
  tn: number;
  fn: number;
  precision: number;
  recall: number;
  f1: number;
  falsePositiveRate: number;
  medianLeadTimeSec: number | null;
  medianLeadBlocks: number | null;
}

export interface CalibrationSuiteResult {
  metrics: CalibrationMetrics;
  featuredSlugs: string[];
  results: FixtureCalibrationResult[];
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);
}

function round4(n: number): number {
  return Number(n.toFixed(4));
}

function describeEvent(ev: ReplayEventRecord): string {
  if (ev.payload.summary) return ev.payload.summary;
  const usd = ev.payload.volumeUsd ? `$${Math.round(ev.payload.volumeUsd).toLocaleString()}` : "";
  switch (ev.eventType) {
    case "liquidity_remove":
      return `LP Removed ${usd}`.trim();
    case "liquidity_add":
      return `LP Added ${usd}`.trim();
    case "pool_stats":
      return `5m Pool Stats update (sell $${Math.round(ev.payload.m5SellVolumeUsd ?? 0).toLocaleString()})`;
    case "trade":
      return `${ev.payload.side === "s" || ev.payload.side === "sell" ? "Sell" : "Buy"} ${usd}`.trim();
  }
}

/**
 * Runs the exact @shear/core DrainVelocityTracker chronologically over a fixture (DEC-004).
 */
export function evaluateFixtureWithCore(
  fixture: ReplayFixtureRecord,
  events: readonly ReplayEventRecord[]
): ReplayPlaybackPayload {
  const tracker = new DrainVelocityTracker();
  tracker.setPoolContext(fixture.poolAddress, {
    dex: fixture.dex,
    developerAddress: fixture.developerAddress,
    top10NonLpHolders: fixture.top10NonLpHolders,
    highPnlWhalePositions: fixture.highPnlWhalePositions,
    totalSupply: fixture.totalSupply ?? 1_000_000,
    isSerialRugger: fixture.isSerialRugger ?? false,
    serialRugCount: fixture.serialRugCount ?? 0
  });

  const sortedEvents = [...events].sort((a, b) => a.timestampUnix - b.timestampUnix);
  const ticks: ReplayTick[] = [];

  let currentReserve = fixture.peakReserveUsd;
  let runningPeakReserve = fixture.peakReserveUsd;
  let peakScore = 0;
  let highestAction: RiskAction = "OK";

  let firstWarnTickIndex: number | null = null;
  let firstExitTickIndex: number | null = null;
  let collapseTickIndex: number | null = null;
  let triggerEvaluation: PoolRiskEvaluation | null = null;

  for (let i = 0; i < sortedEvents.length; i++) {
    const ev = sortedEvents[i]!;
    const tsMs = ev.timestampUnix * 1000;

    if (typeof ev.payload.reserveUsd === "number" && Number.isFinite(ev.payload.reserveUsd)) {
      currentReserve = Math.max(0, ev.payload.reserveUsd);
      runningPeakReserve = Math.max(runningPeakReserve, currentReserve);
      tracker.ingestReserveUpdate(fixture.poolAddress, {
        reserveUsd: currentReserve,
        timestampMs: tsMs,
        dex: fixture.dex
      });
    } else if (i === 0 && currentReserve > 0) {
      tracker.ingestReserveUpdate(fixture.poolAddress, {
        reserveUsd: currentReserve,
        timestampMs: tsMs,
        dex: fixture.dex
      });
    }

    if (ev.eventType === "trade") {
      tracker.ingestTrade(fixture.poolAddress, {
        txf: ev.payload.txf ?? null,
        side: ev.payload.side ?? "unknown",
        tokenQuantity: ev.payload.tokenQuantity ?? null,
        volumeUsd: ev.payload.volumeUsd ?? null,
        blockNumber: ev.blockNumber,
        txHash: ev.payload.txHash ?? null,
        timestampMs: tsMs,
        dex: fixture.dex
      });
    } else if (ev.eventType === "pool_stats") {
      tracker.ingestPoolStats(fixture.poolAddress, {
        m5SellVolumeUsd: ev.payload.m5SellVolumeUsd ?? 0,
        m5BuyVolumeUsd: ev.payload.m5BuyVolumeUsd ?? 0,
        m5Sellers: ev.payload.m5Sellers,
        timestampMs: tsMs,
        dex: fixture.dex
      });
    } else if (ev.eventType === "liquidity_remove") {
      tracker.ingestLiquidityRemove(fixture.poolAddress, {
        eventId: ev.id,
        volumeUsd: ev.payload.volumeUsd ?? 0,
        txHash: ev.payload.txHash ?? null,
        blockNumber: ev.blockNumber,
        timestampMs: tsMs,
        dex: fixture.dex
      });
    }

    const evaluation = tracker.evaluate(fixture.poolAddress, tsMs);
    if (evaluation.score > peakScore) peakScore = evaluation.score;
    if (evaluation.action === "EXIT") {
      highestAction = "EXIT";
    } else if (evaluation.action === "WARN" && highestAction === "OK") {
      highestAction = "WARN";
    }

    if (firstWarnTickIndex === null && (evaluation.action === "WARN" || evaluation.action === "EXIT")) {
      firstWarnTickIndex = i;
    }
    if (firstExitTickIndex === null && evaluation.action === "EXIT") {
      firstExitTickIndex = i;
      triggerEvaluation = evaluation;
    }

    // Collapse = first tick where reserve drops >= 80% from peak
    if (
      collapseTickIndex === null &&
      runningPeakReserve > 0 &&
      currentReserve <= runningPeakReserve * 0.2
    ) {
      collapseTickIndex = i;
    }

    ticks.push({
      index: i,
      eventId: ev.id,
      eventType: ev.eventType,
      timestampUnix: ev.timestampUnix,
      blockNumber: ev.blockNumber,
      reserveUsd: Math.round(currentReserve),
      score: evaluation.score,
      action: evaluation.action,
      triggeredRules: evaluation.triggeredRules,
      instantExitOverride: evaluation.instantExitOverride,
      primaryRule: evaluation.primaryRule,
      summary: describeEvent(ev),
      volumeUsd: ev.payload.volumeUsd ?? null,
      txHash: ev.payload.txHash ?? null
    });
  }

  const predictedRug = firstExitTickIndex !== null;
  const classification: ConfusionClass =
    fixture.label === "rug"
      ? predictedRug
        ? "TP"
        : "FN"
      : predictedRug
        ? "FP"
        : "TN";

  const exitTick = firstExitTickIndex !== null ? ticks[firstExitTickIndex]! : null;
  const collapseTick = collapseTickIndex !== null ? ticks[collapseTickIndex]! : null;

  const leadTimeSec =
    exitTick && collapseTick
      ? Math.max(0, collapseTick.timestampUnix - exitTick.timestampUnix)
      : null;
  const leadBlocks =
    exitTick?.blockNumber != null && collapseTick?.blockNumber != null
      ? Math.max(0, collapseTick.blockNumber - exitTick.blockNumber)
      : null;

  const triggerReceipt = triggerEvaluation
    ? buildIncidentReceipt(triggerEvaluation, {
        action: "EXIT_TRIGGERED",
        route: "JUPITER_TO_USDC"
      })
    : null;
  const triggerReceiptHash = triggerReceipt ? hashIncidentReceipt(triggerReceipt) : null;
  const triggerRationale = triggerEvaluation
    ? buildDeterministicRationale(triggerEvaluation)
    : null;

  const summary: FixtureCalibrationResult = {
    slug: fixture.slug,
    tokenSymbol: fixture.tokenSymbol,
    title: fixture.title ?? `${fixture.tokenSymbol} (${fixture.dex})`,
    dex: fixture.dex,
    label: fixture.label,
    isFeatured: fixture.isFeatured,
    isStonkPool: Boolean(fixture.isStonkPool),
    peakReserveUsd: fixture.peakReserveUsd,
    minReserveUsd: fixture.minReserveUsd,
    peakScore,
    triggeredAction: highestAction,
    predictedRug,
    classification,
    firstWarnTickIndex,
    firstExitTickIndex,
    collapseTickIndex,
    firstExitBlock: exitTick?.blockNumber ?? null,
    collapseBlock: collapseTick?.blockNumber ?? null,
    leadTimeSec,
    leadBlocks,
    triggerPrimaryRule: triggerEvaluation?.primaryRule ?? "NONE",
    triggerReceiptHash,
    triggerRationale
  };

  return {
    fixture,
    summary,
    ticks,
    triggerReceipt,
    triggerReceiptHash,
    triggerRationale
  };
}

export function runCalibrationSuite(
  items: readonly ReplayFixtureWithEvents[]
): CalibrationSuiteResult {
  const results = items.map((item) => evaluateFixtureWithCore(item.fixture, item.events).summary);

  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  const leadTimes: number[] = [];
  const leadBlocksList: number[] = [];

  for (const r of results) {
    if (r.classification === "TP") {
      tp += 1;
      if (r.leadTimeSec !== null) leadTimes.push(r.leadTimeSec);
      if (r.leadBlocks !== null) leadBlocksList.push(r.leadBlocks);
    } else if (r.classification === "FP") {
      fp += 1;
    } else if (r.classification === "TN") {
      tn += 1;
    } else {
      fn += 1;
    }
  }

  const rugCount = tp + fn;
  const healthyCount = tn + fp;
  const precision = tp + fp > 0 ? round4(tp / (tp + fp)) : 0;
  const recall = tp + fn > 0 ? round4(tp / (tp + fn)) : 0;
  const f1 = precision + recall > 0 ? round4((2 * precision * recall) / (precision + recall)) : 0;
  const falsePositiveRate = healthyCount > 0 ? round4(fp / healthyCount) : 0;

  return {
    metrics: {
      totalFixtures: results.length,
      rugCount,
      healthyCount,
      tp,
      fp,
      tn,
      fn,
      precision,
      recall,
      f1,
      falsePositiveRate,
      medianLeadTimeSec: median(leadTimes),
      medianLeadBlocks: median(leadBlocksList)
    },
    featuredSlugs: results.filter((r) => r.isFeatured).map((r) => r.slug),
    results
  };
}
