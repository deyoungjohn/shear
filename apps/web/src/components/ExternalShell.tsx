"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CgAttribution } from "@shear/cg/attribution";
import { ShearLogo } from "./ShearLogo";

const EXTERNAL_NAV_TABS = [
  { href: "/how-it-works", label: "How it works" },
  { href: "/docs", label: "Docs" },
  { href: "/demo", label: "Demo" }
];

export interface ExternalShellProps {
  children: React.ReactNode;
  transparentHeader?: boolean;
  hideFooter?: boolean;
}

export function ExternalShell({
  children,
  transparentHeader = false,
  hideFooter = false
}: ExternalShellProps) {
  const pathname = usePathname();

  return (
    <div className="flex min-h-screen flex-col bg-black text-white">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <header
        className={`z-40 w-full ${
          transparentHeader
            ? "absolute inset-x-0 top-0 bg-transparent"
            : "sticky top-0 border-b border-white/[0.08] bg-black/90 backdrop-blur-md"
        }`}
      >
        <div className="mx-auto flex h-20 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <Link href="/" className="flex items-center gap-2.5 text-white">
            <ShearLogo size={30} />
            <span className="text-base font-bold uppercase tracking-[0.08em]">SHEAR</span>
          </Link>

          <nav
            aria-label="External navigation"
            className="flex items-center gap-1 rounded-full border border-white/15 bg-white/[0.07] p-1.5 backdrop-blur-md"
          >
            {EXTERNAL_NAV_TABS.map((tab) => {
              const active = pathname === tab.href;
              return (
                <Link
                  key={tab.href}
                  href={tab.href}
                  aria-current={active ? "page" : undefined}
                  className={`rounded-full px-4 py-1.5 text-xs font-medium transition-colors sm:text-sm ${
                    active
                      ? "bg-white/15 text-white"
                      : "text-white/80 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  {tab.label}
                </Link>
              );
            })}
          </nav>

          <Link
            href="/app"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#7C3AED] px-4 py-2.5 text-xs font-semibold text-white shadow-lg shadow-[#7C3AED]/30 transition-colors hover:bg-[#6D28D9] sm:px-5 sm:text-sm"
          >
            <span>Launch App</span>
            <span aria-hidden="true">↗</span>
          </Link>
        </div>
      </header>

      <div id="main-content" className="flex-1">
        {children}
      </div>

      {!hideFooter && (
        <footer className="border-t border-white/[0.08] bg-black">
          <div className="mx-auto max-w-6xl px-4 pb-6 pt-14 sm:px-6 lg:px-8">
            <div className="grid gap-10 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
              <div>
                <Link href="/" className="flex items-center gap-2.5 text-white">
                  <ShearLogo size={28} />
                  <span className="text-base font-bold uppercase tracking-[0.08em]">SHEAR</span>
                </Link>
                <p className="mt-3 max-w-xs text-xs leading-relaxed text-[#9C96B8]">
                  Deterministic liquidity-drain circuit breaker and autonomous exit engine for
                  Solana PumpSwap and Meteora DAMM v2.
                </p>
                <div className="mt-4">
                  <CgAttribution />
                </div>
              </div>

              <div>
                <p className="text-xs font-semibold text-white">Product</p>
                <ul className="mt-3 space-y-2 text-xs text-[#9C96B8]">
                  <li>
                    <Link href="/how-it-works" className="hover:text-white">
                      How it works
                    </Link>
                  </li>
                  <li>
                    <Link href="/demo" className="hover:text-white">
                      Interactive Demo
                    </Link>
                  </li>
                  <li>
                    <Link href="/docs" className="hover:text-white">
                      Documentation
                    </Link>
                  </li>
                </ul>
              </div>

              <div>
                <p className="text-xs font-semibold text-white">Application</p>
                <ul className="mt-3 space-y-2 text-xs text-[#9C96B8]">
                  <li>
                    <Link href="/app" className="hover:text-white">
                      Wallet Scanner
                    </Link>
                  </li>
                  <li>
                    <Link href="/app/stonk" className="hover:text-white">
                      Stonk Pools
                    </Link>
                  </li>
                  <li>
                    <Link href="/app/replay" className="hover:text-white">
                      60-Token Replay Lab
                    </Link>
                  </li>
                  <li>
                    <Link href="/app/live-feed" className="hover:text-white">
                      Live Feed &amp; Receipts
                    </Link>
                  </li>
                </ul>
              </div>

              <div>
                <p className="text-xs font-semibold text-white">Solana Mainnet</p>
                <ul className="mt-3 space-y-2 text-xs text-[#9C96B8]">
                  <li>PumpSwap &amp; Meteora DAMM v2</li>
                  <li>Jupiter Swap API (USDC / SOL)</li>
                  <li>Solana Actions / Blinks v2.1.3</li>
                  <li>SPL Token Approve + Memo v2</li>
                </ul>
              </div>
            </div>

            <div className="mt-12 flex flex-wrap items-center justify-between gap-4 border-t border-white/[0.08] pt-6 text-[11px] text-[#746F8C]">
              <span>© 2026 Shear. Built for Long Tail: a CoinGecko API Hackathon on Solana.</span>
              <span>Track: AI Agents · Zero Custom Anchor Program</span>
            </div>

            <div
              aria-hidden="true"
              className="mt-6 select-none overflow-hidden text-center text-7xl font-extrabold tracking-[0.24em] text-white/[0.05] sm:text-9xl"
            >
              SHEAR
            </div>
          </div>
        </footer>
      )}
    </div>
  );
}
