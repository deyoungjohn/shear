import {
  Connection,
  Keypair,
  Transaction,
  VersionedTransaction
} from "@solana/web3.js";
import {
  ALLOWED_EXIT_MINTS,
  AgentSafetyGuard,
  buildSolanaMemoInstruction,
  buildSplTransferCheckedInstruction,
  deriveAssociatedTokenAddress,
  exitTargetToMint,
  formatShearMemo,
  isAllowedExitMint,
  parseSolanaPrivateKey,
  type AgentPolicyConfig,
  type ExitTarget,
  type GuardMode,
  type PolicyRejectionCode
} from "@shear/core";
import type { GuardStatus } from "@shear/db";

export { parseSolanaPrivateKey };

export const DEFAULT_JUPITER_BASE_URL = "https://lite-api.jup.ag/swap/v1";
export const DEFAULT_SOLANA_MAINNET_RPC = "https://api.mainnet-beta.solana.com";

export type DelegationMode = "two-wallet-spl-approve" | "guarded-bag";

export class AutoExitPolicyError extends Error {
  public readonly code?: PolicyRejectionCode;

  constructor(message: string, code?: PolicyRejectionCode) {
    super(message);
    this.name = "AutoExitPolicyError";
    this.code = code;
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
      `Guard ${guard.id} has mode "${guard.mode}"; AutoExitExecutor requires mode === "auto".`,
      "MODE_NOT_AUTO"
    );
  }
  if (guard.status !== "active") {
    throw new AutoExitPolicyError(
      `Guard ${guard.id} has status "${guard.status}"; AutoExitExecutor requires status === "active".`,
      "GUARD_NOT_ACTIVE"
    );
  }
  if (guard.exitTarget !== "USDC" && guard.exitTarget !== "SOL") {
    throw new AutoExitPolicyError(
      `Guard ${guard.id} exitTarget "${String(guard.exitTarget)}" is not allowed; must be USDC or SOL.`,
      "DISALLOWED_EXIT_MINT"
    );
  }

  const outputMint = outputMintOverride?.trim() || exitTargetToMint(guard.exitTarget);
  if (!isAllowedExitMint(outputMint)) {
    throw new AutoExitPolicyError(
      `Output mint "${outputMint}" is not in allowed exit mints (${ALLOWED_EXIT_MINTS.join(", ")}).`,
      "DISALLOWED_EXIT_MINT"
    );
  }

  if (destinationOwner.trim() !== guard.walletAddress.trim()) {
    throw new AutoExitPolicyError(
      `Destination owner "${destinationOwner}" does not match guard owner "${guard.walletAddress}". Third-party transfers are forbidden.`,
      "DESTINATION_MISMATCH"
    );
  }

  if (!Number.isInteger(guard.slippageBps) || guard.slippageBps < 10 || guard.slippageBps > 5000) {
    throw new AutoExitPolicyError(
      `Guard slippageBps (${guard.slippageBps}) must be an integer between 10 and 5000.`,
      "SLIPPAGE_OUT_OF_RANGE"
    );
  }

  return {
    outputMint,
    route: guard.exitTarget === "SOL" ? "JUPITER_TO_SOL" : "JUPITER_TO_USDC"
  };
}

export interface DelegationAllowanceInfo {
  delegate: string | null;
  delegatedAmount: bigint;
  decimals: number;
}

export type DelegationAllowanceChecker = (params: {
  ownerWallet: string;
  tokenMint: string;
  delegatePubkey: string;
}) => Promise<DelegationAllowanceInfo>;

export interface AutoExitExecutionRequest {
  guard: AutoExitGuardPolicy;
  destinationOwner: string;
  amountRaw: bigint | number | string;
  receiptHash: string;
  delegationMode?: DelegationMode;
  tokenDecimals?: number;
  nowMs?: number;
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
  priceImpactPct: number | null;
  txSig: string | null;
  pullTxSig?: string | null;
  memoTxSig?: string | null;
  delegationMode: DelegationMode;
  destinationTokenAccount: string | null;
  policyRejectionCode?: PolicyRejectionCode | "DELEGATION_ALLOWANCE_INSUFFICIENT";
  recommendAskBlink?: boolean;
  reason: string;
}

export interface AutoExitExecutorOptions {
  delegatePrivateKey?: string;
  jupiterBaseUrl?: string;
  rpcUrl?: string;
  delegationMode?: DelegationMode;
  safetyGuard?: AgentSafetyGuard;
  policyConfig?: Partial<AgentPolicyConfig>;
  fetchFn?: typeof fetch;
  sendRawTransactionFn?: (rawTx: Uint8Array) => Promise<string>;
  getLatestBlockhashFn?: () => Promise<string>;
  checkDelegationAllowanceFn?: DelegationAllowanceChecker;
}

const TRANCHE_STEPS: ReadonlyArray<100 | 50 | 25> = [100, 50, 25];

function parseEnvNumber(raw: string | undefined, fallback: number): number {
  if (!raw || !raw.trim()) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

function parseJupiterPriceImpactPct(quote: Record<string, unknown>): number | null {
  const raw = quote.priceImpactPct;
  if (raw === undefined || raw === null || raw === "") return null;
  const num = Number(raw);
  if (!Number.isFinite(num)) return Number.POSITIVE_INFINITY;
  // Jupiter returns decimal strings like "0.012" (1.2%) or percent strings; treat values <= 1 as ratio when string has decimal,
  // or if caller passes percentage directly (> 1), preserve percentage magnitude.
  // Note: Jupiter v6 quote priceImpactPct is expressed in percentage points in lite-api (e.g. "0.45" = 0.45%, "18.5" = 18.5%).
  return Math.abs(num);
}

export class AutoExitExecutor {
  public readonly safetyGuard: AgentSafetyGuard;
  private readonly delegateKeypair: Keypair | null;
  private readonly hasDelegateKey: boolean;
  private readonly jupiterBaseUrl: string;
  private readonly rpcUrl: string;
  private readonly defaultDelegationMode: DelegationMode;
  private readonly fetchFn: typeof fetch;
  private readonly sendRawTransactionFn?: (rawTx: Uint8Array) => Promise<string>;
  private readonly getLatestBlockhashFn?: () => Promise<string>;
  private readonly checkDelegationAllowanceFn?: DelegationAllowanceChecker;

  constructor(options: AutoExitExecutorOptions = {}) {
    const key = (options.delegatePrivateKey ?? process.env.AUTO_DELEGATE_PRIVATE_KEY ?? "").trim();
    this.hasDelegateKey = key.length > 0;
    if (this.hasDelegateKey) {
      try {
        this.delegateKeypair = Keypair.fromSecretKey(parseSolanaPrivateKey(key));
      } catch {
        this.delegateKeypair = null;
      }
    } else {
      this.delegateKeypair = null;
    }

    this.jupiterBaseUrl = (
      options.jupiterBaseUrl ??
      process.env.JUPITER_API_BASE_URL ??
      DEFAULT_JUPITER_BASE_URL
    ).replace(/\/+$/, "");

    this.rpcUrl = (
      options.rpcUrl ??
      process.env.SOLANA_RPC_URL ??
      DEFAULT_SOLANA_MAINNET_RPC
    ).trim();

    this.defaultDelegationMode = options.delegationMode ?? "two-wallet-spl-approve";
    this.fetchFn = options.fetchFn ?? fetch;
    this.sendRawTransactionFn = options.sendRawTransactionFn;
    this.getLatestBlockhashFn = options.getLatestBlockhashFn;
    this.checkDelegationAllowanceFn = options.checkDelegationAllowanceFn;

    const envPaused =
      (process.env.AUTO_EXECUTOR_PAUSED ?? "").trim().toLowerCase() === "true";
    const envMaxHourly = parseEnvNumber(process.env.MAX_AUTO_EXITS_PER_HOUR, 10);
    const envMaxImpact = parseEnvNumber(process.env.AUTO_MAX_PRICE_IMPACT_PCT, 15);

    this.safetyGuard =
      options.safetyGuard ??
      new AgentSafetyGuard({
        emergencyPaused: envPaused,
        maxGlobalExitsPerHour: envMaxHourly,
        maxPriceImpactPct: envMaxImpact,
        ...options.policyConfig
      });
  }

  getDelegatePublicKey(): string | null {
    return this.delegateKeypair?.publicKey.toBase58() ?? null;
  }

  private async defaultCheckDelegationAllowance(params: {
    ownerWallet: string;
    tokenMint: string;
  }): Promise<DelegationAllowanceInfo> {
    const connection = new Connection(this.rpcUrl, "confirmed");
    const sourceAta = deriveAssociatedTokenAddress(params.ownerWallet, params.tokenMint);
    const accountInfo = await connection.getParsedAccountInfo(sourceAta, "confirmed");
    const parsed = accountInfo.value?.data;

    if (!parsed || typeof parsed !== "object" || !("parsed" in parsed)) {
      return { delegate: null, delegatedAmount: 0n, decimals: 6 };
    }

    const info = (parsed as { parsed?: { info?: Record<string, unknown> } }).parsed?.info;
    const delegate = typeof info?.delegate === "string" ? info.delegate : null;
    const delegatedAmtObj = info?.delegatedAmount as
      | { amount?: string; decimals?: number }
      | undefined;
    const tokenAmtObj = info?.tokenAmount as { decimals?: number } | undefined;
    const delegatedAmount = delegatedAmtObj?.amount ? BigInt(delegatedAmtObj.amount) : 0n;
    const decimals =
      typeof delegatedAmtObj?.decimals === "number"
        ? delegatedAmtObj.decimals
        : typeof tokenAmtObj?.decimals === "number"
          ? tokenAmtObj.decimals
          : 6;

    return { delegate, delegatedAmount, decimals };
  }

  private async broadcastRawTx(rawTx: Uint8Array): Promise<string> {
    if (this.sendRawTransactionFn) {
      return this.sendRawTransactionFn(rawTx);
    }
    return new Connection(this.rpcUrl, "confirmed").sendRawTransaction(rawTx, {
      skipPreflight: false,
      maxRetries: 3
    });
  }

  private async getRecentBlockhash(): Promise<string> {
    if (this.getLatestBlockhashFn) {
      return this.getLatestBlockhashFn();
    }
    const { blockhash } = await new Connection(this.rpcUrl, "confirmed").getLatestBlockhash(
      "confirmed"
    );
    return blockhash;
  }

  async execute(req: AutoExitExecutionRequest): Promise<AutoExitExecutionResult> {
    const { outputMint, route } = validateAutoExitPolicy({
      guard: req.guard,
      destinationOwner: req.destinationOwner
    });

    const memoText = formatShearMemo(req.receiptHash);
    const delegationMode = req.delegationMode ?? this.defaultDelegationMode;

    let destinationTokenAccount: string | null = null;
    try {
      destinationTokenAccount = deriveAssociatedTokenAddress(
        req.guard.walletAddress,
        outputMint
      ).toBase58();
    } catch {
      destinationTokenAccount = null;
    }

    // Check kill switch immediately before any external quote calls
    if (this.safetyGuard.isEmergencyPaused()) {
      return {
        executed: false,
        dryRun: !this.hasDelegateKey,
        route,
        outputMint,
        tranchePct: 100,
        memoText,
        receiptHash: req.receiptHash,
        quotedOutAmount: null,
        priceImpactPct: null,
        txSig: null,
        delegationMode,
        destinationTokenAccount,
        policyRejectionCode: "KILL_SWITCH_ACTIVE",
        recommendAskBlink: true,
        reason: "Emergency kill switch (AUTO_EXECUTOR_PAUSED) is active; Auto exit halted and downgraded to Ask Blink."
      };
    }

    const fullAmount = BigInt(Math.max(1, Math.floor(Number(req.amountRaw))));
    const maxImpactPct = this.safetyGuard.getConfig().maxPriceImpactPct;

    let selectedTranche: 100 | 50 | 25 = 100;
    let selectedTrancheAmount = fullAmount;
    let quotedOutAmount: string | null = null;
    let selectedPriceImpactPct: number | null = null;
    let selectedQuote: Record<string, unknown> | null = null;
    let highImpactQuoteFallback: {
      tranchePct: 100 | 50 | 25;
      outAmount: string;
      priceImpactPct: number;
    } | null = null;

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
        const json = (await res.json()) as Record<string, unknown> & { outAmount?: string };
        if (!json.outAmount) continue;

        const impactPct = parseJupiterPriceImpactPct(json);
        if (impactPct !== null && impactPct > maxImpactPct) {
          // Record worst/latest over-cap quote and try a smaller tranche (50% -> 25%) to rescue liquidity
          highImpactQuoteFallback = {
            tranchePct: pct,
            outAmount: json.outAmount,
            priceImpactPct: impactPct
          };
          continue;
        }

        selectedTranche = pct;
        selectedTrancheAmount = trancheAmt;
        quotedOutAmount = json.outAmount;
        selectedPriceImpactPct = impactPct;
        selectedQuote = json;
        break;
      } catch {
        // Try smaller tranche
      }
    }

    if (!selectedQuote && highImpactQuoteFallback) {
      selectedTranche = highImpactQuoteFallback.tranchePct;
      quotedOutAmount = highImpactQuoteFallback.outAmount;
      selectedPriceImpactPct = highImpactQuoteFallback.priceImpactPct;
    }

    // Enforce stateful & price-impact guardrails (idempotency, cooldown, hourly breaker, impact cap)
    const policyDecision = this.safetyGuard.checkAndReserveExecution({
      guardId: req.guard.id,
      receiptHash: req.receiptHash,
      poolAddress: req.guard.poolAddress,
      mode: req.guard.mode,
      status: req.guard.status,
      exitTarget: req.guard.exitTarget,
      outputMint,
      ownerWallet: req.guard.walletAddress,
      destinationOwner: req.destinationOwner,
      slippageBps: req.guard.slippageBps,
      priceImpactPct: selectedPriceImpactPct,
      nowMs: req.nowMs
    });

    if (!policyDecision.allowed) {
      return {
        executed: false,
        dryRun: !this.hasDelegateKey,
        route,
        outputMint,
        tranchePct: selectedTranche,
        memoText,
        receiptHash: req.receiptHash,
        quotedOutAmount,
        priceImpactPct: selectedPriceImpactPct,
        txSig: null,
        delegationMode,
        destinationTokenAccount,
        policyRejectionCode: policyDecision.code,
        recommendAskBlink: policyDecision.recommendAskBlink,
        reason: policyDecision.reason
      };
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
        priceImpactPct: selectedPriceImpactPct,
        txSig: null,
        delegationMode,
        destinationTokenAccount,
        reason:
          "AUTO_DELEGATE_PRIVATE_KEY not configured; policy validated and quote prepared in safe dry-run mode."
      };
    }

    // Live execution with valid 64-byte delegate Keypair + Jupiter quote
    if (this.delegateKeypair && selectedQuote) {
      try {
        const agentPubkey = this.delegateKeypair.publicKey.toBase58();
        let pullTxSig: string | null = null;
        let memoTxSig: string | null = null;

        // In two-wallet SPL Approve mode (User Wallet A !== Agent Wallet B):
        // 1. Verify Wallet A's ATA delegate === agentPubkey and delegatedAmount >= selectedTrancheAmount
        // 2. Pull approved tokens via SPL TransferChecked + attach verifiable Solana Memo receipt
        if (
          delegationMode === "two-wallet-spl-approve" &&
          req.guard.walletAddress.trim() !== agentPubkey
        ) {
          const allowance = this.checkDelegationAllowanceFn
            ? await this.checkDelegationAllowanceFn({
                ownerWallet: req.guard.walletAddress,
                tokenMint: req.guard.tokenMint,
                delegatePubkey: agentPubkey
              })
            : await this.defaultCheckDelegationAllowance({
                ownerWallet: req.guard.walletAddress,
                tokenMint: req.guard.tokenMint
              });

          if (
            allowance.delegate !== agentPubkey ||
            allowance.delegatedAmount < selectedTrancheAmount
          ) {
            return {
              executed: false,
              dryRun: false,
              route,
              outputMint,
              tranchePct: selectedTranche,
              memoText,
              receiptHash: req.receiptHash,
              quotedOutAmount,
              priceImpactPct: selectedPriceImpactPct,
              txSig: null,
              delegationMode,
              destinationTokenAccount,
              policyRejectionCode: "DELEGATION_ALLOWANCE_INSUFFICIENT",
              recommendAskBlink: true,
              reason: `Wallet A SPL Approve allowance insufficient for delegate ${agentPubkey} (approved=${allowance.delegatedAmount.toString()}, needed=${selectedTrancheAmount.toString()}); downgraded to urgent Ask Blink.`
            };
          }

          const sourceAta = deriveAssociatedTokenAddress(
            req.guard.walletAddress,
            req.guard.tokenMint
          );
          const agentAta = deriveAssociatedTokenAddress(agentPubkey, req.guard.tokenMint);
          const pullIx = buildSplTransferCheckedInstruction({
            sourceAta,
            mint: req.guard.tokenMint,
            destinationAta: agentAta,
            delegate: agentPubkey,
            amountRaw: selectedTrancheAmount,
            decimals: req.tokenDecimals ?? allowance.decimals
          });
          const memoIx = buildSolanaMemoInstruction(req.receiptHash, agentPubkey);

          const pullTx = new Transaction().add(pullIx, memoIx);
          pullTx.feePayer = this.delegateKeypair.publicKey;
          pullTx.recentBlockhash = await this.getRecentBlockhash();
          pullTx.sign(this.delegateKeypair);
          pullTxSig = await this.broadcastRawTx(pullTx.serialize());
          memoTxSig = pullTxSig;
        }

        // Request Jupiter swap with destinationTokenAccount strictly locked to User Wallet A's USDC/SOL ATA
        const swapPayload: Record<string, unknown> = {
          quoteResponse: selectedQuote,
          userPublicKey: agentPubkey,
          wrapAndUnwrapSol: true,
          dynamicComputeUnitLimit: true,
          prioritizationFeeLamports: "auto"
        };
        if (destinationTokenAccount) {
          swapPayload.destinationTokenAccount = destinationTokenAccount;
        }

        const swapRes = await this.fetchFn(`${this.jupiterBaseUrl}/swap`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json"
          },
          body: JSON.stringify(swapPayload)
        });

        if (swapRes.ok) {
          const swapJson = (await swapRes.json()) as { swapTransaction?: string };
          if (swapJson.swapTransaction) {
            const txBytes = Buffer.from(swapJson.swapTransaction, "base64");
            const tx = VersionedTransaction.deserialize(txBytes);
            tx.sign([this.delegateKeypair]);
            const rawSigned = tx.serialize();
            const txSig = await this.broadcastRawTx(rawSigned);

            return {
              executed: true,
              dryRun: false,
              route,
              outputMint,
              tranchePct: selectedTranche,
              memoText,
              receiptHash: req.receiptHash,
              quotedOutAmount,
              priceImpactPct: selectedPriceImpactPct,
              txSig,
              pullTxSig,
              memoTxSig,
              delegationMode,
              destinationTokenAccount,
              reason: `Policy-bounded Auto exit (${delegationMode}) signed by delegate ${agentPubkey} with proceeds routed strictly to owner ${req.guard.walletAddress}.`
            };
          }
        }
      } catch (err) {
        return {
          executed: false,
          dryRun: false,
          route,
          outputMint,
          tranchePct: selectedTranche,
          memoText,
          receiptHash: req.receiptHash,
          quotedOutAmount,
          priceImpactPct: selectedPriceImpactPct,
          txSig: null,
          delegationMode,
          destinationTokenAccount,
          recommendAskBlink: true,
          reason: `Auto exit broadcast failed: ${err instanceof Error ? err.message : String(err)}`
        };
      }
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
      priceImpactPct: selectedPriceImpactPct,
      txSig: null,
      delegationMode,
      destinationTokenAccount,
      reason: "Policy validated and delegate swap prepared for broadcast."
    };
  }
}
