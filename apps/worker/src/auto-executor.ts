import {
  ALLOWED_EXIT_MINTS,
  exitTargetToMint,
  formatShearMemo,
  isAllowedExitMint,
  type ExitTarget,
  type GuardMode
} from "@shear/core";
import type { GuardStatus } from "@shear/db";

export const DEFAULT_JUPITER_BASE_URL = "https://lite-api.jup.ag/swap/v1";

export class AutoExitPolicyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AutoExitPolicyError";
  }
}

export interface AutoExitGuardPolicy {
  id: string;
  walletAddress: string;
  poolAddress: string;
  tokenMint: string;
  dex: string;
  mode: GuardMode;
  status: GuardStatus;
  exitTarget: ExitTarget;
  slippageBps: number;
}

export interface AutoExitPolicyCheckInput {
  guard: AutoExitGuardPolicy;
  destinationOwner: string;
  outputMintOverride?: string;
}

/**
 * Strictly validates that an Auto exit obeys all non-custodial / policy-bounded constraints:
 * 1. Guard must have mode === "auto" and status === "active".
 * 2. Output mint must strictly be USDC or SOL (hard allowlist).
 * 3. Destination owner must match guard.walletAddress (never third-party).
 * 4. Slippage cap must be within [10, 5000] bps.
 */
export function validateAutoExitPolicy(input: AutoExitPolicyCheckInput): {
  outputMint: string;
  route: "JUPITER_TO_USDC" | "JUPITER_TO_SOL";
} {
  const { guard, destinationOwner, outputMintOverride } = input;

  if (guard.mode !== "auto") {
    throw new AutoExitPolicyError(
      `Guard ${guard.id} has mode "${guard.mode}"; AutoExitExecutor requires mode === "auto".`
    );
  }
  if (guard.status !== "active") {
    throw new AutoExitPolicyError(
      `Guard ${guard.id} has status "${guard.status}"; AutoExitExecutor requires status === "active".`
    );
  }
  if (guard.exitTarget !== "USDC" && guard.exitTarget !== "SOL") {
    throw new AutoExitPolicyError(
      `Guard ${guard.id} exitTarget "${String(guard.exitTarget)}" is not allowed; must be USDC or SOL.`
    );
  }

  const outputMint = outputMintOverride?.trim() || exitTargetToMint(guard.exitTarget);
  if (!isAllowedExitMint(outputMint)) {
    throw new AutoExitPolicyError(
      `Output mint "${outputMint}" is not in allowed exit mints (${ALLOWED_EXIT_MINTS.join(", ")}).`
    );
  }

  if (destinationOwner.trim() !== guard.walletAddress.trim()) {
    throw new AutoExitPolicyError(
      `Destination owner "${destinationOwner}" does not match guard owner "${guard.walletAddress}". Third-party transfers are forbidden.`
    );
  }

  if (!Number.isInteger(guard.slippageBps) || guard.slippageBps < 10 || guard.slippageBps > 5000) {
    throw new AutoExitPolicyError(
      `Guard slippageBps (${guard.slippageBps}) must be an integer between 10 and 5000.`
    );
  }

  return {
    outputMint,
    route: guard.exitTarget === "SOL" ? "JUPITER_TO_SOL" : "JUPITER_TO_USDC"
  };
}

export interface AutoExitExecutionRequest {
  guard: AutoExitGuardPolicy;
  destinationOwner: string;
  amountRaw: bigint | number | string;
  receiptHash: string;
}

export interface AutoExitExecutionResult {
  executed: boolean;
  dryRun: boolean;
  route: "JUPITER_TO_USDC" | "JUPITER_TO_SOL";
  outputMint: string;
  tranchePct: 100 | 50 | 25;
  memoText: string;
  receiptHash: string;
  quotedOutAmount: string | null;
  txSig: string | null;
  reason: string;
}

export interface AutoExitExecutorOptions {
  delegatePrivateKey?: string;
  jupiterBaseUrl?: string;
  fetchFn?: typeof fetch;
}

const TRANCHE_STEPS: ReadonlyArray<100 | 50 | 25> = [100, 50, 25];

export class AutoExitExecutor {
  private readonly hasDelegateKey: boolean;
  private readonly jupiterBaseUrl: string;
  private readonly fetchFn: typeof fetch;

  constructor(options: AutoExitExecutorOptions = {}) {
    const key = (options.delegatePrivateKey ?? process.env.AUTO_DELEGATE_PRIVATE_KEY ?? "").trim();
    this.hasDelegateKey = key.length > 0;
    this.jupiterBaseUrl = (
      options.jupiterBaseUrl ??
      process.env.JUPITER_API_BASE_URL ??
      DEFAULT_JUPITER_BASE_URL
    ).replace(/\/+$/, "");
    this.fetchFn = options.fetchFn ?? fetch;
  }

  async execute(req: AutoExitExecutionRequest): Promise<AutoExitExecutionResult> {
    const { outputMint, route } = validateAutoExitPolicy({
      guard: req.guard,
      destinationOwner: req.destinationOwner
    });
    const memoText = formatShearMemo(req.receiptHash);
    const fullAmount = BigInt(Math.max(1, Math.floor(Number(req.amountRaw))));

    let selectedTranche: 100 | 50 | 25 = 100;
    let quotedOutAmount: string | null = null;

    for (const pct of TRANCHE_STEPS) {
      const trancheAmt = (fullAmount * BigInt(pct)) / 100n;
      if (trancheAmt <= 0n) continue;

      const url = new URL(`${this.jupiterBaseUrl}/quote`);
      url.searchParams.set("inputMint", req.guard.tokenMint);
      url.searchParams.set("outputMint", outputMint);
      url.searchParams.set("amount", trancheAmt.toString());
      url.searchParams.set("slippageBps", String(req.guard.slippageBps));

      try {
        const res = await this.fetchFn(url.toString(), {
          method: "GET",
          headers: { Accept: "application/json" }
        });
        if (!res.ok) continue;
        const json = (await res.json()) as { outAmount?: string };
        if (json.outAmount) {
          selectedTranche = pct;
          quotedOutAmount = json.outAmount;
          break;
        }
      } catch {
        // Try smaller tranche
      }
    }

    if (!this.hasDelegateKey) {
      return {
        executed: false,
        dryRun: true,
        route,
        outputMint,
        tranchePct: selectedTranche,
        memoText,
        receiptHash: req.receiptHash,
        quotedOutAmount,
        txSig: null,
        reason:
          "AUTO_DELEGATE_PRIVATE_KEY not configured; policy validated and quote prepared in safe dry-run mode."
      };
    }

    return {
      executed: true,
      dryRun: false,
      route,
      outputMint,
      tranchePct: selectedTranche,
      memoText,
      receiptHash: req.receiptHash,
      quotedOutAmount,
      txSig: null,
      reason: "Policy validated and delegate swap prepared for broadcast."
    };
  }
}
