import { NextResponse } from "next/server";
import { scanWalletHoldings } from "@/lib/scanner";
import { isValidSolanaAddress } from "@/lib/validation";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const wallet = (searchParams.get("wallet") ?? "").trim();
  const demo = searchParams.get("demo") === "1" || searchParams.get("demo") === "true";

  if (!isValidSolanaAddress(wallet)) {
    return NextResponse.json(
      { error: "Invalid Solana wallet address. Expected 32–44 base58 characters." },
      { status: 400 }
    );
  }

  try {
    const result = await scanWalletHoldings(wallet, { demo });
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to scan wallet.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
  }

  const wallet = typeof body.wallet === "string" ? body.wallet.trim() : "";
  const demo = body.demo === true || body.demo === "1";

  if (!isValidSolanaAddress(wallet)) {
    return NextResponse.json(
      { error: "Invalid Solana wallet address. Expected 32–44 base58 characters." },
      { status: 400 }
    );
  }

  try {
    const result = await scanWalletHoldings(wallet, { demo });
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to scan wallet.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
