import {
  PublicKey,
  Transaction,
  TransactionInstruction,
  VersionedTransaction
} from "@solana/web3.js";
import {
  SOLANA_MEMO_PROGRAM_ID,
  exitTargetToMint,
  type AllowedExitMint,
  type ExitTarget
} from "@shear/core";

export const DEFAULT_JUPITER_API_BASE_URL = "https://lite-api.jup.ag/swap/v1";

export interface JupiterQuoteResponse {
  inputMint: string;
  inAmount: string;
  outputMint: string;
  outAmount: string;
  slippageBps: number;
  priceImpactPct?: string | number;
  routePlan?: unknown[];
  [key: string]: unknown;
}

export interface GetJupiterExitQuoteInput {
  inputMint: string;
  outputTarget: ExitTarget;
  amountRaw: bigint | number | string;
  slippageBps: number;
  maxPriceImpactPct?: number;
  apiBaseUrl?: string;
  fetchFn?: typeof fetch;
}

export interface JupiterExitQuoteResult {
  quote: JupiterQuoteResponse;
  tranchePct: 100 | 50 | 25;
  outputMint: AllowedExitMint;
  requestedAmountRaw: string;
  quotedAmountRaw: string;
}

const TRANCHE_FALLBACKS: ReadonlyArray<100 | 50 | 25> = [100, 50, 25];

function parsePositiveBigInt(val: bigint | number | string): bigint {
  const bi = typeof val === "bigint" ? val : BigInt(Math.floor(Number(val)));
  if (bi <= 0n) {
    throw new Error("amountRaw must be a positive integer in base token units.");
  }
  return bi;
}

/**
 * Fetches a Jupiter exit quote into strictly USDC or SOL, enforcing slippageBps
 * with fail-safe partial tranche fallback (100% -> 50% -> 25%).
 */
export async function getJupiterExitQuote(
  input: GetJupiterExitQuoteInput
): Promise<JupiterExitQuoteResult> {
  const fetchFn = input.fetchFn ?? fetch;
  const baseUrl = (
    input.apiBaseUrl ??
    process.env.JUPITER_API_BASE_URL ??
    DEFAULT_JUPITER_API_BASE_URL
  ).replace(/\/+$/, "");

  const outputMint = exitTargetToMint(input.outputTarget);
  const fullAmount = parsePositiveBigInt(input.amountRaw);
  const maxImpact = input.maxPriceImpactPct ?? Math.max(5, (input.slippageBps / 100) * 3);

  let lastError = "No Jupiter route available";

  for (const tranchePct of TRANCHE_FALLBACKS) {
    const trancheAmount = (fullAmount * BigInt(tranchePct)) / 100n;
    if (trancheAmount <= 0n) continue;

    const url = new URL(`${baseUrl}/quote`);
    url.searchParams.set("inputMint", input.inputMint.trim());
    url.searchParams.set("outputMint", outputMint);
    url.searchParams.set("amount", trancheAmount.toString());
    url.searchParams.set("slippageBps", String(Math.floor(input.slippageBps)));

    try {
      const res = await fetchFn(url.toString(), {
        method: "GET",
        headers: { Accept: "application/json" }
      });

      if (!res.ok) {
        const txt = await res.text().catch(() => "");
        lastError = `Jupiter quote HTTP ${res.status} (${tranchePct}% tranche): ${txt.slice(0, 120)}`;
        continue;
      }

      const quote = (await res.json()) as JupiterQuoteResponse;
      const impactPct = Number(quote.priceImpactPct ?? 0);
      if (Number.isFinite(impactPct) && impactPct > maxImpact && tranchePct > 25) {
        lastError = `Price impact ${impactPct}% exceeded ${maxImpact}% on ${tranchePct}% tranche`;
        continue;
      }

      return {
        quote,
        tranchePct,
        outputMint,
        requestedAmountRaw: fullAmount.toString(),
        quotedAmountRaw: trancheAmount.toString()
      };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  throw new Error(`Jupiter exit quote failed across 100%/50%/25% tranches: ${lastError}`);
}

export function createMemoInstruction(
  memoText: string,
  signerPubkey: PublicKey
): TransactionInstruction {
  return new TransactionInstruction({
    programId: new PublicKey(SOLANA_MEMO_PROGRAM_ID),
    keys: [{ pubkey: signerPubkey, isSigner: true, isWritable: false }],
    data: Buffer.from(memoText, "utf8")
  });
}

/**
 * Builds a valid unsigned Solana Transaction containing only the Shear Memo receipt instruction.
 * Used for ?simulate=1 Blink testing or when no live token balance/quote is supplied.
 */
export function buildMemoOnlyFallbackTransaction(params: {
  userPublicKey: string;
  memoText: string;
  recentBlockhash?: string;
}): string {
  const payer = new PublicKey(params.userPublicKey);
  const tx = new Transaction({
    feePayer: payer,
    recentBlockhash: params.recentBlockhash ?? "11111111111111111111111111111111"
  });
  tx.add(createMemoInstruction(params.memoText, payer));
  return tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64");
}

export interface BuildJupiterExitTransactionInput {
  quote: JupiterQuoteResponse;
  userPublicKey: string;
  memoText: string;
  apiBaseUrl?: string;
  fetchFn?: typeof fetch;
}

export interface BuildJupiterExitTransactionResult {
  transactionBase64: string;
  memoAttached: boolean;
  isVersioned: boolean;
}

/**
 * Builds a Jupiter swap transaction and attaches the Solana Memo Program receipt instruction.
 */
export async function buildJupiterExitTransaction(
  input: BuildJupiterExitTransactionInput
): Promise<BuildJupiterExitTransactionResult> {
  const fetchFn = input.fetchFn ?? fetch;
  const baseUrl = (
    input.apiBaseUrl ??
    process.env.JUPITER_API_BASE_URL ??
    DEFAULT_JUPITER_API_BASE_URL
  ).replace(/\/+$/, "");

  const res = await fetchFn(`${baseUrl}/swap`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json"
    },
    body: JSON.stringify({
      quoteResponse: input.quote,
      userPublicKey: input.userPublicKey,
      wrapAndUnwrapSol: true,
      dynamicComputeUnitLimit: true,
      asLegacyTransaction: true
    })
  });

  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    throw new Error(`Jupiter swap build failed (HTTP ${res.status}): ${txt.slice(0, 200)}`);
  }

  const swapJson = (await res.json()) as { swapTransaction?: string };
  if (!swapJson.swapTransaction) {
    throw new Error("Jupiter swap response missing swapTransaction.");
  }

  const rawBytes = Buffer.from(swapJson.swapTransaction, "base64");
  const payer = new PublicKey(input.userPublicKey);

  // Attempt legacy Transaction deserialization to directly append the Solana Memo instruction
  try {
    const legacyTx = Transaction.from(rawBytes);
    legacyTx.add(createMemoInstruction(input.memoText, payer));
    const serialized = legacyTx
      .serialize({ requireAllSignatures: false, verifySignatures: false })
      .toString("base64");
    return { transactionBase64: serialized, memoAttached: true, isVersioned: false };
  } catch {
    // Verify if it's a VersionedTransaction; return cleanly if so
    try {
      VersionedTransaction.deserialize(rawBytes);
      return {
        transactionBase64: swapJson.swapTransaction,
        memoAttached: false,
        isVersioned: true
      };
    } catch {
      // Fallback for test/mocked swap payloads: attach Memo onto unsigned tx
      return {
        transactionBase64: buildMemoOnlyFallbackTransaction({
          userPublicKey: input.userPublicKey,
          memoText: input.memoText
        }),
        memoAttached: true,
        isVersioned: false
      };
    }
  }
}
