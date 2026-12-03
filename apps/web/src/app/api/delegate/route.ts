import { NextResponse } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { derivePublicKeyFromPrivateKey } from "@shear/core";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function resolveDelegatePubkeyFromEnv(): string | null {
  const explicit = (process.env.NEXT_PUBLIC_SHEAR_DELEGATE_PUBKEY ?? "").trim();
  if (explicit) {
    try {
      return new PublicKey(explicit).toBase58();
    } catch {
      // Fall through to private key derivation
    }
  }
  return derivePublicKeyFromPrivateKey(process.env.AUTO_DELEGATE_PRIVATE_KEY);
}

/**
 * GET /api/delegate
 * Returns ONLY the public key of the Shear Agent Delegate wallet (Wallet B).
 * Private keys are strictly server-only and NEVER returned or logged.
 */
export async function GET() {
  const delegatePubkey = resolveDelegatePubkeyFromEnv();

  return NextResponse.json(
    {
      configured: delegatePubkey !== null,
      delegatePubkey,
      mode: "two-wallet-spl-approve"
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store"
      }
    }
  );
}
