import { NextResponse } from "next/server";
import { GuardValidationError, validateCreateGuardInput } from "@shear/db";
import { getGuardRepository } from "@/lib/guard-store";
import { isValidSolanaAddress } from "@/lib/validation";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const wallet = (searchParams.get("wallet") ?? "").trim();

  if (!isValidSolanaAddress(wallet)) {
    return NextResponse.json(
      { error: "Query parameter 'wallet' must be a valid Solana base58 address." },
      { status: 400 }
    );
  }

  const repo = getGuardRepository();
  const guards = await repo.listByWallet(wallet);
  return NextResponse.json({ guards }, { status: 200 });
}

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
  }

  try {
    const validated = validateCreateGuardInput(body);
    if (!isValidSolanaAddress(validated.walletAddress)) {
      return NextResponse.json(
        { error: "walletAddress must be a valid Solana base58 address." },
        { status: 400 }
      );
    }
    const repo = getGuardRepository();
    const guard = await repo.upsert(validated);
    return NextResponse.json({ guard }, { status: 201 });
  } catch (err) {
    if (err instanceof GuardValidationError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    const message = err instanceof Error ? err.message : "Failed to save guard.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
