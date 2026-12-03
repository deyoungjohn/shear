"use client";

import React, { useEffect, useState } from "react";
import { CgAttribution } from "@shear/cg/attribution";
import type { Guard } from "@shear/db";
import type { WalletHoldingRisk } from "@/lib/scanner";
import type { StonkPoolItem, StonkPoolsScanResult } from "@/lib/stonks";

export interface StonkPoolsViewProps {
  guardsByPool: Map<string, Guard>;
  onConfigureGuard: (holding: WalletHoldingRisk, existingGuard?: Guard) => void;
}

function formatUsd(value: number): string {
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}K`;
  return `$${value.toFixed(2)}`;
}

function stonkPoolToHolding(pool: StonkPoolItem): WalletHoldingRisk {
  return {
    tokenMint: pool.tokenMint,
    symbol: pool.pairName,
    name: `${pool.baseSymbol} / ${pool.quoteSymbol} Stonk Pool`,
    balance: 0,
    valueUsd: 0,
    poolAddress: pool.poolAddress,
    dex: pool.dex,
    isSupportedDex: pool.isSupportedDex,
    supportedDex: pool.supportedDex,
    reserveUsd: pool.reserveUsd,
    developerAddress: null,
    developerHoldingPct: null,
    isSerialRugger: false,
    serialRugCount: 0,
    top10ConcentrationPct: null,
    highPnlWhaleCount: 0,
    gtVerified: null,
    isHoneypot: null,
    mintAuthority: null,
    freezeAuthority: null,
    isStonkPool: true,
    riskLevel: pool.reserveUsd < 50_000 ? "high" : "medium",
    riskFlags: [pool.dualRiskSummary]
  };
}

export function StonkPoolsView({
  guardsByPool,
  onConfigureGuard
}: StonkPoolsViewProps) {
  const [data, setData] = useState<StonkPoolsScanResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch("/api/stonks");
        const json = (await res.json()) as StonkPoolsScanResult & { error?: string };
        if (!res.ok) throw new Error(json.error ?? "Failed to load Stonk Pools.");
        if (active) setData(json);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Failed to load Stonk Pools.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  return (
    <section className="space-y-6">
      {/* Dual-Risk Callout Banner */}
      <div className="rounded-2xl border border-violet-500/30 bg-violet-500/10 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-violet-200">
            Dual-Risk Alert: Tokenized Stock Quote Pools (MEME / TSLAx)
          </h2>
          <span className="rounded-full border border-violet-400/30 bg-violet-500/20 px-2.5 py-0.5 text-[11px] font-medium text-violet-200">
            rwa_stock megafilter
          </span>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-violet-200/80">
          Memecoins paired against tokenized equities (TSLAx, NVDAx, AAPLx) carry
          compounded exposure: standard token-creator LP drains plus quote-asset
          equity volatility. Shear monitors these pools on Meteora DAMM v2 &amp;
          PumpSwap and exits directly to USDC or SOL.
        </p>
      </div>

      {data?.source === "demo" && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
          <strong>Demo Mode:</strong> {data.notice}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid gap-4 md:grid-cols-3">
          {[1, 2, 3].map((k) => (
            <div
              key={k}
              className="h-56 animate-pulse rounded-2xl border border-zinc-800 bg-zinc-900/50"
            />
          ))}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-3">
          {(data?.pools ?? []).map((pool) => {
            const existingGuard = guardsByPool.get(pool.poolAddress);
            const changePositive = (pool.priceChange24hPct ?? 0) >= 0;

            return (
              <article
                key={pool.poolAddress}
                className="flex flex-col justify-between rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5"
              >
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-lg font-semibold text-white">
                        {pool.pairName}
                      </h3>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                          {pool.dex === "meteora-damm-v2" ? "Meteora DAMM v2" : "PumpSwap"}
                        </span>
                        <span className="rounded-full border border-violet-500/40 bg-violet-500/15 px-2 py-0.5 text-[11px] font-medium text-violet-300">
                          Dual Volatility
                        </span>
                      </div>
                    </div>
                    {pool.priceChange24hPct !== null && (
                      <span
                        className={`rounded-md px-2 py-0.5 text-xs font-semibold ${
                          changePositive
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "bg-rose-500/15 text-rose-300"
                        }`}
                      >
                        {changePositive ? "+" : ""}
                        {pool.priceChange24hPct.toFixed(1)}%
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-3 rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3">
                    <div>
                      <p className="text-[11px] uppercase tracking-wider text-zinc-500">
                        LP Depth
                      </p>
                      <p className="mt-0.5 text-sm font-semibold text-white">
                        {formatUsd(pool.reserveUsd)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] uppercase tracking-wider text-zinc-500">
                        24h Volume
                      </p>
                      <p className="mt-0.5 text-sm font-semibold text-zinc-200">
                        {formatUsd(pool.volume24hUsd)}
                      </p>
                    </div>
                  </div>

                  <p className="text-xs leading-relaxed text-zinc-400">
                    {pool.dualRiskSummary}
                  </p>
                </div>

                <div className="mt-5 flex items-center justify-between gap-2 border-t border-zinc-800/80 pt-4">
                  <span className="truncate font-mono text-[11px] text-zinc-500">
                    {pool.poolAddress.slice(0, 8)}...{pool.poolAddress.slice(-4)}
                  </span>
                  <button
                    type="button"
                    disabled={!pool.isSupportedDex}
                    onClick={() =>
                      onConfigureGuard(stonkPoolToHolding(pool), existingGuard)
                    }
                    className={`shrink-0 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                      !pool.isSupportedDex
                        ? "cursor-not-allowed border border-zinc-800 bg-zinc-900 text-zinc-500"
                        : existingGuard
                          ? "border border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25"
                          : "bg-emerald-500 text-zinc-950 hover:bg-emerald-400"
                    }`}
                  >
                    {existingGuard ? "Edit Guard" : "Configure Guard"}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <div className="flex justify-end pt-2">
        <CgAttribution />
      </div>
    </section>
  );
}
