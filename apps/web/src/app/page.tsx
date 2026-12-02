import { CgAttribution } from "@shear/cg/attribution";
import { SUPPORTED_DEXES } from "@shear/core";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-4xl flex-col justify-between px-6 py-16">
      <div className="space-y-8">
        <header className="space-y-3">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
            Phase 1 Foundation Ready
          </div>
          <h1 className="text-4xl font-semibold tracking-tight text-white sm:text-5xl">
            Shear
          </h1>
          <p className="max-w-2xl text-lg text-zinc-400">
            It exits before the pool drains. Real-time liquidity-drain circuit
            breaker and autonomous exit engine for Solana{" "}
            <span className="text-zinc-200">{SUPPORTED_DEXES.join(" & ")}</span>{" "}
            holders and LPs.
          </p>
        </header>

        <section className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
            <p className="text-xs font-medium uppercase tracking-wider text-zinc-500">
              Data Layer
            </p>
            <p className="mt-2 text-sm font-medium text-zinc-200">
              Server-only CoinGecko Analyst API client with DEX gating, Redis
              cache adapter, and 500 RPM token-bucket limiter.
            </p>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
            <p className="text-xs font-medium uppercase tracking-wider text-zinc-500">
              Risk Engine
            </p>
            <p className="mt-2 text-sm font-medium text-zinc-200">
              100% deterministic Drain Velocity Score engine scheduled for Phase
              4 (<code className="text-emerald-300">@shear/core</code>).
            </p>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
            <p className="text-xs font-medium uppercase tracking-wider text-zinc-500">
              Execution
            </p>
            <p className="mt-2 text-sm font-medium text-zinc-200">
              Watch, 1-tap Solana Blink Ask, and policy-bounded Auto Jupiter
              exits with mainnet Memo receipts.
            </p>
          </div>
        </section>
      </div>

      <footer className="mt-16 flex flex-wrap items-center justify-between gap-4 border-t border-zinc-800 pt-6">
        <p className="text-xs text-zinc-500">
          Built for Long Tail: a CoinGecko API Hackathon on Solana
        </p>
        <CgAttribution />
      </footer>
    </main>
  );
}
