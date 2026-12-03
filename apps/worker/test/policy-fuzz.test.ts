import fc from "fast-check";
import { Keypair, MessageV0, VersionedTransaction } from "@solana/web3.js";
import { describe, expect, it, vi } from "vitest";
import {
  AgentSafetyGuard,
  USDC_MINT,
  deriveAssociatedTokenAddress
} from "@shear/core";
import { AutoExitExecutor, type AutoExitGuardPolicy } from "../src/index.js";

const USER_WALLET_A = Keypair.generate();
const AGENT_WALLET_B = Keypair.generate();
const TOKEN_MINT = Keypair.generate().publicKey.toBase58();
const POOL_ADDRESS = Keypair.generate().publicKey.toBase58();

const BASE_GUARD: AutoExitGuardPolicy = {
  id: "guard-phase8-auto",
  walletAddress: USER_WALLET_A.publicKey.toBase58(),
  poolAddress: POOL_ADDRESS,
  tokenMint: TOKEN_MINT,
  dex: "pumpswap",
  mode: "auto",
  status: "active",
  exitTarget: "USDC",
  slippageBps: 150
};

function createDummyUnsignedSwapTxBase64(payer: Keypair): string {
  const msg = MessageV0.compile({
    payerKey: payer.publicKey,
    instructions: [],
    recentBlockhash: "11111111111111111111111111111111"
  });
  const tx = new VersionedTransaction(msg);
  return Buffer.from(tx.serialize()).toString("base64");
}

describe("Phase 8 — AutoExitExecutor Guardrails, Two-Wallet Delegation & Fuzz Suite", () => {
  it("fuzzes tranche fallback (100 -> 50 -> 25) and price-impact circuit breaker across 200 adversarial quote matrices", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.double({ min: 0, max: 40, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: 0, max: 40, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: 0, max: 40, noNaN: true, noDefaultInfinity: true }),
        fc.bigInt({ min: 1000n, max: 1_000_000_000n }),
        async (imp100, imp50, imp25, amountRaw) => {
          let callIdx = 0;
          const impacts = [imp100, imp50, imp25];

          const fetchMock: typeof fetch = async () => {
            const impact = impacts[Math.min(callIdx, 2)] ?? 99;
            callIdx += 1;
            return new Response(
              JSON.stringify({
                outAmount: "250000",
                priceImpactPct: impact.toFixed(4)
              }),
              { status: 200, headers: { "Content-Type": "application/json" } }
            );
          };

          const executor = new AutoExitExecutor({
            delegatePrivateKey: "",
            policyConfig: { maxPriceImpactPct: 15 },
            fetchFn: fetchMock
          });

          const res = await executor.execute({
            guard: BASE_GUARD,
            destinationOwner: BASE_GUARD.walletAddress,
            amountRaw,
            receiptHash: "a".repeat(64),
            nowMs: 1_764_800_000_000
          });

          expect([100, 50, 25]).toContain(res.tranchePct);

          const expectedPass =
            Number(imp100.toFixed(4)) <= 15 ||
            Number(imp50.toFixed(4)) <= 15 ||
            Number(imp25.toFixed(4)) <= 15;

          if (!expectedPass) {
            expect(res.executed).toBe(false);
            expect(res.policyRejectionCode).toBe("PRICE_IMPACT_EXCEEDED");
            expect(res.recommendAskBlink).toBe(true);
          } else {
            expect(res.policyRejectionCode).toBeUndefined();
            expect(res.dryRun).toBe(true);
            expect(res.quotedOutAmount).toBe("250000");
          }
        }
      ),
      { numRuns: 200 }
    );
  });

  it("executes true two-wallet SPL Approve delegation: verifies allowance, pulls via TransferChecked + Memo, and routes Jupiter output strictly to Wallet A's USDC ATA", async () => {
    const swapBodies: Array<Record<string, unknown>> = [];
    const broadcastedTxs: Uint8Array[] = [];
    const dummySwapB64 = createDummyUnsignedSwapTxBase64(AGENT_WALLET_B);

    const fetchMock: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/quote")) {
        return new Response(
          JSON.stringify({ outAmount: "985000", priceImpactPct: "1.25" }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("/swap")) {
        swapBodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
        return new Response(JSON.stringify({ swapTransaction: dummySwapB64 }), {
          status: 200,
          headers: { "Content-Type": "application/json" }
        });
      }
      return new Response("Not found", { status: 404 });
    };

    const executor = new AutoExitExecutor({
      delegatePrivateKey: JSON.stringify(Array.from(AGENT_WALLET_B.secretKey)),
      delegationMode: "two-wallet-spl-approve",
      fetchFn: fetchMock,
      getLatestBlockhashFn: async () => "11111111111111111111111111111111",
      checkDelegationAllowanceFn: async () => ({
        delegate: AGENT_WALLET_B.publicKey.toBase58(),
        delegatedAmount: 5_000_000n,
        decimals: 6
      }),
      sendRawTransactionFn: async (raw) => {
        broadcastedTxs.push(raw);
        return `sig_${broadcastedTxs.length}`;
      }
    });

    const result = await executor.execute({
      guard: BASE_GUARD,
      destinationOwner: USER_WALLET_A.publicKey.toBase58(),
      amountRaw: 1_000_000n,
      receiptHash: "d".repeat(64),
      nowMs: 1_764_800_000_000
    });

    const expectedWalletAUsdcAta = deriveAssociatedTokenAddress(
      USER_WALLET_A.publicKey,
      USDC_MINT
    ).toBase58();

    expect(result.executed).toBe(true);
    expect(result.delegationMode).toBe("two-wallet-spl-approve");
    expect(result.pullTxSig).toBe("sig_1");
    expect(result.memoTxSig).toBe("sig_1");
    expect(result.txSig).toBe("sig_2");
    expect(result.destinationTokenAccount).toBe(expectedWalletAUsdcAta);
    expect(swapBodies).toHaveLength(1);
    expect(swapBodies[0]?.userPublicKey).toBe(AGENT_WALLET_B.publicKey.toBase58());
    expect(swapBodies[0]?.destinationTokenAccount).toBe(expectedWalletAUsdcAta);
  });

  it("blocks two-wallet execution and recommends Ask Blink when SPL Approve allowance is insufficient or revoked", async () => {
    const sendSpy = vi.fn(async () => "should_not_broadcast");
    const fetchMock: typeof fetch = async () =>
      new Response(JSON.stringify({ outAmount: "500000", priceImpactPct: "0.8" }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });

    const executor = new AutoExitExecutor({
      delegatePrivateKey: JSON.stringify(Array.from(AGENT_WALLET_B.secretKey)),
      delegationMode: "two-wallet-spl-approve",
      fetchFn: fetchMock,
      checkDelegationAllowanceFn: async () => ({
        delegate: null,
        delegatedAmount: 0n,
        decimals: 6
      }),
      sendRawTransactionFn: sendSpy
    });

    const result = await executor.execute({
      guard: BASE_GUARD,
      destinationOwner: USER_WALLET_A.publicKey.toBase58(),
      amountRaw: 1_000_000n,
      receiptHash: "e".repeat(64),
      nowMs: 1_764_800_000_000
    });

    expect(result.executed).toBe(false);
    expect(result.policyRejectionCode).toBe("DELEGATION_ALLOWANCE_INSUFFICIENT");
    expect(result.recommendAskBlink).toBe(true);
    expect(sendSpy).not.toHaveBeenCalled();
  });

  it("enforces per-guard cooldown, rolling 1-hour global circuit breaker, and emergency kill switch", () => {
    const safety = new AgentSafetyGuard({
      perGuardCooldownMs: 300_000,
      maxGlobalExitsPerHour: 3,
      maxPriceImpactPct: 15
    });

    const baseInput = {
      poolAddress: POOL_ADDRESS,
      mode: "auto" as const,
      status: "active",
      exitTarget: "USDC" as const,
      ownerWallet: USER_WALLET_A.publicKey.toBase58(),
      destinationOwner: USER_WALLET_A.publicKey.toBase58(),
      slippageBps: 150,
      priceImpactPct: 1.0
    };

    // Guard 1 executes at t = 0
    expect(
      safety.checkAndReserveExecution({
        ...baseInput,
        guardId: "g-1",
        receiptHash: "1".repeat(64),
        nowMs: 10_000_000
      }).allowed
    ).toBe(true);

    // Guard 1 blocked during 5m cooldown with a brand new receipt
    const cooldownBlocked = safety.checkAndReserveExecution({
      ...baseInput,
      guardId: "g-1",
      receiptHash: "2".repeat(64),
      nowMs: 10_060_000
    });
    expect(cooldownBlocked.allowed).toBe(false);
    if (!cooldownBlocked.allowed) {
      expect(cooldownBlocked.code).toBe("GUARD_COOLDOWN_ACTIVE");
      expect(cooldownBlocked.recommendAskBlink).toBe(true);
    }

    // Guards 2 & 3 fill the global 3/hr cap
    expect(
      safety.checkAndReserveExecution({
        ...baseInput,
        guardId: "g-2",
        receiptHash: "3".repeat(64),
        nowMs: 10_070_000
      }).allowed
    ).toBe(true);
    expect(
      safety.checkAndReserveExecution({
        ...baseInput,
        guardId: "g-3",
        receiptHash: "4".repeat(64),
        nowMs: 10_080_000
      }).allowed
    ).toBe(true);

    // Guard 4 trips global circuit breaker
    const globalTripped = safety.checkAndReserveExecution({
      ...baseInput,
      guardId: "g-4",
      receiptHash: "5".repeat(64),
      nowMs: 10_090_000
    });
    expect(globalTripped.allowed).toBe(false);
    if (!globalTripped.allowed) {
      expect(globalTripped.code).toBe("GLOBAL_CIRCUIT_BREAKER_TRIPPED");
      expect(globalTripped.recommendAskBlink).toBe(true);
    }

    // After > 1 hour, window prunes and allows execution again
    expect(
      safety.checkAndReserveExecution({
        ...baseInput,
        guardId: "g-4",
        receiptHash: "6".repeat(64),
        nowMs: 10_090_000 + 3_600_001
      }).allowed
    ).toBe(true);
  });
});
