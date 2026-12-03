import { describe, expect, it } from "vitest";
import {
  ALLOWED_EXIT_MINTS,
  SOLANA_MEMO_PROGRAM_ID,
  SOL_MINT,
  USDC_MINT,
  exitTargetToMint,
  formatShearMemo,
  isAllowedExitMint,
  parseShearMemo
} from "../src/index.js";

describe("@shear/core — Solana Memo & Exit Mint Allowlist", () => {
  it("exports canonical Solana Memo Program ID and USDC/SOL allowlist", () => {
    expect(SOLANA_MEMO_PROGRAM_ID).toBe("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
    expect(ALLOWED_EXIT_MINTS).toEqual([USDC_MINT, SOL_MINT]);
    expect(exitTargetToMint("USDC")).toBe(USDC_MINT);
    expect(exitTargetToMint("SOL")).toBe(SOL_MINT);
    expect(isAllowedExitMint(USDC_MINT)).toBe(true);
    expect(isAllowedExitMint(SOL_MINT)).toBe(true);
    expect(isAllowedExitMint("ArbitraryMint111111111111111111111111111111")).toBe(false);
  });

  it("round-trips formatShearMemo and parseShearMemo and rejects malformed hashes", () => {
    const hash = "a".repeat(64);
    const memo = formatShearMemo(hash);
    expect(memo).toBe(`shear:v1:${hash}`);
    expect(parseShearMemo(memo)).toBe(hash);
    expect(parseShearMemo("other:v1:" + hash)).toBeNull();
    expect(parseShearMemo("shear:v1:not-hex")).toBeNull();
    expect(() => formatShearMemo("short")).toThrow();
  });
});
