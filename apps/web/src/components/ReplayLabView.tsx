"use client";

import React, { useEffect, useMemo, useState } from "react";
import { CgAttribution } from "@shear/cg/attribution";
import type { RiskRuleName } from "@shear/core";
import type {
  CalibrationMetrics,
  FixtureCalibrationResult,
  ReplayPlaybackPayload
} from "@/lib/replay-calibration";

interface FixturesApiResponse {
  source: "postgres" | "seeded-fixtures";
  metrics: CalibrationMetrics;
  featuredSlugs: string[];
  results: FixtureCalibrationResult[];
}

type TableFilter = "all" | "rug" | "healthy" | "pumpswap" | "meteora-damm-v2";

const TRIPWIRES: Array<{ rule: RiskRuleName; label: string; weight: string }> = [
  { rule: "LP_REMOVE", label: "LP Remove", weight: "+50 (≥30% EXIT)" },
  { rule: "DEV_SELL", label: "Dev Sell", weight: "+45" },
  { rule: "SELLER_SURGE", label: "Seller Surge", weight: "+20" },
  { rule: "WHALE_EXIT", label: "Whale Exit", weight: "+15" },
  { rule: "SERIAL_RUGGER", label: "Serial Rugger", weight: "+10" }
];

function formatUsdCompact(v: number): string {
  if (v >= 1_000_000) return `$${(v / 1_000_000).toFixed(2)}M`;
  if (v >= 1_000) return `$${(v / 1_000).toFixed(1)}K`;
  return `$${v.toFixed(0)}`;
}

function formatPct(v: number): string {
  return `${(v * 100).toFixed(1)}%`;
}

export function ReplayLabView() {
  const [fixturesData, setFixturesData] = useState<FixturesApiResponse | null>(null);
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [playback, setPlayback] = useState<ReplayPlaybackPayload | null>(null);
  const [tickIndex, setTickIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<1 | 2 | 5>(2);
  const [filter, setFilter] = useState<TableFilter>("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Load 60-token calibration suite
  useEffect(() => {
    let active = true;
    async function loadFixtures() {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch("/api/replay/fixtures");
        const json = (await res.json()) as FixturesApiResponse & { error?: string };
        if (!res.ok) throw new Error(json.error ?? "Failed to load Replay Lab fixtures.");
        if (!active) return;
        setFixturesData(json);
        const defaultSlug = json.featuredSlugs[0] ?? json.results[0]?.slug ?? null;
        setSelectedSlug(defaultSlug);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Failed to load Replay Lab.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadFixtures();
    return () => {
      active = false;
    };
  }, []);

  // Load selected flagship rug playback
  useEffect(() => {
    if (!selectedSlug) return;
    let active = true;
    async function loadPlayback() {
      try {
        const res = await fetch(`/api/replay/${encodeURIComponent(selectedSlug!)}`);
        const json = (await res.json()) as ReplayPlaybackPayload & { error?: string };
        if (!res.ok) throw new Error(json.error ?? "Failed to load playback timeline.");
        if (!active) return;
        setPlayback(json);
        setTickIndex(0);
        setPlaying(false);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Failed to load playback.");
      }
    }
    void loadPlayback();
    return () => {
      active = false;
    };
  }, [selectedSlug]);

  // Playback timer
  useEffect(() => {
    if (!playing || !playback) return;
    const maxIdx = Math.max(0, playback.ticks.length - 1);
    if (tickIndex >= maxIdx) {
      setPlaying(false);
      return;
    }
    const intervalMs = Math.round(1200 / speed);
    const timer = setTimeout(() => {
      setTickIndex((prev) => Math.min(maxIdx, prev + 1));
    }, intervalMs);
    return () => clearTimeout(timer);
  }, [playing, speed, tickIndex, playback]);

  const featuredResults = useMemo(() => {
    if (!fixturesData) return [];
    return fixturesData.results.filter((r) => r.isFeatured);
  }, [fixturesData]);

  const filteredTable = useMemo(() => {
    if (!fixturesData) return [];
    return fixturesData.results.filter((r) => {
      if (filter === "rug") return r.label === "rug";
      if (filter === "healthy") return r.label === "healthy";
      if (filter === "pumpswap") return r.dex === "pumpswap";
      if (filter === "meteora-damm-v2") return r.dex === "meteora-damm-v2";
      return true;
    });
  }, [fixturesData, filter]);

  const currentTick = playback?.ticks[tickIndex] ?? null;
  const hasTriggeredExit =
    playback?.summary.firstExitTickIndex !== null &&
    playback?.summary.firstExitTickIndex !== undefined &&
    tickIndex >= playback.summary.firstExitTickIndex;

  // Pure SVG chart coordinates
  const svgChart = useMemo(() => {
    if (!playback || playback.ticks.length === 0) return null;
    const width = 760;
    const height = 240;
    const padX = 48;
    const padY = 24;
    const plotW = width - padX * 2;
    const plotH = height - padY * 2;
    const ticks = playback.ticks;
    const maxReserve = Math.max(1, ...ticks.map((t) => t.reserveUsd));
    const denom = Math.max(1, ticks.length - 1);

    const xAt = (idx: number) => padX + (idx / denom) * plotW;
    const yReserve = (r: number) => padY + plotH - (r / maxReserve) * plotH;
    const yScore = (s: number) => padY + plotH - (Math.min(100, s) / 100) * plotH;

    const reservePoints = ticks.map((t, i) => `${xAt(i).toFixed(1)},${yReserve(t.reserveUsd).toFixed(1)}`).join(" ");
    const scorePoints = ticks.map((t, i) => `${xAt(i).toFixed(1)},${yScore(t.score).toFixed(1)}`).join(" ");

    return {
      width,
      height,
      padX,
      padY,
      plotW,
      plotH,
      maxReserve,
      xAt,
      yReserve,
      yScore,
      reservePoints,
      scorePoints
    };
  }, [playback]);

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-32 animate-pulse rounded-2xl border border-zinc-800 bg-zinc-900/50" />
        <div className="h-80 animate-pulse rounded-2xl border border-zinc-800 bg-zinc-900/50" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-5 text-sm text-rose-200">
        {error}
      </div>
    );
  }

  const metrics = fixturesData?.metrics;

  return (
    <div className="space-y-8">
      {/* Header & Source Pill */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5">
        <div>
          <h2 className="text-lg font-semibold text-white">
            Replay Lab — Empirical Rug Playback &amp; 60-Token Calibration
          </h2>
          <p className="mt-1 text-xs text-zinc-400">
            Replays historical trades &amp; LP removals through the exact{" "}
            <code className="text-emerald-300">@shear/core</code> deterministic
            Drain Velocity Engine — zero live CoinGecko calls during playback.
          </p>
        </div>
        <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
          {fixturesData?.source === "postgres"
            ? "Postgres Historical Cache"
            : "Seeded 60-Token Calibration Set"}
        </span>
      </div>

      {/* 3 Flagship Rug Selector Cards */}
      <div className="grid gap-3 md:grid-cols-3">
        {featuredResults.map((item) => {
          const isSelected = item.slug === selectedSlug;
          return (
            <button
              key={item.slug}
              type="button"
              onClick={() => setSelectedSlug(item.slug)}
              className={`rounded-2xl border p-4 text-left transition-colors ${
                isSelected
                  ? "border-emerald-500 bg-emerald-500/10"
                  : "border-zinc-800 bg-zinc-900/60 hover:border-zinc-700"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-white">
                  {item.tokenSymbol}
                </span>
                <span className="rounded-full border border-zinc-700 bg-zinc-950 px-2 py-0.5 text-[10px] font-medium text-zinc-300">
                  {item.dex === "meteora-damm-v2" ? "Meteora DAMM v2" : "PumpSwap"}
                </span>
              </div>
              <p className="mt-1 text-xs text-zinc-400">{item.title}</p>
              <div className="mt-3 flex items-center justify-between text-[11px]">
                <span className="text-emerald-300 font-semibold">
                  EXIT {item.leadTimeSec ?? 0}s before collapse
                </span>
                <span className="text-zinc-500">
                  Peak {formatUsdCompact(item.peakReserveUsd)}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Interactive Playback Deck */}
      {playback && svgChart && currentTick && (
        <section className="space-y-5 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5">
          {/* Controls Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-4">
            <div>
              <h3 className="text-base font-semibold text-white">
                {playback.fixture.title ?? playback.fixture.tokenSymbol}
              </h3>
              <p className="mt-0.5 text-xs text-zinc-400">
                {playback.fixture.description}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (tickIndex >= playback.ticks.length - 1) setTickIndex(0);
                  setPlaying((p) => !p);
                }}
                className="rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
              >
                {playing ? "Pause" : "Play"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPlaying(false);
                  setTickIndex((i) => Math.max(0, i - 1));
                }}
                className="rounded-lg border border-zinc-700 px-2.5 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800"
              >
                Step -1
              </button>
              <button
                type="button"
                onClick={() => {
                  setPlaying(false);
                  setTickIndex((i) => Math.min(playback.ticks.length - 1, i + 1));
                }}
                className="rounded-lg border border-zinc-700 px-2.5 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800"
              >
                Step +1
              </button>
              <button
                type="button"
                onClick={() => {
                  setPlaying(false);
                  setTickIndex(0);
                }}
                className="rounded-lg border border-zinc-700 px-2.5 py-1.5 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-white"
              >
                Reset
              </button>
              <div className="ml-1 flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5">
                {([1, 2, 5] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSpeed(s)}
                    className={`rounded-md px-2 py-1 text-[11px] font-medium ${
                      speed === s
                        ? "bg-zinc-800 text-white"
                        : "text-zinc-500 hover:text-zinc-300"
                    }`}
                  >
                    {s}x
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Scrubber */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>
                Tick <strong className="text-white">{tickIndex + 1}</strong> /{" "}
                {playback.ticks.length} · Block{" "}
                <strong className="font-mono text-zinc-200">
                  {currentTick.blockNumber ?? "N/A"}
                </strong>
              </span>
              <span>
                Reserve:{" "}
                <strong className="text-emerald-300">
                  {formatUsdCompact(currentTick.reserveUsd)}
                </strong>{" "}
                · Score:{" "}
                <strong
                  className={
                    currentTick.action === "EXIT"
                      ? "text-rose-400"
                      : currentTick.action === "WARN"
                        ? "text-amber-300"
                        : "text-zinc-200"
                  }
                >
                  {currentTick.score}/100 ({currentTick.action})
                </strong>
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={Math.max(0, playback.ticks.length - 1)}
              value={tickIndex}
              onChange={(e) => {
                setPlaying(false);
                setTickIndex(Number(e.target.value));
              }}
              aria-label="Replay timeline scrubber"
              className="w-full accent-emerald-500"
            />
          </div>

          {/* Pure-SVG Reserve & Drain Velocity Chart */}
          <div className="overflow-x-auto rounded-xl border border-zinc-800 bg-zinc-950 p-3">
            <svg
              viewBox={`0 0 ${svgChart.width} ${svgChart.height}`}
              className="h-56 w-full min-w-[540px]"
              role="img"
              aria-label="Reserve USD and Drain Velocity Score timeline chart"
            >
              {/* WARN (40) & EXIT (70) threshold lines */}
              <line
                x1={svgChart.padX}
                x2={svgChart.width - svgChart.padX}
                y1={svgChart.yScore(40)}
                y2={svgChart.yScore(40)}
                stroke="#f59e0b"
                strokeOpacity="0.35"
                strokeDasharray="4 4"
              />
              <text
                x={svgChart.width - svgChart.padX + 4}
                y={svgChart.yScore(40) + 3}
                fill="#f59e0b"
                fontSize="10"
              >
                WARN 40
              </text>

              <line
                x1={svgChart.padX}
                x2={svgChart.width - svgChart.padX}
                y1={svgChart.yScore(70)}
                y2={svgChart.yScore(70)}
                stroke="#f43f5e"
                strokeOpacity="0.45"
                strokeDasharray="4 4"
              />
              <text
                x={svgChart.width - svgChart.padX + 4}
                y={svgChart.yScore(70) + 3}
                fill="#fb7185"
                fontSize="10"
              >
                EXIT 70
              </text>

              {/* Vertical markers for EXIT and Collapse */}
              {playback.summary.firstExitTickIndex !== null && (
                <g>
                  <line
                    x1={svgChart.xAt(playback.summary.firstExitTickIndex)}
                    x2={svgChart.xAt(playback.summary.firstExitTickIndex)}
                    y1={svgChart.padY}
                    y2={svgChart.height - svgChart.padY}
                    stroke="#10b981"
                    strokeWidth="1.5"
                    strokeDasharray="3 3"
                  />
                  <text
                    x={svgChart.xAt(playback.summary.firstExitTickIndex) + 4}
                    y={svgChart.padY + 10}
                    fill="#34d399"
                    fontSize="10"
                    fontWeight="bold"
                  >
                    SHEAR EXIT
                  </text>
                </g>
              )}

              {playback.summary.collapseTickIndex !== null && (
                <g>
                  <line
                    x1={svgChart.xAt(playback.summary.collapseTickIndex)}
                    x2={svgChart.xAt(playback.summary.collapseTickIndex)}
                    y1={svgChart.padY}
                    y2={svgChart.height - svgChart.padY}
                    stroke="#f43f5e"
                    strokeWidth="1.5"
                    strokeDasharray="3 3"
                  />
                  <text
                    x={svgChart.xAt(playback.summary.collapseTickIndex) - 58}
                    y={svgChart.padY + 10}
                    fill="#fb7185"
                    fontSize="10"
                    fontWeight="bold"
                  >
                    COLLAPSE
                  </text>
                </g>
              )}

              {/* Reserve USD curve */}
              <polyline
                fill="none"
                stroke="#34d399"
                strokeWidth="2.5"
                points={svgChart.reservePoints}
              />

              {/* Drain Velocity Score curve */}
              <polyline
                fill="none"
                stroke="#fb7185"
                strokeWidth="2"
                points={svgChart.scorePoints}
              />

              {/* Current Playhead */}
              <line
                x1={svgChart.xAt(tickIndex)}
                x2={svgChart.xAt(tickIndex)}
                y1={svgChart.padY}
                y2={svgChart.height - svgChart.padY}
                stroke="#ffffff"
                strokeOpacity="0.6"
                strokeWidth="1.5"
              />
              <circle
                cx={svgChart.xAt(tickIndex)}
                cy={svgChart.yReserve(currentTick.reserveUsd)}
                r="4.5"
                fill="#34d399"
                stroke="#09090b"
                strokeWidth="1.5"
              />
              <circle
                cx={svgChart.xAt(tickIndex)}
                cy={svgChart.yScore(currentTick.score)}
                r="4.5"
                fill="#fb7185"
                stroke="#09090b"
                strokeWidth="1.5"
              />
            </svg>
            <div className="mt-2 flex items-center gap-4 text-[11px] text-zinc-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-emerald-400" /> Pool Reserve USD
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-rose-400" /> Drain Velocity Score (0–100)
              </span>
            </div>
          </div>

          {/* 5-Card Tripwire Indicator Grid */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
            {TRIPWIRES.map((tw) => {
              const active = currentTick.triggeredRules.includes(tw.rule);
              const isHard = tw.rule === "LP_REMOVE" || tw.rule === "DEV_SELL";
              return (
                <div
                  key={tw.rule}
                  className={`rounded-xl border p-3 transition-colors ${
                    active
                      ? isHard
                        ? "border-rose-500 bg-rose-500/20 text-rose-100"
                        : "border-amber-500 bg-amber-500/15 text-amber-100"
                      : "border-zinc-800 bg-zinc-950/60 text-zinc-500"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold">{tw.label}</span>
                    <span
                      className={`h-2 w-2 rounded-full ${
                        active ? (isHard ? "bg-rose-400" : "bg-amber-400") : "bg-zinc-700"
                      }`}
                    />
                  </div>
                  <p className="mt-1 text-[10px] opacity-80">{tw.weight}</p>
                </div>
              );
            })}
          </div>

          {/* Triggered Incident Banner */}
          {hasTriggeredExit && playback.triggerReceiptHash && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-rose-300">
                  EXIT Triggered · {playback.summary.leadTimeSec ?? 0}s /{" "}
                  {playback.summary.leadBlocks ?? 0} blocks before collapse
                </span>
                <span className="rounded-md bg-zinc-950 px-2 py-0.5 font-mono text-[11px] text-emerald-300">
                  SHA-256: {playback.triggerReceiptHash.slice(0, 16)}...
                  {playback.triggerReceiptHash.slice(-8)}
                </span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-zinc-200">
                {playback.triggerRationale}
              </p>
            </div>
          )}

          {/* Chronological Event Tape */}
          <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-950/70 p-3">
            {playback.ticks
              .slice(0, tickIndex + 1)
              .reverse()
              .map((t) => (
                <div
                  key={t.eventId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800/70 bg-zinc-900/60 px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                        t.action === "EXIT"
                          ? "bg-rose-500/20 text-rose-300"
                          : t.action === "WARN"
                            ? "bg-amber-500/20 text-amber-300"
                            : "bg-zinc-800 text-zinc-400"
                      }`}
                    >
                      {t.action} {t.score}
                    </span>
                    <span className="text-zinc-200">{t.summary}</span>
                  </div>
                  <span className="font-mono text-[11px] text-zinc-500">
                    LP {formatUsdCompact(t.reserveUsd)} · #{t.blockNumber ?? "—"}
                  </span>
                </div>
              ))}
          </div>
        </section>
      )}

      {/* 60-Token Empirical Calibration KPIs & Table */}
      {metrics && (
        <section className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
              <p className="text-xs text-zinc-500">Precision</p>
              <p className="mt-1 text-2xl font-semibold text-emerald-400">
                {formatPct(metrics.precision)}
              </p>
              <p className="text-[11px] text-zinc-500">
                {metrics.tp} TP / {metrics.fp} FP
              </p>
            </div>
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
              <p className="text-xs text-zinc-500">Recall (Rugs Caught)</p>
              <p className="mt-1 text-2xl font-semibold text-emerald-400">
                {formatPct(metrics.recall)}
              </p>
              <p className="text-[11px] text-zinc-500">
                {metrics.tp} of {metrics.rugCount} rugs
              </p>
            </div>
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
              <p className="text-xs text-zinc-500">False Positive Rate</p>
              <p className="mt-1 text-2xl font-semibold text-amber-300">
                {formatPct(metrics.falsePositiveRate)}
              </p>
              <p className="text-[11px] text-zinc-500">
                {metrics.fp} of {metrics.healthyCount} healthy
              </p>
            </div>
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
              <p className="text-xs text-zinc-500">Median Lead Time</p>
              <p className="mt-1 text-2xl font-semibold text-white">
                {metrics.medianLeadTimeSec ?? 0}s
              </p>
              <p className="text-[11px] text-zinc-500">
                ~{metrics.medianLeadBlocks ?? 0} Solana blocks early
              </p>
            </div>
          </div>

          {/* Filter Pills */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["all", `All (${metrics.totalFixtures})`],
                  ["rug", `Rugs (${metrics.rugCount})`],
                  ["healthy", `Healthy (${metrics.healthyCount})`],
                  ["pumpswap", "PumpSwap"],
                  ["meteora-damm-v2", "Meteora DAMM v2"]
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    filter === key
                      ? "bg-emerald-500 text-zinc-950"
                      : "border border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <CgAttribution />
          </div>

          {/* Calibration Table */}
          <div className="overflow-x-auto rounded-2xl border border-zinc-800 bg-zinc-900/50">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-800 bg-zinc-950/70 text-[11px] uppercase tracking-wider text-zinc-500">
                <tr>
                  <th className="px-4 py-3">Token</th>
                  <th className="px-4 py-3">DEX</th>
                  <th className="px-4 py-3">Ground Truth</th>
                  <th className="px-4 py-3">Peak Score</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Outcome</th>
                  <th className="px-4 py-3">Lead Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {filteredTable.map((row) => (
                  <tr
                    key={row.slug}
                    onClick={() => setSelectedSlug(row.slug)}
                    className="cursor-pointer transition-colors hover:bg-zinc-800/40"
                  >
                    <td className="px-4 py-2.5 font-medium text-white">
                      {row.tokenSymbol}
                      {row.isFeatured && (
                        <span className="ml-1.5 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
                          Flagship
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-zinc-400">{row.dex}</td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                          row.label === "rug"
                            ? "bg-rose-500/15 text-rose-300"
                            : "bg-emerald-500/15 text-emerald-300"
                        }`}
                      >
                        {row.label}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-zinc-200">
                      {row.peakScore}
                    </td>
                    <td className="px-4 py-2.5 font-semibold text-zinc-300">
                      {row.triggeredAction}
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                          row.classification === "TP" || row.classification === "TN"
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "bg-amber-500/20 text-amber-300"
                        }`}
                      >
                        {row.classification}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-zinc-400">
                      {row.leadTimeSec !== null ? `${row.leadTimeSec}s` : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
