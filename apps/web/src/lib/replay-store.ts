import { asc, eq } from "drizzle-orm";
import { isSupportedDex, type SupportedDex } from "@shear/core";
import { createDb, getDatabaseUrlFromEnv, replayEvents, replayFixtures } from "@shear/db";
import type {
  ReplayEventRecord,
  ReplayFixtureRecord,
  ReplayFixtureWithEvents
} from "./replay-calibration";
import { SEEDED_60_FIXTURES } from "./replay-fixtures";

export type ReplayDataSource = "postgres" | "seeded-fixtures";

export interface LoadedReplayDataset {
  source: ReplayDataSource;
  items: ReplayFixtureWithEvents[];
}

function toSupportedDex(dex: string): SupportedDex {
  return isSupportedDex(dex) ? dex : "pumpswap";
}

/**
 * Loads Replay Lab fixtures from Postgres when DATABASE_URL is configured and populated;
 * otherwise falls back cleanly to SEEDED_60_FIXTURES. Makes ZERO CoinGecko API calls.
 */
export async function loadReplayDataset(): Promise<LoadedReplayDataset> {
  const dbUrl = getDatabaseUrlFromEnv();
  if (!dbUrl) {
    return {
      source: "seeded-fixtures",
      items: [...SEEDED_60_FIXTURES]
    };
  }

  try {
    const db = createDb(dbUrl);
    const rows = await db.select().from(replayFixtures);
    if (rows.length === 0) {
      return {
        source: "seeded-fixtures",
        items: [...SEEDED_60_FIXTURES]
      };
    }

    const items: ReplayFixtureWithEvents[] = [];
    for (const row of rows) {
      const evRows = await db
        .select()
        .from(replayEvents)
        .where(eq(replayEvents.fixtureId, row.id))
        .orderBy(asc(replayEvents.timestampUnix));

      const fixture: ReplayFixtureRecord = {
        id: row.id,
        slug: row.slug,
        label: row.label,
        poolAddress: row.poolAddress,
        tokenMint: row.tokenMint,
        tokenSymbol: row.tokenSymbol,
        dex: toSupportedDex(row.dex),
        developerAddress: row.developerAddress,
        windowFromUnix: row.windowFromUnix,
        windowToUnix: row.windowToUnix,
        peakReserveUsd: row.peakReserveUsd ?? 0,
        minReserveUsd: row.minReserveUsd ?? 0,
        isFeatured: row.isFeatured
      };

      const events: ReplayEventRecord[] = evRows.map((ev) => ({
        id: ev.id,
        eventType: ev.eventType,
        timestampUnix: ev.timestampUnix,
        blockNumber: ev.blockNumber,
        payload: (ev.payload ?? {}) as ReplayEventRecord["payload"]
      }));

      items.push({ fixture, events });
    }

    return { source: "postgres", items };
  } catch {
    return {
      source: "seeded-fixtures",
      items: [...SEEDED_60_FIXTURES]
    };
  }
}
