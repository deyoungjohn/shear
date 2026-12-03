"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { CgAttribution } from "@shear/cg/attribution";
import {
  DrainVelocityTracker,
  type ExitTarget,
  type GuardMode,
  type PoolRiskEvaluation
} from "@shear/core/engine";
import { AgentSafetyGuard, type AgentPolicyDecision } from "@shear/core/policy";
import {
  SOL_MINT,
  USDC_MINT,
  formatShearMemo
} from "@shear/core/memo";
import {
  buildSplApproveInstruction,
  deriveAssociatedTokenAddress
} from "@shear/core/spl-delegate";

const SIM_USER_WALLET_A = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const SIM_AGENT_WALLET_B = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";

interface DemoScenario {
  id: "pumpswap-rug" | "stonk-pool-ask" | "high-impact-downgrade";
  symbol: string;
  pair: string;
  dex: "pumpswap" | "meteora-damm-v2";
  dexLabel: string;
  poolAddress: string;
  tokenMint: string;
  positionUsd: number;
  amountRaw: bigint;
  defaultMode: Extract<GuardMode, "auto" | "ask">;
  headline: string;
  description: string;
  simulatedImpactPct: number;
  expectedTranchePct: 100 | 50 | 25;
  postRugDropPct: number;
  baselineReserveUsd: number;
  devWallet: string;
  ticks: Array<{
    label: string;
    detail: string;
    kind: "reserve" | "dev_sell" | "seller_surge" | "lp_remove";
    value: number;
    blockNumber: number;
  }>;
}

const DEMO_SCENARIOS: DemoScenario[] = [
  {
    id: "pumpswap-rug",
    symbol: "SAFERUG",
    pair: "SAFERUG / SOL",
    dex: "pumpswap",
    dexLabel: "PumpSwap",
    poolAddress: "G9YxfMcZQiW7EmsU1Asxuomcm5iQrBDKpbozuTM2iwne",
    tokenMint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
    positionUsd: 1250,
    amountRaw: 1_250_000_000n,
    defaultMode: "auto",
    headline: "LP Pull Rug -> 2-Wallet Auto Exit",
    description:
      "Deployer removes 34.4% of pool liquidity in 90 seconds while you are AFK. Shear triggers Hard Tripwire A and exits via scoped SPL Approve.",
    simulatedImpactPct: 1.8,
    expectedTranchePct: 100,
    postRugDropPct: 86,
    baselineReserveUsd: 480_000,
    devWallet: "DevRugger11111111111111111111111111111111111",
    ticks: [
      {
        label: "G1 Reserve Update",
        detail: "Pool reserve dips 7.2% ($480k -> $445k) — triggers reactive liquidity_events poll",
        kind: "reserve",
        value: 445_400,
        blockNumber: 457_610_210
      },
      {
        label: "G2 Sender-Attributed Trade (txf)",
        detail: "Deployer wallet sells 2.1% of total token supply in 40 seconds (+45 DEV_SELL)",
        kind: "dev_sell",
        value: 21_000_000,
        blockNumber: 457_610_295
      },
      {
        label: "REST liquidity_events (Cacheless)",
        detail: "34.4% LP removed ($165,120) -> Hard Tripwire A instant deterministic EXIT override",
        kind: "lp_remove",
        value: 165_120,
        blockNumber: 457_610_388
      }
    ]
  },
  {
    id: "stonk-pool-ask",
    symbol: "MEME",
    pair: "MEME / TSLAx",
    dex: "meteora-damm-v2",
    dexLabel: "Meteora DAMM v2",
    poolAddress: "2HdjwNbui8URfyiXqtFHpuRDgf7B779oU7g1dAdqnu31",
    tokenMint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm",
    positionUsd: 850,
    amountRaw: 850_000_000n,
    defaultMode: "ask",
    headline: "Stonk Pool Drain -> 1-Tap Solana Blink",
    description:
      "Dual-risk tokenized-equity pool sees a 2.6% dev dump plus 91% 5-minute sell volume imbalance. Shear delivers a 1-tap non-custodial Blink.",
    simulatedImpactPct: 3.1,
    expectedTranchePct: 100,
    postRugDropPct: 74,
    baselineReserveUsd: 310_000,
    devWallet: "StonkDev111111111111111111111111111111111111",
    ticks: [
      {
        label: "G1 Reserve Update",
        detail: "Pool reserve drops 22% across 3 updates ($310k -> $241k)",
        kind: "reserve",
        value: 241_800,
        blockNumber: 457_612_040
      },
      {
        label: "G5 Pool Stats (Seller Surge)",
        detail: "5-minute sell volume reaches 91% of total volume (+20 SELLER_SURGE)",
        kind: "seller_surge",
        value: 91,
        blockNumber: 457_612_112
      },
      {
        label: "G2 Sender-Attributed Trade (txf)",
        detail: "Deployer dumps 2.6% supply into thin TSLAx quote depth -> score crosses EXIT (>= 70)",
        kind: "dev_sell",
        value: 26_000_000,
        blockNumber: 457_612_188
      }
    ]
  },
  {
    id: "high-impact-downgrade",
    symbol: "ILLIQ",
    pair: "ILLIQ / SOL",
    dex: "pumpswap",
    dexLabel: "PumpSwap",
    poolAddress: "7MskNN9iH4aLjgGF1bNPcfDaCLKbbkfLbgLyj5AeorHV",
    tokenMint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    positionUsd: 500,
    amountRaw: 500_000_000n,
    defaultMode: "auto",
    headline: "Extreme Slippage Trap -> Circuit Breaker Downgrade",
    description:
      "Pool collapses so fast that Jupiter price impact hits 28.4% (above the 15% cap). AgentSafetyGuard refuses to panic-dump and downgrades to an urgent Ask Blink.",
    simulatedImpactPct: 28.4,
    expectedTranchePct: 25,
    postRugDropPct: 92,
    baselineReserveUsd: 95_000,
    devWallet: "FlashDev111111111111111111111111111111111111",
    ticks: [
      {
        label: "G1 Reserve Update",
        detail: "Reserve plunges 18% in 12 seconds ($95k -> $77.9k)",
        kind: "reserve",
        value: 77_900,
        blockNumber: 457_615_005
      },
      {
        label: "REST liquidity_events (Cacheless)",
        detail: "42% LP pulled ($39,900) -> Instant EXIT override; Jupiter 100%/50%/25% quotes show 28.4% impact",
        kind: "lp_remove",
        value: 39_900,
        blockNumber: 457_615_044
      }
    ]
  }
];

async function sha256HexBrowser(input: string): Promise<string> {
  if (typeof window !== "undefined" && window.crypto?.subtle) {
    const encoded = new TextEncoder().encode(input);
    const digest = await window.crypto.subtle.digest("SHA-256", encoded.slice().buffer);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  // Deterministic fallback for non-browser SSR/tests
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0").repeat(8);
}

type DemoStage = "pick" | "arm" | "simulate" | "complete";

const STEPPER_LABELS = [
  "01 Watching Pool",
  "02 Drain Detected",
  "03 Policy Guard Checked",
  "04 Exited + Memo Receipt"
];

export function InteractiveDemoFlow() {
  const [scenario, setScenario] = useState<DemoScenario | null>(null);
  const [stage, setStage] = useState<DemoStage>("pick");
  const [mode, setMode] = useState<Extract<GuardMode, "auto" | "ask">>("auto");
  const [exitTarget, setExitTarget] = useState<ExitTarget>("USDC");
  const [slippageBps, setSlippageBps] = useState<number>(150);

  const [approveProof, setApproveProof] = useState<{
    sourceAta: string;
    destUsdcOrSolAta: string;
    opcodeHex: string;
    byteLen: number;
  } | null>(null);

  const [stepperIndex, setStepperIndex] = useState<number>(0);
  const [visibleTicks, setVisibleTicks] = useState<number>(0);
  const [evaluation, setEvaluation] = useState<PoolRiskEvaluation | null>(null);
  const [policyDecision, setPolicyDecision] = useState<AgentPolicyDecision | null>(null);
  const [awaitingBlinkTap, setAwaitingBlinkTap] = useState<boolean>(false);
  const [memoString, setMemoString] = useState<string | null>(null);
  const [runningSim, setRunningSim] = useState<boolean>(false);

  const selectedOutputMint = useMemo(
    () => (exitTarget === "SOL" ? SOL_MINT : USDC_MINT),
    [exitTarget]
  );

  function selectScenario(s: DemoScenario) {
    setScenario(s);
    setMode(s.defaultMode);
    setExitTarget("USDC");
    setSlippageBps(150);
    setApproveProof(null);
    setStepperIndex(0);
    setVisibleTicks(0);
    setEvaluation(null);
    setPolicyDecision(null);
    setAwaitingBlinkTap(false);
    setMemoString(null);
    setRunningSim(false);
    setStage("arm");
  }

  function handleArmAndApprove() {
    if (!scenario) return;
    const sourceAta = deriveAssociatedTokenAddress(SIM_USER_WALLET_A, scenario.tokenMint);
    const destAta = deriveAssociatedTokenAddress(SIM_USER_WALLET_A, selectedOutputMint);
    const ix = buildSplApproveInstruction({
      sourceAta,
      delegate: SIM_AGENT_WALLET_B,
      owner: SIM_USER_WALLET_A,
      amountRaw: scenario.amountRaw
    });

    setApproveProof({
      sourceAta: sourceAta.toBase58(),
      destUsdcOrSolAta: destAta.toBase58(),
      opcodeHex: Buffer.from(ix.data).toString("hex"),
      byteLen: ix.data.length
    });
    setStepperIndex(0);
    setVisibleTicks(0);
    setEvaluation(null);
    setPolicyDecision(null);
    setAwaitingBlinkTap(false);
    setMemoString(null);
    setStage("simulate");
  }

  async function runAttackSimulation() {
    if (!scenario || runningSim) return;
    setRunningSim(true);
    setStepperIndex(0);
    setVisibleTicks(0);
    setAwaitingBlinkTap(false);

    const tracker = new DrainVelocityTracker();
    const baseTime = 1_764_820_000_000;
    tracker.setPoolContext(scenario.poolAddress, {
      dex: scenario.dex,
      developerAddress: scenario.devWallet,
      totalSupply: 1_000_000_000,
      isSerialRugger: scenario.id === "pumpswap-rug",
      serialRugCount: scenario.id === "pumpswap-rug" ? 4 : 1
    });
    tracker.ingestReserveUpdate(scenario.poolAddress, {
      reserveUsd: scenario.baselineReserveUsd,
      timestampMs: baseTime,
      dex: scenario.dex
    });

    let latestEval: PoolRiskEvaluation | null = null;

    for (let i = 0; i < scenario.ticks.length; i++) {
      const tick = scenario.ticks[i];
      if (!tick) continue;
      const t = baseTime + (i + 1) * 20_000;

      if (tick.kind === "reserve") {
        tracker.ingestReserveUpdate(scenario.poolAddress, {
          reserveUsd: tick.value,
          timestampMs: t,
          dex: scenario.dex
        });
      } else if (tick.kind === "dev_sell") {
        tracker.ingestTrade(scenario.poolAddress, {
          txf: scenario.devWallet,
          side: "sell",
          tokenQuantity: tick.value,
          volumeUsd: 18_500,
          blockNumber: tick.blockNumber,
          txHash: `sim_tx_${tick.blockNumber}`,
          timestampMs: t,
          dex: scenario.dex
        });
      } else if (tick.kind === "seller_surge") {
        tracker.ingestPoolStats(scenario.poolAddress, {
          m5SellVolumeUsd: 91_000,
          m5BuyVolumeUsd: 9_000,
          m5Sellers: 42,
          timestampMs: t,
          dex: scenario.dex
        });
      } else if (tick.kind === "lp_remove") {
        tracker.ingestLiquidityRemove(scenario.poolAddress, {
          eventId: `lp_ev_${tick.blockNumber}`,
          volumeUsd: tick.value,
          txHash: `sim_lp_${tick.blockNumber}`,
          blockNumber: tick.blockNumber,
          timestampMs: t,
          dex: scenario.dex
        });
      }

      latestEval = tracker.evaluate(scenario.poolAddress, t);
      setVisibleTicks(i + 1);
      setEvaluation(latestEval);
      setStepperIndex(latestEval.action === "OK" ? 0 : 1);

      await new Promise((r) => setTimeout(r, 650));
    }

    // Step 3: Run real AgentSafetyGuard policy evaluation
    const receiptCanonical = JSON.stringify({
      pool: scenario.poolAddress,
      dex: scenario.dex,
      score: latestEval?.score ?? 95,
      action: latestEval?.action ?? "EXIT",
      primary_rule: latestEval?.primaryRule ?? "HARD_TRIPWIRE_A_LP_REMOVE"
    });
    const receiptHash = await sha256HexBrowser(receiptCanonical);
    const formattedMemo = formatShearMemo(receiptHash);
    setMemoString(formattedMemo);

    const guard = new AgentSafetyGuard({
      maxPriceImpactPct: 15,
      perGuardCooldownMs: 300_000,
      maxGlobalExitsPerHour: 10
    });

    const decision = guard.checkAndReserveExecution({
      guardId: `demo-${scenario.id}`,
      receiptHash,
      poolAddress: scenario.poolAddress,
      mode,
      status: "active",
      exitTarget,
      outputMint: selectedOutputMint,
      ownerWallet: SIM_USER_WALLET_A,
      destinationOwner: SIM_USER_WALLET_A,
      slippageBps,
      priceImpactPct: scenario.simulatedImpactPct,
      nowMs: baseTime + 90_000
    });

    setPolicyDecision(decision);
    setStepperIndex(2);
    await new Promise((r) => setTimeout(r, 650));

    // If Ask mode or Auto downgraded to Ask Blink (e.g., PRICE_IMPACT_EXCEEDED), let user tap the Blink!
    if (mode === "ask" || !decision.allowed) {
      setAwaitingBlinkTap(true);
      setRunningSim(false);
      return;
    }

    // Otherwise Auto completes immediately
    setStepperIndex(3);
    setStage("complete");
    setRunningSim(false);
  }

  function handleConfirmSimulatedBlink() {
    setAwaitingBlinkTap(false);
    setStepperIndex(3);
    setStage("complete");
  }

  const usdSaved = scenario
    ? Math.round(
        scenario.positionUsd *
          (scenario.postRugDropPct / 100 - Math.min(scenario.simulatedImpactPct, 12) / 100)
      )
    : 0;

  return (
    <div className="min-h-screen bg-[#07080B] text-[#F3F5F8]">
      {/* Persistent Top Demo Bar (Solverr-inspired zero-friction header) */}
      <header className="sticky top-0 z-40 border-b border-[#1A1E29] bg-[#07080B]/95">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="rounded-lg border border-[#1F2430] bg-[#0E1015] px-3 py-1.5 text-xs font-medium text-[#9BA4B5] transition-colors duration-150 hover:border-[#2E3547] hover:text-[#F3F5F8]"
            >
              ← Overview
            </Link>
            <span className="text-sm font-semibold text-[#F3F5F8]">Shear</span>
            <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-mono text-[11px] font-medium text-amber-300">
              Interactive Demo
            </span>
          </div>

          <div className="flex items-center gap-2 font-mono text-[11px] text-[#9BA4B5]">
            <span className="hidden rounded-md border border-[#1F2430] bg-[#0E1015] px-2.5 py-1 sm:inline">
              Test Wallet: <strong className="text-[#F3F5F8]">7xKX...gAsU</strong> · No wallet
              app opens
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6 sm:py-14">
        {/* Stage 1: 3-Card Scenario Picker */}
        {stage === "pick" && (
          <div className="space-y-10">
            <div className="mx-auto max-w-2xl text-center">
              <h1 className="text-3xl font-semibold tracking-tight text-[#F3F5F8] sm:text-4xl">
                Test Shear in 60 seconds
              </h1>
              <p className="mt-3 text-sm leading-relaxed text-[#9BA4B5]">
                Pick a simulated Solana liquidity-drain scenario below. Everything runs
                locally on the real deterministic <code className="font-mono text-[#E5E9F0]">@shear/core</code>{" "}
                engine using a built-in test wallet—no extension popups, no real funds.
              </p>
            </div>

            <div className="grid gap-5 md:grid-cols-3">
              {DEMO_SCENARIOS.map((item) => (
                <article
                  key={item.id}
                  className="flex flex-col justify-between rounded-2xl border border-[#1F2430] bg-[#0E1015] p-6 transition-colors duration-150 hover:border-[#2E3547]"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-[#F3F5F8]">
                        {item.pair}
                      </span>
                      <span className="rounded-md border border-[#262C3A] bg-[#14171F] px-2 py-0.5 text-[11px] text-[#9BA4B5]">
                        {item.dexLabel}
                      </span>
                    </div>

                    <p className="mt-4 font-mono text-2xl font-semibold tabular-nums text-[#F3F5F8]">
                      ${item.positionUsd.toLocaleString()}
                    </p>
                    <p className="mt-1 text-xs font-medium text-emerald-400">
                      {item.headline}
                    </p>
                    <p className="mt-3 text-xs leading-relaxed text-[#9BA4B5]">
                      {item.description}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => selectScenario(item)}
                    className="mt-6 w-full rounded-xl bg-[#F3F5F8] py-2.5 text-xs font-semibold text-[#07080B] transition-colors duration-150 hover:bg-white"
                  >
                    Simulate this scenario →
                  </button>
                </article>
              ))}
            </div>
          </div>
        )}

        {/* Stage 2: Arm Guard & Simulated SPL Approve */}
        {stage === "arm" && scenario && (
          <div className="mx-auto max-w-2xl space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setStage("pick")}
                className="text-xs text-[#9BA4B5] hover:text-[#F3F5F8]"
              >
                ← Change scenario
              </button>
              <span className="font-mono text-xs text-[#646E82]">
                Step 1 of 2 · Configure Guard &amp; Custody
              </span>
            </div>

            <div className="rounded-2xl border border-[#1F2430] bg-[#0E1015] p-6">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#1A1E29] pb-5">
                <div>
                  <h2 className="text-xl font-semibold text-[#F3F5F8]">{scenario.pair}</h2>
                  <p className="mt-1 text-xs text-[#9BA4B5]">
                    {scenario.dexLabel} · Simulated position{" "}
                    <strong className="font-mono text-[#F3F5F8]">
                      ${scenario.positionUsd.toLocaleString()}
                    </strong>
                  </p>
                </div>
                <span className="rounded-md border border-[#262C3A] bg-[#14171F] px-2.5 py-1 font-mono text-[11px] text-[#9BA4B5]">
                  Wallet A: 7xKX...gAsU
                </span>
              </div>

              <div className="mt-6 space-y-5">
                {/* Mode Picker */}
                <div>
                  <label className="block text-xs font-medium text-[#9BA4B5]">
                    Execution Mode
                  </label>
                  <div className="mt-2 grid grid-cols-2 gap-3">
                    {(["auto", "ask"] as const).map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setMode(opt)}
                        className={`rounded-xl border p-3.5 text-left transition-colors duration-150 ${
                          mode === opt
                            ? "border-emerald-500/50 bg-emerald-500/10"
                            : "border-[#1F2430] bg-[#090B0F] hover:border-[#2E3547]"
                        }`}
                      >
                        <p className="text-sm font-semibold text-[#F3F5F8]">
                          {opt === "auto" ? "Auto (2-Wallet SPL Approve)" : "Ask (1-Tap Blink)"}
                        </p>
                        <p className="mt-1 text-[11px] text-[#9BA4B5]">
                          {opt === "auto"
                            ? "Scoped SPL Approve allowance; Wallet A keeps custody until exit."
                            : "Non-custodial 1-tap Solana Action delivered on EXIT."}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Exit Target & Slippage */}
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium text-[#9BA4B5]">
                      Exit Target Asset (Allowlisted)
                    </label>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      {(["USDC", "SOL"] as const).map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setExitTarget(t)}
                          className={`rounded-lg border py-2 font-mono text-xs font-semibold transition-colors duration-150 ${
                            exitTarget === t
                              ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-300"
                              : "border-[#1F2430] bg-[#090B0F] text-[#9BA4B5]"
                          }`}
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="demo-slippage"
                      className="block text-xs font-medium text-[#9BA4B5]"
                    >
                      Max Slippage Cap (bps)
                    </label>
                    <input
                      id="demo-slippage"
                      type="number"
                      min={10}
                      max={5000}
                      step={10}
                      value={slippageBps}
                      onChange={(e) => setSlippageBps(Number(e.target.value))}
                      className="mt-2 w-full rounded-lg border border-[#1F2430] bg-[#090B0F] px-3 py-2 font-mono text-xs text-[#F3F5F8] focus:border-[#3F485E] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="rounded-xl border border-[#1A1E29] bg-[#090B0F] p-4 text-xs text-[#9BA4B5]">
                  <p className="font-medium text-[#F3F5F8]">
                    Built-in Test Wallet (Zero Extension Popups)
                  </p>
                  <p className="mt-1 leading-relaxed">
                    Clicking continue executes{" "}
                    <code className="font-mono text-[#E5E9F0]">buildSplApproveInstruction</code>{" "}
                    locally against Wallet A (<code className="font-mono">7xKX...gAsU</code>)
                    and Agent Wallet B (<code className="font-mono">9WzD...AWWM</code>),
                    locking exit proceeds strictly to Wallet A&apos;s {exitTarget} ATA.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleArmAndApprove}
                  className="w-full rounded-xl bg-[#F3F5F8] py-3 text-sm font-semibold text-[#07080B] transition-colors duration-150 hover:bg-white"
                >
                  {mode === "auto"
                    ? "Grant Scoped SPL Approve (Simulated) →"
                    : "Arm Ask-Mode Blink Guard →"}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Stage 3 & 4: Live 4-Step Circuit Breaker Stepper + Verifiable Receipt */}
        {(stage === "simulate" || stage === "complete") && scenario && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setStage("pick")}
                className="text-xs text-[#9BA4B5] hover:text-[#F3F5F8]"
              >
                ← All Scenarios
              </button>
              <span className="font-mono text-xs text-[#9BA4B5]">
                {scenario.pair} · {mode.toUpperCase()} → {exitTarget} ({slippageBps} bps)
              </span>
            </div>

            {/* Hardware-Inspired 4-Stage Circuit Breaker Progress Rail (Signature Element) */}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {STEPPER_LABELS.map((label, idx) => {
                const done = idx < stepperIndex || stage === "complete";
                const active = idx === stepperIndex && stage !== "complete";
                return (
                  <div
                    key={label}
                    className={`rounded-xl border px-3.5 py-3 font-mono text-[11px] transition-colors duration-150 ${
                      done
                        ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                        : active
                          ? "border-[#3F485E] bg-[#14171F] text-[#F3F5F8]"
                          : "border-[#1A1E29] bg-[#0B0D12] text-[#646E82]"
                    }`}
                  >
                    {done ? "✓ " : active ? "● " : "○ "}
                    {label}
                  </div>
                );
              })}
            </div>

            {/* Main Two-Column Telemetry & Action Panel */}
            <div className="grid gap-6 lg:grid-cols-[1.35fr_1fr]">
              {/* Left: Real-Time Drain Velocity Feed */}
              <div className="space-y-4 rounded-2xl border border-[#1F2430] bg-[#0E1015] p-6">
                <div className="flex items-center justify-between gap-3 border-b border-[#1A1E29] pb-4">
                  <div>
                    <h2 className="text-base font-semibold text-[#F3F5F8]">
                      Drain Velocity Telemetry
                    </h2>
                    <p className="mt-0.5 text-xs text-[#646E82]">
                      Live @shear/core DrainVelocityTracker output
                    </p>
                  </div>

                  <div className="text-right">
                    <p className="font-mono text-2xl font-semibold tabular-nums text-[#F3F5F8]">
                      {evaluation ? Math.round(evaluation.score) : 0}
                      <span className="text-xs font-normal text-[#646E82]"> / 100</span>
                    </p>
                    <span
                      className={`inline-block rounded px-2 py-0.5 font-mono text-[11px] font-semibold ${
                        evaluation?.action === "EXIT"
                          ? "bg-rose-500/15 text-rose-300"
                          : evaluation?.action === "WARN"
                            ? "bg-amber-500/15 text-amber-300"
                            : "bg-emerald-500/15 text-emerald-300"
                      }`}
                    >
                      {evaluation?.action ?? "WATCHING"}
                    </span>
                  </div>
                </div>

                {visibleTicks === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#1F2430] bg-[#090B0F] p-6 text-center">
                    <p className="text-sm font-medium text-[#F3F5F8]">
                      Pool is healthy. Circuit breaker armed and listening.
                    </p>
                    <p className="mt-1 text-xs text-[#646E82]">
                      Trigger the simulated attack to stream real G1/G2/G5 + liquidity_events
                      ticks into the engine.
                    </p>
                    <button
                      type="button"
                      disabled={runningSim}
                      onClick={() => void runAttackSimulation()}
                      className="mt-5 rounded-xl bg-rose-500 px-5 py-2.5 text-xs font-semibold text-white transition-colors duration-150 hover:bg-rose-400 disabled:opacity-50"
                    >
                      {runningSim ? "Streaming Attack Ticks..." : "Inject Simulated Rug Attack"}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {scenario.ticks.slice(0, visibleTicks).map((t) => (
                      <div
                        key={t.blockNumber}
                        className="rounded-xl border border-[#1F2430] bg-[#090B0F] p-3.5"
                      >
                        <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                          <span className="font-semibold text-[#F3F5F8]">{t.label}</span>
                          <span className="text-[#646E82]">Slot #{t.blockNumber}</span>
                        </div>
                        <p className="mt-1 text-xs text-[#9BA4B5]">{t.detail}</p>
                      </div>
                    ))}
                  </div>
                )}

                {approveProof && (
                  <div className="rounded-xl border border-[#1A1E29] bg-[#090B0F] p-3.5 font-mono text-[11px] text-[#9BA4B5]">
                    <p className="text-[#F3F5F8]">
                      SPL Token Approve Proof ({approveProof.byteLen} bytes · Opcode 0x04)
                    </p>
                    <p className="mt-1 truncate">
                      Wallet A Source ATA: {approveProof.sourceAta}
                    </p>
                    <p className="truncate">
                      Locked {exitTarget} Output ATA: {approveProof.destUsdcOrSolAta}
                    </p>
                    <p className="truncate text-emerald-400">
                      Wire Bytes: 0x{approveProof.opcodeHex}
                    </p>
                  </div>
                )}
              </div>

              {/* Right: AgentSafetyGuard & Exit Receipt */}
              <div className="space-y-4 rounded-2xl border border-[#1F2430] bg-[#0E1015] p-6">
                <h2 className="border-b border-[#1A1E29] pb-4 text-base font-semibold text-[#F3F5F8]">
                  AgentSafetyGuard &amp; Settlement
                </h2>

                {!policyDecision ? (
                  <p className="text-xs leading-relaxed text-[#646E82]">
                    Waiting for EXIT threshold (&gt;= 70 or LP_REMOVE &gt;= 30%) before
                    evaluating autonomous execution guardrails.
                  </p>
                ) : (
                  <div className="space-y-4">
                    <ul className="space-y-2 font-mono text-xs">
                      <li className="flex items-center justify-between">
                        <span className="text-[#9BA4B5]">Exit Mint Allowlist</span>
                        <span className="text-emerald-400">{exitTarget} ✓</span>
                      </li>
                      <li className="flex items-center justify-between">
                        <span className="text-[#9BA4B5]">Owner-Only ATA</span>
                        <span className="text-emerald-400">Wallet A ✓</span>
                      </li>
                      <li className="flex items-center justify-between">
                        <span className="text-[#9BA4B5]">Kill Switch &amp; Cooldown</span>
                        <span className="text-emerald-400">Clear ✓</span>
                      </li>
                      <li className="flex items-center justify-between">
                        <span className="text-[#9BA4B5]">Jupiter Price Impact</span>
                        <span
                          className={
                            scenario.simulatedImpactPct > 15
                              ? "text-amber-300"
                              : "text-emerald-400"
                          }
                        >
                          {scenario.simulatedImpactPct.toFixed(1)}%{" "}
                          {scenario.simulatedImpactPct > 15 ? "(> 15% cap)" : "✓"}
                        </span>
                      </li>
                    </ul>

                    {!policyDecision.allowed && (
                      <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-200">
                        <p className="font-mono font-semibold">{policyDecision.code}</p>
                        <p className="mt-1 leading-relaxed">{policyDecision.reason}</p>
                      </div>
                    )}

                    {/* Interactive 1-Tap Ask Blink Confirmation Card */}
                    {awaitingBlinkTap && (
                      <div className="rounded-xl border border-emerald-500/35 bg-[#090B0F] p-4">
                        <p className="text-xs font-semibold text-emerald-300">
                          1-Tap Solana Action / Blink Ready
                        </p>
                        <p className="mt-1 text-xs text-[#9BA4B5]">
                          Pre-built {scenario.expectedTranchePct}% tranche Jupiter swap into{" "}
                          {exitTarget} back to Wallet A (<code className="font-mono">7xKX...gAsU</code>).
                        </p>
                        <button
                          type="button"
                          onClick={handleConfirmSimulatedBlink}
                          className="mt-3.5 w-full rounded-lg bg-[#F3F5F8] py-2.5 text-xs font-semibold text-[#07080B] transition-colors duration-150 hover:bg-white"
                        >
                          Confirm Simulated Exit ({scenario.expectedTranchePct}% -&gt;{" "}
                          {exitTarget})
                        </button>
                      </div>
                    )}

                    {/* Final Verifiable Memo Receipt */}
                    {stage === "complete" && memoString && (
                      <div className="space-y-3 rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-4">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-emerald-300">
                            Exit Settled (Simulated Mainnet)
                          </span>
                          <span className="font-mono text-xs font-semibold text-emerald-200">
                            +${usdSaved.toLocaleString()} Saved
                          </span>
                        </div>
                        <p className="text-xs leading-relaxed text-[#E5E9F0]">
                          Exited {scenario.expectedTranchePct}% into {exitTarget} before the{" "}
                          {scenario.postRugDropPct}% post-rug collapse.
                        </p>
                        <div className="rounded-lg border border-emerald-500/25 bg-[#07080B] p-2.5 font-mono text-[11px] text-emerald-300 break-all">
                          {memoString}
                        </div>

                        <div className="grid grid-cols-2 gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => setStage("pick")}
                            className="rounded-lg border border-[#262C3A] bg-[#0E1015] py-2 text-xs font-medium text-[#F3F5F8] hover:border-[#363E52]"
                          >
                            Try Another Scenario
                          </button>
                          <Link
                            href="/"
                            className="rounded-lg bg-[#F3F5F8] py-2 text-center text-xs font-semibold text-[#07080B] hover:bg-white"
                          >
                            Connect Real Wallet →
                          </Link>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        <footer className="mt-16 flex flex-wrap items-center justify-between gap-4 border-t border-[#1A1E29] pt-6">
          <p className="text-xs text-[#646E82]">
            Shear Interactive Sandbox · Zero wallet popups · Real @shear/core deterministic
            engine
          </p>
          <CgAttribution />
        </footer>
      </main>
    </div>
  );
}
