"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useWallet } from "@solana/wallet-adapter-react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { CgAttribution } from "@shear/cg/attribution";
import type { Guard } from "@shear/db";
import type { WalletHoldingRisk, WalletScanResult } from "@/lib/scanner";
import { GuardSettingsDrawer } from "./GuardSettingsDrawer";
import { LiveFeedReceiptsView } from "./LiveFeedReceiptsView";
import { ReplayLabView } from "./ReplayLabView";
import { RiskCard } from "./RiskCard";
import { StonkPoolsView } from "./StonkPoolsView";

const DEMO_WALLET = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";

type DashboardTab = "scanner" | "stonks" | "replay" | "live";

function formatUsd(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2
  }).format(value);
}

function ShearMark() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 17L19 7" />
      <path d="M5 7h8" />
      <path d="M11 17h8" />
    </svg>
  );
}

function NavIcon({ tab }: { tab: DashboardTab }) {
  const props = {
    width: 18,
    height: 18,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.75,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true as const
  };

  if (tab === "scanner") {
    return (
      <svg {...props}>
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      </svg>
    );
  }
  if (tab === "stonks") {
    return (
      <svg {...props}>
        <polyline points="22 7 13.5 15.5 8.5 10.5 2 17" />
        <polyline points="16 7 22 7 22 13" />
      </svg>
    );
  }
  if (tab === "replay") {
    return (
      <svg {...props}>
        <polygon points="6 4 20 12 6 20 6 4" />
      </svg>
    );
  }
  return (
    <svg {...props}>
      <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
    </svg>
  );
}

const WORKSPACE_TABS: Array<{ id: DashboardTab; label: string; shortLabel: string }> = [
  { id: "scanner", label: "Wallet Scanner", shortLabel: "Scanner" },
  { id: "stonks", label: "Stonk Pools", shortLabel: "Stonks" },
  { id: "replay", label: "Replay Lab", shortLabel: "Replay" },
  { id: "live", label: "Live Feed & Receipts", shortLabel: "Receipts" }
];

const LIFECYCLE_STEPS = [
  {
    num: "01",
    title: "Scan & Arm Guard",
    body: "Inspect developer rug history, top-10 concentration, and pool LP depth on PumpSwap and Meteora DAMM v2. Pick Watch, Ask, or Auto."
  },
  {
    num: "02",
    title: "Real-Time CoinGecko Telemetry",
    body: "The worker holds G1 reserve, G2 sender-attributed trade, and G5 pool-stats WebSockets and triggers cacheless liquidity_events polls on drops."
  },
  {
    num: "03",
    title: "Deterministic Policy Check",
    body: "Pure TypeScript Drain Velocity scoring and AgentSafetyGuard verify allowlists, owner-only ATAs, slippage, cooldowns, and price impact."
  },
  {
    num: "04",
    title: "Exit + Memo SHA-256 Receipt",
    body: "Executes via 1-tap Solana Blink or 2-wallet SPL Approve delegation into USDC or SOL, anchoring shear:v1:<sha256> on Solana Mainnet."
  }
];

const EXECUTION_MODES = [
  {
    name: "Watch",
    custody: "100% Non-Custodial",
    subtitle: "Telemetry & risk alerts only",
    featured: false,
    points: [
      "Live Drain Velocity score (0–100)",
      "Serial-rugger & top-10 whale flags",
      "Telegram & SSE dashboard alerts",
      "Zero wallet approvals required"
    ],
    cta: "Try in Interactive Demo"
  },
  {
    name: "Ask",
    custody: "100% Non-Custodial · Default",
    subtitle: "1-tap Solana Actions / Blinks",
    featured: true,
    points: [
      "Pre-built Jupiter exit swap to USDC or SOL",
      "100% -> 50% -> 25% partial tranche fallback",
      "Sign directly in Phantom, Solflare, or Backpack",
      "Anchors verifiable Solana Memo SHA-256 receipt"
    ],
    cta: "Test 1-Tap Blink in Demo"
  },
  {
    name: "Auto",
    custody: "2-Wallet SPL Approve",
    subtitle: "Policy-bounded autonomous exit",
    featured: false,
    points: [
      "Tokens stay in Wallet A; Wallet B holds gas only",
      "Scoped SPL Approve cap + instant 1-click Revoke",
      "Proceeds locked strictly to Wallet A USDC/SOL ATA",
      "Auto-downgrades to Ask Blink if impact > 15%"
    ],
    cta: "Test 2-Wallet Auto in Demo"
  }
];

export function ShearDashboard() {
  const { publicKey, connected } = useWallet();
  const [mounted, setMounted] = useState(false);
  const [activeTab, setActiveTab] = useState<DashboardTab>("scanner");
  const [walletInput, setWalletInput] = useState("");
  const [activeWallet, setActiveWallet] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<WalletScanResult | null>(null);
  const [guards, setGuards] = useState<Guard[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drawerTarget, setDrawerTarget] = useState<{
    holding: WalletHoldingRisk;
    guard?: Guard;
  } | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  const runScan = useCallback(async (address: string, demo = false) => {
    const trimmed = address.trim();
    if (!trimmed) return;
    setLoading(true);
    setError(null);

    try {
      const query = new URLSearchParams({ wallet: trimmed });
      if (demo) query.set("demo", "1");

      const [scanRes, guardsRes] = await Promise.all([
        fetch(`/api/scan?${query.toString()}`),
        fetch(`/api/guards?wallet=${encodeURIComponent(trimmed)}`)
      ]);

      const scanJson = (await scanRes.json()) as WalletScanResult & { error?: string };
      if (!scanRes.ok) {
        throw new Error(scanJson.error ?? "Wallet scan failed.");
      }

      const guardsJson = guardsRes.ok
        ? ((await guardsRes.json()) as { guards?: Guard[] })
        : { guards: [] };

      setActiveWallet(trimmed);
      setWalletInput(trimmed);
      setScanResult(scanJson);
      setGuards(guardsJson.guards ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to scan wallet.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (connected && publicKey) {
      const addr = publicKey.toBase58();
      if (addr !== activeWallet) {
        void runScan(addr, false);
      }
    }
  }, [connected, publicKey, activeWallet, runScan]);

  function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    void runScan(walletInput, false);
  }

  function handleGuardSaved(saved: Guard) {
    setGuards((prev) => {
      const exists = prev.some((g) => g.id === saved.id);
      if (exists) {
        return prev.map((g) => (g.id === saved.id ? saved : g));
      }
      return [saved, ...prev];
    });
    setDrawerTarget(null);
  }

  function handleGuardDeleted(guardId: string) {
    setGuards((prev) => prev.filter((g) => g.id !== guardId));
    setDrawerTarget(null);
  }

  function jumpToWorkspace(tab: DashboardTab) {
    setActiveTab(tab);
    const el = document.getElementById("workspace-console");
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  const guardsByPool = new Map(guards.map((g) => [g.poolAddress, g]));
  const activeGuardsCount = guards.filter((g) => g.status === "active").length;
  const guardedValueUsd = (scanResult?.holdings ?? []).reduce((sum, h) => {
    const g = guardsByPool.get(h.poolAddress);
    return g && g.status === "active" ? sum + h.valueUsd : sum;
  }, 0);

  const effectiveWalletForDrawer = activeWallet ?? publicKey?.toBase58() ?? DEMO_WALLET;

  return (
    <div className="min-h-screen bg-[#07080B] text-[#F3F5F8]">
      {/* Top Navigation Bar (Reference: centered pill nav + right CTA) */}
      <header className="sticky top-0 z-40 border-b border-[#1A1E29] bg-[#07080B]/95">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <Link href="/" className="flex items-center gap-2.5 text-[#F3F5F8]">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#262C3A] bg-[#11141C] text-emerald-400">
              <ShearMark />
            </span>
            <span className="text-base font-semibold tracking-tight">Shear</span>
          </Link>

          <nav
            aria-label="Primary navigation"
            className="hidden items-center gap-1 rounded-full border border-[#1F2430] bg-[#0E1015] p-1 md:flex"
          >
            <button
              type="button"
              onClick={() => jumpToWorkspace("scanner")}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors duration-150 ${
                activeTab === "scanner"
                  ? "bg-[#1A1F2B] text-[#F3F5F8]"
                  : "text-[#9BA4B5] hover:text-[#F3F5F8]"
              }`}
            >
              Scanner
            </button>
            <button
              type="button"
              onClick={() => jumpToWorkspace("stonks")}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors duration-150 ${
                activeTab === "stonks"
                  ? "bg-[#1A1F2B] text-[#F3F5F8]"
                  : "text-[#9BA4B5] hover:text-[#F3F5F8]"
              }`}
            >
              Stonk Pools
            </button>
            <button
              type="button"
              onClick={() => jumpToWorkspace("replay")}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors duration-150 ${
                activeTab === "replay"
                  ? "bg-[#1A1F2B] text-[#F3F5F8]"
                  : "text-[#9BA4B5] hover:text-[#F3F5F8]"
              }`}
            >
              Replay Lab
            </button>
            <button
              type="button"
              onClick={() => jumpToWorkspace("live")}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors duration-150 ${
                activeTab === "live"
                  ? "bg-[#1A1F2B] text-[#F3F5F8]"
                  : "text-[#9BA4B5] hover:text-[#F3F5F8]"
              }`}
            >
              Live Feed
            </button>
            <Link
              href="/demo"
              className="rounded-full px-3.5 py-1.5 text-xs font-medium text-emerald-400 transition-colors duration-150 hover:bg-emerald-500/10"
            >
              Interactive Demo
            </Link>
          </nav>

          <div className="flex items-center gap-2.5">
            <Link
              href="/demo"
              className="hidden rounded-lg bg-[#F3F5F8] px-3.5 py-2 text-xs font-semibold text-[#07080B] transition-colors duration-150 hover:bg-white sm:inline-flex"
            >
              Try Demo
            </Link>
            {mounted ? (
              <WalletMultiButton />
            ) : (
              <div className="h-10 w-32 rounded-lg border border-[#1F2430] bg-[#11141C]" />
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        {/* Centered Hero (Reference: hero.webp composition, unslopped obsidian craft) */}
        <section className="mx-auto max-w-3xl pb-12 pt-14 text-center sm:pb-16 sm:pt-20">
          <h1 className="text-4xl font-semibold tracking-tight text-[#F3F5F8] sm:text-5xl sm:leading-[1.08]">
            Exit before the pool drains.
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-[#9BA4B5]">
            Deterministic liquidity-drain circuit breakers for Solana PumpSwap and Meteora
            DAMM v2. Detect LP removals and serial-rugger dumps in seconds, then exit into
            USDC or SOL automatically or via 1-tap Blink.
          </p>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/demo"
              className="inline-flex items-center gap-2 rounded-xl bg-[#F3F5F8] px-5 py-3 text-sm font-semibold text-[#07080B] transition-colors duration-150 hover:bg-white"
            >
              Launch Interactive Demo
              <span aria-hidden="true">↗</span>
            </Link>
            <button
              type="button"
              onClick={() => {
                jumpToWorkspace("scanner");
                void runScan(DEMO_WALLET, true);
              }}
              className="inline-flex items-center gap-2 rounded-xl border border-[#262C3A] bg-[#0E1015] px-5 py-3 text-sm font-medium text-[#E5E9F0] transition-colors duration-150 hover:border-[#363E52] hover:bg-[#14171F]"
            >
              Scan Demo Wallet
            </button>
          </div>

          <p className="mt-4 font-mono text-xs text-[#646E82]">
            No wallet required for the Interactive Demo · 96.5% precision across 60 calibrated pools
          </p>
        </section>

        {/* Framed Product Dashboard Shell (Reference: hero.webp dashboard container) */}
        <section
          id="workspace-console"
          aria-label="Shear live console"
          className="overflow-hidden rounded-2xl border border-[#1F2430] bg-[#0B0D12]"
        >
          {/* Inner Console Header Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1A1E29] bg-[#0E1015] px-4 py-3 sm:px-5">
            <div className="flex items-center gap-3">
              <span className="inline-flex h-2 w-2 rounded-full bg-emerald-400" />
              <span className="text-xs font-semibold text-[#F3F5F8]">
                {WORKSPACE_TABS.find((t) => t.id === activeTab)?.label}
              </span>
              <span className="hidden font-mono text-[11px] text-[#646E82] sm:inline">
                Solana Mainnet · PumpSwap &amp; Meteora DAMM v2
              </span>
            </div>

            <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums text-[#9BA4B5]">
              <span className="rounded-md border border-[#1F2430] bg-[#090B0F] px-2.5 py-1">
                Active Guards: <strong className="text-emerald-400">{activeGuardsCount}</strong>
              </span>
              <span className="hidden rounded-md border border-[#1F2430] bg-[#090B0F] px-2.5 py-1 sm:inline">
                Guarded: <strong className="text-[#F3F5F8]">{formatUsd(guardedValueUsd)}</strong>
              </span>
            </div>
          </div>

          <div className="grid lg:grid-cols-[200px_1fr]">
            {/* Left Sidebar Rail (Reference: hero.webp left rail) */}
            <aside className="border-b border-[#1A1E29] bg-[#090B0F] p-3 lg:border-b-0 lg:border-r">
              <nav
                aria-label="Shear views"
                className="flex gap-1.5 overflow-x-auto lg:flex-col"
              >
                {WORKSPACE_TABS.map((tab) => {
                  const selected = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-xs font-medium transition-colors duration-150 ${
                        selected
                          ? "bg-[#161A24] text-[#F3F5F8]"
                          : "text-[#9BA4B5] hover:bg-[#11141C] hover:text-[#F3F5F8]"
                      }`}
                    >
                      <span className={selected ? "text-emerald-400" : "text-[#646E82]"}>
                        <NavIcon tab={tab.id} />
                      </span>
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </nav>

              <div className="mt-4 hidden border-t border-[#1A1E29] pt-4 lg:block">
                <Link
                  href="/demo"
                  className="block rounded-lg border border-emerald-500/25 bg-emerald-500/10 p-3 text-xs transition-colors duration-150 hover:border-emerald-500/40"
                >
                  <p className="font-semibold text-emerald-300">Guided Sandbox</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-[#9BA4B5]">
                    Simulate a live rug exit in 60 seconds with a built-in test wallet.
                  </p>
                </Link>
              </div>
            </aside>

            {/* Right Main Console Canvas */}
            <div className="min-w-0 p-4 sm:p-6">
              {activeTab === "live" ? (
                <LiveFeedReceiptsView />
              ) : activeTab === "replay" ? (
                <ReplayLabView />
              ) : activeTab === "stonks" ? (
                <StonkPoolsView
                  guardsByPool={guardsByPool}
                  onConfigureGuard={(h, g) => setDrawerTarget({ holding: h, guard: g })}
                />
              ) : (
                <div className="space-y-6">
                  {/* Wallet Search Bar + Demo Wallet Trigger */}
                  <div className="rounded-xl border border-[#1F2430] bg-[#0E1015] p-4">
                    <form
                      onSubmit={handleFormSubmit}
                      className="flex flex-col gap-2.5 sm:flex-row"
                    >
                      <input
                        type="text"
                        value={walletInput}
                        onChange={(e) => setWalletInput(e.target.value)}
                        placeholder="Paste any Solana wallet address (32–44 base58 chars)..."
                        aria-label="Solana wallet address"
                        className="flex-1 rounded-lg border border-[#1F2430] bg-[#07080B] px-3.5 py-2.5 font-mono text-xs text-[#F3F5F8] placeholder-[#646E82] focus:border-[#3F485E] focus:outline-none"
                      />
                      <div className="flex gap-2">
                        <button
                          type="submit"
                          disabled={loading || !walletInput.trim()}
                          className="rounded-lg bg-[#F3F5F8] px-4 py-2.5 text-xs font-semibold text-[#07080B] transition-colors duration-150 hover:bg-white disabled:opacity-40"
                        >
                          {loading ? "Scanning..." : "Scan Wallet"}
                        </button>
                        <button
                          type="button"
                          disabled={loading}
                          onClick={() => void runScan(DEMO_WALLET, true)}
                          className="rounded-lg border border-[#262C3A] bg-[#14171F] px-3.5 py-2.5 text-xs font-medium text-[#E5E9F0] transition-colors duration-150 hover:border-[#363E52] disabled:opacity-40"
                        >
                          Demo Wallet
                        </button>
                      </div>
                    </form>

                    {error && (
                      <div className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-200">
                        {error}
                      </div>
                    )}

                    {scanResult?.source === "demo" && (
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/25 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200">
                        <span>
                          <strong>Demo Mode:</strong>{" "}
                          {scanResult.notice ??
                            "Displaying clearly labeled demo fixture holdings."}
                        </span>
                        <span className="font-mono text-[11px] text-amber-300/80">
                          {scanResult.walletAddress}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Summary Metrics Strip */}
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div className="rounded-xl border border-[#1F2430] bg-[#0E1015] p-4">
                      <p className="text-xs text-[#646E82]">Guarded Value</p>
                      <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#F3F5F8]">
                        {formatUsd(guardedValueUsd)}
                      </p>
                    </div>
                    <div className="rounded-xl border border-[#1F2430] bg-[#0E1015] p-4">
                      <p className="text-xs text-[#646E82]">High-Risk Holdings</p>
                      <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-rose-400">
                        {scanResult?.highRiskCount ?? 0}
                      </p>
                    </div>
                    <div className="rounded-xl border border-[#1F2430] bg-[#0E1015] p-4">
                      <p className="text-xs text-[#646E82]">Active Guards</p>
                      <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-emerald-400">
                        {activeGuardsCount}
                      </p>
                    </div>
                    <div className="rounded-xl border border-[#1F2430] bg-[#0E1015] p-4">
                      <p className="text-xs text-[#646E82]">Supported Pools</p>
                      <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#E5E9F0]">
                        {scanResult?.supportedPoolCount ?? 0}
                      </p>
                    </div>
                  </div>

                  {/* Holdings Risk Card Grid */}
                  {scanResult ? (
                    scanResult.holdings.length > 0 ? (
                      <div className="space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h2 className="text-sm font-semibold text-[#F3F5F8]">
                            Detected Holdings ({scanResult.holdings.length}) ·{" "}
                            <span className="font-mono font-normal text-[#9BA4B5]">
                              {formatUsd(scanResult.totalValueUsd)} total
                            </span>
                          </h2>
                          <span className="font-mono text-[11px] uppercase text-[#646E82]">
                            Source: {scanResult.source}
                          </span>
                        </div>

                        <div className="grid gap-4 md:grid-cols-2">
                          {scanResult.holdings.map((holding) => (
                            <RiskCard
                              key={`${holding.poolAddress}-${holding.tokenMint}`}
                              holding={holding}
                              guard={guardsByPool.get(holding.poolAddress)}
                              onConfigureGuard={(h, g) =>
                                setDrawerTarget({ holding: h, guard: g })
                              }
                            />
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-xl border border-dashed border-[#1F2430] bg-[#0E1015]/50 p-10 text-center">
                        <p className="text-sm font-medium text-[#E5E9F0]">
                          No qualifying non-dust SPL token holdings found for this wallet.
                        </p>
                        <p className="mt-1 text-xs text-[#646E82]">
                          Zero-liquidity dust tokens are filtered automatically.
                        </p>
                      </div>
                    )
                  ) : (
                    <div className="rounded-xl border border-dashed border-[#1F2430] bg-[#0E1015]/50 p-10 text-center">
                      <p className="text-sm font-medium text-[#E5E9F0]">
                        Connect Phantom, Solflare, or Backpack—or paste any Solana address to
                        inspect holdings.
                      </p>
                      <p className="mt-1.5 text-xs text-[#646E82]">
                        Prefer to test without connecting a wallet?{" "}
                        <Link
                          href="/demo"
                          className="font-medium text-emerald-400 underline underline-offset-4 hover:text-emerald-300"
                        >
                          Run the 60-second Interactive Demo
                        </Link>
                        .
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Empirical Proof Metrics Band */}
        <section className="mt-16 grid grid-cols-2 gap-4 border-y border-[#1A1E29] py-10 sm:grid-cols-4">
          <div>
            <p className="font-mono text-2xl font-semibold tabular-nums text-[#F3F5F8] sm:text-3xl">
              96.5%
            </p>
            <p className="mt-1 text-xs text-[#9BA4B5]">Precision across 60 calibrated pools</p>
          </div>
          <div>
            <p className="font-mono text-2xl font-semibold tabular-nums text-emerald-400 sm:text-3xl">
              115s
            </p>
            <p className="mt-1 text-xs text-[#9BA4B5]">Median exit lead time before collapse</p>
          </div>
          <div>
            <p className="font-mono text-2xl font-semibold tabular-nums text-[#F3F5F8] sm:text-3xl">
              2,450+
            </p>
            <p className="mt-1 text-xs text-[#9BA4B5]">Adversarial fast-check fuzz assertions</p>
          </div>
          <div>
            <p className="font-mono text-2xl font-semibold tabular-nums text-[#F3F5F8] sm:text-3xl">
              0 SOL
            </p>
            <p className="mt-1 text-xs text-[#9BA4B5]">Custom Anchor rent (native SPL + Memo)</p>
          </div>
        </section>

        {/* 4-Step Autonomous Lifecycle (Reference: landing-template.webp 4-step workflow) */}
        <section className="py-16">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-xl">
              <h2 className="text-2xl font-semibold tracking-tight text-[#F3F5F8] sm:text-3xl">
                How the circuit breaker operates
              </h2>
              <p className="mt-2 text-sm text-[#9BA4B5]">
                Deterministic risk math runs identically in the live worker and the 60-token
                Replay Lab. LLMs never make trade decisions.
              </p>
            </div>
            <Link
              href="/demo"
              className="rounded-lg border border-[#262C3A] bg-[#0E1015] px-4 py-2 text-xs font-semibold text-[#F3F5F8] transition-colors duration-150 hover:border-[#363E52]"
            >
              Walk through live ↗
            </Link>
          </div>

          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {LIFECYCLE_STEPS.map((step) => (
              <div
                key={step.num}
                className="rounded-xl border border-[#1F2430] bg-[#0E1015] p-5"
              >
                <span className="font-mono text-xs font-semibold text-emerald-400">
                  {step.num}
                </span>
                <h3 className="mt-3 text-sm font-semibold text-[#F3F5F8]">{step.title}</h3>
                <p className="mt-2 text-xs leading-relaxed text-[#9BA4B5]">{step.body}</p>
              </div>
            ))}
          </div>
        </section>

        {/* 3-Column Execution & Custody Modes (Reference: landing-template.webp 3-card comparison) */}
        <section className="border-t border-[#1A1E29] py-16">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-2xl font-semibold tracking-tight text-[#F3F5F8] sm:text-3xl">
              Choose your custody boundary
            </h2>
            <p className="mt-2 text-sm text-[#9BA4B5]">
              Every mode enforces the same USDC/SOL allowlist, owner-only destination checks,
              and verifiable Solana Memo SHA-256 receipts.
            </p>
          </div>

          <div className="mt-10 grid gap-5 lg:grid-cols-3">
            {EXECUTION_MODES.map((tier) => (
              <div
                key={tier.name}
                className={`flex flex-col justify-between rounded-2xl border p-6 ${
                  tier.featured
                    ? "border-emerald-500/40 bg-[#11151E]"
                    : "border-[#1F2430] bg-[#0E1015]"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-lg font-semibold text-[#F3F5F8]">{tier.name}</h3>
                    <span
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                        tier.featured
                          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                          : "border-[#262C3A] bg-[#14171F] text-[#9BA4B5]"
                      }`}
                    >
                      {tier.custody}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs text-[#9BA4B5]">{tier.subtitle}</p>

                  <ul className="mt-6 space-y-2.5 border-t border-[#1A1E29] pt-5 text-xs text-[#C5CCDA]">
                    {tier.points.map((pt) => (
                      <li key={pt} className="flex items-start gap-2">
                        <span className="mt-0.5 font-mono text-emerald-400">✓</span>
                        <span>{pt}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <Link
                  href="/demo"
                  className={`mt-7 block w-full rounded-xl py-2.5 text-center text-xs font-semibold transition-colors duration-150 ${
                    tier.featured
                      ? "bg-[#F3F5F8] text-[#07080B] hover:bg-white"
                      : "border border-[#262C3A] bg-[#14171F] text-[#F3F5F8] hover:border-[#363E52]"
                  }`}
                >
                  {tier.cta}
                </Link>
              </div>
            ))}
          </div>
        </section>
      </main>

      {/* Footer with Mandatory CoinGecko Attribution & Monumental Wordmark */}
      <footer className="mt-12 border-t border-[#1A1E29] bg-[#07080B]">
        <div className="mx-auto max-w-6xl px-4 pb-8 pt-10 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center justify-between gap-6">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-[#F3F5F8]">
                <span className="text-emerald-400">
                  <ShearMark />
                </span>
                <span>Shear</span>
              </div>
              <p className="mt-1.5 text-xs text-[#646E82]">
                Deterministic liquidity-drain circuit breaker on Solana Mainnet.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-5 text-xs text-[#9BA4B5]">
              <Link href="/demo" className="hover:text-[#F3F5F8]">
                Interactive Demo
              </Link>
              <button
                type="button"
                onClick={() => jumpToWorkspace("replay")}
                className="hover:text-[#F3F5F8]"
              >
                Replay Lab
              </button>
              <button
                type="button"
                onClick={() => jumpToWorkspace("stonks")}
                className="hover:text-[#F3F5F8]"
              >
                Stonk Pools
              </button>
              <CgAttribution />
            </div>
          </div>

          <div
            aria-hidden="true"
            className="mt-10 select-none overflow-hidden text-center font-sans text-7xl font-bold tracking-[0.22em] text-[#11141C] sm:text-8xl"
          >
            SHEAR
          </div>
        </div>
      </footer>

      {drawerTarget && (
        <GuardSettingsDrawer
          walletAddress={effectiveWalletForDrawer}
          holding={drawerTarget.holding}
          existingGuard={drawerTarget.guard}
          onClose={() => setDrawerTarget(null)}
          onSaved={handleGuardSaved}
          onDeleted={handleGuardDeleted}
        />
      )}
    </div>
  );
}
