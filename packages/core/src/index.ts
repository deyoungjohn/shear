/**
 * @shear/core — Shared domain types (Phase 1 shell).
 * Phase 4 will add the deterministic Drain Velocity Score engine and
 * SHA-256 incident receipt hashing here.
 */

export const SUPPORTED_DEXES = ["pumpswap", "meteora-damm-v2"] as const;

export type SupportedDex = (typeof SUPPORTED_DEXES)[number];

export type GuardMode = "watch" | "ask" | "auto";

export type ExitTarget = "USDC" | "SOL";

export type RiskAction = "OK" | "WARN" | "EXIT";

export function isSupportedDex(dex: string): dex is SupportedDex {
  return (SUPPORTED_DEXES as readonly string[]).includes(dex);
}
