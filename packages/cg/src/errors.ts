import { SUPPORTED_DEXES, type SupportedDex } from "@shear/core";

export class ServerOnlyError extends Error {
  constructor(
    message = "@shear/cg CoinGeckoClient is strictly server-only and cannot be instantiated in a browser environment."
  ) {
    super(message);
    this.name = "ServerOnlyError";
  }
}

export class UnsupportedDexError extends Error {
  public readonly dex: string;
  public readonly supportedDexes: readonly SupportedDex[];

  constructor(dex: string) {
    super(
      `Unsupported DEX "${dex}" for CoinGecko Solana liquidity_events. Only ${SUPPORTED_DEXES.join(", ")} are supported (other DEXes return HTTP 400).`
    );
    this.name = "UnsupportedDexError";
    this.dex = dex;
    this.supportedDexes = SUPPORTED_DEXES;
  }
}

export class InvalidTimeRangeError extends Error {
  public readonly fromUnix: number;
  public readonly toUnix: number;
  public readonly maxWindowSeconds: number;

  constructor(fromUnix: number, toUnix: number, maxWindowSeconds: number, reason: string) {
    super(`Invalid time range [${fromUnix}, ${toUnix}]: ${reason}`);
    this.name = "InvalidTimeRangeError";
    this.fromUnix = fromUnix;
    this.toUnix = toUnix;
    this.maxWindowSeconds = maxWindowSeconds;
  }
}

export class CoinGeckoApiError extends Error {
  public readonly status: number;
  public readonly endpoint: string;
  public readonly body: string;

  constructor(status: number, endpoint: string, body: string) {
    super(`CoinGecko API error ${status} on ${endpoint}: ${body.slice(0, 300)}`);
    this.name = "CoinGeckoApiError";
    this.status = status;
    this.endpoint = endpoint;
    this.body = body;
  }
}
