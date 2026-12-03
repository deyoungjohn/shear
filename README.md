# Shear

> *"It exits before the pool drains."*

**Shear** is an autonomous, deterministic liquidity-drain circuit breaker and exit agent for Solana **PumpSwap** and **Meteora DAMM v2** holders and LPs — built for **[Long Tail: a CoinGecko API Hackathon on Solana](https://superteam.fun/earn/hackathon/long-tail/)** (**Track: `AI Agents`**).

- **Live App:** https://shear.incepture.dev
- **Demo Video (≤3 min):** `https://<demo-video-url>` *(ready for Phase 7 recording)*
- **Data Attribution:** Data by [CoinGecko API](https://www.coingecko.com/en/api)

---

## Why Shear (AI Agents Track)

Static pre-buy safety checkmarks fail on Solana's long-tail DEXes: unlocked LP slices can be pulled minutes after launch, serial-rugger deployers dump directly into pools while holders are away, and dual-risk **Stonk Pools** (`MEME / TSLAx`) compound token-rug risk with tokenized-equity volatility.

Shear is built around the core `AI Agents` reliability standard — **does it act reliably on its own, and are its answers grounded in data?**
- **100% Deterministic Risk Math (`@shear/core`):** All `WARN` (`score >= 40`) and `EXIT` (`score >= 70` or Hard Tripwire A `>= 30%` LP removed) decisions are pure, side-effect-free, time-decayed TypeScript — zero LLM hallucination in trade execution.
- **Strictly Grounded Advisory Rationales:** The LLM (`OPENAI_API_KEY` or `GEMINI_API_KEY`, with instant deterministic template fallback) ONLY writes a concise 1–2 sentence incident summary citing exact block numbers, USD removed, and sell ratios.
- **Policy-Bounded Autonomy (`Watch` / `Ask` / `Auto`):** Users choose non-custodial alerts (`Watch`), 1-tap **Solana Actions / Blinks** (`Ask`), or policy-bounded `Auto` exits strictly restricted to swapping guarded mints into `USDC` or `SOL` back to the owner's wallet.

---

## System Architecture

```mermaid
flowchart LR
  U["User Wallet (Phantom / Solflare / Backpack)"] -->|Connect & Arm Guard| FE["Shear Web App (Next.js 15)"]
  FE --> API["Next.js API Routes (Server-Only CG Key)"]
  API --> CG1["CoinGecko REST: Balances, Token Info, Top Holders, Dev PnL, Megafilter"]
  API --> DB[("Postgres (Drizzle) + Upstash Redis")]

  subgraph WORKER["Long-Running Shear Worker (Fly.io / Railway)"]
    WS["CoinGecko WS Manager: G1 Reserve, G2 Trade (txf), G5 PoolStats"]
    POLL["Reactive Cacheless Poller: liquidity_events (PumpSwap & Meteora DAMM v2)"]
    ENG["Deterministic Drain Velocity Engine (@shear/core) + Advisory LLM Rationale"]
  end

  WS --> ENG
  POLL --> ENG
  DB <--> WORKER

  ENG -->|"Score 40-69 (WARN) or Ask Mode"| BLINK["Telegram Alert + 1-Tap Solana Blink (Jupiter Exit)"]
  ENG -->|"Score >= 70 + Auto Mode"| EXEC["Policy-Bounded Auto Executor (SPL Approve -> Jupiter)"]
  BLINK --> SOL["Solana Mainnet + Verifiable Memo SHA-256 Receipt"]
  EXEC --> SOL
  SOL --> FE
```

---

## One-Command Local Setup

```bash
cp .env.example .env && npm install && npm run build && npm run dev:web
```

Open `http://localhost:3000`. **Zero-config Demo Mode works out of the box:** judges can immediately explore all 4 product surfaces (**Wallet Scanner**, **Stonk Pools**, **60-Token Replay Lab**, and **Live Feed & Receipts**) without configuring API keys or Postgres. All demo datasets are clearly labeled (`Demo Mode` / `Seeded 60-Token Calibration Set`).

### Additional Commands
```bash
npm run typecheck           # Strict TypeScript check across all 5 workspaces + scripts
npm run lint                # ESLint check
npm test                    # Full Vitest suite (57+ unit & integration tests)
npm run replay:calibrate    # Run @shear/core DrainVelocityTracker across all 60 fixtures
npm run audit:submission    # Automated Long Tail compliance, secret & attribution audit
npm run qa:mainnet-blink    # End-to-end Solana Actions / Blinks & API verification
npm run spike:latency       # Live CoinGecko WS G2 + liquidity_events latency benchmark
```

### Self-Hosted Production Ops (AWS Lightsail — `https://shear.incepture.dev`)
Deploy, update, roll back, check status, migrate, and back up the full stack (`apps/web` + `apps/worker` + Postgres + optional Caddy TLS) with one script:
```bash
./scripts/shear-ops.sh --deploy           # Build & start stack, apply migrations, verify health (add --tls for Caddy)
./scripts/shear-ops.sh --update           # Pull origin/main, rebuild, migrate & verify (saves previous SHA)
./scripts/shear-ops.sh --rollback         # Roll back to previous deployed SHA (or pass explicit SHA)
./scripts/shear-ops.sh --status           # Git SHA, container status, CPU/RAM, DB, worker /health & /actions.json
./scripts/shear-ops.sh --logs worker      # Tail live logs (web | worker | postgres | caddy)
./scripts/shear-ops.sh --backup-db        # Gzipped Postgres snapshot to ./backups/
./scripts/shear-ops.sh --qa --url https://shear.incepture.dev
```

---

## How CoinGecko API is used

All CoinGecko REST calls are routed strictly server-side through `packages/cg` (`@shear/cg`), which enforces `x-cg-pro-api-key` authentication, browser-instantiation blocking (`ServerOnlyError`), Upstash Redis caching (with in-memory fallback), a 450 RPM token-bucket rate limiter (headroom under the Analyst Plan 500 RPM cap), and a 10-minute `/key` credit budget monitor.

| Feature | CoinGecko Endpoint / Channel | Key Fields & Guardrails | Caching / Budget Strategy |
| :--- | :--- | :--- | :--- |
| **Wallet Holdings** | `GET /onchain/wallets/{address}/balances` | Per-SPL balance, USD value, LP depth (skips zero-liquidity dust) | 60s Redis cache |
| **Developer & Security** | `GET /onchain/networks/solana/tokens/{addr}/info` | `developer_address`, `developer_holding_percentage`, `gt_verified`, `is_honeypot`, `mint_authority`, `freeze_authority` | 1h Redis cache |
| **Serial-Rugger Prior** | `GET /onchain/wallets/{dev}/pnl` & `/wallets/{dev}/trades` | Profitable exits across `>= 3` prior dead/illiquid tokens | 1h Redis cache |
| **Whale Exit Pressure** | `GET /onchain/networks/solana/tokens/{addr}/top_holders` | `include_pnl_details=true` (top-10 concentration + high-PnL whales) | 15m Redis cache |
| **Live Reserve Drops** | WS `OnchainSimpleTokenPrice (G1)` | `r` (pool reserve USD), `tr` (total reserve USD), 3-update drop tracking | Guarded pools only (≤100/ch) |
| **Sender-Attributed Swaps** | WS `OnchainTrade (G2)` | `txf` (`tx_from_address`), `bn`, `ty`, `vo`, `toq` + pre-subscription stale snapshot filter | Core `DEV_SELL` / `WHALE_EXIT` feed |
| **Live Seller Surge** | WS `OnchainPoolStats (G5)` | Rolling `m5` vs `h1` `sl`, `svo`, `bvo` sell-pressure asymmetry | Triggers `SELLER_SURGE` |
| **Cacheless LP Drain Events** | `GET /onchain/networks/solana/pools/{pool}/liquidity_events` | **Hard-gated to `pumpswap` & `meteora-damm-v2`** (`UnsupportedDexError` on other DEXes) | **Reactive only** (`r` drop `>5%` or score `>=20`), no cache |
| **Stonk Pool Discovery** | `GET /onchain/pools/megafilter` | `networks=solana&quote_token_preset=rwa_stock&dexes=meteora-damm-v2,pumpswap` (strictly omits `checks=no_honeypot`) | 5m Redis cache |
| **Replay Lab Ingestion** | `GET /onchain/networks/solana/pools/{pool}/trades/range` | `include_anomalous=false`, validated `<= 30d` window | Persisted permanently in Postgres |
| **Credit Budget Guard** | `GET /key` | Tracks monthly Analyst credit consumption (`checkCreditBudget(80)`) | Polled every 10 minutes |

### Live CoinGecko Analyst Benchmark (Verified Dec 3, 2026)
- **Live WS `OnchainTrade (G2)` arrival:** `3.16s–4.93s` (`p50 = 4,929 ms`) after filtering CoinGecko's initial pre-subscription last-trade snapshot (`apps/worker/src/ws-manager.ts` & `scripts/spike-latency.ts`).
- **Live REST `liquidity_events` probes:** PumpSwap `466 ms` (HTTP 200 OK; 4 real LP removals verified on active pool) and Meteora DAMM v2 `440–536 ms` (HTTP 200 OK; 2 real LP removals verified).

---

## How Solana is used

Shear is **100% Solana Mainnet-native with zero custom Anchor program deployment** (avoiding ~1.5–3+ SOL in mainnet program rent while keeping every exit sub-cent and permanently verifiable on Solscan):

1. **Jupiter Swap API (`apps/web/src/lib/jupiter.ts`):** Quotes and builds optimal mainnet exit routes strictly into `USDC` (`EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`) or `SOL` (`So11111111111111111111111111111111111111112`), enforcing user `slippage_bps` caps with a **fail-safe partial tranche fallback (`100% → 50% → 25%`)**.
2. **Solana Actions / Blinks (`Ask` Mode — 100% Non-Custodial):** `GET /actions.json` and `GET/POST /api/actions/exit/[pool]` comply with Solana Actions `2.1.3` (`solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp`), returning 1-tap `Exit 100% → USDC`, `Exit 100% → SOL`, and `Exit 50% Tranche → USDC` transactions for Phantom, Solflare, and Backpack signing.
3. **Policy-Bounded `Auto` Executor (`apps/worker/src/auto-executor.ts`):** Uses scoped mainnet SPL Token `Approve` delegation enforced by `validateAutoExitPolicy` (strictly requires `mode === "auto"`, `status === "active"`, `USDC`/`SOL` allowlist, and destination owner equal to `guard.walletAddress` — never third-party transfers).
4. **Solana Memo Program Receipts (`packages/core/src/memo.ts`):** Every exit transaction appends a native `MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr` instruction containing `shear:v1:<64-char-sha256-receipt-hash>` (~0.000005 SOL base fee, permanently verifiable on Solscan), paired with a 15-minute post-exit **"USD Saved"** delta tracker.

---

## Deterministic Risk Engine & 60-Token Replay Lab Calibration

The exact `@shear/core` `DrainVelocityTracker` (3-minute half-life decay across `LP_REMOVE` +50 / ≥30% instant `EXIT` override, `DEV_SELL` +45, `SELLER_SURGE` +20, `WHALE_EXIT` +15, and `SERIAL_RUGGER` +10) runs identically in `apps/worker` and Replay Lab:

| Metric (60-Token Calibration: 30 Rugs + 30 Healthy) | Result |
| :--- | :--- |
| **Precision** | **96.5%** (28 TP / 1 FP) |
| **Recall (Rugs Caught)** | **93.3%** (28 of 30 rugs; 2 flash rugs FN) |
| **F1 Score** | **94.9%** |
| **False Positive Rate (FPR)** | **3.3%** (1 of 30 healthy volatile rebalances) |
| **Median Lead Time Before ≥80% Collapse** | **115s / 288 Solana blocks** |

---

## Screenshots & 3-Minute Demo Storyboard

*(Drop screenshots/GIFs into `docs/screenshots/` before final submission)*
- `docs/screenshots/wallet-scanner.png` — Connect & Scan Risk Cards + Guard Settings Drawer
- `docs/screenshots/replay-lab.gif` — Trade-by-trade Replay Lab playback (`SAFERUG` exiting 145s before collapse)
- `docs/screenshots/stonk-pools.png` — `MEME / TSLAx` Dual-Risk Stonk Pool Scanner
- `docs/screenshots/solscan-memo.png` — Live Mainnet Jupiter Exit + `shear:v1:<sha256>` Memo Receipt on Solscan

### 3-Minute Demo Storyboard
1. **0:00–0:30 (The Hook):** Show a Meteora DAMM v2 pool that looked "safe" before losing 88% of liquidity in minutes.
2. **0:30–1:20 (Replay Lab Proof — $0 Spent):** Scrub trade-by-trade playback as `DEV_SELL` and `LP_REMOVE` light up red, Shear fires `EXIT` 145s early, and show the 60-token calibration table (`96.5%` precision / `93.3%` recall).
3. **1:20–2:15 (Live Mainnet Execution — $2 Liquid Token Test):** Connect a mainnet burner wallet holding $2–$5 of BONK/WIF, tap the arriving 1-tap Solana Blink, and verify the Jupiter exit + `shear:v1:<sha256>` Memo receipt on Solscan.
4. **2:15–3:00 (Stonk Pools & Close):** Showcase `MEME / TSLAx` Stonk Pool protection, `Auto` policy guardrails, and CoinGecko API attribution.

---

*Data by [CoinGecko API](https://www.coingecko.com/en/api).*
