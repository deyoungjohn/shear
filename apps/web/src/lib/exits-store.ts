import crypto from "node:crypto";
import { desc } from "drizzle-orm";
import { createDb, exits, getDatabaseUrlFromEnv, type ExitMode, type ExitStatus } from "@shear/db";

export interface ExitReceiptItem {
  id: string;
  poolAddress: string;
  walletAddress: string;
  dex: string;
  tokenSymbol: string;
  mode: ExitMode;
  route: string;
  txSig: string | null;
  memoHash: string | null;
  exitPriceUsd: number | null;
  price15mLaterUsd: number | null;
  usdSaved: number | null;
  status: ExitStatus;
  createdAtIso: string;
  receiptJson: Record<string, unknown>;
}

export interface ExitsListResult {
  source: "postgres" | "demo";
  notice?: string;
  totalUsdSaved: number;
  exits: ExitReceiptItem[];
}

const globalForExits = globalThis as typeof globalThis & {
  __shearMemoryExits?: ExitReceiptItem[];
};

function getMemoryExits(): ExitReceiptItem[] {
  if (!globalForExits.__shearMemoryExits) {
    globalForExits.__shearMemoryExits = [];
  }
  return globalForExits.__shearMemoryExits;
}

export const DEMO_EXIT_RECEIPTS: readonly ExitReceiptItem[] = [
  {
    id: "demo-exit-1",
    poolAddress: "G9YxfMcZQiW7EmsU1Asxuomcm5iQrBDKpbozuTM2iwne",
    walletAddress: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
    dex: "meteora-damm-v2",
    tokenSymbol: "SAFERUG",
    mode: "ask",
    route: "JUPITER_TO_USDC",
    txSig: "5xK9DemoMainnetSigMeteoraExit111111111111111111111111111111111",
    memoHash: "a94a8fe5ccb19ba61c4c0873d391e987982fbbd3a94a8fe5ccb19ba61c4c0873",
    exitPriceUsd: 0.0042,
    price15mLaterUsd: 0.0005,
    usdSaved: 1_845.2,
    status: "confirmed",
    createdAtIso: "2026-12-03T09:12:00.000Z",
    receiptJson: {
      event_id: "sh_solana_457610388",
      rule: "HARD_TRIPWIRE_A_LP_REMOVE",
      score: 95
    }
  },
  {
    id: "demo-exit-2",
    poolAddress: "PmSwpSolCatQiW7EmsU1Asxuomcm5iQrBDKpbozuTM22",
    walletAddress: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
    dex: "pumpswap",
    tokenSymbol: "SOLCAT",
    mode: "auto",
    route: "JUPITER_TO_SOL",
    txSig: "3mN7DemoMainnetSigPumpSwapAuto22222222222222222222222222222222",
    memoHash: "4e07408562bedb8b60ce05c1decfe3ad16b72230967de01f640b7e4729b49fce",
    exitPriceUsd: 0.0118,
    price15mLaterUsd: 0.0021,
    usdSaved: 962.4,
    status: "confirmed",
    createdAtIso: "2026-12-03T08:40:00.000Z",
    receiptJson: {
      event_id: "sh_solana_457635200",
      rule: "DEV_SELL",
      score: 70
    }
  },
  {
    id: "demo-exit-3",
    poolAddress: "MtR2PoolMcZQiW7EmsU1Asxuomcm5iQrBDKpbozuTM2a",
    walletAddress: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
    dex: "meteora-damm-v2",
    tokenSymbol: "MEME/TSLAx",
    mode: "ask",
    route: "JUPITER_TO_USDC",
    txSig: "2pQ4DemoMainnetSigStonkBlink3333333333333333333333333333333333",
    memoHash: "6b86b273ff34fce19d6b804eff5a3f5747ada4eaa22f1d49c01e52ddb7875b4b",
    exitPriceUsd: 0.089,
    price15mLaterUsd: 0.019,
    usdSaved: 1_240.0,
    status: "confirmed",
    createdAtIso: "2026-12-03T07:55:00.000Z",
    receiptJson: {
      event_id: "sh_solana_457660300",
      rule: "LP_REMOVE",
      score: 70
    }
  }
];

export async function recordPendingExit(input: {
  poolAddress: string;
  walletAddress: string;
  dex?: string;
  tokenSymbol?: string;
  mode: ExitMode;
  route: string;
  memoHash: string;
  receiptJson: Record<string, unknown>;
  txSig?: string | null;
}): Promise<ExitReceiptItem> {
  const dbUrl = getDatabaseUrlFromEnv();
  const createdAt = new Date();
  const item: ExitReceiptItem = {
    id: crypto.randomUUID(),
    poolAddress: input.poolAddress,
    walletAddress: input.walletAddress,
    dex: input.dex ?? "pumpswap",
    tokenSymbol: input.tokenSymbol ?? "TOKEN",
    mode: input.mode,
    route: input.route,
    txSig: input.txSig ?? null,
    memoHash: input.memoHash,
    exitPriceUsd: null,
    price15mLaterUsd: null,
    usdSaved: null,
    status: "pending",
    createdAtIso: createdAt.toISOString(),
    receiptJson: input.receiptJson
  };

  if (dbUrl) {
    try {
      const db = createDb(dbUrl);
      await db.insert(exits).values({
        id: item.id,
        poolAddress: item.poolAddress,
        walletAddress: item.walletAddress,
        mode: item.mode,
        route: item.route,
        txSig: item.txSig,
        memoHash: item.memoHash,
        receiptJson: {
          ...item.receiptJson,
          dex: item.dex,
          tokenSymbol: item.tokenSymbol
        },
        status: "pending"
      });
      return item;
    } catch {
      // Fall back to in-memory store if DB write fails in local dev
    }
  }

  getMemoryExits().unshift(item);
  return item;
}

export async function listExitReceipts(): Promise<ExitsListResult> {
  const dbUrl = getDatabaseUrlFromEnv();
  if (dbUrl) {
    try {
      const db = createDb(dbUrl);
      const rows = await db.select().from(exits).orderBy(desc(exits.createdAt)).limit(50);
      if (rows.length > 0) {
        const items: ExitReceiptItem[] = rows.map((r) => {
          const json = (r.receiptJson ?? {}) as Record<string, unknown>;
          return {
            id: r.id,
            poolAddress: r.poolAddress,
            walletAddress: r.walletAddress,
            dex: String(json.dex ?? "pumpswap"),
            tokenSymbol: String(json.tokenSymbol ?? "TOKEN"),
            mode: r.mode,
            route: r.route,
            txSig: r.txSig,
            memoHash: r.memoHash,
            exitPriceUsd: r.exitPriceUsd,
            price15mLaterUsd: r.price15mLaterUsd,
            usdSaved: r.usdSaved,
            status: r.status,
            createdAtIso: r.createdAt.toISOString(),
            receiptJson: json
          };
        });
        const totalUsdSaved = Number(
          items.reduce((sum, item) => sum + (item.usdSaved ?? 0), 0).toFixed(2)
        );
        return { source: "postgres", totalUsdSaved, exits: items };
      }
    } catch {
      // Fall through to demo receipts
    }
  }

  const combined = [...getMemoryExits(), ...DEMO_EXIT_RECEIPTS];
  const totalUsdSaved = Number(
    combined.reduce((sum, item) => sum + (item.usdSaved ?? 0), 0).toFixed(2)
  );
  return {
    source: "demo",
    notice:
      "Showing clearly labeled demo mainnet exit receipts (set DATABASE_URL and execute a live Blink/Auto exit to populate Postgres receipts).",
    totalUsdSaved,
    exits: combined
  };
}
