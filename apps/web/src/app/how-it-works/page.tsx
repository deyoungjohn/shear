import React from "react";
import Link from "next/link";
import { ExternalShell } from "@/components/ExternalShell";

export const metadata = {
  title: "How It Works — Shear",
  description:
    "How Shear detects PumpSwap and Meteora DAMM v2 liquidity drains and exits before pools empty."
};

const PIPELINE_STAGES = [
  {
    step: "1",
    title: "Wallet & Pool Static Risk Scan",
    detail:
      "Shear queries CoinGecko Analyst REST endpoints server-side (/balances, /tokens/{addr}/info, /top_holders, /wallets/{dev}/pnl) to surface developer holding share, serial-rugger history (>=3 prior dead exits), top-10 concentration, and pool LP depth."
  },
  {
    step: "2",
    title: "Live WebSockets + Reactive Cacheless LP Poller",
    detail:
      "The always-on worker maintains CoinGecko G1 (reserve updates), G2 (sender-attributed trades via txf with stale snapshot filtering), and G5 (5m sell/buy ratio). Whenever reserve drops >5% or score >=20, it fires a cacheless /liquidity_events poll gated strictly to PumpSwap and Meteora DAMM v2."
  },
  {
    step: "3",
    title: "Pure Deterministic Drain Velocity Engine",
    detail:
      "Every event feeds @shear/core's side-effect-free DrainVelocityTracker (3-minute half-life decay): LP_REMOVE (+50, instant EXIT override >=30%), DEV_SELL (+45), SELLER_SURGE (+20), WHALE_EXIT (+15), and SERIAL_RUGGER (+10). Score >=40 emits WARN; >=70 fires EXIT. LLMs only write grounded 1–2 sentence advisory summaries."
  },
  {
    step: "4",
    title: "Policy-Bounded Execution & Memo SHA-256 Receipt",
    detail:
      "Ask mode delivers a 1-tap Solana Blink; Auto mode runs AgentSafetyGuard (kill switch, idempotency, 5m per-guard cooldown, 10/hr global breaker, 15% impact cap), pulls <=approvedAmount via 2-wallet SPL TransferChecked, routes Jupiter (100% -> 50% -> 25%) strictly to Wallet A's USDC/SOL ATA, and anchors shear:v1:<sha256> on Solana Mainnet."
  }
];

const GUARDRAILS = [
  {
    name: "Emergency Kill Switch",
    rule: "AUTO_EXECUTOR_PAUSED=true",
    behavior: "Halts all Auto swaps instantly while keeping Watch & Ask Blinks live."
  },
  {
    name: "Idempotency & Replay Lock",
    rule: "(guardId, receiptHash)",
    behavior: "Same incident hash can never trigger duplicate sells."
  },
  {
    name: "Per-Guard Cooldown",
    rule: "300s (5 minutes)",
    behavior: "Max 1 Auto exit per guard per window; downgrades to Ask Blink."
  },
  {
    name: "Global Circuit Breaker",
    rule: "MAX_AUTO_EXITS_PER_HOUR=10",
    behavior: "Rolling 1-hour global cap stops runaway agent loops."
  },
  {
    name: "Price-Impact Circuit Breaker",
    rule: "AUTO_MAX_PRICE_IMPACT_PCT=15",
    behavior: "Tries 100% -> 50% -> 25% tranches; downgrades to urgent Ask Blink if still >15%."
  },
  {
    name: "Owner-Only Destination",
    rule: "destinationTokenAccount === Wallet A ATA",
    behavior: "Hard-coded USDC/SOL allowlist; zero third-party transfers possible."
  }
];

export default function HowItWorksPage() {
  return (
    <ExternalShell>
      <section className="relative overflow-hidden bg-black pb-14 pt-20">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/hero-bg.webp"
          alt=""
          aria-hidden="true"
          width={1448}
          height={1086}
          fetchPriority="high"
          decoding="async"
          className="pointer-events-none absolute inset-0 h-full w-full select-none object-cover object-center opacity-85"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-32 bg-gradient-to-b from-transparent to-black"
        />
        <div className="relative mx-auto max-w-4xl px-4 text-center sm:px-6">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1 text-xs font-medium text-white/90 backdrop-blur-md">
            <span className="rounded-full bg-[#C4F82A] px-2 py-0.5 text-[10px] font-bold text-[#090812]">
              ARCHITECTURE
            </span>
            <span>Deterministic AI Agent · Zero Custom Anchor Program</span>
          </span>
          <h1 className="mt-5 text-4xl font-bold tracking-[-0.03em] text-white sm:text-5xl">
            How Shear Exits Before Pools Drain
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-sm leading-relaxed text-white/80 sm:text-base">
            Every alert, Blink, and autonomous swap is driven by pure deterministic risk math
            and verified on Solana Mainnet with a SHA-256 Memo receipt.
          </p>
        </div>
      </section>

      <main className="mx-auto max-w-5xl space-y-14 px-4 py-12 sm:px-6">
        {/* 4-Stage Pipeline */}
        <section className="shear-violet-frame rounded-[28px] p-6 sm:p-10">
          <h2 className="text-2xl font-bold text-white">4-Stage Autonomous Pipeline</h2>
          <div className="mt-6 grid gap-5 md:grid-cols-2">
            {PIPELINE_STAGES.map((stage) => (
              <div
                key={stage.step}
                className="rounded-2xl border border-white/10 bg-[#0A0A0E] p-6"
              >
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#C4F82A] text-xs font-bold text-[#090812]">
                  {stage.step}
                </span>
                <h3 className="mt-4 text-base font-semibold text-white">{stage.title}</h3>
                <p className="mt-2 text-xs leading-relaxed text-[#B4B0C8]">{stage.detail}</p>
              </div>
            ))}
          </div>
        </section>

        {/* AgentSafetyGuard Matrix */}
        <section className="shear-violet-frame rounded-[28px] p-6 sm:p-10">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl font-bold text-white">
                Defense-in-Depth AgentSafetyGuard
              </h2>
              <p className="mt-1.5 text-xs text-[#9C96B8]">
                Every autonomous swap passes 6 hard-coded guardrails verified across 2,450+
                fast-check fuzz runs.
              </p>
            </div>
            <Link
              href="/demo"
              className="rounded-xl bg-white px-4 py-2 text-xs font-semibold text-[#090812] hover:bg-white/90"
            >
              See Guardrails Live in Demo ↗
            </Link>
          </div>

          <div className="mt-6 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {GUARDRAILS.map((g) => (
              <div
                key={g.name}
                className="rounded-2xl border border-white/10 bg-[#0A0A0E] p-5"
              >
                <p className="text-sm font-semibold text-white">{g.name}</p>
                <p className="mt-1 font-mono text-[11px] text-[#A78BFA]">{g.rule}</p>
                <p className="mt-2.5 text-xs leading-relaxed text-[#9C96B8]">{g.behavior}</p>
              </div>
            ))}
          </div>
        </section>

        <div className="flex flex-wrap items-center justify-center gap-4 pb-8">
          <Link
            href="/demo"
            className="rounded-xl bg-white px-6 py-3 text-sm font-semibold text-[#090812] hover:bg-white/90"
          >
            Run 60-Second Interactive Demo ↗
          </Link>
          <Link
            href="/docs"
            className="rounded-xl border border-white/15 bg-white/[0.06] px-6 py-3 text-sm font-medium text-white hover:bg-white/10"
          >
            Read Full Documentation
          </Link>
          <Link
            href="/app"
            className="rounded-xl bg-[#7C3AED] px-6 py-3 text-sm font-semibold text-white hover:bg-[#6D28D9]"
          >
            Launch App ↗
          </Link>
        </div>
      </main>
    </ExternalShell>
  );
}
