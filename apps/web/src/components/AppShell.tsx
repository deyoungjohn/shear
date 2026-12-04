"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ConnectWalletButton } from "./ConnectWalletButton";
import { ShearLogo } from "./ShearLogo";

interface SidebarItem {
  href: string;
  label: string;
  icon: "scanner" | "stonk" | "replay" | "live" | "settings";
}

const SIDEBAR_ITEMS: SidebarItem[] = [
  { href: "/app", label: "Scanner", icon: "scanner" },
  { href: "/app/stonk", label: "Stonk", icon: "stonk" },
  { href: "/app/replay", label: "Replay", icon: "replay" },
  { href: "/app/live-feed", label: "Live feed", icon: "live" },
  { href: "/app/settings", label: "Settings", icon: "settings" }
];

function SidebarIcon({ name }: { name: SidebarItem["icon"] }) {
  const props = {
    width: 17,
    height: 17,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true as const
  };

  switch (name) {
    case "scanner":
      return (
        <svg {...props}>
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        </svg>
      );
    case "stonk":
      return (
        <svg {...props}>
          <polyline points="22 7 13.5 15.5 8.5 10.5 2 17" />
          <polyline points="16 7 22 7 22 13" />
        </svg>
      );
    case "replay":
      return (
        <svg {...props}>
          <polygon points="6 4 20 12 6 20 6 4" />
        </svg>
      );
    case "live":
      return (
        <svg {...props}>
          <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
        </svg>
      );
    case "settings":
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
      );
  }
}

export interface AppShellProps {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}

export function AppShell({ title, subtitle, children }: AppShellProps) {
  const pathname = usePathname();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  return (
    <div className="shear-app-inter flex min-h-screen bg-black font-sans text-white">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      {/* Left SaaS Sidebar — Solid Black with Violet Primary & Lime Secondary Accents */}
      <aside className="hidden w-60 shrink-0 flex-col justify-between border-r border-white/[0.08] bg-black p-4 lg:flex">
        <div>
          <Link
            href="/"
            className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-white transition-colors hover:bg-white/[0.05]"
          >
            <ShearLogo size={26} />
            <span className="text-base font-bold uppercase tracking-[0.06em]">SHEAR</span>
            <span className="ml-auto rounded-md bg-[#C4F82A] px-1.5 py-0.5 text-[10px] font-bold text-black">
              MAINNET
            </span>
          </Link>

          <p className="mt-6 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            Workspace
          </p>

          <nav aria-label="App sidebar" className="mt-2 space-y-1">
            {SIDEBAR_ITEMS.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
                    active
                      ? "bg-[#7C3AED] text-white shadow-md shadow-[#7C3AED]/25"
                      : "text-zinc-400 hover:bg-white/[0.06] hover:text-white"
                  }`}
                >
                  <SidebarIcon name={item.icon} />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="space-y-3 border-t border-white/[0.08] pt-4">
          <Link
            href="/demo"
            className="block rounded-xl border border-[#8C52FF]/40 bg-[#0B0B10] p-3.5 transition-colors hover:border-[#8C52FF]"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-white">Interactive Demo</span>
              <span className="rounded bg-[#C4F82A] px-1.5 py-0.5 text-[10px] font-bold text-black">
                60s
              </span>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">
              Test a simulated rug exit with a built-in test wallet.
            </p>
          </Link>

          <div className="flex items-center justify-between px-1 text-xs text-zinc-500">
            <Link href="/how-it-works" className="hover:text-white">
              How it works
            </Link>
            <Link href="/docs" className="hover:text-white">
              Docs
            </Link>
            <Link href="/" className="hover:text-white">
              Home
            </Link>
          </div>
        </div>
      </aside>

      {/* Main Content Area — Solid Black Canvas */}
      <div className="flex min-w-0 flex-1 flex-col bg-black">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-white/[0.08] bg-black/95 px-4 backdrop-blur-md sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Link href="/" className="flex items-center gap-2 lg:hidden">
              <ShearLogo size={24} />
            </Link>
            <div className="min-w-0">
              <h1 className="truncate text-base font-semibold text-white">{title}</h1>
              {subtitle && (
                <p className="hidden truncate text-xs text-zinc-500 sm:block">{subtitle}</p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <Link
              href="/demo"
              className="hidden rounded-xl border border-white/15 bg-[#0D0D12] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:border-[#8C52FF]/50 sm:inline-flex"
            >
              Interactive Demo
            </Link>
            {mounted ? (
              <ConnectWalletButton />
            ) : (
              <div className="h-9 w-32 rounded-xl bg-[#111116]" />
            )}
          </div>
        </header>

        <nav
          aria-label="Mobile app navigation"
          className="flex gap-1.5 overflow-x-auto border-b border-white/[0.08] bg-black px-4 py-2 lg:hidden"
        >
          {SIDEBAR_ITEMS.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium ${
                  active ? "bg-[#7C3AED] text-white" : "bg-[#0D0D12] text-zinc-400"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <main
          id="main-content"
          className="mx-auto w-full max-w-6xl flex-1 bg-black px-4 py-6 sm:px-6 lg:px-8"
        >
          {children}
        </main>

        <footer className="border-t border-white/[0.08] bg-black px-4 py-4 sm:px-6 lg:px-8">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-zinc-500">
              Shear · Solana Mainnet PumpSwap &amp; Meteora DAMM v2
            </span>
            <span className="font-mono text-[11px] text-zinc-500">
              Zero Custom Anchor · Mainnet
            </span>
          </div>
        </footer>
      </div>
    </div>
  );
}
