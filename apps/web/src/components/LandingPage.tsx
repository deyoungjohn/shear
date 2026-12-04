"use client";

import React from "react";
import Link from "next/link";
import { ExternalShell } from "./ExternalShell";
import { ShearLogo } from "./ShearLogo";

const CAPABILITY_PILLS_ROW_1 = [
  "CoinGecko WS G1 / G2 / G5",
  "Cacheless LP_REMOVE Poller",
  "2-Wallet SPL Approve",
  "1-Tap Solana Blinks",
  "Jupiter Tranche Fallback"
];

const CAPABILITY_PILLS_ROW_2 = [
  "Memo SHA-256 Receipts",
  "60-Token Replay Lab",
  "Stonk Pools (MEME / TSLAx)",
  "AgentSafetyGuard",
  "2,450+ Fuzz Proofs"
];

const INTEGRATIONS = [
  { name: "CoinGecko API", sub: "Analyst WS + REST" },
  { name: "Jupiter Swap", sub: "100% → 50% → 25%" },
  { name: "PumpSwap", sub: "LP-Event Gated" },
  { name: "Meteora DAMM v2", sub: "Stonk & Meme Pools" },
  { name: "Solana Blinks", sub: "Actions v2.1.3" },
  { name: "Phantom", sub: "1-Tap Signing" },
  { name: "Solflare", sub: "SPL Approve / Revoke" },
  { name: "Solana Memo v2", sub: "SHA-256 Receipts" }
];

const CUSTODY_MODES = [
  {
    name: "WATCH",
    tag: "100% Non-Custodial",
    headline: "Monitor",
    sub: "Real-time risk alerts only",
    highlighted: false,
    cta: "Open Scanner",
    href: "/app",
    features: [
      "Live Drain Velocity Score (0–100)",
      "Serial-rugger & top-10 whale flags",
      "Telegram & SSE dashboard alerts",
      "Zero wallet approvals required",
      "Full 60-token Replay Lab access"
    ]
  },
  {
    name: "ASK",
    tag: "Recommended",
    headline: "1-Tap Blink",
    sub: "Non-custodial Solana Actions",
    highlighted: true,
    cta: "Try in Interactive Demo",
    href: "/demo",
    features: [
      "Pre-built Jupiter exit to USDC / SOL",
      "100% → 50% → 25% tranche fallback",
      "Sign in Phantom, Solflare, or Backpack",
      "Anchors shear:v1:<sha256> Memo receipt",
      "15-minute post-exit USD Saved tracker"
    ]
  },
  {
    name: "AUTO",
    tag: "2-Wallet SPL Approve",
    headline: "Autonomous",
    sub: "Policy-bounded exit agent",
    highlighted: false,
    cta: "Test 2-Wallet Auto",
    href: "/demo",
    features: [
      "Tokens stay in Wallet A until EXIT",
      "Agent Wallet B holds gas SOL only",
      "Proceeds locked strictly to Wallet A ATA",
      "15% impact breaker → Ask Blink fallback",
      "Kill switch, cooldown & hourly cap"
    ]
  }
];

export function LandingPage() {
  return (
    <ExternalShell transparentHeader>
      {/* 1. HERO SECTION — EXACT OPTIMIZED /images/hero-bg.webp (LCP fetchPriority="high") */}
      <section className="relative overflow-hidden bg-black pb-16 pt-28 sm:pt-36">
        {/* Decorative LCP Hero Background Image discovered directly in HTML */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/hero-bg.webp"
          alt=""
          aria-hidden="true"
          width={1448}
          height={1086}
          fetchPriority="high"
          decoding="async"
          className="pointer-events-none absolute inset-x-0 top-0 h-[860px] w-full select-none object-cover object-center sm:h-[940px]"
        />
        {/* Seamless fade into solid black below the wave */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-[560px] h-[380px] bg-gradient-to-b from-transparent via-black/75 to-black"
        />

        <div className="relative mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          {/* Announcement Pill */}
          <div className="flex justify-center">
            <Link
              href="/demo"
              className="inline-flex items-center gap-2.5 rounded-full border border-white/20 bg-white/10 p-1 pr-4 text-xs text-white/95 backdrop-blur-md transition-colors hover:bg-white/15"
            >
              <span className="rounded-full bg-[#C4F82A] px-2.5 py-0.5 text-[11px] font-bold text-black">
                NEW
              </span>
              <span>Interactive Zero-Wallet Demo &amp; 2-Wallet SPL Approve Live</span>
              <span aria-hidden="true">→</span>
            </Link>
          </div>

          {/* Centered Headline */}
          <div className="mx-auto mt-6 max-w-3xl text-center">
            <h1 className="text-4xl font-bold tracking-[-0.03em] text-white sm:text-6xl sm:leading-[1.06]">
              Exit Every Pool
              <br />
              Before It Drains
            </h1>
            <p className="mx-auto mt-5 max-w-xl text-sm leading-relaxed text-white/85 sm:text-base">
              Deterministic liquidity-drain circuit breakers for Solana PumpSwap and Meteora
              DAMM v2. Detect LP pulls in seconds and exit to USDC or SOL automatically.
            </p>

            {/* Paired CTAs */}
            <div className="mt-8 flex flex-wrap items-center justify-center gap-4">
              <Link
                href="/demo"
                className="inline-flex items-center gap-2 rounded-xl bg-white px-6 py-3.5 text-sm font-semibold text-black shadow-xl shadow-black/40 transition-colors hover:bg-white/90"
              >
                <span>Try Interactive Demo</span>
                <span aria-hidden="true">↗</span>
              </Link>
              <Link
                href="/how-it-works"
                className="inline-flex items-center gap-2.5 rounded-xl px-4 py-3 text-sm font-medium text-white/95 transition-colors hover:text-white"
              >
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/25 bg-white/10 backdrop-blur-md">
                  ▶
                </span>
                <span>See How It Works</span>
              </Link>
            </div>
          </div>

          {/* Framed Dark SaaS Dashboard Preview */}
          <div className="mx-auto mt-14 max-w-5xl rounded-[24px] border border-white/15 bg-[#09090D]/95 p-2 shadow-[0_30px_100px_-20px_rgba(0,0,0,0.9)] backdrop-blur-xl">
            <div className="overflow-hidden rounded-[18px] border border-white/[0.08] bg-[#08080C]">
              {/* Inner Top Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] bg-[#0E0E14] px-4 py-3">
                <div className="flex items-center gap-3">
                  <ShearLogo size={22} />
                  <span className="text-xs font-semibold text-white">Shear Console</span>
                  <span className="rounded-md bg-white/[0.06] px-2 py-0.5 font-mono text-[10px] text-zinc-400">
                    Solana Mainnet
                  </span>
                </div>
                <div className="hidden items-center gap-2 rounded-full border border-white/10 bg-black px-3.5 py-1.5 text-[11px] text-zinc-500 sm:flex">
                  <span>Search wallet, pool, or token mint...</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded-full border border-rose-500/30 bg-rose-500/15 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-rose-300">
                    2 alerts
                  </span>
                  <span className="rounded-full border border-white/10 bg-white/[0.06] px-2.5 py-1 font-mono text-[10px] text-white/85">
                    7xKX...gAsU
                  </span>
                </div>
              </div>

              {/* Inner 3-Column SaaS Preview */}
              <div className="grid gap-4 p-4 md:grid-cols-[1.1fr_1.15fr_0.85fr]">
                {/* Col 1: Overview & Reserve Curve */}
                <div className="rounded-2xl border border-white/[0.08] bg-[#101016] p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-semibold text-white">Drain Velocity</p>
                      <p className="text-[11px] text-zinc-500">PumpSwap · SAFERUG / SOL</p>
                    </div>
                    <span className="rounded-lg border border-white/10 bg-white/[0.05] px-2 py-1 text-[10px] text-zinc-300">
                      5m Window
                    </span>
                  </div>

                  <div className="mt-4 rounded-xl border border-white/[0.06] bg-black p-3">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-zinc-500">Calibration Precision</span>
                      <span className="font-mono font-semibold text-emerald-400">96.5% ↑</span>
                    </div>
                    <svg viewBox="0 0 260 92" className="mt-3 h-24 w-full" aria-hidden="true">
                      <defs>
                        <linearGradient id="shearCurveFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#8C52FF" stopOpacity="0.35" />
                          <stop offset="100%" stopColor="#8C52FF" stopOpacity="0" />
                        </linearGradient>
                      </defs>
                      <path
                        d="M 4 72 Q 36 66, 62 56 T 118 40 T 174 22 T 218 52 L 256 80 L 256 92 L 4 92 Z"
                        fill="url(#shearCurveFill)"
                      />
                      <path
                        d="M 4 72 Q 36 66, 62 56 T 118 40 T 174 22 T 218 52 L 256 80"
                        fill="none"
                        stroke="#8C52FF"
                        strokeWidth="2.4"
                      />
                      <circle cx="174" cy="22" r="5" fill="#C4F82A" />
                    </svg>
                    <div className="mt-1 flex items-center justify-between font-mono text-[10px] text-zinc-500">
                      <span>T-145s EXIT Fired</span>
                      <span className="text-[#C4F82A]">115s median lead</span>
                    </div>
                  </div>
                </div>

                {/* Col 2: Protected Balance + Agent Core */}
                <div className="rounded-2xl border border-white/[0.08] bg-[#101016] p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-semibold text-white">Protected Value</p>
                      <p className="text-[11px] text-zinc-500">Active guards across wallet</p>
                    </div>
                    <span className="rounded-lg border border-white/10 bg-white/[0.05] px-2 py-1 text-[10px] text-zinc-300">
                      USDC / SOL
                    </span>
                  </div>

                  <div className="mt-3 flex items-baseline justify-between">
                    <p className="font-mono text-2xl font-bold tabular-nums text-white">
                      <span className="text-[#8C52FF]">$</span>14,820.40
                    </p>
                    <span className="font-mono text-[11px] text-emerald-400">
                      +$3,410 Saved
                    </span>
                  </div>

                  <div className="mt-3.5 overflow-hidden rounded-xl border border-[#8C52FF]/35 bg-black p-3.5 text-center">
                    <p className="text-xs font-semibold text-[#A78BFA]">
                      Shear Autonomous Agent
                    </p>
                    <p className="mt-0.5 text-[11px] text-zinc-400">
                      Streaming CoinGecko G1 · G2 · G5 WebSockets...
                    </p>
                    <div className="mx-auto mt-3 flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-tr from-[#3B82F6] via-[#8C52FF] to-[#C084FC] shadow-[0_0_32px_rgba(140,82,255,0.65)]">
                      <span className="font-mono text-xs font-bold text-white">LIVE</span>
                    </div>
                  </div>
                </div>

                {/* Col 3: Policy Guard Card */}
                <div className="flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#101016] p-4">
                  <div>
                    <div className="flex items-center justify-between text-[11px] text-zinc-500">
                      <span>AgentSafetyGuard</span>
                      <span className="text-emerald-400">6/6 Active</span>
                    </div>
                    <div className="mt-3 rounded-xl border border-white/[0.08] bg-black p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-white">2-Wallet SPL</span>
                        <span className="rounded bg-[#C4F82A] px-1.5 py-0.5 text-[10px] font-bold text-black">
                          0 SOL RENT
                        </span>
                      </div>
                      <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-400">
                        Wallet A keeps tokens. Agent Wallet B holds gas only and routes
                        proceeds strictly back to Wallet A.
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 flex items-center justify-between gap-2">
                    <Link href="/docs" className="text-[11px] text-zinc-400 hover:text-white">
                      Read docs →
                    </Link>
                    <Link
                      href="/app"
                      className="rounded-lg bg-white px-3 py-1.5 text-[11px] font-semibold text-black hover:bg-white/90"
                    >
                      Open App
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Capability Pill Marquee — Solid Black Background */}
          <div className="mt-10 space-y-3">
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              {CAPABILITY_PILLS_ROW_1.map((label) => (
                <span
                  key={label}
                  className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-[#0D0D12] px-4 py-2 text-xs font-medium text-zinc-200"
                >
                  <span className="inline-block h-2 w-2 rounded-full bg-[#8C52FF]" />
                  {label}
                </span>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              {CAPABILITY_PILLS_ROW_2.map((label) => (
                <span
                  key={label}
                  className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-[#0D0D12] px-4 py-2 text-xs font-medium text-zinc-200"
                >
                  <span className="inline-block h-2 w-2 rounded-full bg-[#7C3AED]" />
                  {label}
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 2. BUILT-IN USEFUL FEATURES — WIRED WITH /images/lander-section-bg.webp */}
      <section className="bg-black py-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="shear-violet-frame relative overflow-hidden rounded-[28px] p-6 sm:p-10">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/lander-section-bg.webp"
              alt=""
              aria-hidden="true"
              width={1740}
              height={904}
              loading="lazy"
              decoding="async"
              className="pointer-events-none absolute inset-0 h-full w-full select-none object-cover object-bottom opacity-80"
            />
            <div className="relative">
              <div className="mx-auto max-w-2xl text-center">
                <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#A78BFA]">
                  <span className="inline-block h-1.5 w-1.5 rounded-full bg-[#8C52FF]" />
                  Built-In Useful Features
                </p>
                <h2 className="mt-3 text-3xl font-bold tracking-[-0.02em] text-white sm:text-4xl">
                  Protect Your Liquidity
                  <br />
                  With Deterministic Tools
                </h2>
              </div>

              {/* Top Row: 3 Equal Cards */}
              <div className="mt-10 grid gap-5 md:grid-cols-3">
                <div className="rounded-2xl border border-white/12 bg-black/75 p-5 backdrop-blur-md">
                  <h3 className="text-base font-semibold text-white">Real-Time Drain Velocity</h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                    Pure TypeScript 3-minute half-life decay across LP removals, dev dumps,
                    whale exits, and seller surges.
                  </p>
                  <div className="mt-5 rounded-xl border border-white/[0.08] bg-black p-3.5 font-mono text-[11px]">
                    <div className="flex justify-between text-zinc-400">
                      <span>LP_REMOVE (34.4%)</span>
                      <span className="text-rose-400">+50 INSTANT</span>
                    </div>
                    <div className="mt-2 flex justify-between text-zinc-400">
                      <span>DEV_SELL (2.1%)</span>
                      <span className="text-amber-300">+45</span>
                    </div>
                    <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                      <div className="h-full w-[95%] rounded-full bg-gradient-to-r from-[#8C52FF] to-rose-500" />
                    </div>
                  </div>
                </div>

                <div className="rounded-2xl border border-white/12 bg-black/75 p-5 backdrop-blur-md">
                  <h3 className="text-base font-semibold text-white">2-Wallet SPL Delegation</h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                    User Wallet A keeps full token custody. Grant a capped SPL Approve
                    allowance and revoke in one click.
                  </p>
                  <div className="mt-5 space-y-2 rounded-xl border border-white/[0.08] bg-black p-3.5 font-mono text-[11px]">
                    <div className="flex items-center justify-between">
                      <span className="text-zinc-400">Wallet A (Custody)</span>
                      <span className="text-emerald-400">Holds Tokens</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-zinc-400">Wallet B (Agent)</span>
                      <span className="text-[#A78BFA]">0.01 SOL Gas</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-zinc-400">Jupiter Output</span>
                      <span className="text-white">Wallet A ATA</span>
                    </div>
                  </div>
                </div>

                <div className="rounded-2xl border border-white/12 bg-black/75 p-5 backdrop-blur-md">
                  <h3 className="text-base font-semibold text-white">Stonk Pool Scanner</h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                    Discovers dual-risk MEME / TSLAx pools via CoinGecko Megafilter and flags
                    token + RWA quote volatility.
                  </p>
                  <div className="mt-5 space-y-2 rounded-xl border border-white/[0.08] bg-black p-3.5 font-mono text-[11px]">
                    <div className="flex items-center justify-between">
                      <span className="text-white">MEME / TSLAx</span>
                      <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300">
                        DUAL RISK
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-zinc-400">
                      <span>Meteora DAMM v2</span>
                      <span>$310k LP</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Bottom Row: 2 Wider Cards */}
              <div className="mt-5 grid gap-5 md:grid-cols-2">
                <div className="rounded-2xl border border-white/12 bg-black/75 p-6 backdrop-blur-md">
                  <h3 className="text-base font-semibold text-white">
                    60-Token Empirical Replay Lab
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                    Scrub real historical rugs trade-by-trade using the exact same @shear/core
                    engine running in production.
                  </p>
                  <div className="mt-5 grid grid-cols-3 gap-3 rounded-xl border border-white/[0.08] bg-black p-4 font-mono">
                    <div>
                      <p className="text-[10px] text-zinc-500">Precision</p>
                      <p className="mt-1 text-lg font-bold text-[#C4F82A]">96.5%</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-zinc-500">Recall</p>
                      <p className="mt-1 text-lg font-bold text-white">93.3%</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-zinc-500">Median Lead</p>
                      <p className="mt-1 text-lg font-bold text-[#A78BFA]">115s</p>
                    </div>
                  </div>
                </div>

                <div className="rounded-2xl border border-white/12 bg-black/75 p-6 backdrop-blur-md">
                  <h3 className="text-base font-semibold text-white">
                    Verifiable Solana Memo Receipts
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                    Every exit anchors a canonical SHA-256 incident hash via Solana Memo v2 and
                    tracks 15-minute post-exit USD Saved.
                  </p>
                  <div className="mt-5 rounded-xl border border-white/[0.08] bg-black p-4 font-mono text-[11px]">
                    <p className="text-zinc-500">MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr</p>
                    <p className="mt-1.5 truncate text-emerald-400">
                      shear:v1:a1b2c3d4e5f60718293a4b5c6d7e8f90...
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 3. ALL-IN-ONE INTEGRATIONS — WIRED WITH /images/hero-bg.webp */}
      <section className="relative overflow-hidden bg-black py-20">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/hero-bg.webp"
          alt=""
          aria-hidden="true"
          width={1448}
          height={1086}
          loading="lazy"
          decoding="async"
          className="pointer-events-none absolute inset-0 h-full w-full select-none object-cover object-center opacity-55"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black via-black/35 to-black"
        />
        <div className="relative mx-auto max-w-6xl px-4 text-center sm:px-6 lg:px-8">
          <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#A78BFA]">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-[#8C52FF]" />
            All-In-One Integration
          </p>
          <h2 className="mt-3 text-3xl font-bold tracking-[-0.02em] text-white sm:text-4xl">
            Solana Mainnet Native. Zero Custom Anchor.
          </h2>
          <p className="mx-auto mt-3 max-w-xl text-sm text-white/80">
            Built directly on CoinGecko Analyst telemetry, Jupiter v6 routing, native SPL Token
            delegation, Solana Actions / Blinks, and Memo v2.
          </p>

          <div className="mt-10 grid grid-cols-2 gap-3.5 sm:grid-cols-4">
            {INTEGRATIONS.map((item) => (
              <div
                key={item.name}
                className="rounded-2xl border border-white/15 bg-black/75 px-4 py-4 backdrop-blur-md"
              >
                <p className="text-sm font-semibold text-white">{item.name}</p>
                <p className="mt-1 text-[11px] text-zinc-400">{item.sub}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 4. 4-STEP WORKFLOW HUB — WIRED WITH /images/lander-section-bg.webp */}
      <section className="bg-black py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#A78BFA]">
                <span className="inline-block h-1.5 w-1.5 rounded-full bg-[#8C52FF]" />
                Simple Steps To Get Started
              </p>
              <h2 className="mt-2 text-3xl font-bold tracking-[-0.02em] text-white sm:text-4xl">
                A Smarter Way To Guard Liquidity
              </h2>
            </div>
            <Link
              href="/how-it-works"
              className="inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2.5 text-xs font-semibold text-black hover:bg-white/90"
            >
              <span>See How It Works</span>
              <span aria-hidden="true">↗</span>
            </Link>
          </div>

          <div className="shear-violet-frame relative mt-8 overflow-hidden rounded-[28px] p-6 sm:p-10">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/lander-section-bg.webp"
              alt=""
              aria-hidden="true"
              width={1740}
              height={904}
              loading="lazy"
              decoding="async"
              className="pointer-events-none absolute inset-0 h-full w-full select-none object-cover object-center opacity-75"
            />
            <div className="relative grid items-center gap-6 lg:grid-cols-[1fr_220px_1fr]">
              <div className="space-y-6">
                <div className="rounded-2xl border border-white/12 bg-black/80 p-5 backdrop-blur-md">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#C4F82A] text-xs font-bold text-black">
                    1
                  </span>
                  <h3 className="mt-3 text-base font-semibold text-white">
                    Scan &amp; Arm Guard
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                    Inspect dev holdings, serial-rugger PnL, and pool depth. Pick Watch, Ask
                    Blink, or 2-Wallet SPL Approve Auto mode.
                  </p>
                </div>
                <div className="rounded-2xl border border-white/12 bg-black/80 p-5 backdrop-blur-md">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#C4F82A] text-xs font-bold text-black">
                    3
                  </span>
                  <h3 className="mt-3 text-base font-semibold text-white">
                    Verify AgentSafetyGuard
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                    Enforces USDC/SOL allowlist, owner-only ATA, slippage cap, idempotency,
                    cooldowns, and 15% impact breaker.
                  </p>
                </div>
              </div>

              <div className="mx-auto flex h-44 w-44 flex-col items-center justify-center rounded-full border border-[#8C52FF]/60 bg-black/90 text-center shadow-[0_0_60px_rgba(140,82,255,0.45)]">
                <ShearLogo size={42} />
                <p className="mt-2 font-mono text-xs font-semibold text-white">@shear/core</p>
                <p className="text-[10px] text-[#C4F82A]">Deterministic Engine</p>
              </div>

              <div className="space-y-6">
                <div className="rounded-2xl border border-white/12 bg-black/80 p-5 backdrop-blur-md">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#C4F82A] text-xs font-bold text-black">
                    2
                  </span>
                  <h3 className="mt-3 text-base font-semibold text-white">
                    Stream CoinGecko Telemetry
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                    Worker monitors G1 reserve, G2 sender-attributed trade, and G5 stats
                    WebSockets plus cacheless LP-remove polls.
                  </p>
                </div>
                <div className="rounded-2xl border border-white/12 bg-black/80 p-5 backdrop-blur-md">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#C4F82A] text-xs font-bold text-black">
                    4
                  </span>
                  <h3 className="mt-3 text-base font-semibold text-white">
                    Exit &amp; Anchor Memo Receipt
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                    Routes Jupiter swap (100% → 50% → 25%) strictly back to Wallet A and
                    anchors shear:v1:&lt;sha256&gt; on Solscan.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 5. 3-COLUMN CUSTODY MODES — SOLID BLACK BACKGROUND */}
      <section className="bg-black py-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#A78BFA]">
              <span className="inline-block h-1.5 w-1.5 rounded-full bg-[#8C52FF]" />
              Flexible Custody Boundaries
            </p>
            <h2 className="mt-3 text-3xl font-bold tracking-[-0.02em] text-white sm:text-4xl">
              Choose Your Execution Mode
            </h2>
          </div>

          <div className="mt-12 grid gap-6 lg:grid-cols-3">
            {CUSTODY_MODES.map((tier) => (
              <div
                key={tier.name}
                className={`flex flex-col justify-between rounded-[24px] border p-7 ${
                  tier.highlighted
                    ? "border-[#A78BFA]/60 bg-gradient-to-b from-[#8C52FF] via-[#7C3AED] to-[#5B21B6] shadow-[0_24px_70px_-15px_rgba(124,58,237,0.55)]"
                    : "border-white/10 bg-[#0A0A0E]"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold tracking-[0.1em] text-white/90">
                      {tier.name}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                        tier.highlighted
                          ? "bg-[#C4F82A] text-black"
                          : "border border-white/15 bg-white/[0.06] text-zinc-300"
                      }`}
                    >
                      {tier.tag}
                    </span>
                  </div>

                  <p className="mt-4 text-3xl font-bold text-white">{tier.headline}</p>
                  <p
                    className={`mt-1 text-xs ${
                      tier.highlighted ? "text-white/85" : "text-zinc-400"
                    }`}
                  >
                    {tier.sub}
                  </p>

                  <Link
                    href={tier.href}
                    className={`mt-6 flex w-full items-center justify-center gap-1.5 rounded-xl py-3 text-xs font-semibold transition-colors ${
                      tier.highlighted
                        ? "bg-white text-black hover:bg-white/90"
                        : "bg-[#7C3AED] text-white hover:bg-[#6D28D9]"
                    }`}
                  >
                    <span>{tier.cta}</span>
                    <span aria-hidden="true">↗</span>
                  </Link>

                  <ul
                    className={`mt-6 space-y-2.5 border-t pt-5 text-xs ${
                      tier.highlighted
                        ? "border-white/20 text-white/95"
                        : "border-white/10 text-zinc-300"
                    }`}
                  >
                    {tier.features.map((f) => (
                      <li key={f} className="flex items-start gap-2">
                        <span className="mt-0.5 font-mono text-[#C4F82A]">✓</span>
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 6. EMPIRICAL PROOF & BATTLE-TESTING — WIRED WITH /images/lander-section-bg.webp */}
      <section className="bg-black py-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="shear-violet-frame relative overflow-hidden rounded-[28px] p-6 sm:p-10">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/lander-section-bg.webp"
              alt=""
              aria-hidden="true"
              width={1740}
              height={904}
              loading="lazy"
              decoding="async"
              className="pointer-events-none absolute inset-0 h-full w-full select-none object-cover object-bottom opacity-70"
            />
            <div className="relative">
              <div className="mx-auto max-w-2xl text-center">
                <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#A78BFA]">
                  <span className="inline-block h-1.5 w-1.5 rounded-full bg-[#8C52FF]" />
                  Empirically Battle-Tested
                </p>
                <h2 className="mt-3 text-3xl font-bold tracking-[-0.02em] text-white sm:text-4xl">
                  Grounded In Live Data &amp; Fuzz Proofs
                </h2>
              </div>

              <div className="mt-10 grid gap-5 md:grid-cols-3">
                <div className="rounded-2xl border border-white/12 bg-black/80 p-6 backdrop-blur-md">
                  <p className="font-mono text-xs font-semibold text-[#C4F82A]">
                    60-TOKEN REPLAY LAB
                  </p>
                  <p className="mt-3 text-sm leading-relaxed text-zinc-200">
                    &ldquo;96.5% precision and 93.3% recall across 30 historical rugs and 30
                    healthy volatile pools — firing a median 115 seconds (288 Solana blocks)
                    before ≥80% collapse.&rdquo;
                  </p>
                  <p className="mt-5 font-mono text-[11px] text-zinc-500">
                    npm run replay:calibrate · 3.3% FPR
                  </p>
                </div>

                <div className="rounded-2xl border border-white/12 bg-black/80 p-6 backdrop-blur-md">
                  <p className="font-mono text-xs font-semibold text-[#C4F82A]">
                    2,450+ FAST-CHECK RUNS
                  </p>
                  <p className="mt-3 text-sm leading-relaxed text-zinc-200">
                    &ldquo;Adversarial property-based fuzzing proves zero NaN/Infinity scores,
                    strict Hard Tripwire A overrides, key-order-invariant SHA-256 receipts, and
                    zero mint/destination bypasses.&rdquo;
                  </p>
                  <p className="mt-5 font-mono text-[11px] text-zinc-500">
                    packages/core &amp; apps/worker · 73/73 tests
                  </p>
                </div>

                <div className="rounded-2xl border border-white/12 bg-black/80 p-6 backdrop-blur-md">
                  <p className="font-mono text-xs font-semibold text-[#C4F82A]">
                    4/4 SVM DELEGATION PROOFS
                  </p>
                  <p className="mt-3 text-sm leading-relaxed text-zinc-200">
                    &ldquo;Real Ed25519 signature verification and SPL Token v1 wire decoding
                    prove over-allowance pulls fail with 0x1 and post-Revoke transfers fail
                    with 0x4.&rdquo;
                  </p>
                  <p className="mt-5 font-mono text-[11px] text-zinc-500">
                    npm run sim:tx · Zero Custom Anchor
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 7. BOTTOM CTA BANNER — SOLID BLACK BACKGROUND */}
      <section className="bg-black pb-20 pt-8">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="shear-violet-frame rounded-[28px] bg-black px-6 py-14 text-center sm:px-12">
            <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#A78BFA]">
              <span className="inline-block h-1.5 w-1.5 rounded-full bg-[#8C52FF]" />
              Start Protecting Today
            </p>
            <h2 className="mt-3 text-3xl font-bold tracking-[-0.02em] text-white sm:text-4xl">
              Ready To Outrun Liquidity Drains?
            </h2>
            <p className="mx-auto mt-3 max-w-lg text-sm text-zinc-400">
              Try the zero-wallet interactive demo in 60 seconds, or launch the full Solana
              Mainnet console immediately.
            </p>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <Link
                href="/app"
                className="inline-flex items-center gap-2 rounded-xl bg-[#7C3AED] px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-[#7C3AED]/30 hover:bg-[#6D28D9]"
              >
                <span>Launch App</span>
                <span aria-hidden="true">↗</span>
              </Link>
              <Link
                href="/demo"
                className="inline-flex items-center gap-2 rounded-xl bg-white px-6 py-3 text-sm font-semibold text-black hover:bg-white/90"
              >
                <span>Try Interactive Demo</span>
                <span aria-hidden="true">↗</span>
              </Link>
            </div>
          </div>
        </div>
      </section>
    </ExternalShell>
  );
}
