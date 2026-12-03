"use client";

import React, { useCallback, useEffect, useState } from "react";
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

  // Automatically scan when user connects a Solana wallet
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

  const guardsByPool = new Map(guards.map((g) => [g.poolAddress, g]));
  const activeGuardsCount = guards.filter((g) => g.status === "active").length;
  const guardedValueUsd = (scanResult?.holdings ?? []).reduce((sum, h) => {
    const g = guardsByPool.get(h.poolAddress);
    return g && g.status === "active" ? sum + h.valueUsd : sum;
  }, 0);

  const effectiveWalletForDrawer = activeWallet ?? publicKey?.toBase58() ?? DEMO_WALLET;

  return (
    <div className="mx-auto flex min-h-screen max-w-6xl flex-col justify-between px-4 py-8 sm:px-6 lg:px-8">
      <div className="space-y-8">
        {/* Top Bar */}
        <header className="flex flex-col gap-4 border-b border-zinc-800 pb-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/shear-logo.svg"
                alt="Shear logo"
                width={34}
                height={34}
                className="h-8 w-8 shrink-0"
              />
              <h1 className="text-2xl font-semibold tracking-tight text-white">
                Shear
              </h1>
              <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
                PumpSwap · Meteora DAMM v2
              </span>
            </div>
            <p className="mt-1.5 text-sm text-zinc-400">
              It exits before the pool drains. Scan any Solana wallet to inspect
              developer rug risk and arm circuit breakers.
            </p>
          </div>

          <div className="flex items-center gap-3">
            {mounted ? (
              <WalletMultiButton />
            ) : (
              <div className="h-12 w-36 animate-pulse rounded-lg bg-zinc-800" />
            )}
          </div>
        </header>

        {/* Primary Tab Switcher */}
        <nav aria-label="Shear views" className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("scanner")}
            className={`rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
              activeTab === "scanner"
                ? "bg-emerald-500 text-zinc-950"
                : "border border-zinc-800 bg-zinc-900/60 text-zinc-300 hover:border-zinc-700"
            }`}
          >
            Wallet Scanner
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("stonks")}
            className={`rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
              activeTab === "stonks"
                ? "bg-violet-500 text-white"
                : "border border-zinc-800 bg-zinc-900/60 text-zinc-300 hover:border-zinc-700"
            }`}
          >
            Stonk Pools (MEME / TSLAx)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("replay")}
            className={`rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
              activeTab === "replay"
                ? "bg-rose-500 text-white"
                : "border border-zinc-800 bg-zinc-900/60 text-zinc-300 hover:border-zinc-700"
            }`}
          >
            Replay Lab (60-Token Proof)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("live")}
            className={`rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
              activeTab === "live"
                ? "bg-sky-500 text-zinc-950"
                : "border border-zinc-800 bg-zinc-900/60 text-zinc-300 hover:border-zinc-700"
            }`}
          >
            Live Feed &amp; Receipts
          </button>
        </nav>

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
          <>
            {/* Paste Wallet Search Bar + Demo Button */}
            <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5">
              <form
                onSubmit={handleFormSubmit}
                className="flex flex-col gap-3 sm:flex-row"
              >
                <input
                  type="text"
                  value={walletInput}
                  onChange={(e) => setWalletInput(e.target.value)}
                  placeholder="Paste any Solana wallet address (32–44 base58 chars)..."
                  aria-label="Solana wallet address"
                  className="flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-3 text-sm text-white placeholder-zinc-500 focus:border-emerald-500 focus:outline-none"
                />
                <div className="flex gap-2.5">
                  <button
                    type="submit"
                    disabled={loading || !walletInput.trim()}
                    className="rounded-xl bg-emerald-500 px-5 py-3 text-sm font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
                  >
                    {loading ? "Scanning..." : "Scan Wallet"}
                  </button>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void runScan(DEMO_WALLET, true)}
                    className="rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3 text-sm font-medium text-zinc-200 transition-colors hover:border-zinc-600 hover:bg-zinc-800 disabled:opacity-50"
                  >
                    Try Demo Wallet
                  </button>
                </div>
              </form>

              {error && (
                <div className="mt-3 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
                  {error}
                </div>
              )}

              {scanResult?.source === "demo" && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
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
            </section>

            {/* Summary Metrics Strip */}
            <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-4">
                <p className="text-xs font-medium text-zinc-500">Total Guarded Value</p>
                <p className="mt-1 text-2xl font-semibold text-white">
                  {formatUsd(guardedValueUsd)}
                </p>
              </div>
              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-4">
                <p className="text-xs font-medium text-zinc-500">High-Risk Holdings</p>
                <p className="mt-1 text-2xl font-semibold text-rose-400">
                  {scanResult?.highRiskCount ?? 0}
                </p>
              </div>
              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-4">
                <p className="text-xs font-medium text-zinc-500">Active Guards</p>
                <p className="mt-1 text-2xl font-semibold text-emerald-400">
                  {activeGuardsCount}
                </p>
              </div>
              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-4">
                <p className="text-xs font-medium text-zinc-500">Supported Pools</p>
                <p className="mt-1 text-2xl font-semibold text-zinc-100">
                  {scanResult?.supportedPoolCount ?? 0}
                </p>
              </div>
            </section>

            {/* Holdings Risk Card Grid */}
            {scanResult ? (
              scanResult.holdings.length > 0 ? (
                <section className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-semibold text-white">
                      Detected Holdings ({scanResult.holdings.length}) ·{" "}
                      <span className="text-zinc-400">
                        {formatUsd(scanResult.totalValueUsd)} total
                      </span>
                    </h2>
                    <span className="text-xs text-zinc-500">
                      Source:{" "}
                      <strong className="uppercase text-zinc-300">
                        {scanResult.source}
                      </strong>
                    </span>
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                    {scanResult.holdings.map((holding) => (
                      <RiskCard
                        key={`${holding.poolAddress}-${holding.tokenMint}`}
                        holding={holding}
                        guard={guardsByPool.get(holding.poolAddress)}
                        onConfigureGuard={(h, g) => setDrawerTarget({ holding: h, guard: g })}
                      />
                    ))}
                  </div>
                </section>
              ) : (
                <section className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 p-10 text-center">
                  <p className="text-sm font-medium text-zinc-300">
                    No qualifying non-dust SPL token holdings found for this wallet.
                  </p>
                  <p className="mt-1 text-xs text-zinc-500">
                    Zero-liquidity dust tokens are automatically filtered out.
                  </p>
                </section>
              )
            ) : (
              <section className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 p-10 text-center">
                <p className="text-base font-medium text-zinc-200">
                  Connect Phantom / Solflare / Backpack, paste a Solana address, or try
                  the Demo Wallet.
                </p>
                <p className="mt-1.5 text-xs text-zinc-500">
                  Shear inspects developer holdings, serial-rugger PnL history, top-10
                  concentration, and PumpSwap / Meteora DAMM v2 pool depth.
                </p>
              </section>
            )}
          </>
        )}
      </div>

      {/* Footer with Mandatory CoinGecko Attribution */}
      <footer className="mt-12 flex flex-wrap items-center justify-between gap-4 border-t border-zinc-800 pt-6">
        <p className="text-xs text-zinc-500">
          Shear · Deterministic liquidity-drain circuit breaker on Solana
        </p>
        <CgAttribution />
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
