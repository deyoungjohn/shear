import fs from "node:fs";
import path from "node:path";
import { createCoinGeckoClient } from "@shear/cg";
import { createDb, getDatabaseUrlFromEnv, replayEvents, replayFixtures } from "@shear/db";
import {
  normalizeTradesAndLiquidityEvents,
  validateReplayManifest
} from "./ingest-replay-lib.js";

function parseArgs(argv: string[]): { manifestPath: string; dryRun: boolean } {
  let manifestPath = path.resolve(process.cwd(), "scripts/replay-manifest.example.json");
  let dryRun = false;

  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--manifest" && argv[i + 1]) {
      manifestPath = path.resolve(process.cwd(), argv[i + 1]!);
      i++;
    } else if (argv[i] === "--dry-run") {
      dryRun = true;
    }
  }

  return { manifestPath, dryRun };
}

async function main(): Promise<void> {
  const { manifestPath, dryRun } = parseArgs(process.argv.slice(2));
  const apiKey = (process.env.CG_PRO_API_KEY ?? "").trim();
  const dbUrl = getDatabaseUrlFromEnv();

  if (!apiKey || apiKey === "your_coingecko_analyst_api_key_here" || (!dryRun && !dbUrl)) {
    console.log(
      [
        "Shear Replay Lab Ingestion CLI — required credentials not set.",
        "",
        "To ingest historical PumpSwap / Meteora DAMM v2 fixtures into Postgres:",
        "  1. Set CG_PRO_API_KEY=<your-coingecko-analyst-key>",
        "  2. Set DATABASE_URL=<your-neon-or-supabase-postgres-url> (or pass --dry-run)",
        "  3. Run: npm run replay:ingest -- --manifest scripts/replay-manifest.example.json",
        "",
        "Exiting gracefully without error (DEC-005)."
      ].join("\n")
    );
    return;
  }

  const rawManifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as unknown;
  const entries = validateReplayManifest(rawManifest);
  const client = createCoinGeckoClient({ apiKey });
  const db = dryRun ? null : createDb(dbUrl);

  console.log(
    `[replay:ingest] Processing ${entries.length} manifest entries (${dryRun ? "DRY RUN" : "POSTGRES WRITE"})...`
  );

  for (const entry of entries) {
    const [tradesResp, liqResp] = await Promise.all([
      client.getPoolTradesRange(entry.poolAddress, entry.windowFromUnix, entry.windowToUnix),
      client.getLiquidityEvents(entry.poolAddress, entry.dex)
    ]);

    const events = normalizeTradesAndLiquidityEvents(
      entry.slug,
      tradesResp.data ?? [],
      liqResp.data ?? [],
      entry.windowFromUnix
    );

    console.log(
      `  • ${entry.slug} (${entry.dex}, ${entry.label}): ${tradesResp.data?.length ?? 0} trades, ${liqResp.data?.length ?? 0} liquidity events -> ${events.length} normalized ticks`
    );

    if (db) {
      const fixtureRows = await db
        .insert(replayFixtures)
        .values({
          slug: entry.slug,
          label: entry.label,
          poolAddress: entry.poolAddress,
          tokenMint: entry.tokenMint,
          tokenSymbol: entry.tokenSymbol,
          dex: entry.dex,
          developerAddress: entry.developerAddress ?? null,
          windowFromUnix: entry.windowFromUnix,
          windowToUnix: entry.windowToUnix,
          isFeatured: Boolean(entry.isFeatured)
        })
        .onConflictDoUpdate({
          target: replayFixtures.slug,
          set: {
            label: entry.label,
            poolAddress: entry.poolAddress,
            tokenMint: entry.tokenMint,
            tokenSymbol: entry.tokenSymbol,
            dex: entry.dex,
            developerAddress: entry.developerAddress ?? null,
            windowFromUnix: entry.windowFromUnix,
            windowToUnix: entry.windowToUnix,
            isFeatured: Boolean(entry.isFeatured)
          }
        })
        .returning({ id: replayFixtures.id });

      const fixtureId = fixtureRows[0]!.id;
      if (events.length > 0) {
        await db
          .insert(replayEvents)
          .values(
            events.map((ev) => ({
              id: ev.id,
              fixtureId,
              eventType: ev.eventType,
              timestampUnix: ev.timestampUnix,
              blockNumber: ev.blockNumber,
              payload: ev.payload
            }))
          )
          .onConflictDoNothing();
      }
    }
  }

  console.log("[replay:ingest] Completed successfully.");
}

main().catch((err) => {
  console.error("[replay:ingest] Fatal error:", err);
  process.exitCode = 1;
});
