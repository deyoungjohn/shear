import { createCoinGeckoClient } from "@shear/cg";
import { SUPPORTED_DEXES } from "@shear/core";
import { CreditBudgetMonitor, DEFAULT_CREDIT_CHECK_INTERVAL_MS } from "./credit-monitor.js";
import { createEventBusFromEnv, type EventBus, type ShearLiveEvent } from "./event-bus.js";
import { GuardSyncLoop, createPoolSourceFromEnv } from "./guard-sync.js";
import { createHealthServer } from "./health.js";
import { ReactiveLiquidityPoller } from "./reactive-poller.js";
import { CoinGeckoWsManager } from "./ws-manager.js";

export {
  CreditBudgetMonitor,
  DEFAULT_CREDIT_CHECK_INTERVAL_MS,
  type CreditMonitorOptions
} from "./credit-monitor.js";
export {
  EVENTS_PUBSUB_CHANNEL,
  GLOBAL_EVENTS_KEY,
  MemoryEventBus,
  UpstashRedisEventBus,
  createEventBusFromEnv,
  extractEventPool,
  poolEventsKey,
  type CreditBudgetEvent,
  type EventBus,
  type LiquidityRemoveEvent,
  type PoolStatsEvent,
  type ReserveUpdateEvent,
  type ShearLiveEvent,
  type TradeEvent,
  type WorkerStatusEvent
} from "./event-bus.js";
export {
  GuardSyncLoop,
  createPoolSourceFromEnv,
  parseEnvWatchPools,
  type GuardSyncOptions,
  type PoolSource
} from "./guard-sync.js";
export { createHealthServer, type WorkerHealthSnapshot } from "./health.js";
export {
  ReactiveLiquidityPoller,
  shouldTriggerReactivePoll,
  type ReactivePollerOptions,
  type ReactiveTriggerInput
} from "./reactive-poller.js";
export {
  CoinGeckoWsManager,
  DEFAULT_CG_WS_URL,
  MAX_SUBS_PER_CHANNEL,
  MAX_WS_CONNECTIONS,
  computeBackoffMs,
  type WatchedPool,
  type WebSocketFactory,
  type WsManagerOptions,
  type WsManagerStats,
  type WsSocketLike
} from "./ws-manager.js";

export function getWorkerInfo(): {
  service: string;
  phase: string;
  supportedDexes: readonly string[];
} {
  return {
    service: "@shear/worker",
    phase: "phase-3-ws-worker",
    supportedDexes: SUPPORTED_DEXES
  };
}

export interface WorkerRuntimeOptions {
  /** Phase 4 hook: return current Drain Velocity Score for a pool */
  getPoolRiskScore?: (poolAddress: string) => number;
  /** Phase 4 hook: subscribe to every normalized live event */
  onNormalizedEvent?: (event: ShearLiveEvent) => void | Promise<void>;
  eventBus?: EventBus;
}

export function startWorkerFromEnv(options: WorkerRuntimeOptions = {}): {
  stop: () => Promise<void>;
} | null {
  const apiKey = (process.env.CG_PRO_API_KEY ?? "").trim();
  if (!apiKey || apiKey === "your_coingecko_analyst_api_key_here") {
    console.log(
      [
        "[@shear/worker] CG_PRO_API_KEY is not configured.",
        "Set CG_PRO_API_KEY (and optionally DATABASE_URL, UPSTASH_REDIS_REST_URL/TOKEN, WORKER_WATCH_POOLS)",
        "to start the live CoinGecko WS (G1, G2 txf, G5) & reactive liquidity_events worker.",
        "Exiting gracefully without error (DEC-005)."
      ].join("\n")
    );
    return null;
  }

  const port = Number(process.env.WORKER_PORT ?? process.env.PORT ?? 8080) || 8080;
  const syncIntervalMs = Number(process.env.WORKER_SYNC_INTERVAL_MS ?? 15_000) || 15_000;
  const creditIntervalMs =
    Number(process.env.WORKER_CREDIT_CHECK_INTERVAL_MS ?? DEFAULT_CREDIT_CHECK_INTERVAL_MS) ||
    DEFAULT_CREDIT_CHECK_INTERVAL_MS;

  const eventBus = options.eventBus ?? createEventBusFromEnv();
  const cgClient = createCoinGeckoClient({ apiKey });

  const poller = new ReactiveLiquidityPoller({
    client: cgClient,
    eventBus,
    onNormalizedEvent: options.onNormalizedEvent
  });

  const wsManager = new CoinGeckoWsManager({
    apiKey,
    wsUrl: process.env.CG_WS_URL,
    eventBus,
    onNormalizedEvent: async (event) => {
      if (event.type === "reserve_update") {
        const currentScore = options.getPoolRiskScore?.(event.poolAddress) ?? 0;
        await poller.evaluateTrigger(event.poolAddress, event.dex, {
          reserveDropPct: event.reserveDropPct,
          currentScore
        });
      }
      if (options.onNormalizedEvent) {
        await options.onNormalizedEvent(event);
      }
    }
  });

  const guardSync = new GuardSyncLoop({
    poolSource: createPoolSourceFromEnv(),
    onSyncPools: (pools) => wsManager.syncPools(pools),
    intervalMs: syncIntervalMs
  });

  const creditMonitor = new CreditBudgetMonitor({
    client: cgClient,
    eventBus,
    intervalMs: creditIntervalMs
  });

  const healthServer = createHealthServer(() => {
    const wsStats = wsManager.getStats();
    return {
      ok: true,
      wsConnected: wsStats.connected,
      subscribedPools: wsStats.subscribedPools,
      reconnectCount: wsStats.reconnectCount,
      activeReactivePolls: poller.getActiveReactivePollCount(),
      lastCreditStatus: creditMonitor.getLastStatus()
    };
  });

  healthServer.listen(port, () => {
    console.log(`[@shear/worker] Health server listening on :${port}/health`);
  });

  wsManager.start();
  guardSync.start();
  creditMonitor.start();

  const stop = async () => {
    guardSync.stop();
    creditMonitor.stop();
    wsManager.stop();
    await new Promise<void>((resolve) => healthServer.close(() => resolve()));
  };

  return { stop };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const runtime = startWorkerFromEnv();
  if (runtime) {
    const shutdown = () => {
      console.log("[@shear/worker] Shutting down gracefully...");
      void runtime.stop().finally(() => process.exit(0));
    };
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
  }
}
