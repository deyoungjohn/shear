CREATE TABLE "exits" (
	"id" text PRIMARY KEY NOT NULL,
	"guard_id" text,
	"signal_id" text,
	"pool_address" text NOT NULL,
	"wallet_address" text NOT NULL,
	"mode" text NOT NULL,
	"route" text NOT NULL,
	"tx_sig" text,
	"memo_hash" text,
	"receipt_json" jsonb NOT NULL,
	"exit_price_usd" real,
	"price_15m_later_usd" real,
	"usd_saved" real,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "guards" (
	"id" text PRIMARY KEY NOT NULL,
	"wallet_address" text NOT NULL,
	"pool_address" text NOT NULL,
	"token_mint" text NOT NULL,
	"token_symbol" text NOT NULL,
	"dex" text NOT NULL,
	"mode" text DEFAULT 'ask' NOT NULL,
	"slippage_bps" integer DEFAULT 150 NOT NULL,
	"exit_target" text DEFAULT 'USDC' NOT NULL,
	"lp_remove_threshold_pct" real DEFAULT 15 NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pool_profiles" (
	"pool_address" text PRIMARY KEY NOT NULL,
	"token_mint" text NOT NULL,
	"dex" text NOT NULL,
	"developer_address" text,
	"developer_holding_pct" real,
	"is_serial_rugger" boolean DEFAULT false NOT NULL,
	"serial_rug_count" integer DEFAULT 0 NOT NULL,
	"top10_concentration_pct" real,
	"reserve_usd" real,
	"gt_verified" boolean,
	"is_honeypot" boolean,
	"mint_authority" text,
	"freeze_authority" text,
	"is_stonk_pool" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "replay_events" (
	"id" text PRIMARY KEY NOT NULL,
	"fixture_id" text NOT NULL,
	"event_type" text NOT NULL,
	"timestamp_unix" integer NOT NULL,
	"block_number" integer,
	"payload" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "replay_fixtures" (
	"id" text PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"label" text NOT NULL,
	"pool_address" text NOT NULL,
	"token_mint" text NOT NULL,
	"token_symbol" text NOT NULL,
	"dex" text NOT NULL,
	"developer_address" text,
	"window_from_unix" integer NOT NULL,
	"window_to_unix" integer NOT NULL,
	"peak_reserve_usd" real,
	"min_reserve_usd" real,
	"is_featured" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "replay_fixtures_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "signals" (
	"id" text PRIMARY KEY NOT NULL,
	"guard_id" text,
	"pool_address" text NOT NULL,
	"dex" text NOT NULL,
	"score" real NOT NULL,
	"action" text NOT NULL,
	"triggered_rules" jsonb NOT NULL,
	"evidence" jsonb NOT NULL,
	"rationale" text,
	"block_number" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "exits" ADD CONSTRAINT "exits_guard_id_guards_id_fk" FOREIGN KEY ("guard_id") REFERENCES "public"."guards"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exits" ADD CONSTRAINT "exits_signal_id_signals_id_fk" FOREIGN KEY ("signal_id") REFERENCES "public"."signals"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "replay_events" ADD CONSTRAINT "replay_events_fixture_id_replay_fixtures_id_fk" FOREIGN KEY ("fixture_id") REFERENCES "public"."replay_fixtures"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signals" ADD CONSTRAINT "signals_guard_id_guards_id_fk" FOREIGN KEY ("guard_id") REFERENCES "public"."guards"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "exits_pool_idx" ON "exits" USING btree ("pool_address");--> statement-breakpoint
CREATE INDEX "exits_wallet_idx" ON "exits" USING btree ("wallet_address");--> statement-breakpoint
CREATE UNIQUE INDEX "guards_wallet_pool_unique" ON "guards" USING btree ("wallet_address","pool_address");--> statement-breakpoint
CREATE INDEX "guards_wallet_idx" ON "guards" USING btree ("wallet_address");--> statement-breakpoint
CREATE INDEX "guards_pool_idx" ON "guards" USING btree ("pool_address");--> statement-breakpoint
CREATE INDEX "pool_profiles_token_mint_idx" ON "pool_profiles" USING btree ("token_mint");--> statement-breakpoint
CREATE INDEX "replay_events_fixture_idx" ON "replay_events" USING btree ("fixture_id");--> statement-breakpoint
CREATE INDEX "replay_events_timestamp_idx" ON "replay_events" USING btree ("timestamp_unix");--> statement-breakpoint
CREATE INDEX "replay_fixtures_pool_idx" ON "replay_fixtures" USING btree ("pool_address");--> statement-breakpoint
CREATE INDEX "signals_pool_idx" ON "signals" USING btree ("pool_address");