import { Keypair } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { runMainnetTxSimulation } from "../sim-mainnet-tx.js";
import { GET as getDelegateRoute } from "../../apps/web/src/app/api/delegate/route.js";

describe("Phase 8 — SVM Transaction Simulation & /api/delegate Security", () => {
  it("passes all 4 SPL Approve -> TransferChecked -> Memo -> Revoke SVM simulation scenarios", () => {
    const report = runMainnetTxSimulation();
    expect(report.passed).toBe(true);
    expect(report.scenarios).toHaveLength(4);
    for (const scenario of report.scenarios) {
      expect(scenario.passed).toBe(true);
    }
  });

  it("GET /api/delegate derives only the public key and never leaks the private key", async () => {
    const origPriv = process.env.AUTO_DELEGATE_PRIVATE_KEY;
    const origPub = process.env.NEXT_PUBLIC_SHEAR_DELEGATE_PUBKEY;
    const kp = Keypair.generate();
    const secretJson = JSON.stringify(Array.from(kp.secretKey));

    try {
      delete process.env.NEXT_PUBLIC_SHEAR_DELEGATE_PUBKEY;
      process.env.AUTO_DELEGATE_PRIVATE_KEY = secretJson;

      const res = await getDelegateRoute();
      const text = await res.text();
      const body = JSON.parse(text) as {
        configured: boolean;
        delegatePubkey: string | null;
        mode: string;
      };

      expect(res.status).toBe(200);
      expect(body.configured).toBe(true);
      expect(body.delegatePubkey).toBe(kp.publicKey.toBase58());
      expect(body.mode).toBe("two-wallet-spl-approve");
      expect(text).not.toContain(secretJson);
    } finally {
      if (origPriv === undefined) delete process.env.AUTO_DELEGATE_PRIVATE_KEY;
      else process.env.AUTO_DELEGATE_PRIVATE_KEY = origPriv;
      if (origPub === undefined) delete process.env.NEXT_PUBLIC_SHEAR_DELEGATE_PUBKEY;
      else process.env.NEXT_PUBLIC_SHEAR_DELEGATE_PUBKEY = origPub;
    }
  });
});
