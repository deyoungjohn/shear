export const FIFTEEN_MINUTES_MS = 15 * 60 * 1_000;

/**
 * Computes verifiable USD Saved delta 15 minutes post-exit:
 * positive when token price dropped further after Shear exited.
 */
export function computeUsdSaved(
  exitPriceUsd: number,
  price15mLaterUsd: number,
  exitedTokenAmount: number
): number {
  if (
    !Number.isFinite(exitPriceUsd) ||
    !Number.isFinite(price15mLaterUsd) ||
    !Number.isFinite(exitedTokenAmount) ||
    exitedTokenAmount <= 0
  ) {
    return 0;
  }
  const delta = (exitPriceUsd - price15mLaterUsd) * exitedTokenAmount;
  return Number(delta.toFixed(2));
}

export interface PendingUsdSavedExit {
  id: string;
  tokenMint: string;
  exitPriceUsd: number;
  exitedTokenAmount: number;
  createdAtMs: number;
}

export interface UsdSavedUpdaterOptions {
  listEligibleExits: (cutoffMs: number) => Promise<PendingUsdSavedExit[]>;
  fetchCurrentPriceUsd: (tokenMint: string) => Promise<number | null>;
  saveUsdSaved: (exitId: string, price15mLaterUsd: number, usdSaved: number) => Promise<void>;
  nowFn?: () => number;
}

export class UsdSavedUpdater {
  private readonly listEligibleExits: UsdSavedUpdaterOptions["listEligibleExits"];
  private readonly fetchCurrentPriceUsd: UsdSavedUpdaterOptions["fetchCurrentPriceUsd"];
  private readonly saveUsdSaved: UsdSavedUpdaterOptions["saveUsdSaved"];
  private readonly nowFn: () => number;

  constructor(options: UsdSavedUpdaterOptions) {
    this.listEligibleExits = options.listEligibleExits;
    this.fetchCurrentPriceUsd = options.fetchCurrentPriceUsd;
    this.saveUsdSaved = options.saveUsdSaved;
    this.nowFn = options.nowFn ?? Date.now;
  }

  async runOnce(): Promise<{ checked: number; updated: number }> {
    const cutoffMs = this.nowFn() - FIFTEEN_MINUTES_MS;
    const eligible = await this.listEligibleExits(cutoffMs);
    let updated = 0;

    for (const exit of eligible) {
      if (exit.createdAtMs > cutoffMs) continue;
      const price15m = await this.fetchCurrentPriceUsd(exit.tokenMint);
      if (price15m === null || !Number.isFinite(price15m)) continue;

      const usdSaved = computeUsdSaved(exit.exitPriceUsd, price15m, exit.exitedTokenAmount);
      await this.saveUsdSaved(exit.id, price15m, usdSaved);
      updated += 1;
    }

    return { checked: eligible.length, updated };
  }
}
