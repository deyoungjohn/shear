import type { CoinGeckoClient, CreditBudgetStatus } from "@shear/cg";
import type { CreditBudgetEvent, EventBus } from "./event-bus.js";

export const DEFAULT_CREDIT_CHECK_INTERVAL_MS = 10 * 60 * 1_000; // 10 minutes (Rule 4)

export interface CreditMonitorOptions {
  client: Pick<CoinGeckoClient, "checkCreditBudget">;
  eventBus: EventBus;
  warnThresholdPct?: number;
  intervalMs?: number;
  nowFn?: () => number;
  logger?: Pick<Console, "info" | "warn" | "error">;
}

export class CreditBudgetMonitor {
  private readonly client: Pick<CoinGeckoClient, "checkCreditBudget">;
  private readonly eventBus: EventBus;
  private readonly warnThresholdPct: number;
  private readonly intervalMs: number;
  private readonly nowFn: () => number;
  private readonly logger: Pick<Console, "info" | "warn" | "error">;

  private timer: ReturnType<typeof setInterval> | null = null;
  private lastStatus: CreditBudgetStatus | null = null;

  constructor(options: CreditMonitorOptions) {
    this.client = options.client;
    this.eventBus = options.eventBus;
    this.warnThresholdPct = options.warnThresholdPct ?? 80;
    this.intervalMs = options.intervalMs ?? DEFAULT_CREDIT_CHECK_INTERVAL_MS;
    this.nowFn = options.nowFn ?? Date.now;
    this.logger = options.logger ?? console;
  }

  getLastStatus(): CreditBudgetStatus | null {
    return this.lastStatus;
  }

  async checkOnce(): Promise<CreditBudgetStatus> {
    const status = await this.client.checkCreditBudget(this.warnThresholdPct);
    this.lastStatus = status;

    const event: CreditBudgetEvent = {
      type: "credit_budget",
      used: status.used,
      remaining: status.remaining,
      monthlyLimit: status.monthlyLimit,
      usagePct: status.usagePct,
      warnThresholdPct: status.warnThresholdPct,
      warn: status.warn,
      timestampMs: this.nowFn()
    };

    await this.eventBus.publish(event);

    if (status.warn) {
      this.logger.warn(
        `[credit-monitor] CoinGecko monthly credit usage at ${status.usagePct}% (${status.used}/${status.monthlyLimit}, threshold ${status.warnThresholdPct}%).`
      );
    }

    return status;
  }

  start(): void {
    void this.checkOnce().catch((err) => {
      this.logger.error(
        `[credit-monitor] Initial /key check failed: ${err instanceof Error ? err.message : String(err)}`
      );
    });

    this.timer = setInterval(() => {
      void this.checkOnce().catch((err) => {
        this.logger.error(
          `[credit-monitor] Periodic /key check failed: ${err instanceof Error ? err.message : String(err)}`
        );
      });
    }, this.intervalMs);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
