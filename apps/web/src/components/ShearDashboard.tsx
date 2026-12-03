"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useWallet } from "@solana/wallet-adapter-react";
import { CgAttribution } from "@shear/cg/attribution";
import type { Guard } from "@shear/db";
import type { WalletHoldingRisk, WalletScanResult } from "@/lib/scanner";
import { AppShell } from "./AppShell";
import { GuardSettingsDrawer } from "./GuardSettingsDrawer";
import { RiskCard } from "./RiskCard";

const DEMO_WALLET = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";

function formatUsd(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2
  }).format(value);
}

/**
 * Default Internal SaaS Page (/app) — Wallet Risk Scanner.
 */
export function ShearDashboard() {
  const { publicKey, connected } = useWallet();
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

  const guardsByPool = new Map(guards.map((g) => [g.poolAddress, g]));
  const activeGuardsCount = guards.filter((g) => g.status === "active").length;
  const guardedValueUsd = (scanResult?.holdings ?? []).reduce((sum, h) => {
    const g = guardsByPool.get(h.poolAddress);
    return g && g.status === "active" ? sum + h.valueUsd : sum;
  }, 0);

  const effectiveWalletForDrawer = activeWallet ?? publicKey?.toBase58() ?? DEMO_WALLET;

  return (
    <AppShell
      title="Wallet Risk Scanner"
      subtitle="Inspect developer holdings, serial-rugger PnL, and PumpSwap / Meteora DAMM v2 LP depth."
    >
      <div className="space-y-6">
        {/* Search & Demo Wallet Bar */}
        <section className="shear-violet-frame rounded-2xl p-5">
          <form onSubmit={handleFormSubmit} className="flex flex-col gap-3 sm:flex-row">
            <input
              type="text"
              value={walletInput}
              onChange={(e) => setWalletInput(e.target.value)}
              placeholder="Paste any Solana wallet address (32–44 base58 chars)..."
              aria-label="Solana wallet address"
              className="flex-1 rounded-xl border border-white/15 bg-[#090812] px-4 py-3 font-mono text-xs text-white placeholder-[#746F8C] focus:border-[#8C52FF] focus:outline-none"
            />
            <div className="flex gap-2.5">
              <button
                type="submit"
                disabled={loading || !walletInput.trim()}
                className="rounded-xl bg-[#7C3AED] px-5 py-3 text-xs font-semibold text-white transition-colors hover:bg-[#6D28D9] disabled:opacity-40"
              >
                {loading ? "Scanning..." : "Scan Wallet"}
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => void runScan(DEMO_WALLET, true)}
                className="rounded-xl bg-white px-4 py-3 text-xs font-semibold text-[#090812] transition-colors hover:bg-white/90 disabled:opacity-40"
              >
                Try Demo Wallet
              </button>
            </div>
          </form>

          {error && (
            <div className="mt-3 rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-2.5 text-xs text-rose-200">
              {error}
            </div>
          )}

          {scanResult?.source === "demo" && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/15 px-4 py-2.5 text-xs text-amber-200">
              <span>
                <strong>Demo Mode:</strong>{" "}
                {scanResult.notice ?? "Displaying clearly labeled demo fixture holdings."}
              </span>
              <span className="font-mono text-[11px] text-amber-300/80">
                {scanResult.walletAddress}
              </span>
            </div>
          )}
        </section>

        {/* Summary KPI Strip */}
        <section className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <div className="rounded-2xl border border-white/10 bg-[#12101F] p-4">
            <p className="text-xs text-[#9C96B8]">Total Guarded Value</p>
            <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-white">
              {formatUsd(guardedValueUsd)}
            </p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-[#12101F] p-4">
            <p className="text-xs text-[#9C96B8]">High-Risk Holdings</p>
            <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-rose-400">
              {scanResult?.highRiskCount ?? 0}
            </p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-[#12101F] p-4">
            <p className="text-xs text-[#9C96B8]">Active Guards</p>
            <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#C4F82A]">
              {activeGuardsCount}
            </p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-[#12101F] p-4">
            <p className="text-xs text-[#9C96B8]">Supported Pools</p>
            <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#A78BFA]">
              {scanResult?.supportedPoolCount ?? 0}
            </p>
          </div>
        </section>

        {/* Holdings Risk Grid */}
        {scanResult ? (
          scanResult.holdings.length > 0 ? (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-white">
                  Detected Holdings ({scanResult.holdings.length}) ·{" "}
                  <span className="font-mono font-normal text-[#B4B0C8]">
                    {formatUsd(scanResult.totalValueUsd)} total
                  </span>
                </h2>
                <span className="font-mono text-[11px] uppercase text-[#746F8C]">
                  Source: {scanResult.source}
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
            <section className="rounded-2xl border border-dashed border-white/15 bg-[#12101F]/60 p-10 text-center">
              <p className="text-sm font-medium text-white">
                No qualifying non-dust SPL token holdings found for this wallet.
              </p>
              <p className="mt-1 text-xs text-[#9C96B8]">
                Zero-liquidity dust tokens are filtered automatically.
              </p>
            </section>
          )
        ) : (
          <section className="rounded-2xl border border-dashed border-white/15 bg-[#12101F]/60 p-10 text-center">
            <p className="text-sm font-medium text-white">
              Connect Phantom / Solflare / Backpack, paste a Solana address, or click Try Demo
              Wallet.
            </p>
            <p className="mt-2 text-xs text-[#9C96B8]">
              Want a guided 60-second rug simulation first?{" "}
              <Link href="/demo" className="font-semibold text-[#C4F82A] underline">
                Open the Interactive Demo →
              </Link>
            </p>
          </section>
        )}

        <div className="flex justify-end pt-2">
          <CgAttribution />
        </div>
      </div>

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
    </AppShell>
  );
}
