import { PublicKey, Transaction } from "@solana/web3.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SOLANA_MEMO_PROGRAM_ID, USDC_MINT } from "@shear/core";
import { GET as getActionsJson } from "@/app/actions.json/route";
import {
  GET as getExitAction,
  POST as postExitAction
} from "@/app/api/actions/exit/[pool]/route";
import { GET as getExitsRoute } from "@/app/api/exits/route";
import { getJupiterExitQuote } from "@/lib/jupiter";

const TEST_PUBKEY = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const TEST_POOL = "G9YxfMcZQiW7EmsU1Asxuomcm5iQrBDKpbozuTM2iwne";
const TEST_MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";

describe("Phase 6 — Solana Actions/Blinks, Jupiter Tranche Fallback & Exits API", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("GET /actions.json returns Solana Actions rules with CORS headers", async () => {
    const res = await getActionsJson();
    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(res.headers.get("x-action-version")).toBe("2.1.3");
    const json = (await res.json()) as { rules: Array<{ pathPattern: string }> };
    expect(json.rules[0]?.pathPattern).toBe("/api/actions/exit/**");
  });

  it("GET /api/actions/exit/[pool] returns Action metadata and required Blink headers", async () => {
    const res = await getExitAction(
      new Request(`http://localhost:3000/api/actions/exit/${TEST_POOL}?symbol=SAFERUG&score=95`),
      { params: Promise.resolve({ pool: TEST_POOL }) }
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("x-action-version")).toBe("2.1.3");
    expect(res.headers.get("x-blockchain-ids")).toContain("solana:");
    const json = (await res.json()) as {
      type: string;
      title: string;
      links: { actions: Array<{ label: string }> };
    };
    expect(json.type).toBe("action");
    expect(json.title).toContain("Shear Emergency Exit");
    expect(json.links.actions).toHaveLength(3);
  });

  it("enforces fail-safe partial tranche fallback (100% fails -> 50% succeeds) on getJupiterExitQuote", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("no route at 100%", { status: 400 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            inputMint: TEST_MINT,
            inAmount: "500000",
            outputMint: USDC_MINT,
            outAmount: "2500000",
            slippageBps: 150,
            priceImpactPct: "0.8"
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

    const quoteRes = await getJupiterExitQuote({
      inputMint: TEST_MINT,
      outputTarget: "USDC",
      amountRaw: 1_000_000n,
      slippageBps: 150,
      fetchFn: fetchMock
    });

    expect(quoteRes.tranchePct).toBe(50);
    expect(quoteRes.quotedAmountRaw).toBe("500000");
    expect(quoteRes.outputMint).toBe(USDC_MINT);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("POST /api/actions/exit/[pool] rejects invalid pubkey (400) and builds Memo-anchored tx on valid pubkey", async () => {
    const badRes = await postExitAction(
      new Request(`http://localhost:3000/api/actions/exit/${TEST_POOL}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account: "not-a-valid-pubkey" })
      }),
      { params: Promise.resolve({ pool: TEST_POOL }) }
    );
    expect(badRes.status).toBe(400);

    // Prepare a real empty legacy tx for mocked Jupiter /swap response
    const mockLegacyTx = new Transaction({
      feePayer: new PublicKey(TEST_PUBKEY),
      recentBlockhash: "11111111111111111111111111111111"
    });
    const mockSwapB64 = mockLegacyTx
      .serialize({ requireAllSignatures: false, verifySignatures: false })
      .toString("base64");

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/quote")) {
        return new Response(
          JSON.stringify({
            inputMint: TEST_MINT,
            inAmount: "1000000",
            outputMint: USDC_MINT,
            outAmount: "5000000",
            slippageBps: 150,
            priceImpactPct: "0.5"
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(JSON.stringify({ swapTransaction: mockSwapB64 }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    });

    const okRes = await postExitAction(
      new Request(
        `http://localhost:3000/api/actions/exit/${TEST_POOL}?target=USDC&pct=100&mint=${TEST_MINT}&amount=1000000`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ account: TEST_PUBKEY })
        }
      ),
      { params: Promise.resolve({ pool: TEST_POOL }) }
    );
    expect(okRes.status).toBe(200);
    const body = (await okRes.json()) as {
      transaction: string;
      message: string;
      memoHash: string;
    };
    expect(body.memoHash).toMatch(/^[a-f0-9]{64}$/);
    expect(body.message).toContain(body.memoHash);

    // Deserialize returned transaction and confirm Solana Memo instruction is attached!
    const parsedTx = Transaction.from(Buffer.from(body.transaction, "base64"));
    const memoIx = parsedTx.instructions.find(
      (ix) => ix.programId.toBase58() === SOLANA_MEMO_PROGRAM_ID
    );
    expect(memoIx).toBeDefined();
    expect(memoIx!.data.toString("utf8")).toBe(`shear:v1:${body.memoHash}`);
  });

  it("GET /api/exits returns exit receipts and positive totalUsdSaved", async () => {
    const res = await getExitsRoute();
    expect(res.status).toBe(200);
    const json = (await res.json()) as { totalUsdSaved: number; exits: unknown[] };
    expect(json.exits.length).toBeGreaterThanOrEqual(3);
    expect(json.totalUsdSaved).toBeGreaterThan(0);
  });
});
