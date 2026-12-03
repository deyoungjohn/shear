import crypto from "node:crypto";
import type { PoolRiskEvaluation } from "./engine.js";

export interface IncidentReceiptEvidence {
  lp_removed_usd_5m: number;
  lp_removed_pct_5m: number;
  reserve_drop_pct: number;
  dev_sell_supply_pct_2m: number;
  m5_sell_ratio: number;
  whale_sell_position_pct: number;
  serial_rug_count: number;
  trigger_tx: string | null;
  block_number: number | null;
}

export interface IncidentReceipt {
  event_id: string;
  pool: string;
  dex: string;
  rule: string;
  score: number;
  evidence: IncidentReceiptEvidence;
  action: string;
  route: string;
  exit_sig: string | null;
}

export interface BuildIncidentReceiptOptions {
  eventId?: string;
  action?: string;
  route?: string;
  exitSig?: string | null;
}

export function buildIncidentReceipt(
  evaluation: PoolRiskEvaluation,
  options: BuildIncidentReceiptOptions = {}
): IncidentReceipt {
  const blockOrTs = evaluation.evidence.block_number ?? evaluation.evaluatedAtMs;
  const eventId = options.eventId ?? `sh_solana_${blockOrTs}`;

  return {
    event_id: eventId,
    pool: evaluation.poolAddress,
    dex: evaluation.dex,
    rule: evaluation.primaryRule,
    score: evaluation.score,
    evidence: {
      lp_removed_usd_5m: evaluation.evidence.lp_removed_usd_5m,
      lp_removed_pct_5m: evaluation.evidence.lp_removed_pct_5m,
      reserve_drop_pct: evaluation.evidence.reserve_drop_pct,
      dev_sell_supply_pct_2m: evaluation.evidence.dev_sell_supply_pct_2m,
      m5_sell_ratio: evaluation.evidence.m5_sell_ratio,
      whale_sell_position_pct: evaluation.evidence.whale_sell_position_pct,
      serial_rug_count: evaluation.evidence.serial_rug_count,
      trigger_tx: evaluation.evidence.trigger_tx,
      block_number: evaluation.evidence.block_number
    },
    action: options.action ?? (evaluation.action === "EXIT" ? "EXIT_TRIGGERED" : evaluation.action),
    route: options.route ?? "JUPITER_TO_USDC",
    exit_sig: options.exitSig ?? null
  };
}

function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortKeysDeep);
  }
  if (value !== null && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(obj).sort()) {
      sorted[key] = sortKeysDeep(obj[key]);
    }
    return sorted;
  }
  return value;
}

/**
 * Recursive sorted-key canonical JSON serialization for deterministic hashing.
 */
export function canonicalizeReceipt(receipt: IncidentReceipt): string {
  return JSON.stringify(sortKeysDeep(receipt));
}

/**
 * Returns a deterministic 64-char lowercase SHA-256 hex digest for Solana Memo anchoring.
 */
export function hashIncidentReceipt(receipt: IncidentReceipt): string {
  const canonical = canonicalizeReceipt(receipt);
  return crypto.createHash("sha256").update(canonical, "utf8").digest("hex");
}
