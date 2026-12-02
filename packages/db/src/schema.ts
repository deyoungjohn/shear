import crypto from "node:crypto";
import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex
} from "drizzle-orm/pg-core";
import type { ExitTarget, GuardMode, RiskAction, SupportedDex } from "@shear/core";

export type GuardStatus = "active" | "paused" | "triggered";
export type ExitMode = "ask" | "auto";
export type ExitStatus = "pending" | "confirmed" | "failed";
export type ReplayFixtureLabel = "rug" | "healthy";
export type ReplayEventType = "trade" | "liquidity_remove" | "liquidity_add" | "pool_stats";

export const guards = pgTable(
  "guards",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    walletAddress: text("wallet_address").notNull(),
    poolAddress: text("pool_address").notNull(),
    tokenMint: text("token_mint").notNull(),
    tokenSymbol: text("token_symbol").notNull(),
    dex: text("dex").$type<SupportedDex>().notNull(),
    mode: text("mode").$type<GuardMode>().notNull().default("ask"),
    slippageBps: integer("slippage_bps").notNull().default(150),
    exitTarget: text("exit_target").$type<ExitTarget>().notNull().default("USDC"),
    lpRemoveThresholdPct: real("lp_remove_threshold_pct").notNull().default(15),
    status: text("status").$type<GuardStatus>().notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex("guards_wallet_pool_unique").on(table.walletAddress, table.poolAddress),
    index("guards_wallet_idx").on(table.walletAddress),
    index("guards_pool_idx").on(table.poolAddress)
  ]
);

export const poolProfiles = pgTable(
  "pool_profiles",
  {
    poolAddress: text("pool_address").primaryKey(),
    tokenMint: text("token_mint").notNull(),
    dex: text("dex").notNull(),
    developerAddress: text("developer_address"),
    developerHoldingPct: real("developer_holding_pct"),
    isSerialRugger: boolean("is_serial_rugger").notNull().default(false),
    serialRugCount: integer("serial_rug_count").notNull().default(0),
    top10ConcentrationPct: real("top10_concentration_pct"),
    reserveUsd: real("reserve_usd"),
    gtVerified: boolean("gt_verified"),
    isHoneypot: boolean("is_honeypot"),
    mintAuthority: text("mint_authority"),
    freezeAuthority: text("freeze_authority"),
    isStonkPool: boolean("is_stonk_pool").notNull().default(false),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [index("pool_profiles_token_mint_idx").on(table.tokenMint)]
);

export const signals = pgTable(
  "signals",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    guardId: text("guard_id").references(() => guards.id, { onDelete: "set null" }),
    poolAddress: text("pool_address").notNull(),
    dex: text("dex").notNull(),
    score: real("score").notNull(),
    action: text("action").$type<RiskAction>().notNull(),
    triggeredRules: jsonb("triggered_rules").$type<string[]>().notNull(),
    evidence: jsonb("evidence").$type<Record<string, unknown>>().notNull(),
    rationale: text("rationale"),
    blockNumber: bigint("block_number", { mode: "number" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [index("signals_pool_idx").on(table.poolAddress)]
);

export const exits = pgTable(
  "exits",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    guardId: text("guard_id").references(() => guards.id, { onDelete: "set null" }),
    signalId: text("signal_id").references(() => signals.id, { onDelete: "set null" }),
    poolAddress: text("pool_address").notNull(),
    walletAddress: text("wallet_address").notNull(),
    mode: text("mode").$type<ExitMode>().notNull(),
    route: text("route").notNull(),
    txSig: text("tx_sig"),
    memoHash: text("memo_hash"),
    receiptJson: jsonb("receipt_json").$type<Record<string, unknown>>().notNull(),
    exitPriceUsd: real("exit_price_usd"),
    price15mLaterUsd: real("price_15m_later_usd"),
    usdSaved: real("usd_saved"),
    status: text("status").$type<ExitStatus>().notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    index("exits_pool_idx").on(table.poolAddress),
    index("exits_wallet_idx").on(table.walletAddress)
  ]
);

export const replayFixtures = pgTable(
  "replay_fixtures",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    slug: text("slug").notNull().unique(),
    label: text("label").$type<ReplayFixtureLabel>().notNull(),
    poolAddress: text("pool_address").notNull(),
    tokenMint: text("token_mint").notNull(),
    tokenSymbol: text("token_symbol").notNull(),
    dex: text("dex").notNull(),
    developerAddress: text("developer_address"),
    windowFromUnix: integer("window_from_unix").notNull(),
    windowToUnix: integer("window_to_unix").notNull(),
    peakReserveUsd: real("peak_reserve_usd"),
    minReserveUsd: real("min_reserve_usd"),
    isFeatured: boolean("is_featured").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [index("replay_fixtures_pool_idx").on(table.poolAddress)]
);

export const replayEvents = pgTable(
  "replay_events",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    fixtureId: text("fixture_id")
      .notNull()
      .references(() => replayFixtures.id, { onDelete: "cascade" }),
    eventType: text("event_type").$type<ReplayEventType>().notNull(),
    timestampUnix: integer("timestamp_unix").notNull(),
    blockNumber: integer("block_number"),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull()
  },
  (table) => [
    index("replay_events_fixture_idx").on(table.fixtureId),
    index("replay_events_timestamp_idx").on(table.timestampUnix)
  ]
);

export type Guard = typeof guards.$inferSelect;
export type NewGuard = typeof guards.$inferInsert;

export type PoolProfile = typeof poolProfiles.$inferSelect;
export type NewPoolProfile = typeof poolProfiles.$inferInsert;

export type Signal = typeof signals.$inferSelect;
export type NewSignal = typeof signals.$inferInsert;

export type ExitRecord = typeof exits.$inferSelect;
export type NewExitRecord = typeof exits.$inferInsert;

export type ReplayFixture = typeof replayFixtures.$inferSelect;
export type NewReplayFixture = typeof replayFixtures.$inferInsert;

export type ReplayEvent = typeof replayEvents.$inferSelect;
export type NewReplayEvent = typeof replayEvents.$inferInsert;
