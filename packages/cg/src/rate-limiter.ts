import type { RateLimiter } from "./types.js";

export interface TokenBucketOptions {
  /** Maximum requests per minute (Analyst plan cap is 500; default 450 leaves headroom) */
  maxRequestsPerMinute?: number;
  /** Burst capacity (defaults to maxRequestsPerMinute) */
  burstCapacity?: number;
  /** Injectable clock for deterministic tests */
  now?: () => number;
  /** Injectable sleep function for deterministic tests */
  sleep?: (ms: number) => Promise<void>;
}

const DEFAULT_RPM = 450;

export class TokenBucketRateLimiter implements RateLimiter {
  public readonly maxRequestsPerMinute: number;
  public readonly capacity: number;
  private readonly refillRatePerMs: number;
  private tokens: number;
  private lastRefillMs: number;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(options: TokenBucketOptions = {}) {
    const rpm = options.maxRequestsPerMinute ?? DEFAULT_RPM;
    if (rpm <= 0) {
      throw new Error(`maxRequestsPerMinute must be > 0, got ${rpm}`);
    }
    this.maxRequestsPerMinute = rpm;
    this.capacity = options.burstCapacity ?? rpm;
    this.refillRatePerMs = rpm / 60_000;
    this.now = options.now ?? (() => Date.now());
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.tokens = this.capacity;
    this.lastRefillMs = this.now();
  }

  private refill(): void {
    const current = this.now();
    const elapsedMs = Math.max(0, current - this.lastRefillMs);
    if (elapsedMs > 0) {
      this.tokens = Math.min(this.capacity, this.tokens + elapsedMs * this.refillRatePerMs);
      this.lastRefillMs = current;
    }
  }

  getAvailableTokens(): number {
    this.refill();
    return this.tokens;
  }

  async acquire(): Promise<void> {
    while (true) {
      this.refill();
      if (this.tokens >= 1) {
        this.tokens -= 1;
        return;
      }
      const deficit = 1 - this.tokens;
      const waitMs = Math.ceil(deficit / this.refillRatePerMs);
      await this.sleep(Math.max(1, waitMs));
    }
  }
}
