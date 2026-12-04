"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey, Transaction } from "@solana/web3.js";
import type { ExitTarget, GuardMode } from "@shear/core";
import {
  buildSplApproveInstruction,
  buildSplRevokeInstruction,
  deriveAssociatedTokenAddress
} from "@shear/core/spl-delegate";
import type { Guard } from "@shear/db";
import type { WalletHoldingRisk } from "@/lib/scanner";

export interface GuardSettingsDrawerProps {
  walletAddress: string;
  holding: WalletHoldingRisk;
  existingGuard?: Guard;
  onClose: () => void;
  onSaved: (guard: Guard) => void;
  onDeleted: (guardId: string) => void;
}

const MODE_DESCRIPTIONS: Record<
  GuardMode,
  { title: string; custody: string; detail: string }
> = {
  watch: {
    title: "Watch",
    custody: "100% Non-Custodial",
    detail: "Live risk cards + Telegram/UI alerts only. No swap transaction prepared."
  },
  ask: {
    title: "Ask (Default)",
    custody: "100% Non-Custodial",
    detail:
      "Sends a 1-tap Solana Blink pre-built with your Jupiter exit swap at your slippage cap for Phantom/Solflare signing."
  },
  auto: {
    title: "Auto",
    custody: "2-Wallet SPL Approve",
    detail:
      "Your tokens stay in your wallet. Grant a scoped SPL Token Approve allowance to the Shear Agent Delegate (gas-only) restricted strictly to swapping into USDC/SOL back to your wallet."
  }
};

const SLIPPAGE_PRESETS = [50, 150, 300, 500];

interface DelegateInfoState {
  loading: boolean;
  configured: boolean;
  delegatePubkey: string | null;
}

export function GuardSettingsDrawer({
  walletAddress,
  holding,
  existingGuard,
  onClose,
  onSaved,
  onDeleted
}: GuardSettingsDrawerProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const { connection } = useConnection();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) {
      dialog.showModal();
    }
    const handleClose = () => onClose();
    dialog.addEventListener("close", handleClose);
    return () => {
      dialog.removeEventListener("close", handleClose);
      if (dialog.open) dialog.close();
    };
  }, [onClose]);
  const { publicKey, sendTransaction } = useWallet();

  const [mode, setMode] = useState<GuardMode>(existingGuard?.mode ?? "ask");
  const [slippageBps, setSlippageBps] = useState<number>(
    existingGuard?.slippageBps ?? 150
  );
  const [exitTarget, setExitTarget] = useState<ExitTarget>(
    existingGuard?.exitTarget ?? "USDC"
  );
  const [lpRemoveThresholdPct, setLpRemoveThresholdPct] = useState<number>(
    existingGuard?.lpRemoveThresholdPct ?? 15
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [delegateInfo, setDelegateInfo] = useState<DelegateInfoState>({
    loading: false,
    configured: false,
    delegatePubkey: null
  });
  const [allowanceRaw, setAllowanceRaw] = useState<string>(() => {
    const estimated = Math.max(1, Math.floor((holding.balance || 1000) * 1_000_000));
    return String(estimated);
  });
  const [delegateBusy, setDelegateBusy] = useState<"approve" | "revoke" | null>(null);
  const [delegateStatus, setDelegateStatus] = useState<{
    kind: "success" | "error";
    message: string;
    txSig?: string;
  } | null>(null);

  useEffect(() => {
    if (mode !== "auto") return;
    let cancelled = false;
    setDelegateInfo((prev) => ({ ...prev, loading: true }));

    fetch("/api/delegate")
      .then((res) => res.json())
      .then((data: { configured?: boolean; delegatePubkey?: string | null }) => {
        if (cancelled) return;
        setDelegateInfo({
          loading: false,
          configured: Boolean(data.configured && data.delegatePubkey),
          delegatePubkey: data.delegatePubkey ?? null
        });
      })
      .catch(() => {
        if (cancelled) return;
        setDelegateInfo({ loading: false, configured: false, delegatePubkey: null });
      });

    return () => {
      cancelled = true;
    };
  }, [mode]);

  async function handleSplApprove() {
    if (!publicKey || !delegateInfo.delegatePubkey) return;
    setDelegateBusy("approve");
    setDelegateStatus(null);

    try {
      const parsedAmount = BigInt(allowanceRaw.trim() || "0");
      if (parsedAmount <= 0n) {
        throw new Error("Allowance raw amount must be a positive integer.");
      }

      const mintPk = new PublicKey(holding.tokenMint);
      const sourceAta = deriveAssociatedTokenAddress(publicKey, mintPk);
      const ix = buildSplApproveInstruction({
        sourceAta,
        delegate: delegateInfo.delegatePubkey,
        owner: publicKey,
        amountRaw: parsedAmount
      });

      const tx = new Transaction().add(ix);
      const sig = await sendTransaction(tx, connection);
      setDelegateStatus({
        kind: "success",
        message: "Scoped SPL Approve signed & submitted.",
        txSig: sig
      });
    } catch (err) {
      setDelegateStatus({
        kind: "error",
        message: err instanceof Error ? err.message : "Failed to submit SPL Approve transaction."
      });
    } finally {
      setDelegateBusy(null);
    }
  }

  async function handleSplRevoke() {
    if (!publicKey) return;
    setDelegateBusy("revoke");
    setDelegateStatus(null);

    try {
      const mintPk = new PublicKey(holding.tokenMint);
      const sourceAta = deriveAssociatedTokenAddress(publicKey, mintPk);
      const ix = buildSplRevokeInstruction({
        sourceAta,
        owner: publicKey
      });

      const tx = new Transaction().add(ix);
      const sig = await sendTransaction(tx, connection);
      setDelegateStatus({
        kind: "success",
        message: "Delegate allowance revoked on-chain.",
        txSig: sig
      });
    } catch (err) {
      setDelegateStatus({
        kind: "error",
        message: err instanceof Error ? err.message : "Failed to submit SPL Revoke transaction."
      });
    } finally {
      setDelegateBusy(null);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!holding.supportedDex) return;
    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch("/api/guards", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          walletAddress,
          poolAddress: holding.poolAddress,
          tokenMint: holding.tokenMint,
          tokenSymbol: holding.symbol,
          dex: holding.supportedDex,
          mode,
          slippageBps,
          exitTarget,
          lpRemoveThresholdPct,
          status: existingGuard?.status === "paused" ? "paused" : "active"
        })
      });
      const json = (await res.json()) as { guard?: Guard; error?: string };
      if (!res.ok || !json.guard) {
        throw new Error(json.error ?? "Failed to save guard settings.");
      }
      onSaved(json.guard);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save guard.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleTogglePause() {
    if (!existingGuard) return;
    setSubmitting(true);
    setError(null);
    const nextStatus = existingGuard.status === "paused" ? "active" : "paused";

    try {
      const res = await fetch(`/api/guards/${encodeURIComponent(existingGuard.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus })
      });
      const json = (await res.json()) as { guard?: Guard; error?: string };
      if (!res.ok || !json.guard) {
        throw new Error(json.error ?? "Failed to update guard status.");
      }
      onSaved(json.guard);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update guard.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete() {
    if (!existingGuard) return;
    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch(`/api/guards/${encodeURIComponent(existingGuard.id)}`, {
        method: "DELETE"
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(json.error ?? "Failed to delete guard.");
      }
      onDeleted(existingGuard.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete guard.");
    } finally {
      setSubmitting(false);
    }
  }

  const shortDelegate = delegateInfo.delegatePubkey
    ? `${delegateInfo.delegatePubkey.slice(0, 6)}...${delegateInfo.delegatePubkey.slice(-6)}`
    : null;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      className="shear-drawer-dialog"
    >
      <div className="flex min-h-full w-full flex-col justify-between overflow-y-auto bg-black p-6">
        <form onSubmit={handleSave} className="space-y-6">
          <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
            <div>
              <p className="text-xs font-medium uppercase  text-emerald-400">
                Circuit Breaker Policy
              </p>
              <h2 id={titleId} className="mt-1 text-xl font-semibold text-white">
                {holding.symbol} Guard Settings
              </h2>
              <p className="mt-0.5 truncate text-xs text-zinc-500">
                Pool: {holding.poolAddress}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-white/10 px-2.5 py-1 text-xs text-zinc-400 hover:border-zinc-700 hover:text-white"
            >
              Close
            </button>
          </div>

          {/* Execution Mode */}
          <fieldset className="space-y-2.5">
            <legend className="text-xs font-semibold uppercase  text-zinc-400">
              Execution Mode
            </legend>
            {(["watch", "ask", "auto"] as const).map((option) => {
              const info = MODE_DESCRIPTIONS[option];
              const selected = mode === option;
              return (
                <button
                  key={option}
                  type="button"
                  onClick={() => setMode(option)}
                  className={`w-full rounded-xl border p-3.5 text-left transition-colors ${
                    selected
                      ? "border-emerald-500 bg-emerald-500/10"
                      : "border-white/10 bg-[#0A0A0E] hover:border-zinc-700"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-white">
                      {info.title}
                    </span>
                    <span className="rounded-full border border-zinc-700 px-2 py-0.5 text-[10px] font-medium text-zinc-300">
                      {info.custody}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs text-zinc-400">{info.detail}</p>
                </button>
              );
            })}
          </fieldset>

          {/* Scoped SPL Delegate Approval Card (shown in Auto mode) */}
          {mode === "auto" && (
            <div className="space-y-3 rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase  text-emerald-300">
                  Scoped SPL Delegate Approval
                </span>
                <span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-200">
                  Non-Custodial
                </span>
              </div>

              {delegateInfo.loading ? (
                <p className="text-xs text-zinc-400">Checking Shear Agent Delegate address...</p>
              ) : !delegateInfo.configured || !delegateInfo.delegatePubkey ? (
                <p className="text-xs text-amber-200/90">
                  Agent delegate wallet is not configured on this server yet. Auto guards will run
                  in policy-validated dry-run mode and fall back to urgent Ask Blinks until a
                  delegate wallet is enabled.
                </p>
              ) : (
                <>
                  <div className="rounded-lg border border-white/10 bg-[#111118]/80 px-3 py-2 text-xs">
                    <span className="text-zinc-500">Agent Delegate (Wallet B): </span>
                    <code
                      className="font-mono text-emerald-300"
                      title={delegateInfo.delegatePubkey}
                    >
                      {shortDelegate}
                    </code>
                  </div>

                  <p className="text-[11px] leading-relaxed text-zinc-400">
                    Your {holding.symbol} stays in your wallet until a tripwire fires. Wallet B
                    holds gas SOL only, can pull at most your approved raw allowance, and routes
                    Jupiter proceeds strictly to your {exitTarget} ATA.
                  </p>

                  <div className="space-y-1">
                    <label
                      htmlFor="delegate-allowance-raw"
                      className="block text-[11px] font-medium text-zinc-400"
                    >
                      Capped Allowance (raw token units)
                    </label>
                    <input
                      id="delegate-allowance-raw"
                      type="text"
                      inputMode="numeric"
                      value={allowanceRaw}
                      onChange={(e) => setAllowanceRaw(e.target.value.replace(/[^0-9]/g, ""))}
                      className="w-full rounded-lg border border-white/10 bg-[#111118] px-3 py-1.5 font-mono text-xs text-white focus:border-emerald-500 focus:outline-none"
                    />
                  </div>

                  {!publicKey ? (
                    <p className="text-xs text-amber-200/90">
                      Connect Phantom or Solflare to sign the 1-click SPL Approve or Revoke
                      transaction for your {holding.symbol} ATA.
                    </p>
                  ) : (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={delegateBusy !== null}
                        onClick={handleSplApprove}
                        className="rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
                      >
                        {delegateBusy === "approve"
                          ? "Approving..."
                          : "Approve Scoped Allowance"}
                      </button>
                      <button
                        type="button"
                        disabled={delegateBusy !== null}
                        onClick={handleSplRevoke}
                        className="rounded-lg border border-zinc-700 bg-[#111118] px-3 py-2 text-xs font-semibold text-zinc-200 transition-colors hover:border-rose-500/50 hover:text-rose-200 disabled:opacity-50"
                      >
                        {delegateBusy === "revoke" ? "Revoking..." : "Revoke"}
                      </button>
                    </div>
                  )}

                  {delegateStatus && (
                    <div
                      className={`rounded-lg border p-2.5 text-xs ${
                        delegateStatus.kind === "success"
                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                          : "border-rose-500/40 bg-rose-500/10 text-rose-200"
                      }`}
                    >
                      <p>{delegateStatus.message}</p>
                      {delegateStatus.txSig && (
                        <a
                          href={`https://solscan.io/tx/${delegateStatus.txSig}`}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-1 inline-block font-mono text-[11px] underline"
                        >
                          View on Solscan ({delegateStatus.txSig.slice(0, 8)}...)
                        </a>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* Exit Target */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold uppercase  text-zinc-400">
              Exit Target Asset
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              {(["USDC", "SOL"] as const).map((target) => (
                <button
                  key={target}
                  type="button"
                  onClick={() => setExitTarget(target)}
                  className={`rounded-xl border py-2.5 text-sm font-semibold transition-colors ${
                    exitTarget === target
                      ? "border-emerald-500 bg-emerald-500/15 text-emerald-200"
                      : "border-white/10 bg-[#0A0A0E] text-zinc-300 hover:border-zinc-700"
                  }`}
                >
                  {target}
                </button>
              ))}
            </div>
          </div>

          {/* Max Slippage (bps) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label
                htmlFor="slippage-bps"
                className="text-xs font-semibold uppercase  text-zinc-400"
              >
                Max Slippage Cap (bps)
              </label>
              <span className="text-xs text-zinc-400">
                {(slippageBps / 100).toFixed(2)}%
              </span>
            </div>
            <div className="flex gap-2">
              {SLIPPAGE_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setSlippageBps(preset)}
                  className={`flex-1 rounded-lg border py-1.5 text-xs font-medium ${
                    slippageBps === preset
                      ? "border-emerald-500 bg-emerald-500/15 text-emerald-200"
                      : "border-white/10 bg-[#111118] text-zinc-400 hover:border-zinc-700"
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
            <input
              id="slippage-bps"
              type="number"
              min={10}
              max={5000}
              step={10}
              value={slippageBps}
              onChange={(e) => setSlippageBps(Number(e.target.value))}
              className="w-full rounded-lg border border-white/10 bg-[#111118] px-3 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
            />
          </div>

          {/* LP Remove Threshold */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label
                htmlFor="lp-threshold"
                className="text-xs font-semibold uppercase  text-zinc-400"
              >
                LP Remove Tripwire (5m)
              </label>
              <span className="text-sm font-semibold text-emerald-300">
                {lpRemoveThresholdPct}%
              </span>
            </div>
            <input
              id="lp-threshold"
              type="range"
              min={5}
              max={50}
              step={1}
              value={lpRemoveThresholdPct}
              onChange={(e) => setLpRemoveThresholdPct(Number(e.target.value))}
              className="w-full accent-emerald-500"
            />
            <p className="text-xs text-zinc-500">
              Hard Tripwire A adds +50 score above this threshold;{" "}
              <strong className="text-zinc-300">≥30% LP removed</strong> triggers an
              instant deterministic EXIT override.
            </p>
          </div>

          {error && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
              {error}
            </div>
          )}

          {/* Actions */}
          <div className="space-y-2.5 pt-2">
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-emerald-500 py-2.5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
            >
              {submitting
                ? "Saving..."
                : existingGuard
                  ? "Update Guard Policy"
                  : "Activate Guard"}
            </button>

            {existingGuard && (
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleTogglePause}
                  className="rounded-xl border border-amber-500/40 bg-amber-500/10 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/20 disabled:opacity-50"
                >
                  {existingGuard.status === "paused" ? "Resume Guard" : "Pause Guard"}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleDelete}
                  className="rounded-xl border border-rose-500/40 bg-rose-500/10 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/20 disabled:opacity-50"
                >
                  Remove Guard
                </button>
              </div>
            )}
          </div>
        </form>
      </div>
    </dialog>
  );
}
