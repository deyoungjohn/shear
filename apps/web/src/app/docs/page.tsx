import React from "react";
import Link from "next/link";
import { ExternalShell } from "@/components/ExternalShell";

export const metadata = {
  title: "Docs — Shear",
  description:
    "GitBook-style technical documentation for Shear: CoinGecko API integration, Drain Velocity Engine, 2-Wallet SPL Approve, Solana Blinks, and REST APIs."
};

const DOC_NAV = [
  {
    group: "Overview",
    items: [
      { id: "introduction", label: "Introduction" },
      { id: "quickstart", label: "Quickstart (Local & Demo)" }
    ]
  },
  {
    group: "Core Architecture",
    items: [
      { id: "coingecko-usage", label: "CoinGecko API Integration" },
      { id: "drain-velocity", label: "Drain Velocity Engine" },
      { id: "two-wallet-spl", label: "2-Wallet SPL Approve" },
      { id: "safety-guard", label: "AgentSafetyGuard" }
    ]
  },
  {
    group: "Solana & Reference",
    items: [
      { id: "solana-blinks", label: "Solana Actions / Blinks" },
      { id: "api-reference", label: "HTTP API Reference" },
      { id: "battle-testing", label: "Fuzz & SVM Verification" }
    ]
  }
];

export default function DocsPage() {
  return (
    <ExternalShell>
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:px-6 lg:grid-cols-[230px_minmax(0,1fr)_200px] lg:px-8">
        {/* Left Sticky GitBook Sidebar */}
        <aside className="hidden lg:block">
          <div className="sticky top-24 space-y-6">
            {DOC_NAV.map((section) => (
              <div key={section.group}>
                <p className="px-2 text-[11px] font-bold uppercase tracking-wider text-[#746F8C]">
                  {section.group}
                </p>
                <ul className="mt-2 space-y-1 border-l border-white/10 pl-3">
                  {section.items.map((item) => (
                    <li key={item.id}>
                      <a
                        href={`#${item.id}`}
                        className="block rounded-lg px-2 py-1.5 text-xs text-[#B4B0C8] transition-colors hover:bg-white/[0.05] hover:text-white"
                      >
                        {item.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </aside>

        {/* Center GitBook Prose Column */}
        <article className="min-w-0 space-y-12 pb-16">
          <header className="border-b border-white/10 pb-8">
            <span className="rounded-md bg-[#7C3AED]/20 px-2.5 py-1 font-mono text-[11px] font-semibold text-[#C4B5FD]">
              SHEAR DOCS · v1.0
            </span>
            <h1 className="mt-4 text-3xl font-bold tracking-[-0.02em] text-white sm:text-4xl">
              Shear Technical Documentation
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-[#B4B0C8]">
              Complete developer and judge reference for Shear — a deterministic liquidity-drain
              circuit breaker and autonomous exit engine for Solana PumpSwap and Meteora DAMM
              v2.
            </p>
          </header>

          {/* 1. Introduction */}
          <section id="introduction" className="scroll-mt-24 space-y-4">
            <h2 className="text-xl font-bold text-white">Introduction</h2>
            <p className="text-sm leading-relaxed text-[#C5C1D8]">
              Static pre-buy safety checks fail on Solana long-tail DEXes because unlocked LP
              can be pulled minutes after launch. Shear continuously monitors guarded pools via
              CoinGecko Analyst WebSockets (<code className="font-mono text-[#C4B5FD]">G1</code>,{" "}
              <code className="font-mono text-[#C4B5FD]">G2</code>,{" "}
              <code className="font-mono text-[#C4B5FD]">G5</code>) and cacheless{" "}
              <code className="font-mono text-[#C4B5FD]">/liquidity_events</code> polls, scores
              drain velocity deterministically in{" "}
              <code className="font-mono text-[#C4B5FD]">@shear/core</code>, and executes exits
              strictly into <code className="font-mono text-white">USDC</code> or{" "}
              <code className="font-mono text-white">SOL</code>.
            </p>
            <div className="rounded-xl border border-[#8C52FF]/35 bg-[#12101F] p-4 text-xs text-[#D5D1E8]">
              <strong className="text-[#C4F82A]">Zero Custom Anchor Program:</strong> Shear runs
              100% natively on Solana Mainnet using Jupiter Swap API, Solana Actions/Blinks
              v2.1.3, SPL Token <code className="font-mono">Approve</code> delegation, and
              Solana Memo v2 receipts — avoiding ~1.5–3+ SOL in program rent.
            </div>
          </section>

          {/* 2. Quickstart */}
          <section id="quickstart" className="scroll-mt-24 space-y-4">
            <h2 className="text-xl font-bold text-white">Quickstart</h2>
            <pre className="overflow-x-auto rounded-xl border border-white/10 bg-[#0D0B18] p-4 font-mono text-xs text-[#E2DEFF]">
              <code>{`cp .env.example .env
npm install
npm run build
npm run dev:web

# Verification & battle-testing
npm test                 # Vitest + 2,450+ fast-check adversarial fuzz runs
npm run sim:tx           # Local SVM SPL Approve -> TransferChecked -> Memo -> Revoke
npm run replay:calibrate # 60-token empirical Replay Lab calibration
npm run audit:submission # 6-gate Long Tail compliance & secret scan`}</code>
            </pre>
          </section>

          {/* 3. CoinGecko API Integration */}
          <section id="coingecko-usage" className="scroll-mt-24 space-y-4">
            <h2 className="text-xl font-bold text-white">CoinGecko API Integration</h2>
            <p className="text-sm leading-relaxed text-[#C5C1D8]">
              All CoinGecko REST &amp; WebSocket traffic is isolated server-side in{" "}
              <code className="font-mono text-[#C4B5FD]">packages/cg</code> with a 450 RPM
              token-bucket limiter, Upstash Redis caching, and a 10-minute{" "}
              <code className="font-mono">/key</code> credit budget guard.
            </p>
            <div className="overflow-x-auto rounded-xl border border-white/10 bg-[#0E0C1A]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/10 bg-white/[0.03] text-[#9C96B8]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Feature</th>
                    <th className="px-4 py-3 font-semibold">Endpoint / Channel</th>
                    <th className="px-4 py-3 font-semibold">Strategy</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06] text-[#D5D1E8]">
                  <tr>
                    <td className="px-4 py-2.5 font-medium text-white">Wallet Holdings</td>
                    <td className="px-4 py-2.5 font-mono text-[11px]">
                      /onchain/wallets/&#123;addr&#125;/balances
                    </td>
                    <td className="px-4 py-2.5">60s Redis cache</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2.5 font-medium text-white">Live Trades (txf)</td>
                    <td className="px-4 py-2.5 font-mono text-[11px]">WS OnchainTrade (G2)</td>
                    <td className="px-4 py-2.5">Stale snapshot filter (FL-011)</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2.5 font-medium text-white">LP Removals</td>
                    <td className="px-4 py-2.5 font-mono text-[11px]">
                      /pools/&#123;pool&#125;/liquidity_events
                    </td>
                    <td className="px-4 py-2.5">Cacheless, PumpSwap &amp; Meteora DAMM v2 only</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2.5 font-medium text-white">Stonk Pools</td>
                    <td className="px-4 py-2.5 font-mono text-[11px]">
                      /onchain/pools/megafilter
                    </td>
                    <td className="px-4 py-2.5">5m cache, omits checks=no_honeypot</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          {/* 4. Drain Velocity Engine */}
          <section id="drain-velocity" className="scroll-mt-24 space-y-4">
            <h2 className="text-xl font-bold text-white">Deterministic Drain Velocity Engine</h2>
            <p className="text-sm leading-relaxed text-[#C5C1D8]">
              Signals decay with a 3-minute half-life (<code className="font-mono">0.5^(age / 180s)</code>).
              Thresholds: <strong className="text-amber-300">WARN ≥ 40</strong>,{" "}
              <strong className="text-rose-400">EXIT ≥ 70</strong>, or{" "}
              <strong className="text-rose-400">Instant EXIT Override</strong> whenever 5-minute{" "}
              <code className="font-mono">LP_REMOVE ≥ 30%</code>.
            </p>
            <ul className="space-y-1.5 font-mono text-xs text-[#D5D1E8]">
              <li>• LP_REMOVE (≥ user threshold, default 15%): +50 pts (≥30% instant EXIT)</li>
              <li>• DEV_SELL (&gt; 1% supply in 2m via G2 txf): +45 pts</li>
              <li>• SELLER_SURGE (&gt; 80% 5m sells + &gt; 20% 3-update reserve drop): +20 pts</li>
              <li>• WHALE_EXIT (top-10 high-PnL whale sells &gt; 25% position): +15 pts</li>
              <li>• SERIAL_RUGGER (developer ≥ 3 prior dead exits): +10 pts</li>
            </ul>
          </section>

          {/* 5. 2-Wallet SPL Approve */}
          <section id="two-wallet-spl" className="scroll-mt-24 space-y-4">
            <h2 className="text-xl font-bold text-white">2-Wallet SPL Approve Delegation</h2>
            <p className="text-sm leading-relaxed text-[#C5C1D8]">
              In <code className="font-mono text-white">Auto</code> mode, User Wallet A retains
              full token custody and signs an SPL Token <code className="font-mono">Approve</code>{" "}
              (opcode 4) granting a capped allowance to Agent Wallet B (gas SOL only). On EXIT,
              Wallet B verifies on-chain allowance, pulls via{" "}
              <code className="font-mono">TransferChecked</code> (opcode 12), and calls Jupiter{" "}
              <code className="font-mono">/swap</code> with{" "}
              <code className="font-mono text-[#C4F82A]">destinationTokenAccount</code> locked
              strictly to Wallet A&apos;s USDC or SOL ATA.
            </p>
          </section>

          {/* 6. AgentSafetyGuard */}
          <section id="safety-guard" className="scroll-mt-24 space-y-4">
            <h2 className="text-xl font-bold text-white">AgentSafetyGuard</h2>
            <p className="text-sm leading-relaxed text-[#C5C1D8]">
              Implemented in <code className="font-mono text-[#C4B5FD]">packages/core/src/policy.ts</code>{" "}
              and enforced before every Auto swap: emergency kill switch (
              <code className="font-mono">AUTO_EXECUTOR_PAUSED</code>),{" "}
              <code className="font-mono">(guardId, receiptHash)</code> idempotency, 5-minute
              per-guard cooldown, rolling 1-hour global circuit breaker (
              <code className="font-mono">MAX_AUTO_EXITS_PER_HOUR=10</code>), and 15%
              price-impact circuit breaker with graceful downgrade to an urgent Ask Blink.
            </p>
          </section>

          {/* 7. Solana Blinks */}
          <section id="solana-blinks" className="scroll-mt-24 space-y-4">
            <h2 className="text-xl font-bold text-white">Solana Actions / Blinks</h2>
            <p className="text-sm leading-relaxed text-[#C5C1D8]">
              Compliant with Solana Actions v2.1.3 on Mainnet (
              <code className="font-mono">solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp</code>):{" "}
              <code className="font-mono">GET /actions.json</code> and{" "}
              <code className="font-mono">GET/POST /api/actions/exit/[pool]</code> return
              one-tap exit transactions anchored with{" "}
              <code className="font-mono">shear:v1:&lt;64-char-sha256&gt;</code>.
            </p>
          </section>

          {/* 8. API Reference */}
          <section id="api-reference" className="scroll-mt-24 space-y-4">
            <h2 className="text-xl font-bold text-white">HTTP API Reference</h2>
            <div className="space-y-2 font-mono text-xs text-[#D5D1E8]">
              <p>GET /api/scan?wallet=&lt;pubkey&gt;&amp;demo=1</p>
              <p>GET / POST /api/guards · PATCH / DELETE /api/guards/[id]</p>
              <p>GET /api/delegate (public key only — never leaks private key)</p>
              <p>GET /api/stonks · GET /api/replay/fixtures · GET /api/replay/[slug]</p>
              <p>GET /api/exits · GET /api/events/stream (SSE)</p>
              <p>GET /actions.json · GET / POST /api/actions/exit/[pool]</p>
            </div>
          </section>

          {/* 9. Battle Testing */}
          <section id="battle-testing" className="scroll-mt-24 space-y-4">
            <h2 className="text-xl font-bold text-white">Fuzz &amp; SVM Verification</h2>
            <p className="text-sm leading-relaxed text-[#C5C1D8]">
              Shear ships with 73 unit, integration, and adversarial{" "}
              <code className="font-mono">fast-check</code> property tests (2,450+ randomized
              assertions) plus <code className="font-mono">npm run sim:tx</code> verifying real
              Ed25519 signatures and SPL Token v1 wire layouts for Approve, TransferChecked,
              Memo, and Revoke.
            </p>
          </section>

          {/* Bottom Prev/Next GitBook Footer */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-8">
            <Link
              href="/how-it-works"
              className="rounded-xl border border-white/10 bg-[#12101F] px-4 py-3 text-xs text-[#B4B0C8] hover:border-[#8C52FF]/50 hover:text-white"
            >
              ← Previous: How it works
            </Link>
            <Link
              href="/demo"
              className="rounded-xl border border-[#8C52FF]/40 bg-[#161229] px-4 py-3 text-xs font-semibold text-white hover:border-[#8C52FF]"
            >
              Next: Try Interactive Demo →
            </Link>
          </div>
        </article>

        {/* Right Sticky "On This Page" TOC */}
        <aside className="hidden lg:block">
          <div className="sticky top-24 border-l border-white/10 pl-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#746F8C]">
              On this page
            </p>
            <ul className="mt-3 space-y-2 text-xs text-[#9C96B8]">
              {DOC_NAV.flatMap((g) => g.items).map((item) => (
                <li key={item.id}>
                  <a href={`#${item.id}`} className="hover:text-white">
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </div>
    </ExternalShell>
  );
}
