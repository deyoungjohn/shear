import { SUPPORTED_DEXES } from "@shear/core";

/**
 * @shear/worker — Long-running CoinGecko WS & reactive liquidity_events worker.
 * Phase 1 entry stub; Phase 3 (Agent 3) implements G1/G2/G5 WebSocket manager,
 * reactive cacheless liquidity_events polling, and Redis pub/sub streaming.
 */
export function getWorkerInfo(): {
  service: string;
  phase: string;
  supportedDexes: readonly string[];
} {
  return {
    service: "@shear/worker",
    phase: "phase-1-stub",
    supportedDexes: SUPPORTED_DEXES
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const info = getWorkerInfo();
  console.log(
    `[${info.service}] Ready (${info.phase}). Supported DEXes: ${info.supportedDexes.join(", ")}.`
  );
  console.log(
    "[shear-worker] Phase 3 will connect CoinGecko WS (G1, G2 txf, G5) and reactive liquidity_events poller."
  );
}
