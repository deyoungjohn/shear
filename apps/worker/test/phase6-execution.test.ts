import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import {
  AutoExitExecutor,
  AutoExitPolicyError,
  CoinGeckoWsManager,
  MemoryEventBus,
  UsdSavedUpdater,
  buildBlinkUrl,
  computeUsdSaved,
  formatTelegramAlert,
  sendTelegramAlert,
  validateAutoExitPolicy,
  type AutoExitGuardPolicy,
  type RiskSignalEvent,
  type ShearLiveEvent,
  type WsSocketLike
} from "../src/index.js";

class MockSocket extends EventEmitter implements WsSocketLike {
  public readyState = 1;
  send(): void {}
  close(): void {
    this.readyState = 3;
  }
}

const VALID_AUTO_GUARD: AutoExitGuardPolicy = {
  id: "guard-auto-1",
  walletAddress: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
  poolAddress: "G9YxfMcZQiW7EmsU1Asxuomcm5iQrBDKpbozuTM2iwne",
  tokenMint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
  dex: "pumpswap",
  mode: "auto",
  status: "active",
  exitTarget: "USDC",
  slippageBps: 150
};

describe("Phase 6 — AutoExitPolicyValidator & AutoExitExecutor", () => {
  it("rejects non-auto guards, non-USDC/SOL targets, and mismatched destination owners", () => {
    expect(() =>
      validateAutoExitPolicy({
        guard: { ...VALID_AUTO_GUARD, mode: "ask" },
        destinationOwner: VALID_AUTO_GUARD.walletAddress
      })
    ).toThrow(AutoExitPolicyError);

    expect(() =>
      validateAutoExitPolicy({
        guard: VALID_AUTO_GUARD,
        destinationOwner: VALID_AUTO_GUARD.walletAddress,
        outputMintOverride: "ArbitraryScamMint11111111111111111111111111"
      })
    ).toThrow(AutoExitPolicyError);

    expect(() =>
      validateAutoExitPolicy({
        guard: VALID_AUTO_GUARD,
        destinationOwner: "AttackerWallet11111111111111111111111111111"
      })
    ).toThrow(AutoExitPolicyError);
  });

  it("runs safely in dry-run mode when AUTO_DELEGATE_PRIVATE_KEY is unset", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ outAmount: "1500000" }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      })
    );
    const executor = new AutoExitExecutor({
      delegatePrivateKey: "",
      fetchFn: fetchMock
    });

    const result = await executor.execute({
      guard: VALID_AUTO_GUARD,
      destinationOwner: VALID_AUTO_GUARD.walletAddress,
      amountRaw: 1_000_000n,
      receiptHash: "b".repeat(64)
    });

    expect(result.dryRun).toBe(true);
    expect(result.executed).toBe(false);
    expect(result.memoText).toBe(`shear:v1:${"b".repeat(64)}`);
    expect(result.quotedOutAmount).toBe("1500000");
  });
});

describe("Phase 6 — Telegram Alerts & USD Saved Cron", () => {
  it("formats Telegram alert with 1-tap Blink URL and no-ops cleanly when token is unset", async () => {
    const signal: RiskSignalEvent = {
      type: "risk_signal",
      poolAddress: VALID_AUTO_GUARD.poolAddress,
      dex: "pumpswap",
      score: 95,
      action: "EXIT",
      primaryRule: "HARD_TRIPWIRE_A_LP_REMOVE",
      triggeredRules: ["LP_REMOVE"],
      instantExitOverride: true,
      rationale: "34% LP removed in 5m.",
      rationaleSource: "template",
      evidence: {
        lp_removed_usd_5m: 165_000,
        lp_removed_pct_5m: 34.4,
        reserve_drop_pct: 34.4,
        reserve_drop_pct_3_updates: 34.4,
        dev_sell_supply_pct_2m: 0,
        m5_sell_ratio: 0.9,
        whale_sell_position_pct: 0,
        serial_rug_count: 0,
        trigger_tx: "tx_1",
        block_number: 457_610_388
      },
      receiptHash: "c".repeat(64),
      blockNumber: 457_610_388,
      timestampMs: 1_764_700_000_000
    };

    const blink = buildBlinkUrl(signal.poolAddress, "https://shear.app");
    expect(blink).toContain("https://dial.to/?action=solana-action:");
    const formatted = formatTelegramAlert(signal, blink);
    expect(formatted).toContain("Shear EXIT Alert");
    expect(formatted).toContain("1-Tap Solana Blink");

    const noOp = await sendTelegramAlert(signal, { botToken: "", chatId: "" });
    expect(noOp.sent).toBe(false);
    expect(noOp.reason).toBe("missing_config");
  });

  it("computes positive, zero, and negative USD Saved deltas and updates eligible exits", async () => {
    expect(computeUsdSaved(0.01, 0.002, 100_000)).toBe(800);
    expect(computeUsdSaved(0.01, 0.01, 100_000)).toBe(0);
    expect(computeUsdSaved(0.01, 0.015, 100_000)).toBe(-500);

    const saved: Array<{ id: string; price15m: number; usdSaved: number }> = [];
    const now = 2_000_000_000;
    const updater = new UsdSavedUpdater({
      nowFn: () => now,
      listEligibleExits: async () => [
        {
          id: "exit-1",
          tokenMint: "Mint1",
          exitPriceUsd: 0.02,
          exitedTokenAmount: 50_000,
          createdAtMs: now - 20 * 60 * 1_000 // 20 mins ago
        }
      ],
      fetchCurrentPriceUsd: async () => 0.004,
      saveUsdSaved: async (id, price15m, usdSaved) => {
        saved.push({ id, price15m, usdSaved });
      }
    });

    const summary = await updater.runOnce();
    expect(summary).toEqual({ checked: 1, updated: 1 });
    expect(saved[0]?.usdSaved).toBe(800);
  });
});

describe("Phase 6 — FL-011 Stale Pre-Subscription OnchainTrade Snapshot Filter", () => {
  it("ignores stale pre-subscription G2 trades while emitting live post-subscription trades", async () => {
    const subscribedAtMs = 1_764_750_000_000;
    const bus = new MemoryEventBus();
    const emitted: ShearLiveEvent[] = [];
    const socket = new MockSocket();

    const manager = new CoinGeckoWsManager({
      apiKey: "test-key",
      eventBus: bus,
      wsFactory: () => socket,
      nowFn: () => subscribedAtMs,
      onNormalizedEvent: (ev) => {
        emitted.push(ev);
      },
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
    });

    manager.syncPools([{ poolAddress: "PoolLive1", dex: "pumpswap" }]);
    manager.start();
    socket.emit("open");

    // 1. Stale trade from 2 hours before subscription -> MUST be ignored (FL-011)
    socket.emit(
      "message",
      JSON.stringify({
        c: "G2",
        pa: "PoolLive1",
        txf: "DevOld",
        bn: 457_000_000,
        ty: "s",
        vo: 50_000,
        t: Math.floor((subscribedAtMs - 2 * 3600 * 1000) / 1000)
      })
    );

    // 2. Live trade 2 seconds after subscription -> MUST be emitted
    socket.emit(
      "message",
      JSON.stringify({
        c: "G2",
        pa: "PoolLive1",
        txf: "DevLive",
        bn: 457_610_999,
        ty: "s",
        vo: 12_000,
        t: Math.floor((subscribedAtMs + 2000) / 1000)
      })
    );

    await new Promise((r) => setTimeout(r, 10));

    const trades = emitted.filter((e) => e.type === "trade");
    expect(trades).toHaveLength(1);
    if (trades[0]?.type === "trade") {
      expect(trades[0].txf).toBe("DevLive");
    }
    expect(manager.getStats().ignoredStaleTrades).toBe(1);

    manager.stop();
  });
});
