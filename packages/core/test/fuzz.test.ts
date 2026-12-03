import fc from "fast-check";
import { Keypair } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import {
  AgentSafetyGuard,
  SOL_MINT,
  SPL_TOKEN_INSTRUCTION,
  TOKEN_PROGRAM_ID_STR,
  USDC_MINT,
  buildSplApproveInstruction,
  buildSplRevokeInstruction,
  buildSplTransferCheckedInstruction,
  decayFactor,
  deriveAssociatedTokenAddress,
  evaluatePoolRisk,
  hashIncidentReceipt,
  type IncidentReceipt,
  type PoolRiskSnapshot
} from "../src/index.js";

const BASE_POOL = "G9YxfMcZQiW7EmsU1Asxuomcm5iQrBDKpbozuTM2iwne";
const VALID_OWNER = Keypair.generate().publicKey.toBase58();
const OTHER_WALLET = Keypair.generate().publicKey.toBase58();
const HEX_CHARS = "0123456789abcdef".split("");

const sha256Arb = fc
  .array(fc.constantFrom(...HEX_CHARS), { minLength: 64, maxLength: 64 })
  .map((chars) => chars.join(""));

describe("Phase 8 — @shear/core Adversarial Property/Fuzz Suite (fast-check)", () => {
  it("evaluatePoolRisk never returns NaN, Infinity, or out-of-range scores for any extreme finite inputs (500 runs)", () => {
    fc.assert(
      fc.property(
        fc.double({ min: -1e18, max: 1e18, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: -1e18, max: 1e18, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: -1e18, max: 1e18, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: -1e6, max: 1e6, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: -1e12, max: 1e12, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: -1e12, max: 1e12, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: -1e6, max: 1e6, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: -1e6, max: 1e6, noNaN: true, noDefaultInfinity: true }),
        fc.integer({ min: -100, max: 1000 }),
        fc.integer({ min: -1_000_000, max: 2_000_000_000_000 }),
        (
          baselineReserveUsd,
          currentReserveUsd,
          lpRemovedUsd5m,
          devSellSupplyFraction2m,
          m5SellVolumeUsd,
          m5BuyVolumeUsd,
          reserveDropPct3Updates,
          whaleSellPositionFraction,
          serialRugCount,
          nowMs
        ) => {
          const snapshot: PoolRiskSnapshot = {
            poolAddress: BASE_POOL,
            dex: "pumpswap",
            baselineReserveUsd,
            currentReserveUsd,
            lpRemovedUsd5m,
            devSellSupplyFraction2m,
            m5SellVolumeUsd,
            m5BuyVolumeUsd,
            reserveDropPct3Updates,
            whaleSellPositionFraction,
            isSerialRugger: serialRugCount >= 3,
            serialRugCount
          };

          const res = evaluatePoolRisk(snapshot, {}, nowMs);

          expect(Number.isFinite(res.score)).toBe(true);
          expect(Number.isNaN(res.score)).toBe(false);
          expect(res.score).toBeGreaterThanOrEqual(0);
          expect(res.score).toBeLessThanOrEqual(100);
          expect(["OK", "WARN", "EXIT"]).toContain(res.action);
        }
      ),
      { numRuns: 500 }
    );
  });

  it("lpRemovedPct5m >= 30 ALWAYS triggers action === EXIT and instantExitOverride === true (300 runs)", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 1, max: 1e9, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: 0.300001, max: 10, noNaN: true, noDefaultInfinity: true }),
        fc.integer({ min: 1, max: 2_000_000_000_000 }),
        (baselineReserveUsd, removeFraction, nowMs) => {
          const snapshot: PoolRiskSnapshot = {
            poolAddress: BASE_POOL,
            dex: "meteora-damm-v2",
            baselineReserveUsd,
            lpRemovedUsd5m: baselineReserveUsd * removeFraction,
            devSellSupplyFraction2m: 0,
            m5SellVolumeUsd: 0,
            m5BuyVolumeUsd: 0,
            reserveDropPct3Updates: 0,
            whaleSellPositionFraction: 0,
            isSerialRugger: false
          };

          const res = evaluatePoolRisk(snapshot, {}, nowMs);

          expect(res.action).toBe("EXIT");
          expect(res.instantExitOverride).toBe(true);
          expect(res.score).toBeGreaterThanOrEqual(50);
        }
      ),
      { numRuns: 300 }
    );
  });

  it("decayFactor(ageMs) is strictly in (0, 1] and monotonically non-increasing for all ageMs >= 0 (500 runs)", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 10_000_000 }),
        fc.integer({ min: 0, max: 10_000_000 }),
        (a, delta) => {
          const b = a + delta;
          const fa = decayFactor(a);
          const fb = decayFactor(b);

          expect(Number.isFinite(fa)).toBe(true);
          expect(Number.isFinite(fb)).toBe(true);
          expect(fa).toBeGreaterThan(0);
          expect(fa).toBeLessThanOrEqual(1);
          expect(fb).toBeGreaterThan(0);
          expect(fb).toBeLessThanOrEqual(1);
          expect(fb).toBeLessThanOrEqual(fa);
        }
      ),
      { numRuns: 500 }
    );
  });

  it("hashIncidentReceipt is invariant to object key ordering and always produces 64-char lowercase hex (250 runs)", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 100 }),
        fc.integer({ min: 0, max: 1_000_000_000 }),
        fc.double({ min: 0, max: 100, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: 0, max: 1_000_000, noNaN: true, noDefaultInfinity: true }),
        (score, blockNum, lpPct, lpUsd) => {
          const receiptA: IncidentReceipt = {
            version: "1.0",
            pool: BASE_POOL,
            dex: "pumpswap",
            score,
            action: score >= 70 ? "EXIT" : score >= 40 ? "WARN" : "OK",
            primary_rule: "HARD_TRIPWIRE_A_LP_REMOVE",
            evidence: {
              lp_removed_usd_5m: lpUsd,
              lp_removed_pct_5m: lpPct,
              reserve_drop_pct: lpPct,
              reserve_drop_pct_3_updates: lpPct,
              dev_sell_supply_pct_2m: 0,
              m5_sell_ratio: 0.85,
              whale_sell_position_pct: 0,
              serial_rug_count: 0,
              trigger_tx: "tx_sig_test",
              block_number: blockNum
            },
            data_source: "CoinGecko Analyst API (Onchain Solana)",
            timestamp_utc: "2026-12-03T12:00:00.000Z"
          };

          const receiptB: IncidentReceipt = {
            timestamp_utc: receiptA.timestamp_utc,
            data_source: receiptA.data_source,
            evidence: {
              block_number: receiptA.evidence.block_number,
              trigger_tx: receiptA.evidence.trigger_tx,
              serial_rug_count: receiptA.evidence.serial_rug_count,
              whale_sell_position_pct: receiptA.evidence.whale_sell_position_pct,
              m5_sell_ratio: receiptA.evidence.m5_sell_ratio,
              dev_sell_supply_pct_2m: receiptA.evidence.dev_sell_supply_pct_2m,
              reserve_drop_pct_3_updates: receiptA.evidence.reserve_drop_pct_3_updates,
              reserve_drop_pct: receiptA.evidence.reserve_drop_pct,
              lp_removed_pct_5m: receiptA.evidence.lp_removed_pct_5m,
              lp_removed_usd_5m: receiptA.evidence.lp_removed_usd_5m
            },
            primary_rule: receiptA.primary_rule,
            action: receiptA.action,
            score: receiptA.score,
            dex: receiptA.dex,
            pool: receiptA.pool,
            version: receiptA.version
          };

          const hashA = hashIncidentReceipt(receiptA);
          const hashB = hashIncidentReceipt(receiptB);
          expect(hashA).toBe(hashB);
          expect(hashA).toMatch(/^[a-f0-9]{64}$/);
        }
      ),
      { numRuns: 250 }
    );
  });

  it("AgentSafetyGuard NEVER permits disallowed mints, destination mismatch, out-of-range slippage, kill switch, or duplicate receipts (500 runs)", () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 50 }).filter((s) => s.trim() !== USDC_MINT && s.trim() !== SOL_MINT),
        fc.integer({ min: -10_000, max: 100_000 }).filter((n) => n < 10 || n > 5000),
        fc.double({ min: 15.01, max: 100, noNaN: true, noDefaultInfinity: true }),
        sha256Arb,
        (badMint, badSlippage, highImpact, receiptHash) => {
          const guard = new AgentSafetyGuard({
            maxPriceImpactPct: 15,
            perGuardCooldownMs: 300_000,
            maxGlobalExitsPerHour: 10
          });

          // 1. Disallowed mint (including whitespace-only strings!)
          const mintRes = guard.checkAndReserveExecution({
            guardId: "g1",
            receiptHash,
            poolAddress: BASE_POOL,
            mode: "auto",
            status: "active",
            exitTarget: "USDC",
            outputMint: badMint,
            ownerWallet: VALID_OWNER,
            destinationOwner: VALID_OWNER,
            slippageBps: 150,
            priceImpactPct: 1.5,
            nowMs: 1_000_000
          });
          expect(mintRes.allowed).toBe(false);
          if (!mintRes.allowed) expect(mintRes.code).toBe("DISALLOWED_EXIT_MINT");

          // 2. Destination owner mismatch
          const destRes = guard.checkAndReserveExecution({
            guardId: "g1",
            receiptHash,
            poolAddress: BASE_POOL,
            mode: "auto",
            status: "active",
            exitTarget: "USDC",
            ownerWallet: VALID_OWNER,
            destinationOwner: OTHER_WALLET,
            slippageBps: 150,
            priceImpactPct: 1.5,
            nowMs: 1_000_000
          });
          expect(destRes.allowed).toBe(false);
          if (!destRes.allowed) expect(destRes.code).toBe("DESTINATION_MISMATCH");

          // 3. Out-of-range slippage
          const slipRes = guard.checkAndReserveExecution({
            guardId: "g1",
            receiptHash,
            poolAddress: BASE_POOL,
            mode: "auto",
            status: "active",
            exitTarget: "SOL",
            ownerWallet: VALID_OWNER,
            destinationOwner: VALID_OWNER,
            slippageBps: badSlippage,
            priceImpactPct: 1.5,
            nowMs: 1_000_000
          });
          expect(slipRes.allowed).toBe(false);
          if (!slipRes.allowed) expect(slipRes.code).toBe("SLIPPAGE_OUT_OF_RANGE");

          // 4. Price impact > cap -> recommends Ask Blink
          const impactRes = guard.checkAndReserveExecution({
            guardId: "g1",
            receiptHash,
            poolAddress: BASE_POOL,
            mode: "auto",
            status: "active",
            exitTarget: "USDC",
            ownerWallet: VALID_OWNER,
            destinationOwner: VALID_OWNER,
            slippageBps: 150,
            priceImpactPct: highImpact,
            nowMs: 1_000_000
          });
          expect(impactRes.allowed).toBe(false);
          if (!impactRes.allowed) {
            expect(impactRes.code).toBe("PRICE_IMPACT_EXCEEDED");
            expect(impactRes.recommendAskBlink).toBe(true);
          }

          // 5. Valid execution succeeds once, then duplicate receipt is rejected
          const okRes = guard.checkAndReserveExecution({
            guardId: "g1",
            receiptHash,
            poolAddress: BASE_POOL,
            mode: "auto",
            status: "active",
            exitTarget: "USDC",
            ownerWallet: VALID_OWNER,
            destinationOwner: VALID_OWNER,
            slippageBps: 150,
            priceImpactPct: 2.0,
            nowMs: 1_000_000
          });
          expect(okRes.allowed).toBe(true);

          const dupRes = guard.checkAndReserveExecution({
            guardId: "g1",
            receiptHash,
            poolAddress: BASE_POOL,
            mode: "auto",
            status: "active",
            exitTarget: "USDC",
            ownerWallet: VALID_OWNER,
            destinationOwner: VALID_OWNER,
            slippageBps: 150,
            priceImpactPct: 2.0,
            nowMs: 2_000_000
          });
          expect(dupRes.allowed).toBe(false);
          if (!dupRes.allowed) expect(dupRes.code).toBe("DUPLICATE_RECEIPT");

          // 6. Kill switch active blocks all executions
          guard.setEmergencyPaused(true);
          const pausedRes = guard.checkAndReserveExecution({
            guardId: "g2",
            receiptHash,
            poolAddress: BASE_POOL,
            mode: "auto",
            status: "active",
            exitTarget: "USDC",
            ownerWallet: VALID_OWNER,
            destinationOwner: VALID_OWNER,
            slippageBps: 150,
            priceImpactPct: 1.0,
            nowMs: 3_000_000
          });
          expect(pausedRes.allowed).toBe(false);
          if (!pausedRes.allowed) {
            expect(pausedRes.code).toBe("KILL_SWITCH_ACTIVE");
            expect(pausedRes.recommendAskBlink).toBe(true);
          }
        }
      ),
      { numRuns: 500 }
    );
  });

  it("SPL Token Approve/Revoke/TransferChecked instruction builders encode exact wire layout across 200 fuzzed u64 amounts", () => {
    const owner = Keypair.generate().publicKey;
    const delegate = Keypair.generate().publicKey;
    const mint = Keypair.generate().publicKey;
    const sourceAta = deriveAssociatedTokenAddress(owner, mint);
    const destAta = deriveAssociatedTokenAddress(delegate, mint);

    fc.assert(
      fc.property(
        fc.bigInt({ min: 0n, max: (1n << 64n) - 1n }),
        fc.integer({ min: 0, max: 18 }),
        (amountRaw, decimals) => {
          const approveIx = buildSplApproveInstruction({
            sourceAta,
            delegate,
            owner,
            amountRaw
          });
          expect(approveIx.programId.toBase58()).toBe(TOKEN_PROGRAM_ID_STR);
          expect(approveIx.data.length).toBe(9);
          expect(approveIx.data[0]).toBe(SPL_TOKEN_INSTRUCTION.APPROVE);
          expect(approveIx.data.readBigUInt64LE(1)).toBe(amountRaw);
          expect(approveIx.keys[2]?.isSigner).toBe(true);

          const revokeIx = buildSplRevokeInstruction({ sourceAta, owner });
          expect(revokeIx.data.length).toBe(1);
          expect(revokeIx.data[0]).toBe(SPL_TOKEN_INSTRUCTION.REVOKE);
          expect(revokeIx.keys[1]?.isSigner).toBe(true);

          const transferIx = buildSplTransferCheckedInstruction({
            sourceAta,
            mint,
            destinationAta: destAta,
            delegate,
            amountRaw,
            decimals
          });
          expect(transferIx.data.length).toBe(10);
          expect(transferIx.data[0]).toBe(SPL_TOKEN_INSTRUCTION.TRANSFER_CHECKED);
          expect(transferIx.data.readBigUInt64LE(1)).toBe(amountRaw);
          expect(transferIx.data[9]).toBe(decimals);
          expect(transferIx.keys[3]?.isSigner).toBe(true);
        }
      ),
      { numRuns: 200 }
    );
  });
});
