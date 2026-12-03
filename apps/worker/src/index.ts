import { createCoinGeckoClient } from "@shear/cg";
import { SUPPORTED_DEXES } from "@shear/core";
import { AutoExitExecutor } from "./auto-executor.js";
import { CreditBudgetMonitor, DEFAULT_CREDIT_CHECK_INTERVAL_MS } from "./credit-monitor.js";
import { createEventBusFromEnv, type EventBus, type ShearLiveEvent } from "./event-bus.js";
import { GuardSyncLoop, createPoolSourceFromEnv } from "./guard-sync.js";
import { createHealthServer } from "./health.js";
import { ReactiveLiquidityPoller } from "./reactive-poller.js";
import { WorkerRiskPipeline, createDbSignalPersisterFromEnv } from "./risk-pipeline.js";
import { CoinGeckoWsManager } from "./ws-manager.js";

export {
  AutoExitExecutor,
  AutoExitPolicyError,
  DEFAULT_JUPITER_BASE_URL,
  DEFAULT_SOLANA_MAINNET_RPC,
  parseSolanaPrivateKey,
  validateAutoExitPolicy,
  type AutoExitExecutionRequest,
  type AutoExitExecutionResult,
  type AutoExitExecutorOptions,
  type AutoExitGuardPolicy,
  type AutoExitPolicyCheckInput,
  type DelegationAllowanceChecker,
  type DelegationAllowanceInfo,
  type DelegationMode
} from "./auto-executor.js";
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
  type RiskSignalEvent,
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
  WorkerRiskPipeline,
  createDbSignalPersisterFromEnv,
  type SignalPersister,
  type WorkerRiskPipelineOptions
} from "./risk-pipeline.js";
export {
  buildBlinkUrl,
  formatTelegramAlert,
  sendTelegramAlert,
  type TelegramAlertOptions,
  type TelegramAlertResult
} from "./telegram.js";
export {
  FIFTEEN_MINUTES_MS,
  UsdSavedUpdater,
  computeUsdSaved,
  type PendingUsdSavedExit,
  type UsdSavedUpdaterOptions
} from "./usd-saved-cron.js";
export {
  CoinGeckoWsManager,
  DEFAULT_CG_WS_URL,
  MAX_SUBS_PER_CHANNEL,
  MAX_WS_CONNECTIONS,
  STALE_TRADE_SNAPSHOT_GRACE_MS,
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
    phase: "phase-8-agent-hardening-fuzz",
    supportedDexes: SUPPORTED_DEXES
  };
}

export interface WorkerRuntimeOptions {
  /** Optional custom score override; defaults to live DrainVelocityTracker score */
  getPoolRiskScore?: (poolAddress: string) => number;
  /** Optional additional subscriber for every normalized live event */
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
        "to start the live CoinGecko WS (G1, G2 txf, G5), Drain Velocity Engine & reactive liquidity_events worker.",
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
  const autoExecutor = new AutoExitExecutor();

  const riskPipeline = new WorkerRiskPipeline({
    eventBus,
    persistSignal: createDbSignalPersisterFromEnv(),
    autoExecutor
  });

  const getScore = (poolAddress: string) =>
    options.getPoolRiskScore
      ? options.getPoolRiskScore(poolAddress)
      : riskPipeline.getCurrentScore(poolAddress);

  const poller = new ReactiveLiquidityPoller({
    client: cgClient,
    eventBus,
    onNormalizedEvent: async (event) => {
      await riskPipeline.handleEvent(event);
      if (options.onNormalizedEvent) {
        await options.onNormalizedEvent(event);
      }
    }
  });

  const wsManager = new CoinGeckoWsManager({
    apiKey,
    wsUrl: process.env.CG_WS_URL,
    eventBus,
    onNormalizedEvent: async (event) => {
      await riskPipeline.handleEvent(event);

      if (event.type === "reserve_update" || event.type === "trade" || event.type === "pool_stats") {
        const reserveDropPct = event.type === "reserve_update" ? event.reserveDropPct : 0;
        const currentScore = getScore(event.poolAddress);
        await poller.evaluateTrigger(event.poolAddress, event.dex, {
          reserveDropPct,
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
