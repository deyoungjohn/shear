"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/AppShell";

interface DelegateResponse {
  configured: boolean;
  delegatePubkey: string | null;
  mode: string;
}

export default function AppSettingsPage() {
  const [delegate, setDelegate] = useState<DelegateResponse | null>(null);

  useEffect(() => {
    fetch("/api/delegate")
      .then((res) => res.json())
      .then((data: DelegateResponse) => setDelegate(data))
      .catch(() => setDelegate({ configured: false, delegatePubkey: null, mode: "two-wallet-spl-approve" }));
  }, []);

  return (
    <AppShell
      title="Agent Settings & Guardrails"
      subtitle="2-wallet SPL Approve delegate status and defense-in-depth AgentSafetyGuard limits."
    >
      <div className="space-y-6">
        {/* Delegate Wallet Card */}
        <section className="shear-violet-frame rounded-2xl p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
            <div>
              <h2 className="text-base font-semibold text-white">
                Shear Agent Delegate (Wallet B)
              </h2>
              <p className="mt-1 text-xs text-[#9C96B8]">
                Gas-only delegate wallet used for scoped SPL Token Approve Auto exits.
              </p>
            </div>
            <span
              className={`rounded-full px-3 py-1 font-mono text-[11px] font-bold ${
                delegate?.configured
                  ? "bg-[#C4F82A] text-[#090812]"
                  : "border border-amber-500/35 bg-amber-500/15 text-amber-200"
              }`}
            >
              {delegate === null
                ? "Checking..."
                : delegate.configured
                  ? "CONFIGURED"
                  : "DRY-RUN MODE"}
            </span>
          </div>

          <div className="mt-4 rounded-xl border border-white/10 bg-[#0B0A14] p-4 font-mono text-xs">
            <p className="text-[#746F8C]">Delegate Public Key</p>
            <p className="mt-1 break-all text-white">
              {delegate?.delegatePubkey ?? "Not configured on server (safe dry-run mode active)"}
            </p>
          </div>
          <p className="mt-3 text-xs text-[#9C96B8]">
            To approve or revoke a scoped SPL Token allowance for a specific holding, open{" "}
            <Link href="/app" className="font-semibold text-[#C4F82A] underline">
              Scanner
            </Link>{" "}
            and click <strong>Arm Guard → Auto</strong> on any supported pool.
          </p>
        </section>

        {/* AgentSafetyGuard Active Parameters */}
        <section className="rounded-2xl border border-white/10 bg-[#12101F] p-6">
          <h2 className="text-base font-semibold text-white">
            Active AgentSafetyGuard Policy Limits
          </h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[
              { label: "Allowed Exit Mints", value: "USDC / SOL only" },
              { label: "Destination Owner", value: "Strict Wallet A ATA" },
              { label: "Slippage Bounds", value: "10 – 5,000 bps" },
              { label: "Max Price Impact Cap", value: "15% → Ask Blink fallback" },
              { label: "Per-Guard Cooldown", value: "5 minutes (300s)" },
              { label: "Global Hourly Cap", value: "10 Auto exits / hour" }
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-xl border border-white/10 bg-[#0B0A14] p-4"
              >
                <p className="text-xs text-[#9C96B8]">{item.label}</p>
                <p className="mt-1 font-mono text-sm font-semibold text-white">{item.value}</p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </AppShell>
  );
}
