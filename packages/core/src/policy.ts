import type { ExitTarget, GuardMode } from "./engine.js";
import {
  ALLOWED_EXIT_MINTS,
  exitTargetToMint,
  isAllowedExitMint,
  type AllowedExitMint
} from "./memo.js";

export type PolicyRejectionCode =
  | "KILL_SWITCH_ACTIVE"
  | "MODE_NOT_AUTO"
  | "GUARD_NOT_ACTIVE"
  | "DISALLOWED_EXIT_MINT"
  | "DESTINATION_MISMATCH"
  | "SLIPPAGE_OUT_OF_RANGE"
  | "PRICE_IMPACT_EXCEEDED"
  | "DUPLICATE_RECEIPT"
  | "GUARD_COOLDOWN_ACTIVE"
  | "GLOBAL_CIRCUIT_BREAKER_TRIPPED";

export interface AgentPolicyConfig {
  maxSlippageBps: number;
  minSlippageBps: number;
  maxPriceImpactPct: number;
  perGuardCooldownMs: number;
  maxGlobalExitsPerHour: number;
  emergencyPaused: boolean;
}

export const DEFAULT_AGENT_POLICY_CONFIG: AgentPolicyConfig = {
  maxSlippageBps: 5000,
  minSlippageBps: 10,
  maxPriceImpactPct: 15,
  perGuardCooldownMs: 300_000,
  maxGlobalExitsPerHour: 10,
  emergencyPaused: false
};

export interface AgentExecutionCheckInput {
  guardId: string;
  receiptHash: string;
  poolAddress: string;
  mode: GuardMode;
  status: string;
  exitTarget: ExitTarget;
  outputMint?: string;
  ownerWallet: string;
  destinationOwner: string;
  slippageBps: number;
  priceImpactPct?: number | null;
  nowMs?: number;
}

export type AgentPolicyDecision =
  | {
      allowed: true;
      outputMint: AllowedExitMint;
      route: "JUPITER_TO_USDC" | "JUPITER_TO_SOL";
    }
  | {
      allowed: false;
      code: PolicyRejectionCode;
      reason: string;
      recommendAskBlink: boolean;
    };

export interface AgentSafetyGuardStats {
  emergencyPaused: boolean;
  executedReceiptsCount: number;
  trackedGuardsCount: number;
  globalExitsLastHour: number;
  maxGlobalExitsPerHour: number;
}

const ONE_HOUR_MS = 3_600_000;

/**
 * Pure, auditable, defense-in-depth autonomous agent safety guardrail engine.
 *
 * Enforces:
 * 1. Emergency Kill Switch (`AUTO_EXECUTOR_PAUSED`)
 * 2. Strict `mode === "auto"` & `status === "active"`
 * 3. Hard allowlist (`USDC` / `SOL` output mints only)
 * 4. Strict owner-only destination (`destinationOwner === ownerWallet`, zero third-party transfers)
 * 5. Slippage bounds `[minSlippageBps, maxSlippageBps]`
 * 6. Price-impact circuit breaker (downgrades gracefully to urgent `Ask` Blink on zero-liquidity dumps)
 * 7. Idempotency & replay protection on `(guardId, receiptHash)`
 * 8. Per-guard cooldown window (default 5m)
 * 9. Rolling 1-hour global circuit breaker (default 10 exits/hour)
 */
export class AgentSafetyGuard {
  private readonly config: AgentPolicyConfig;
  private readonly executedReceipts = new Set<string>();
  private readonly lastGuardExecutionMs = new Map<string, number>();
  private globalExecutionTimestamps: number[] = [];

  constructor(overrides: Partial<AgentPolicyConfig> = {}) {
    this.config = {
      maxSlippageBps:
        typeof overrides.maxSlippageBps === "number" && Number.isFinite(overrides.maxSlippageBps)
          ? Math.max(10, Math.floor(overrides.maxSlippageBps))
          : DEFAULT_AGENT_POLICY_CONFIG.maxSlippageBps,
      minSlippageBps:
        typeof overrides.minSlippageBps === "number" && Number.isFinite(overrides.minSlippageBps)
          ? Math.max(1, Math.floor(overrides.minSlippageBps))
          : DEFAULT_AGENT_POLICY_CONFIG.minSlippageBps,
      maxPriceImpactPct:
        typeof overrides.maxPriceImpactPct === "number" &&
        Number.isFinite(overrides.maxPriceImpactPct) &&
        overrides.maxPriceImpactPct >= 0
          ? overrides.maxPriceImpactPct
          : DEFAULT_AGENT_POLICY_CONFIG.maxPriceImpactPct,
      perGuardCooldownMs:
        typeof overrides.perGuardCooldownMs === "number" &&
        Number.isFinite(overrides.perGuardCooldownMs) &&
        overrides.perGuardCooldownMs >= 0
          ? Math.floor(overrides.perGuardCooldownMs)
          : DEFAULT_AGENT_POLICY_CONFIG.perGuardCooldownMs,
      maxGlobalExitsPerHour:
        typeof overrides.maxGlobalExitsPerHour === "number" &&
        Number.isFinite(overrides.maxGlobalExitsPerHour) &&
        overrides.maxGlobalExitsPerHour >= 1
          ? Math.floor(overrides.maxGlobalExitsPerHour)
          : DEFAULT_AGENT_POLICY_CONFIG.maxGlobalExitsPerHour,
      emergencyPaused: Boolean(overrides.emergencyPaused ?? DEFAULT_AGENT_POLICY_CONFIG.emergencyPaused)
    };
  }

  getConfig(): AgentPolicyConfig {
    return { ...this.config };
  }

  isEmergencyPaused(): boolean {
    return this.config.emergencyPaused;
  }

  setEmergencyPaused(paused: boolean): void {
    this.config.emergencyPaused = paused;
  }

  /**
   * Pure, non-mutating check of static safety constraints (kill switch, mode, status,
   * allowlisted mint, owner-only destination, slippage bounds, and optional price impact).
   */
  validateStaticPolicy(input: Omit<AgentExecutionCheckInput, "guardId" | "receiptHash" | "poolAddress" | "nowMs"> & {
    guardId?: string;
  }): AgentPolicyDecision {
    if (this.config.emergencyPaused) {
      return {
        allowed: false,
        code: "KILL_SWITCH_ACTIVE",
        reason: "Emergency kill switch (AUTO_EXECUTOR_PAUSED) is active; Auto exits halted.",
        recommendAskBlink: true
      };
    }

    if (input.mode !== "auto") {
      return {
        allowed: false,
        code: "MODE_NOT_AUTO",
        reason: `Guard ${input.guardId ?? "<unknown>"} has mode "${input.mode}"; Auto execution requires mode === "auto".`,
        recommendAskBlink: false
      };
    }

    if (input.status !== "active") {
      return {
        allowed: false,
        code: "GUARD_NOT_ACTIVE",
        reason: `Guard ${input.guardId ?? "<unknown>"} has status "${input.status}"; Auto execution requires status === "active".`,
        recommendAskBlink: false
      };
    }

    if (input.exitTarget !== "USDC" && input.exitTarget !== "SOL") {
      return {
        allowed: false,
        code: "DISALLOWED_EXIT_MINT",
        reason: `Guard exitTarget "${String(input.exitTarget)}" is not allowed; must be USDC or SOL.`,
        recommendAskBlink: false
      };
    }

    const resolvedMint = input.outputMint !== undefined ? input.outputMint.trim() : exitTargetToMint(input.exitTarget);
    if (!isAllowedExitMint(resolvedMint)) {
      return {
        allowed: false,
        code: "DISALLOWED_EXIT_MINT",
        reason: `Output mint "${resolvedMint}" is not in allowed exit mints (${ALLOWED_EXIT_MINTS.join(", ")}).`,
        recommendAskBlink: false
      };
    }

    const owner = input.ownerWallet.trim();
    const dest = input.destinationOwner.trim();
    if (!owner || !dest || owner !== dest) {
      return {
        allowed: false,
        code: "DESTINATION_MISMATCH",
        reason: `Destination owner "${input.destinationOwner}" does not match guard owner "${input.ownerWallet}". Third-party transfers are forbidden.`,
        recommendAskBlink: false
      };
    }

    if (
      !Number.isInteger(input.slippageBps) ||
      input.slippageBps < this.config.minSlippageBps ||
      input.slippageBps > this.config.maxSlippageBps
    ) {
      return {
        allowed: false,
        code: "SLIPPAGE_OUT_OF_RANGE",
        reason: `Guard slippageBps (${input.slippageBps}) must be an integer between ${this.config.minSlippageBps} and ${this.config.maxSlippageBps}.`,
        recommendAskBlink: false
      };
    }

    if (input.priceImpactPct !== undefined && input.priceImpactPct !== null) {
      if (!Number.isFinite(input.priceImpactPct) || input.priceImpactPct < 0) {
        return {
          allowed: false,
          code: "PRICE_IMPACT_EXCEEDED",
          reason: `Invalid Jupiter priceImpactPct (${String(input.priceImpactPct)}); downgrading to Ask Blink.`,
          recommendAskBlink: true
        };
      }
      if (input.priceImpactPct > this.config.maxPriceImpactPct) {
        return {
          allowed: false,
          code: "PRICE_IMPACT_EXCEEDED",
          reason: `Price impact ${input.priceImpactPct.toFixed(2)}% exceeds max cap ${this.config.maxPriceImpactPct}%; downgrading to urgent Ask Blink instead of panic-dumping.`,
          recommendAskBlink: true
        };
      }
    }

    return {
      allowed: true,
      outputMint: resolvedMint,
      route: input.exitTarget === "SOL" ? "JUPITER_TO_SOL" : "JUPITER_TO_USDC"
    };
  }

  /**
   * Evaluates all static and stateful guardrails (kill switch, allowlist, destination owner,
   * slippage, price impact, idempotency, per-guard cooldown, and global hourly circuit breaker)
   * and atomically reserves the execution slot if allowed.
   */
  checkAndReserveExecution(input: AgentExecutionCheckInput): AgentPolicyDecision {
    const staticDecision = this.validateStaticPolicy(input);
    if (!staticDecision.allowed) {
      return staticDecision;
    }

    const nowMs =
      typeof input.nowMs === "number" && Number.isFinite(input.nowMs) ? input.nowMs : Date.now();
    const guardKey = input.guardId.trim();
    const receiptKey = `${guardKey}::${input.receiptHash.trim().toLowerCase()}`;

    if (this.executedReceipts.has(receiptKey)) {
      return {
        allowed: false,
        code: "DUPLICATE_RECEIPT",
        reason: `Incident receipt ${input.receiptHash.slice(0, 12)}... was already executed for guard ${guardKey}.`,
        recommendAskBlink: false
      };
    }

    const lastExec = this.lastGuardExecutionMs.get(guardKey);
    if (
      lastExec !== undefined &&
      this.config.perGuardCooldownMs > 0 &&
      nowMs - lastExec < this.config.perGuardCooldownMs
    ) {
      const remainingSec = Math.ceil((this.config.perGuardCooldownMs - (nowMs - lastExec)) / 1000);
      return {
        allowed: false,
        code: "GUARD_COOLDOWN_ACTIVE",
        reason: `Guard ${guardKey} is in cooldown (${remainingSec}s remaining); downgrading to Ask Blink.`,
        recommendAskBlink: true
      };
    }

    // Prune global rolling 1-hour window
    const cutoff = nowMs - ONE_HOUR_MS;
    this.globalExecutionTimestamps = this.globalExecutionTimestamps.filter((ts) => ts > cutoff);

    if (this.globalExecutionTimestamps.length >= this.config.maxGlobalExitsPerHour) {
      return {
        allowed: false,
        code: "GLOBAL_CIRCUIT_BREAKER_TRIPPED",
        reason: `Global circuit breaker tripped (${this.globalExecutionTimestamps.length}/${this.config.maxGlobalExitsPerHour} Auto exits in the last hour); downgrading to Ask Blink.`,
        recommendAskBlink: true
      };
    }

    // Reserve execution slot atomically
    this.executedReceipts.add(receiptKey);
    this.lastGuardExecutionMs.set(guardKey, nowMs);
    this.globalExecutionTimestamps.push(nowMs);

    return staticDecision;
  }

  getStats(nowMs = Date.now()): AgentSafetyGuardStats {
    const cutoff = nowMs - ONE_HOUR_MS;
    const recent = this.globalExecutionTimestamps.filter((ts) => ts > cutoff);
    return {
      emergencyPaused: this.config.emergencyPaused,
      executedReceiptsCount: this.executedReceipts.size,
      trackedGuardsCount: this.lastGuardExecutionMs.size,
      globalExitsLastHour: recent.length,
      maxGlobalExitsPerHour: this.config.maxGlobalExitsPerHour
    };
  }

  reset(): void {
    this.executedReceipts.clear();
    this.lastGuardExecutionMs.clear();
    this.globalExecutionTimestamps = [];
  }
}
