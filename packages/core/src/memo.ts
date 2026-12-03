import type { ExitTarget } from "./engine.js";

export const SOLANA_MEMO_PROGRAM_ID = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";

export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

export const SOL_MINT = "So11111111111111111111111111111111111111112";

export const ALLOWED_EXIT_MINTS = [USDC_MINT, SOL_MINT] as const;

export type AllowedExitMint = (typeof ALLOWED_EXIT_MINTS)[number];

const SHEAR_MEMO_PREFIX = "shear:v1:";
const SHA256_HEX_RE = /^[a-f0-9]{64}$/;

export function exitTargetToMint(target: ExitTarget): AllowedExitMint {
  return target === "SOL" ? SOL_MINT : USDC_MINT;
}

export function isAllowedExitMint(mint: string): mint is AllowedExitMint {
  return (ALLOWED_EXIT_MINTS as readonly string[]).includes(mint.trim());
}

/**
 * Formats a 64-char SHA-256 incident receipt hash into the canonical Solana Memo string.
 */
export function formatShearMemo(receiptHash: string): string {
  const normalized = receiptHash.trim().toLowerCase();
  if (!SHA256_HEX_RE.test(normalized)) {
    throw new Error(
      `Invalid receiptHash "${receiptHash}": expected 64-character lowercase SHA-256 hex digest.`
    );
  }
  return `${SHEAR_MEMO_PREFIX}${normalized}`;
}

/**
 * Parses a Solana Memo string and returns the 64-char SHA-256 hex digest if valid, else null.
 */
export function parseShearMemo(memo: string): string | null {
  const trimmed = memo.trim();
  if (!trimmed.startsWith(SHEAR_MEMO_PREFIX)) return null;
  const hash = trimmed.slice(SHEAR_MEMO_PREFIX.length).toLowerCase();
  return SHA256_HEX_RE.test(hash) ? hash : null;
}
