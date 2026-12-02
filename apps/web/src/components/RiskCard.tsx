"use client";

import React from "react";
import type { Guard } from "@shear/db";
import type { WalletHoldingRisk } from "@/lib/scanner";

export interface RiskCardProps {
  holding: WalletHoldingRisk;
  guard?: Guard;
  onConfigureGuard: (holding: WalletHoldingRisk, existingGuard?: Guard) => void;
}

function formatUsd(value: number): string {
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}K`;
  return `$${value.toFixed(2)}`;
}

function formatDexLabel(dex: string): string {
  if (dex === "pumpswap") return "PumpSwap";
  if (dex === "meteora-damm-v2") return "Meteora DAMM v2";
  return dex ? dex.toUpperCase() : "Unknown DEX";
}

export function RiskCard({ holding, guard, onConfigureGuard }: RiskCardProps) {
  const riskBadgeClass =
    holding.riskLevel === "high"
      ? "border-rose-500/40 bg-rose-500/15 text-rose-300"
      : holding.riskLevel === "medium"
        ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
        : "border-emerald-500/40 bg-emerald-500/15 text-emerald-300";

  return (
    <article className="flex flex-col justify-between rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5 transition-colors hover:border-zinc-700">
      <div className="space-y-4">
        {/* Top Row: Token + Risk Level */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="truncate text-lg font-semibold text-white">
                {holding.symbol}
              </h3>
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                  holding.isSupportedDex
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                    : "border-zinc-700 bg-zinc-800 text-zinc-400"
                }`}
              >
                {formatDexLabel(holding.dex)}
              </span>
              {holding.isStonkPool && (
                <span className="rounded-full border border-violet-500/40 bg-violet-500/15 px-2.5 py-0.5 text-[11px] font-medium text-violet-300">
                  Stonk Pool
                </span>
              )}
            </div>
            <p className="mt-0.5 truncate text-xs text-zinc-400">{holding.name}</p>
          </div>
          <span
            className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${riskBadgeClass}`}
          >
            {holding.riskLevel} risk
          </span>
        </div>

        {/* Valuation & Liquidity Grid */}
        <div className="grid grid-cols-2 gap-3 rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-zinc-500">
              Holding Value
            </p>
            <p className="mt-0.5 text-base font-semibold text-white">
              {formatUsd(holding.valueUsd)}
            </p>
            <p className="text-[11px] text-zinc-500">
              {holding.balance.toLocaleString(undefined, { maximumFractionDigits: 2 })}{" "}
              {holding.symbol}
            </p>
          </div>
          <div>
            <p className="text-[11px] uppercase tracking-wider text-zinc-500">
              Pool LP Depth
            </p>
            <p className="mt-0.5 text-base font-semibold text-zinc-100">
              {formatUsd(holding.reserveUsd)}
            </p>
            <p className="text-[11px] text-zinc-500">
              {holding.isSupportedDex
                ? "LP-event + WS eligible"
                : "WS-only (no LP events)"}
            </p>
          </div>
        </div>

        {/* Security & Risk Pills */}
        <div className="flex flex-wrap gap-1.5">
          <span
            className={`rounded-md border px-2 py-1 text-xs ${
              holding.developerHoldingPct !== null && holding.developerHoldingPct >= 10
                ? "border-rose-500/40 bg-rose-500/10 text-rose-300"
                : "border-zinc-800 bg-zinc-950 text-zinc-300"
            }`}
          >
            Dev Holding:{" "}
            <strong>
              {holding.developerHoldingPct !== null
                ? `${holding.developerHoldingPct.toFixed(1)}%`
                : "N/A"}
            </strong>
          </span>

          <span
            className={`rounded-md border px-2 py-1 text-xs ${
              holding.top10ConcentrationPct !== null &&
              holding.top10ConcentrationPct >= 50
                ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
                : "border-zinc-800 bg-zinc-950 text-zinc-300"
            }`}
          >
            Top-10:{" "}
            <strong>
              {holding.top10ConcentrationPct !== null
                ? `${holding.top10ConcentrationPct.toFixed(1)}%`
                : "N/A"}
            </strong>
          </span>

          {holding.isSerialRugger && (
            <span className="rounded-md border border-rose-500/50 bg-rose-500/20 px-2 py-1 text-xs font-semibold text-rose-200">
              Serial Rugger ({holding.serialRugCount} prior exits)
            </span>
          )}

          {holding.isHoneypot && (
            <span className="rounded-md border border-rose-500/50 bg-rose-500/20 px-2 py-1 text-xs font-semibold text-rose-200">
              Honeypot
            </span>
          )}

          {holding.mintAuthority && (
            <span className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-xs text-amber-300">
              Mint Auth Active
            </span>
          )}

          {holding.freezeAuthority && (
            <span className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-xs text-amber-300">
              Freeze Auth Active
            </span>
          )}

          {holding.gtVerified === true && (
            <span className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-xs text-emerald-300">
              GT Verified
            </span>
          )}
        </div>
      </div>

      {/* Footer / Guard Action */}
      <div className="mt-5 flex items-center justify-between gap-3 border-t border-zinc-800/80 pt-4">
        {guard ? (
          <div className="text-xs text-zinc-300">
            <span
              className={`mr-1.5 inline-block h-2 w-2 rounded-full ${
                guard.status === "active"
                  ? "bg-emerald-400"
                  : guard.status === "paused"
                    ? "bg-amber-400"
                    : "bg-rose-400"
              }`}
            />
            <span className="font-medium uppercase text-white">{guard.mode}</span> ·{" "}
            {guard.exitTarget} · {guard.slippageBps} bps · LP ≥
            {guard.lpRemoveThresholdPct}%
          </div>
        ) : (
          <p className="text-xs text-zinc-500">
            {holding.isSupportedDex
              ? "No active circuit breaker"
              : "LP-event guards require PumpSwap or Meteora DAMM v2"}
          </p>
        )}

        <button
          type="button"
          disabled={!holding.isSupportedDex}
          title={
            holding.isSupportedDex
              ? "Configure Shear circuit breaker for this pool"
              : "CoinGecko liquidity_events only supports PumpSwap and Meteora DAMM v2"
          }
          onClick={() => onConfigureGuard(holding, guard)}
          className={`shrink-0 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
            !holding.isSupportedDex
              ? "cursor-not-allowed border border-zinc-800 bg-zinc-900 text-zinc-500"
              : guard
                ? "border border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25"
                : "bg-emerald-500 text-zinc-950 hover:bg-emerald-400"
          }`}
        >
          {!holding.isSupportedDex
            ? "Unsupported DEX"
            : guard
              ? "Edit Guard"
              : "Configure Guard"}
        </button>
      </div>
    </article>
  );
}
