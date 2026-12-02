import { beforeEach, describe, expect, it, vi } from "vitest";
import { CoinGeckoClient, MemoryCache } from "@shear/cg";
import { MemoryGuardRepository } from "@shear/db";
import { setGuardRepositoryForTests } from "@/lib/guard-store";
import {
  DEMO_WALLET_ADDRESS,
  analyzeDeveloperPnl,
  computeTop10Concentration,
  scanWalletHoldings
} from "@/lib/scanner";
import { isValidSolanaAddress } from "@/lib/validation";
import { GET as getGuardsRoute, POST as postGuardRoute } from "@/app/api/guards/route";
import {
  DELETE as deleteGuardRoute,
  PATCH as patchGuardRoute
} from "@/app/api/guards/[id]/route";
import { GET as getScanRoute } from "@/app/api/scan/route";

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

describe("Phase 2 — Solana base58 validation", () => {
  it("accepts valid base58 addresses and rejects invalid strings", () => {
    expect(isValidSolanaAddress(DEMO_WALLET_ADDRESS)).toBe(true);
    expect(isValidSolanaAddress("DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263")).toBe(true);

    expect(isValidSolanaAddress("")).toBe(false);
    expect(isValidSolanaAddress("too-short")).toBe(false);
    expect(isValidSolanaAddress("0x1234567890abcdef1234567890abcdef12345678")).toBe(false);
    expect(isValidSolanaAddress("O0Il11111111111111111111111111111111111111")).toBe(false);
  });
});

describe("Phase 2 — Wallet Risk Scanner (mocked @shear/cg, zero live calls)", () => {
  it("filters dust, detects serial ruggers, computes top-10 concentration, and never leaks CG_PRO_API_KEY", async () => {
    const secretKey = "cg-super-secret-key-do-not-leak";
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/balances")) {
        return jsonRes({
          data: [
            {
              token_address: "MintRug111111111111111111111111111111111111",
              symbol: "RUGME",
              name: "RugMe Token",
              balance: 500000,
              value_usd: 1200.5,
              pool_address: "PoolRug111111111111111111111111111111111111",
              dex: "pumpswap",
              reserve_in_usd: 15000
            },
            {
              token_address: "MintDust11111111111111111111111111111111111",
              symbol: "DUST",
              name: "Zero LP Dust",
              balance: 999999,
              value_usd: 50,
              pool_address: "PoolDust11111111111111111111111111111111111",
              dex: "pumpswap",
              reserve_in_usd: 0 // must be skipped
            },
            {
              token_address: "MintStonk1111111111111111111111111111111111",
              symbol: "MEME/TSLAx",
              name: "Meme Stonk",
              balance: 100,
              value_usd: 400,
              pool_address: "PoolStonk1111111111111111111111111111111111",
              dex: "meteora-damm-v2",
              reserve_in_usd: 90000
            }
          ]
        });
      }
      if (url.includes("/tokens/MintRug111111111111111111111111111111111111/info")) {
        return jsonRes({
          data: {
            attributes: {
              developer_address: "DevSerial1111111111111111111111111111111111",
              developer_holding_percentage: 12.5,
              gt_verified: false,
              is_honeypot: false,
              mint_authority: "MintAuth111",
              freeze_authority: null
            }
          }
        });
      }
      if (url.includes("/wallets/DevSerial1111111111111111111111111111111111/pnl")) {
        return jsonRes({
          data: {
            realized_pnl_usd: 82000,
            tokens: [
              { realized_pnl_usd: 15000, reserve_in_usd: 120 },
              { realized_pnl_usd: 22000, is_dead: true },
              { realized_pnl_usd: 45000, is_illiquid: true }
            ]
          }
        });
      }
      if (url.includes("/top_holders")) {
        return jsonRes({
          data: {
            attributes: {
              holders: [
                { address: "H1", percentage: 25.5, unrealized_pnl_usd: 35000 },
                { address: "H2", percentage: 18.2, unrealized_pnl_usd: 12000 },
                { address: "H3", percentage: 10.3, unrealized_pnl_usd: 500 }
              ]
            }
          }
        });
      }
      return jsonRes({ data: { attributes: {} } });
    });

    const client = new CoinGeckoClient({
      apiKey: secretKey,
      fetchFn: fetchMock,
      cache: new MemoryCache()
    });

    const result = await scanWalletHoldings(DEMO_WALLET_ADDRESS, { client });

    expect(result.source).toBe("live");
    // Dust token with reserve_in_usd=0 must be filtered out
    expect(result.holdings).toHaveLength(2);
    expect(result.totalValueUsd).toBe(1600.5);
    expect(result.supportedPoolCount).toBe(2);

    const rugHolding = result.holdings.find((h) => h.symbol === "RUGME")!;
    expect(rugHolding.isSerialRugger).toBe(true);
    expect(rugHolding.serialRugCount).toBe(3);
    expect(rugHolding.developerHoldingPct).toBe(12.5);
    expect(rugHolding.top10ConcentrationPct).toBe(54);
    expect(rugHolding.highPnlWhaleCount).toBe(2);
    expect(rugHolding.riskLevel).toBe("high");

    const stonkHolding = result.holdings.find((h) => h.symbol === "MEME/TSLAx")!;
    expect(stonkHolding.isStonkPool).toBe(true);

    // Ensure CG_PRO_API_KEY never appears anywhere in serialized response
    expect(JSON.stringify(result)).not.toContain(secretKey);
  });

  it("computes helper analyses cleanly on empty payloads", () => {
    expect(analyzeDeveloperPnl(null)).toEqual({
      isSerialRugger: false,
      serialRugCount: 0,
      realizedProfitUsd: null
    });
    expect(computeTop10Concentration(null)).toEqual({
      top10ConcentrationPct: null,
      highPnlWhaleCount: 0
    });
  });

  it("GET /api/scan returns 400 on invalid address and 200 on demo scan", async () => {
    const badRes = await getScanRoute(new Request("http://localhost:3000/api/scan?wallet=bad"));
    expect(badRes.status).toBe(400);

    const okRes = await getScanRoute(
      new Request(`http://localhost:3000/api/scan?wallet=${DEMO_WALLET_ADDRESS}&demo=1`)
    );
    expect(okRes.status).toBe(200);
    const body = (await okRes.json()) as { source: string; holdings: unknown[] };
    expect(body.source).toBe("demo");
    expect(body.holdings.length).toBeGreaterThan(0);
  });
});

describe("Phase 2 — /api/guards CRUD & validation", () => {
  beforeEach(() => {
    setGuardRepositoryForTests(new MemoryGuardRepository());
  });

  it("rejects unsupported DEX, out-of-range slippage, and invalid mode", async () => {
    const base = {
      walletAddress: DEMO_WALLET_ADDRESS,
      poolAddress: "G9YxfMcZQiW7EmsU1Asxuomcm5iQrBDKpbozuTM2iwne",
      tokenMint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
      tokenSymbol: "BONK",
      dex: "pumpswap"
    };

    const badDex = await postGuardRoute(
      new Request("http://localhost:3000/api/guards", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...base, dex: "raydium" })
      })
    );
    expect(badDex.status).toBe(400);

    const badSlippage = await postGuardRoute(
      new Request("http://localhost:3000/api/guards", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...base, slippageBps: 9000 })
      })
    );
    expect(badSlippage.status).toBe(400);

    const badMode = await postGuardRoute(
      new Request("http://localhost:3000/api/guards", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...base, mode: "invalid" })
      })
    );
    expect(badMode.status).toBe(400);
  });

  it("creates, lists, updates, and deletes valid pumpswap & meteora-damm-v2 guards", async () => {
    const createRes = await postGuardRoute(
      new Request("http://localhost:3000/api/guards", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          walletAddress: DEMO_WALLET_ADDRESS,
          poolAddress: "MtR2PoolMcZQiW7EmsU1Asxuomcm5iQrBDKpbozuTM2a",
          tokenMint: "5oVNBeEEQvYi1cX3ir8Dx5n1P7pdxydbGF2X4TxVusJm",
          tokenSymbol: "MEME/TSLAx",
          dex: "meteora-damm-v2",
          mode: "ask",
          slippageBps: 200,
          exitTarget: "USDC",
          lpRemoveThresholdPct: 15
        })
      })
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { guard: { id: string; mode: string } };
    expect(created.guard.mode).toBe("ask");

    const listRes = await getGuardsRoute(
      new Request(`http://localhost:3000/api/guards?wallet=${DEMO_WALLET_ADDRESS}`)
    );
    expect(listRes.status).toBe(200);
    const listed = (await listRes.json()) as { guards: Array<{ id: string }> };
    expect(listed.guards).toHaveLength(1);

    const patchRes = await patchGuardRoute(
      new Request(`http://localhost:3000/api/guards/${created.guard.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "auto", status: "paused" })
      }),
      { params: Promise.resolve({ id: created.guard.id }) }
    );
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as { guard: { mode: string; status: string } };
    expect(patched.guard.mode).toBe("auto");
    expect(patched.guard.status).toBe("paused");

    const delRes = await deleteGuardRoute(
      new Request(`http://localhost:3000/api/guards/${created.guard.id}`, {
        method: "DELETE"
      }),
      { params: Promise.resolve({ id: created.guard.id }) }
    );
    expect(delRes.status).toBe(200);
  });
});
