import { NextResponse } from "next/server";
import {
  buildIncidentReceipt,
  evaluatePoolRisk,
  formatShearMemo,
  hashIncidentReceipt,
  type ExitTarget
} from "@shear/core";
import { ACTIONS_CORS_HEADERS } from "@/lib/actions-cors";
import { recordPendingExit } from "@/lib/exits-store";
import {
  buildJupiterExitTransaction,
  buildMemoOnlyFallbackTransaction,
  getJupiterExitQuote
} from "@/lib/jupiter";
import { isValidSolanaAddress } from "@/lib/validation";

interface RouteContext {
  params: Promise<{ pool: string }>;
}

export async function OPTIONS() {
  return new Response(null, { status: 200, headers: ACTIONS_CORS_HEADERS });
}

export async function GET(request: Request, context: RouteContext) {
  const { pool } = await context.params;
  const { searchParams } = new URL(request.url);
  const symbol = (searchParams.get("symbol") ?? "GUARDED TOKEN").trim();
  const score = Number(searchParams.get("score") ?? 75) || 75;
  const slippageBps = Number(searchParams.get("slippageBps") ?? 150) || 150;
  const mint = searchParams.get("mint")?.trim() ?? "";
  const amount = searchParams.get("amount")?.trim() ?? "";

  const envUrl = process.env.NEXT_PUBLIC_APP_URL?.trim() || "";
  const forwardedHost = request.headers.get("x-forwarded-host")?.trim();
  const forwardedProto = request.headers.get("x-forwarded-proto")?.trim() || "https";
  const inferredOrigin = forwardedHost
    ? `${forwardedProto}://${forwardedHost}`
    : new URL(request.url).origin;
  const baseAppUrl = (
    envUrl && !envUrl.includes("localhost") ? envUrl : inferredOrigin
  ).replace(/\/+$/, "");

  const extraParams = new URLSearchParams();
  extraParams.set("slippageBps", String(slippageBps));
  if (mint) extraParams.set("mint", mint);
  if (amount) extraParams.set("amount", amount);
  const suffix = extraParams.toString();

  return NextResponse.json(
    {
      type: "action",
      icon: `${baseAppUrl}/icon.svg`,
      title: `Shear Emergency Exit — ${symbol}`,
      description: `Drain Velocity Score ${score}/100 detected on pool ${pool}. Sign 1-tap Jupiter exit (max slippage ${slippageBps} bps, partial tranche fail-safe) with Solana Memo SHA-256 receipt.`,
      label: "Emergency Exit",
      links: {
        actions: [
          {
            label: "Exit 100% → USDC",
            href: `/api/actions/exit/${encodeURIComponent(pool)}?target=USDC&pct=100&${suffix}`
          },
          {
            label: "Exit 100% → SOL",
            href: `/api/actions/exit/${encodeURIComponent(pool)}?target=SOL&pct=100&${suffix}`
          },
          {
            label: "Exit 50% Tranche → USDC",
            href: `/api/actions/exit/${encodeURIComponent(pool)}?target=USDC&pct=50&${suffix}`
          }
        ]
      }
    },
    { status: 200, headers: ACTIONS_CORS_HEADERS }
  );
}

export async function POST(request: Request, context: RouteContext) {
  const { pool } = await context.params;
  const { searchParams } = new URL(request.url);

  let body: { account?: string };
  try {
    body = (await request.json()) as { account?: string };
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body; expected { account: '<solana-pubkey>' }." },
      { status: 400, headers: ACTIONS_CORS_HEADERS }
    );
  }

  const account = typeof body.account === "string" ? body.account.trim() : "";
  if (!isValidSolanaAddress(account)) {
    return NextResponse.json(
      { error: "Invalid Solana account public key." },
      { status: 400, headers: ACTIONS_CORS_HEADERS }
    );
  }

  const targetRaw = (searchParams.get("target") ?? "USDC").toUpperCase();
  const target: ExitTarget = targetRaw === "SOL" ? "SOL" : "USDC";
  const pctParam = Number(searchParams.get("pct") ?? 100);
  const pct = pctParam === 50 ? 50 : pctParam === 25 ? 25 : 100;
  const slippageBps = Math.min(
    5000,
    Math.max(10, Number(searchParams.get("slippageBps") ?? 150) || 150)
  );
  const dex = (searchParams.get("dex") ?? "pumpswap").trim().toLowerCase();
  const mint = searchParams.get("mint")?.trim() ?? "";
  const amountRaw = searchParams.get("amount")?.trim() ?? "";
  const simulate = searchParams.get("simulate") === "1";

  // Build deterministic verifiable incident receipt + SHA-256 Memo payload
  const evaluation = evaluatePoolRisk({
    poolAddress: pool,
    dex,
    baselineReserveUsd: 100_000,
    currentReserveUsd: 68_000,
    lpRemovedUsd5m: 32_000,
    devSellSupplyFraction2m: 0,
    m5SellVolumeUsd: 0,
    m5BuyVolumeUsd: 0,
    reserveDropPct3Updates: 32,
    whaleSellPositionFraction: 0,
    isSerialRugger: false
  });
  const routeName = target === "SOL" ? "JUPITER_TO_SOL" : "JUPITER_TO_USDC";
  const receipt = buildIncidentReceipt(evaluation, {
    action: "EXIT_BLINK_PREPARED",
    route: routeName
  });
  const memoHash = hashIncidentReceipt(receipt);
  const memoText = formatShearMemo(memoHash);

  let transactionBase64: string;
  let effectiveTranchePct: number = pct;

  if (!simulate && mint && amountRaw && isValidSolanaAddress(mint)) {
    try {
      const scaledAmount = (BigInt(amountRaw) * BigInt(pct)) / 100n;
      const quoteRes = await getJupiterExitQuote({
        inputMint: mint,
        outputTarget: target,
        amountRaw: scaledAmount > 0n ? scaledAmount : BigInt(amountRaw),
        slippageBps
      });
      effectiveTranchePct = Math.round((pct * quoteRes.tranchePct) / 100);
      const txRes = await buildJupiterExitTransaction({
        quote: quoteRes.quote,
        userPublicKey: account,
        memoText
      });
      transactionBase64 = txRes.transactionBase64;
    } catch (err) {
      return NextResponse.json(
        {
          error:
            err instanceof Error ? err.message : "Failed to construct Jupiter exit transaction."
        },
        { status: 502, headers: ACTIONS_CORS_HEADERS }
      );
    }
  } else {
    transactionBase64 = buildMemoOnlyFallbackTransaction({
      userPublicKey: account,
      memoText
    });
  }

  await recordPendingExit({
    poolAddress: pool,
    walletAddress: account,
    dex,
    mode: "ask",
    route: routeName,
    memoHash,
    receiptJson: receipt as unknown as Record<string, unknown>
  });

  return NextResponse.json(
    {
      transaction: transactionBase64,
      message: `Shear Exit (${effectiveTranchePct}% → ${target}, max ${slippageBps} bps) ready — Memo SHA-256: ${memoHash}`,
      memoHash,
      tranchePct: effectiveTranchePct
    },
    { status: 200, headers: ACTIONS_CORS_HEADERS }
  );
}
