import WebSocket from "ws";
import { createCoinGeckoClient, type CoinGeckoClient } from "@shear/cg";
import type { SupportedDex } from "@shear/core";
import {
  DEFAULT_LATENCY_THRESHOLD_MS,
  computeLatencyStats,
  formatLatencyReportMarkdown,
  normalizeTimestampMs,
  parseOnchainTradePayload,
  type LiquidityEventsProbeResult,
  type SpikeBenchmarkReport
} from "./spike-latency-lib.js";

const STALE_SNAPSHOT_GRACE_MS = 15_000;

interface CliOptions {
  pumpswapPool?: string;
  meteoraPool?: string;
  durationSec: number;
  rpcUrl?: string;
}

function parseCliArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    pumpswapPool: process.env.SPIKE_PUMPSWAP_POOL?.trim() || undefined,
    meteoraPool: process.env.SPIKE_METEORA_POOL?.trim() || undefined,
    durationSec: Number(process.env.SPIKE_DURATION_SEC ?? 60) || 60,
    rpcUrl: process.env.SOLANA_RPC_URL?.trim() || undefined
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === "--pumpswap-pool" && next) {
      opts.pumpswapPool = next;
      i++;
    } else if (arg === "--meteora-pool" && next) {
      opts.meteoraPool = next;
      i++;
    } else if (arg === "--duration-sec" && next) {
      const parsed = Number(next);
      if (Number.isFinite(parsed) && parsed > 0) opts.durationSec = parsed;
      i++;
    } else if (arg === "--rpc-url" && next) {
      opts.rpcUrl = next;
      i++;
    }
  }

  return opts;
}

async function fetchSolanaBlockTimeMs(rpcUrl: string, slot: number): Promise<number | null> {
  try {
    const res = await fetch(rpcUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "getBlockTime",
        params: [slot]
      })
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { result?: number | null };
    return typeof json.result === "number" ? normalizeTimestampMs(json.result) : null;
  } catch {
    return null;
  }
}

async function discoverPool(client: CoinGeckoClient, dex: SupportedDex): Promise<string | null> {
  try {
    const res = await client.getStonkPools({ dexes: [dex], page: 1 });
    const first = res.data?.[0];
    const addr = first?.attributes?.address;
    if (typeof addr === "string" && addr.length > 0) {
      return addr;
    }
  } catch {
    // Fallback to null; caller logs warning
  }
  return null;
}

async function probeLiquidityEvents(
  client: CoinGeckoClient,
  dex: SupportedDex,
  poolAddress: string
): Promise<LiquidityEventsProbeResult> {
  const startedAt = Date.now();
  try {
    const response = await client.getLiquidityEvents(poolAddress, dex, { kind: "remove" });
    const restLatencyMs = Date.now() - startedAt;
    const events = response.data ?? [];
    let latestEventAgeMs: number | null = null;

    const latestTs = events[0]?.attributes?.block_timestamp;
    if (typeof latestTs === "string") {
      const parsed = Date.parse(latestTs);
      if (Number.isFinite(parsed)) {
        latestEventAgeMs = Math.max(0, Date.now() - parsed);
      }
    }

    return {
      dex,
      poolAddress,
      restLatencyMs,
      eventCount: events.length,
      latestEventAgeMs
    };
  } catch (err) {
    return {
      dex,
      poolAddress,
      restLatencyMs: Date.now() - startedAt,
      eventCount: 0,
      latestEventAgeMs: null,
      error: err instanceof Error ? err.message : String(err)
    };
  }
}

async function main(): Promise<void> {
  const apiKey = (process.env.CG_PRO_API_KEY ?? "").trim();
  if (!apiKey || apiKey === "your_coingecko_analyst_api_key_here") {
    console.log(
      [
        "Shear Day 1 Latency Benchmark Spike — CG_PRO_API_KEY not set.",
        "",
        "To run the live CoinGecko Analyst WebSocket (G2) & liquidity_events benchmark:",
        "  1. Copy .env.example to .env and set CG_PRO_API_KEY=<your-analyst-key>",
        "  2. Optionally set SPIKE_PUMPSWAP_POOL, SPIKE_METEORA_POOL, and SOLANA_RPC_URL",
        "  3. Run: CG_PRO_API_KEY=... npm run spike:latency -- --duration-sec 60",
        "",
        "Exiting gracefully without error (DEC-005)."
      ].join("\n")
    );
    return;
  }

  const opts = parseCliArgs(process.argv.slice(2));
  const client = createCoinGeckoClient({ apiKey });

  const pools: Array<{ dex: SupportedDex; poolAddress: string }> = [];
  const pumpswapPool = opts.pumpswapPool ?? (await discoverPool(client, "pumpswap"));
  const meteoraPool = opts.meteoraPool ?? (await discoverPool(client, "meteora-damm-v2"));

  if (pumpswapPool) pools.push({ dex: "pumpswap", poolAddress: pumpswapPool });
  if (meteoraPool) pools.push({ dex: "meteora-damm-v2", poolAddress: meteoraPool });

  if (pools.length === 0) {
    console.error(
      "No target PumpSwap or Meteora DAMM v2 pools provided or auto-discovered. Pass --pumpswap-pool and/or --meteora-pool."
    );
    process.exitCode = 1;
    return;
  }

  console.log(
    `[spike:latency] Benchmarking ${pools.length} pool(s) for ${opts.durationSec}s via CoinGecko WS G2 + REST liquidity_events...`
  );

  // 1. Timed REST liquidity_events probes
  const liquidityEventsProbes: LiquidityEventsProbeResult[] = [];
  for (const target of pools) {
    liquidityEventsProbes.push(await probeLiquidityEvents(client, target.dex, target.poolAddress));
  }

  // 2. CoinGecko Analyst WebSocket OnchainTrade (G2) stream
  const wsBase = (process.env.CG_WS_URL ?? "wss://stream.coingecko.com/v1").trim();
  const wsUrl = new URL(wsBase);
  wsUrl.searchParams.set("x_cg_pro_api_key", apiKey);

  const latencySamplesMs: number[] = [];
  let wsTradesObserved = 0;
  let ignoredStaleSnapshots = 0;
  let subscribedAtMs = Date.now();

  await new Promise<void>((resolve) => {
    const ws = new WebSocket(wsUrl.toString());
    const slotCache = new Map<number, number | null>();

    const finish = () => {
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close();
      }
      resolve();
    };

    const timer = setTimeout(finish, opts.durationSec * 1000);

    ws.on("open", () => {
      subscribedAtMs = Date.now();
      const identifier = JSON.stringify({ channel: "OnchainTrade" });
      ws.send(JSON.stringify({ command: "subscribe", identifier }));
      ws.send(
        JSON.stringify({
          command: "message",
          identifier,
          data: JSON.stringify({
            "network_id:pool_addresses": pools.map((p) => `solana:${p.poolAddress}`),
            action: "set_pools"
          })
        })
      );
    });

    ws.on("message", async (rawData) => {
      const receivedAtMs = Date.now();
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(rawData.toString());
      } catch {
        return;
      }

      const sample = parseOnchainTradePayload(parsedJson, receivedAtMs);
      if (!sample) return;

      // FL-011: Ignore CoinGecko's initial stale last-trade snapshot upon subscribe
      if (
        sample.blockTimestampMs !== null &&
        sample.blockTimestampMs < subscribedAtMs - STALE_SNAPSHOT_GRACE_MS
      ) {
        ignoredStaleSnapshots += 1;
        return;
      }

      wsTradesObserved += 1;

      if (sample.wsLatencyMs !== null) {
        latencySamplesMs.push(sample.wsLatencyMs);
        return;
      }

      if (opts.rpcUrl && sample.bn !== undefined) {
        let blockTimeMs = slotCache.get(sample.bn);
        if (blockTimeMs === undefined) {
          blockTimeMs = await fetchSolanaBlockTimeMs(opts.rpcUrl, sample.bn);
          slotCache.set(sample.bn, blockTimeMs);
        }
        if (blockTimeMs !== null) {
          if (blockTimeMs < subscribedAtMs - STALE_SNAPSHOT_GRACE_MS) {
            ignoredStaleSnapshots += 1;
            return;
          }
          latencySamplesMs.push(Math.max(0, receivedAtMs - blockTimeMs));
        }
      }
    });

    ws.on("error", (err) => {
      console.error(`[spike:latency] WebSocket error: ${err.message}`);
    });

    ws.on("close", () => {
      clearTimeout(timer);
      resolve();
    });
  });

  if (ignoredStaleSnapshots > 0) {
    console.log(
      `[spike:latency] Ignored ${ignoredStaleSnapshots} stale pre-subscription trade snapshot(s) (FL-011).`
    );
  }

  const report: SpikeBenchmarkReport = {
    timestampIso: new Date().toISOString(),
    durationSec: opts.durationSec,
    pools,
    wsTradesObserved,
    wsLatency: computeLatencyStats(latencySamplesMs, DEFAULT_LATENCY_THRESHOLD_MS),
    liquidityEventsProbes
  };

  console.log("\n=== JSON REPORT ===");
  console.log(JSON.stringify(report, null, 2));
  console.log("\n=== MARKDOWN SUMMARY ===");
  console.log(formatLatencyReportMarkdown(report));
}

main().catch((err) => {
  console.error("[spike:latency] Fatal error:", err);
  process.exitCode = 1;
});
