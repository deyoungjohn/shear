import type { OnchainTradeMessage } from "@shear/cg";
import type { SupportedDex } from "@shear/core";

export const DEFAULT_LATENCY_THRESHOLD_MS = 10_000;

export interface LatencyStats {
  count: number;
  minMs: number | null;
  p50Ms: number | null;
  p95Ms: number | null;
  maxMs: number | null;
  meanMs: number | null;
  thresholdMs: number;
  passesThreshold: boolean;
  verdict: "GO" | "NO_GO" | "INSUFFICIENT_DATA";
}

export interface ParsedTradeSample {
  poolAddress?: string;
  txf?: string;
  bn?: number;
  ty?: string;
  vo?: number;
  toq?: number;
  tx?: string;
  blockTimestampMs: number | null;
  receivedAtMs: number;
  wsLatencyMs: number | null;
}

export interface LiquidityEventsProbeResult {
  dex: SupportedDex;
  poolAddress: string;
  restLatencyMs: number;
  eventCount: number;
  latestEventAgeMs: number | null;
  error?: string;
}

export interface SpikeBenchmarkReport {
  timestampIso: string;
  durationSec: number;
  pools: Array<{ dex: SupportedDex; poolAddress: string }>;
  wsTradesObserved: number;
  wsLatency: LatencyStats;
  liquidityEventsProbes: LiquidityEventsProbeResult[];
}

export function percentile(sortedValues: readonly number[], p: number): number {
  if (sortedValues.length === 0) {
    throw new Error("Cannot compute percentile of empty array");
  }
  const clampedP = Math.min(1, Math.max(0, p));
  const index = Math.ceil(clampedP * sortedValues.length) - 1;
  return sortedValues[Math.max(0, Math.min(sortedValues.length - 1, index))]!;
}

export function computeLatencyStats(
  samplesMs: readonly number[],
  thresholdMs = DEFAULT_LATENCY_THRESHOLD_MS
): LatencyStats {
  const valid = samplesMs.filter((v) => Number.isFinite(v) && v >= 0).sort((a, b) => a - b);

  if (valid.length === 0) {
    return {
      count: 0,
      minMs: null,
      p50Ms: null,
      p95Ms: null,
      maxMs: null,
      meanMs: null,
      thresholdMs,
      passesThreshold: false,
      verdict: "INSUFFICIENT_DATA"
    };
  }

  const sum = valid.reduce((acc, v) => acc + v, 0);
  const p50Ms = Math.round(percentile(valid, 0.5));
  const p95Ms = Math.round(percentile(valid, 0.95));
  const maxMs = Math.round(valid[valid.length - 1]!);
  const minMs = Math.round(valid[0]!);
  const meanMs = Math.round(sum / valid.length);
  const passesThreshold = p95Ms < thresholdMs;

  return {
    count: valid.length,
    minMs,
    p50Ms,
    p95Ms,
    maxMs,
    meanMs,
    thresholdMs,
    passesThreshold,
    verdict: passesThreshold ? "GO" : "NO_GO"
  };
}

/**
 * Normalizes Unix timestamp in seconds or milliseconds to milliseconds.
 */
export function normalizeTimestampMs(ts: number): number {
  return ts < 1e12 ? Math.round(ts * 1000) : Math.round(ts);
}

/**
 * Parses a CoinGecko WS OnchainTrade (G2) payload into a latency sample.
 */
export function parseOnchainTradePayload(
  raw: unknown,
  receivedAtMs: number
): ParsedTradeSample | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;

  // Handle ActionCable-style envelopes { message: { c: "G2", ... } } or direct { c: "G2", ... }
  const payload =
    obj.message && typeof obj.message === "object"
      ? (obj.message as Partial<OnchainTradeMessage>)
      : (obj as Partial<OnchainTradeMessage>);

  if (payload.c !== "G2") return null;

  const rawTs = typeof payload.t === "number" && Number.isFinite(payload.t) ? payload.t : null;
  const blockTimestampMs = rawTs !== null ? normalizeTimestampMs(rawTs) : null;
  const wsLatencyMs =
    blockTimestampMs !== null ? Math.max(0, receivedAtMs - blockTimestampMs) : null;

  return {
    poolAddress: typeof payload.pa === "string" ? payload.pa : undefined,
    txf: typeof payload.txf === "string" ? payload.txf : undefined,
    bn: typeof payload.bn === "number" ? payload.bn : undefined,
    ty: typeof payload.ty === "string" ? payload.ty : undefined,
    vo: typeof payload.vo === "number" ? payload.vo : undefined,
    toq: typeof payload.toq === "number" ? payload.toq : undefined,
    tx: typeof payload.tx === "string" ? payload.tx : undefined,
    blockTimestampMs,
    receivedAtMs,
    wsLatencyMs
  };
}

export function formatLatencyReportMarkdown(report: SpikeBenchmarkReport): string {
  const s = report.wsLatency;
  const fmt = (v: number | null) => (v === null ? "N/A" : `${v} ms`);

  const lines: string[] = [
    `# Shear Day 1 Latency Benchmark Summary`,
    ``,
    `- **Timestamp:** ${report.timestampIso}`,
    `- **Window:** ${report.durationSec}s`,
    `- **WS Trades Observed:** ${report.wsTradesObserved}`,
    `- **Threshold (<${s.thresholdMs} ms p95):** **${s.verdict}**`,
    ``,
    `## WebSocket \`OnchainTrade (G2)\` Latency`,
    ``,
    `| Metric | Value |`,
    `| :--- | :--- |`,
    `| Samples | ${s.count} |`,
    `| Min | ${fmt(s.minMs)} |`,
    `| p50 | ${fmt(s.p50Ms)} |`,
    `| p95 | ${fmt(s.p95Ms)} |`,
    `| Max | ${fmt(s.maxMs)} |`,
    `| Mean | ${fmt(s.meanMs)} |`,
    `| Verdict (<${s.thresholdMs} ms) | ${s.verdict} |`,
    ``,
    `## REST \`liquidity_events\` Probes`,
    ``,
    `| DEX | Pool | REST Latency | Events | Latest Event Age | Status |`,
    `| :--- | :--- | :--- | :--- | :--- | :--- |`
  ];

  for (const probe of report.liquidityEventsProbes) {
    lines.push(
      `| ${probe.dex} | \`${probe.poolAddress}\` | ${probe.restLatencyMs} ms | ${probe.eventCount} | ${fmt(probe.latestEventAgeMs)} | ${probe.error ? `Error: ${probe.error}` : "OK"} |`
    );
  }

  return lines.join("\n");
}
