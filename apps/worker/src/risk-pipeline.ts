import {
  DrainVelocityTracker,
  buildIncidentReceipt,
  generateIncidentRationale,
  hashIncidentReceipt,
  type GenerateRationaleOptions,
  type PoolRiskEvaluation,
  type PoolTrackingContext
} from "@shear/core";
import { createDb, getDatabaseUrlFromEnv, signals } from "@shear/db";
import type { AutoExitExecutor, AutoExitGuardPolicy } from "./auto-executor.js";
import type { EventBus, RiskSignalEvent, ShearLiveEvent } from "./event-bus.js";
import { sendTelegramAlert, type TelegramAlertOptions } from "./telegram.js";

export type SignalPersister = (signal: RiskSignalEvent) => Promise<void>;

export function createDbSignalPersisterFromEnv(
  env: Record<string, string | undefined> = process.env
): SignalPersister | undefined {
  const dbUrl = getDatabaseUrlFromEnv(env);
  if (!dbUrl) return undefined;
  const db = createDb(dbUrl);

  return async (signal: RiskSignalEvent) => {
    await db.insert(signals).values({
      poolAddress: signal.poolAddress,
      dex: signal.dex,
      score: signal.score,
      action: signal.action,
      triggeredRules: signal.triggeredRules,
      evidence: {
        ...signal.evidence,
        primaryRule: signal.primaryRule,
        instantExitOverride: signal.instantExitOverride,
        receiptHash: signal.receiptHash,
        rationaleSource: signal.rationaleSource
      },
      rationale: signal.rationale,
      blockNumber: signal.blockNumber
    });
  };
}

export interface WorkerRiskPipelineOptions {
  eventBus: EventBus;
  tracker?: DrainVelocityTracker;
  persistSignal?: SignalPersister;
  rationaleOptions?: GenerateRationaleOptions;
  telegramOptions?: TelegramAlertOptions;
  autoExecutor?: AutoExitExecutor;
  getGuardForPool?: (
    poolAddress: string
  ) => Promise<{ guard: AutoExitGuardPolicy; amountRaw: bigint | number | string } | null>;
  /** Cooldown between identical action emissions per pool (default 30s; escalations WARN->EXIT always emit immediately) */
  signalCooldownMs?: number;
  nowFn?: () => number;
  logger?: Pick<Console, "info" | "warn" | "error">;
}

interface LastSignalEmission {
  action: "WARN" | "EXIT";
  timestampMs: number;
}

export class WorkerRiskPipeline {
  public readonly tracker: DrainVelocityTracker;
  private readonly eventBus: EventBus;
  private readonly persistSignal?: SignalPersister;
  private readonly rationaleOptions?: GenerateRationaleOptions;
  private readonly telegramOptions?: TelegramAlertOptions;
  private readonly autoExecutor?: AutoExitExecutor;
  private readonly getGuardForPool?: WorkerRiskPipelineOptions["getGuardForPool"];
  private readonly signalCooldownMs: number;
  private readonly nowFn: () => number;
  private readonly logger: Pick<Console, "info" | "warn" | "error">;
  private readonly lastEmissions = new Map<string, LastSignalEmission>();

  constructor(options: WorkerRiskPipelineOptions) {
    this.tracker = options.tracker ?? new DrainVelocityTracker();
    this.eventBus = options.eventBus;
    this.persistSignal = options.persistSignal;
    this.rationaleOptions = options.rationaleOptions;
    this.telegramOptions = options.telegramOptions;
    this.autoExecutor = options.autoExecutor;
    this.getGuardForPool = options.getGuardForPool;
    this.signalCooldownMs = options.signalCooldownMs ?? 30_000;
    this.nowFn = options.nowFn ?? Date.now;
    this.logger = options.logger ?? console;
  }

  setPoolContext(poolAddress: string, context: PoolTrackingContext): void {
    this.tracker.setPoolContext(poolAddress, context);
  }

  getCurrentScore(poolAddress: string, nowMs = this.nowFn()): number {
    return this.tracker.getCurrentScore(poolAddress, nowMs);
  }

  async handleEvent(event: ShearLiveEvent): Promise<PoolRiskEvaluation | null> {
    let poolAddress: string | null = null;
    const nowMs = event.timestampMs || this.nowFn();

    switch (event.type) {
      case "reserve_update":
        poolAddress = event.poolAddress;
        this.tracker.ingestReserveUpdate(event.poolAddress, {
          reserveUsd: event.reserveUsd,
          timestampMs: nowMs,
          dex: event.dex
        });
        break;
      case "trade":
        poolAddress = event.poolAddress;
        this.tracker.ingestTrade(event.poolAddress, {
          txf: event.txf,
          side: event.side,
          tokenQuantity: event.tokenQuantity,
          volumeUsd: event.volumeUsd,
          blockNumber: event.blockNumber,
          txHash: event.txHash,
          timestampMs: nowMs,
          dex: event.dex
        });
        break;
      case "pool_stats":
        poolAddress = event.poolAddress;
        this.tracker.ingestPoolStats(event.poolAddress, {
          m5SellVolumeUsd: event.m5SellVolumeUsd,
          m5BuyVolumeUsd: event.m5BuyVolumeUsd,
          m5Sellers: event.m5Sellers,
          timestampMs: nowMs,
          dex: event.dex
        });
        break;
      case "liquidity_remove":
        poolAddress = event.poolAddress;
        this.tracker.ingestLiquidityRemove(event.poolAddress, {
          eventId: event.eventId,
          volumeUsd: event.volumeUsd,
          txHash: event.txHash,
          blockNumber: event.blockNumber,
          timestampMs: nowMs,
          dex: event.dex
        });
        break;
      default:
        return null;
    }

    const evaluation = this.tracker.evaluate(poolAddress, nowMs);
    if (evaluation.action === "OK") {
      return evaluation;
    }

    // Deduplicate identical action within cooldown (always emit immediately on WARN -> EXIT escalation)
    const prev = this.lastEmissions.get(poolAddress);
    const isEscalation = prev?.action === "WARN" && evaluation.action === "EXIT";
    if (
      prev &&
      !isEscalation &&
      prev.action === evaluation.action &&
      nowMs - prev.timestampMs < this.signalCooldownMs
    ) {
      return evaluation;
    }

    this.lastEmissions.set(poolAddress, { action: evaluation.action, timestampMs: nowMs });

    const { rationale, source: rationaleSource } = await generateIncidentRationale(
      evaluation,
      this.rationaleOptions
    );
    const receipt = buildIncidentReceipt(evaluation);
    const receiptHash = hashIncidentReceipt(receipt);

    const signalEvent: RiskSignalEvent = {
      type: "risk_signal",
      poolAddress: evaluation.poolAddress,
      dex: evaluation.dex,
      score: evaluation.score,
      action: evaluation.action,
      primaryRule: evaluation.primaryRule,
      triggeredRules: evaluation.triggeredRules,
      instantExitOverride: evaluation.instantExitOverride,
      rationale,
      rationaleSource,
      evidence: evaluation.evidence,
      receiptHash,
      blockNumber: evaluation.evidence.block_number,
      timestampMs: nowMs
    };

    await this.eventBus.publish(signalEvent);

    if (this.persistSignal) {
      try {
        await this.persistSignal(signalEvent);
      } catch (err) {
        this.logger.error(
          `[risk-pipeline] Failed to persist signal for ${poolAddress}: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }

    const telegramEnabled = this.telegramOptions !== undefined || Boolean(process.env.TELEGRAM_BOT_TOKEN);

    // Dispatch Telegram alert with 1-tap Solana Blink URL (graceful no-op if unconfigured)
    if (telegramEnabled) {
      await sendTelegramAlert(signalEvent, this.telegramOptions);
    }

    // Trigger policy-bounded Auto executor when EXIT fires on an active Auto guard
    if (evaluation.action === "EXIT" && this.autoExecutor && this.getGuardForPool) {
      try {
        const match = await this.getGuardForPool(poolAddress);
        if (match && match.guard.mode === "auto" && match.guard.status === "active") {
          const result = await this.autoExecutor.execute({
            guard: match.guard,
            destinationOwner: match.guard.walletAddress,
            amountRaw: match.amountRaw,
            receiptHash,
            nowMs
          });

          if (!result.executed && result.recommendAskBlink) {
            this.logger.warn(
              `[risk-pipeline] AutoExitExecutor downgraded ${poolAddress} to urgent Ask Blink (${result.policyRejectionCode ?? "EXECUTION_GUARD"}): ${result.reason}`
            );
            if (telegramEnabled) {
              await sendTelegramAlert(
                {
                  ...signalEvent,
                  rationale: `[URGENT ASK BLINK DOWNGRADE: ${result.policyRejectionCode ?? "POLICY_GUARD"}] ${result.reason} | ${signalEvent.rationale}`
                },
                this.telegramOptions
              );
            }
          }
        }
      } catch (err) {
        this.logger.error(
          `[risk-pipeline] AutoExitExecutor failed for ${poolAddress}: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }

    return evaluation;
  }
}
