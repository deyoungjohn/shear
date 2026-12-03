"use client";

import React, { useEffect, useState } from "react";
import { CgAttribution } from "@shear/cg/attribution";
import type { ExitsListResult } from "@/lib/exits-store";

interface LiveStreamItem {
  id: string;
  type: string;
  summary: string;
  poolAddress?: string;
  action?: string;
  score?: number;
  timestampMs: number;
}

function formatUsd(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2
  }).format(value);
}

function buildBlinkShareUrl(poolAddress: string): string {
  const origin =
    typeof window !== "undefined"
      ? window.location.origin
      : process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  const actionUrl = `${origin}/api/actions/exit/${encodeURIComponent(poolAddress)}`;
  return `https://dial.to/?action=solana-action:${encodeURIComponent(actionUrl)}`;
}

export function LiveFeedReceiptsView() {
  const [exitsData, setExitsData] = useState<ExitsListResult | null>(null);
  const [liveEvents, setLiveEvents] = useState<LiveStreamItem[]>([]);
  const [sseConnected, setSseConnected] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Load Exit Receipts Leaderboard
  useEffect(() => {
    let active = true;
    async function loadExits() {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch("/api/exits");
        const json = (await res.json()) as ExitsListResult & { error?: string };
        if (!res.ok) throw new Error(json.error ?? "Failed to load exit receipts.");
        if (active) setExitsData(json);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Failed to load exits.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadExits();
    return () => {
      active = false;
    };
  }, []);

  // Connect to Live SSE Event Stream
  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    const es = new EventSource("/api/events/stream");

    const pushEvent = (type: string, rawData: string) => {
      try {
        const parsed = JSON.parse(rawData) as Record<string, unknown>;
        const summary =
          typeof parsed.rationale === "string"
            ? parsed.rationale
            : typeof parsed.message === "string"
              ? parsed.message
              : `${type} on ${String(parsed.poolAddress ?? "worker")}`;
        const item: LiveStreamItem = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          type,
          summary,
          poolAddress:
            typeof parsed.poolAddress === "string" ? parsed.poolAddress : undefined,
          action: typeof parsed.action === "string" ? parsed.action : undefined,
          score: typeof parsed.score === "number" ? parsed.score : undefined,
          timestampMs:
            typeof parsed.timestampMs === "number" ? parsed.timestampMs : Date.now()
        };
        setLiveEvents((prev) => [item, ...prev].slice(0, 40));
      } catch {
        // Ignore non-JSON frames
      }
    };

    es.onopen = () => setSseConnected(true);
    es.onerror = () => setSseConnected(false);

    const eventTypes = [
      "worker_status",
      "reserve_update",
      "trade",
      "pool_stats",
      "liquidity_remove",
      "risk_signal"
    ];
    for (const evType of eventTypes) {
      es.addEventListener(evType, (e) => {
        pushEvent(evType, (e as MessageEvent).data as string);
      });
    }

    return () => {
      es.close();
    };
  }, []);

  async function copyText(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      setTimeout(() => setCopiedId(null), 1_800);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  }

  return (
    <div className="space-y-8">
      {/* Total USD Saved Banner */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
            Verifiable Mainnet Protection · Solana Memo SHA-256 Receipts
          </p>
          <h2 className="mt-1 text-3xl font-bold text-white">
            {formatUsd(exitsData?.totalUsdSaved ?? 0)}{" "}
            <span className="text-base font-normal text-emerald-200/80">
              USD Saved (15m Post-Exit Delta)
            </span>
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
              sseConnected
                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-200"
                : "border-zinc-700 bg-zinc-900 text-zinc-400"
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                sseConnected ? "bg-emerald-400" : "bg-zinc-500"
              }`}
            />
            {sseConnected ? "SSE Live Stream Connected" : "SSE Stream Idle"}
          </span>
          <span className="rounded-full border border-zinc-700 bg-zinc-900 px-3 py-1 text-xs text-zinc-300">
            {exitsData?.source === "postgres" ? "Postgres Mainnet Receipts" : "Demo Receipts"}
          </span>
        </div>
      </section>

      {exitsData?.source === "demo" && exitsData.notice && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
          <strong>Demo Mode:</strong> {exitsData.notice}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* Split Layout: Live Trigger Tape + Mainnet Exit Receipts Leaderboard */}
      <div className="grid gap-6 lg:grid-cols-5">
        {/* Left: Live Trigger Tape (2 cols) */}
        <section className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 lg:col-span-2">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">Live Trigger Tape</h3>
            <span className="font-mono text-[11px] text-zinc-500">
              /api/events/stream
            </span>
          </div>

          <div className="max-h-[460px] space-y-2 overflow-y-auto pr-1">
            {liveEvents.length === 0 ? (
              <div className="rounded-xl border border-dashed border-zinc-800 bg-zinc-950/60 p-6 text-center text-xs text-zinc-500">
                Waiting for live worker events from Upstash Redis SSE stream...
              </div>
            ) : (
              liveEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                        ev.action === "EXIT" || ev.type === "liquidity_remove"
                          ? "bg-rose-500/20 text-rose-300"
                          : ev.action === "WARN"
                            ? "bg-amber-500/20 text-amber-300"
                            : "bg-emerald-500/15 text-emerald-300"
                      }`}
                    >
                      {ev.action ? `${ev.action} ${ev.score ?? ""}`.trim() : ev.type}
                    </span>
                    <span className="font-mono text-[10px] text-zinc-500">
                      {new Date(ev.timestampMs).toLocaleTimeString()}
                    </span>
                  </div>
                  <p className="mt-1.5 leading-relaxed text-zinc-300">{ev.summary}</p>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Right: Mainnet Exit Receipts Leaderboard (3 cols) */}
        <section className="space-y-3 lg:col-span-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">
              Mainnet Exit Receipts Leaderboard
            </h3>
            <CgAttribution />
          </div>

          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((k) => (
                <div
                  key={k}
                  className="h-36 animate-pulse rounded-2xl border border-zinc-800 bg-zinc-900/50"
                />
              ))}
            </div>
          ) : (
            <div className="space-y-3">
              {(exitsData?.exits ?? []).map((receipt) => {
                const blinkUrl = buildBlinkShareUrl(receipt.poolAddress);
                return (
                  <article
                    key={receipt.id}
                    className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-base font-semibold text-white">
                            {receipt.tokenSymbol}
                          </span>
                          <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                            {receipt.dex === "meteora-damm-v2"
                              ? "Meteora DAMM v2"
                              : "PumpSwap"}
                          </span>
                          <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-sky-300">
                            {receipt.mode === "ask" ? "Ask Blink" : "Auto Policy"}
                          </span>
                          <span className="rounded-md bg-zinc-800 px-2 py-0.5 font-mono text-[10px] text-zinc-300">
                            {receipt.route}
                          </span>
                        </div>
                        <p className="mt-1 font-mono text-[11px] text-zinc-500">
                          Pool: {receipt.poolAddress}
                        </p>
                      </div>

                      <div className="text-right">
                        <p className="text-[10px] uppercase tracking-wider text-zinc-500">
                          USD Saved
                        </p>
                        <p className="text-lg font-bold text-emerald-400">
                          {receipt.usdSaved !== null
                            ? `+${formatUsd(receipt.usdSaved)}`
                            : "Pending 15m"}
                        </p>
                      </div>
                    </div>

                    {/* Exit vs 15m Price + Memo Hash */}
                    <div className="grid gap-2 rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3 text-xs sm:grid-cols-2">
                      <div>
                        <span className="text-zinc-500">Exit Price → 15m Later: </span>
                        <span className="font-mono text-zinc-200">
                          {receipt.exitPriceUsd !== null
                            ? `$${receipt.exitPriceUsd.toFixed(4)}`
                            : "—"}{" "}
                          →{" "}
                          {receipt.price15mLaterUsd !== null
                            ? `$${receipt.price15mLaterUsd.toFixed(4)}`
                            : "pending"}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-mono text-[11px] text-emerald-300">
                          Memo: {receipt.memoHash ? `${receipt.memoHash.slice(0, 16)}...` : "—"}
                        </span>
                        {receipt.memoHash && (
                          <button
                            type="button"
                            onClick={() => void copyText(`memo-${receipt.id}`, receipt.memoHash!)}
                            className="shrink-0 rounded border border-zinc-700 px-2 py-0.5 text-[10px] text-zinc-300 hover:bg-zinc-800"
                          >
                            {copiedId === `memo-${receipt.id}` ? "Copied" : "Copy SHA-256"}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Action Links: Solscan + 1-Tap Blink URL */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                      {receipt.txSig ? (
                        <a
                          href={`https://solscan.io/tx/${encodeURIComponent(receipt.txSig)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-medium text-emerald-400 hover:text-emerald-300"
                        >
                          Verify on Solscan ↗
                        </a>
                      ) : (
                        <span className="text-zinc-500">Status: {receipt.status}</span>
                      )}

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void copyText(`blink-${receipt.id}`, blinkUrl)}
                          className="rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:border-zinc-600"
                        >
                          {copiedId === `blink-${receipt.id}`
                            ? "Blink URL Copied!"
                            : "Copy 1-Tap Blink URL"}
                        </button>
                        <a
                          href={`/api/actions/exit/${encodeURIComponent(receipt.poolAddress)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20"
                        >
                          Inspect Blink JSON
                        </a>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
