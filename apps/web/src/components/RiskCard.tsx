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
      ? "border-rose-500/30 bg-rose-500/10 text-rose-300"
      : holding.riskLevel === "medium"
        ? "border-amber-500/30 bg-amber-500/10 text-amber-300"
        : "border-emerald-500/30 bg-emerald-500/10 text-emerald-300";

  return (
    <article className="flex flex-col justify-between rounded-xl border border-[#1F2430] bg-[#0E1015] p-5 transition-colors duration-150 hover:border-[#2E3547]">
      <div className="space-y-4">
        {/* Top Row: Token + Risk Level */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="truncate text-base font-semibold text-[#F3F5F8]">
                {holding.symbol}
              </h3>
              <span
                className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                  holding.isSupportedDex
                    ? "border-[#262C3A] bg-[#14171F] text-[#C5CCDA]"
                    : "border-[#1F2430] bg-[#0B0D12] text-[#646E82]"
                }`}
              >
                {formatDexLabel(holding.dex)}
              </span>
              {holding.isStonkPool && (
                <span className="rounded-md border border-[#2E3547] bg-[#14171F] px-2 py-0.5 text-[11px] font-medium text-[#C5CCDA]">
                  Stonk Pool
                </span>
              )}
            </div>
            <p className="mt-0.5 truncate text-xs text-[#646E82]">{holding.name}</p>
          </div>
          <span
            className={`shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-semibold capitalize ${riskBadgeClass}`}
          >
            {holding.riskLevel} risk
          </span>
        </div>

        {/* Valuation & Liquidity Grid */}
        <div className="grid grid-cols-2 gap-3 rounded-lg border border-[#1A1E29] bg-[#090B0F] p-3">
          <div>
            <p className="text-[11px] font-medium text-[#646E82]">Holding Value</p>
            <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[#F3F5F8]">
              {formatUsd(holding.valueUsd)}
            </p>
            <p className="font-mono text-[11px] tabular-nums text-[#646E82]">
              {holding.balance.toLocaleString(undefined, { maximumFractionDigits: 2 })}{" "}
              {holding.symbol}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium text-[#646E82]">Pool LP Depth</p>
            <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[#E5E9F0]">
              {formatUsd(holding.reserveUsd)}
            </p>
            <p className="text-[11px] text-[#646E82]">
              {holding.isSupportedDex ? "LP-event + WS eligible" : "WS-only (no LP events)"}
            </p>
          </div>
        </div>

        {/* Security & Risk Signals */}
        <div className="flex flex-wrap gap-1.5">
          <span
            className={`rounded-md border px-2 py-1 font-mono text-[11px] tabular-nums ${
              holding.developerHoldingPct !== null && holding.developerHoldingPct >= 10
                ? "border-rose-500/30 bg-rose-500/10 text-rose-300"
                : "border-[#1F2430] bg-[#0B0D12] text-[#9BA4B5]"
            }`}
          >
            Dev:{" "}
            {holding.developerHoldingPct !== null
              ? `${holding.developerHoldingPct.toFixed(1)}%`
              : "N/A"}
          </span>

          <span
            className={`rounded-md border px-2 py-1 font-mono text-[11px] tabular-nums ${
              holding.top10ConcentrationPct !== null &&
              holding.top10ConcentrationPct >= 50
                ? "border-amber-500/30 bg-amber-500/10 text-amber-300"
                : "border-[#1F2430] bg-[#0B0D12] text-[#9BA4B5]"
            }`}
          >
            Top-10:{" "}
            {holding.top10ConcentrationPct !== null
              ? `${holding.top10ConcentrationPct.toFixed(1)}%`
              : "N/A"}
          </span>

          {holding.isSerialRugger && (
            <span className="rounded-md border border-rose-500/40 bg-rose-500/15 px-2 py-1 text-[11px] font-medium text-rose-200">
              Serial Rugger ({holding.serialRugCount} exits)
            </span>
          )}

          {holding.isHoneypot && (
            <span className="rounded-md border border-rose-500/40 bg-rose-500/15 px-2 py-1 text-[11px] font-medium text-rose-200">
              Honeypot
            </span>
          )}

          {holding.mintAuthority && (
            <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-300">
              Mint Auth Active
            </span>
          )}

          {holding.freezeAuthority && (
            <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-300">
              Freeze Auth Active
            </span>
          )}

          {holding.gtVerified === true && (
            <span className="rounded-md border border-emerald-500/25 bg-emerald-500/10 px-2 py-1 text-[11px] text-emerald-300">
              GT Verified
            </span>
          )}
        </div>
      </div>

      {/* Footer / Guard Action */}
      <div className="mt-5 flex items-center justify-between gap-3 border-t border-[#1A1E29] pt-4">
        {guard ? (
          <div className="font-mono text-[11px] tabular-nums text-[#9BA4B5]">
            <span
              className={`mr-1.5 inline-block h-1.5 w-1.5 rounded-full ${
                guard.status === "active"
                  ? "bg-emerald-400"
                  : guard.status === "paused"
                    ? "bg-amber-400"
                    : "bg-rose-400"
              }`}
            />
            <span className="font-semibold uppercase text-[#F3F5F8]">{guard.mode}</span> ·{" "}
            {guard.exitTarget} · {guard.slippageBps}bps · LP≥{guard.lpRemoveThresholdPct}%
          </div>
        ) : (
          <p className="text-xs text-[#646E82]">
            {holding.isSupportedDex
              ? "No active circuit breaker"
              : "Requires PumpSwap or Meteora DAMM v2"}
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
          className={`shrink-0 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors duration-150 ${
            !holding.isSupportedDex
              ? "cursor-not-allowed border border-[#1F2430] bg-[#0B0D12] text-[#646E82]"
              : guard
                ? "border border-[#2E3547] bg-[#14171F] text-[#F3F5F8] hover:border-[#3F485E]"
                : "bg-[#F3F5F8] text-[#07080B] hover:bg-white"
          }`}
        >
          {!holding.isSupportedDex
            ? "Unsupported DEX"
            : guard
              ? "Edit Guard"
              : "Arm Guard"}
        </button>
      </div>
    </article>
  );
}
