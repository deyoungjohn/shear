"use client";

import React, { useEffect, useRef, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";

function truncateAddress(addr: string): string {
  return `${addr.slice(0, 4)}...${addr.slice(-4)}`;
}

/**
 * 1-Click Connect Wallet button:
 * - Shows "Connect Wallet" when disconnected.
 * - Picking any wallet in the modal immediately calls connect() in one click
 *   instead of closing the modal and forcing a second click.
 */
export function ConnectWalletButton() {
  const { wallet, publicKey, connected, connecting, select, connect, disconnect } = useWallet();
  const { setVisible } = useWalletModal();
  const [menuOpen, setMenuOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const pendingConnectRef = useRef(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  // Immediately trigger wallet extension popup once user selects a wallet from the modal
  useEffect(() => {
    if (!pendingConnectRef.current || !wallet || connected || connecting) return;
    pendingConnectRef.current = false;
    connect().catch(() => {
      // User dismissed extension popup or adapter rejected; keep button ready
    });
  }, [wallet, connected, connecting, connect]);

  // Close account dropdown on outside click or Escape
  useEffect(() => {
    if (!menuOpen) return;
    function onPointerDown(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  function handleOpenConnectModal() {
    pendingConnectRef.current = true;
    // Clear stale selection so re-picking the same wallet still fires the effect cleanly
    if (wallet && !connected) {
      select(null);
    }
    setVisible(true);
  }

  async function handleCopy() {
    if (!publicKey) return;
    try {
      await navigator.clipboard.writeText(publicKey.toBase58());
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Ignore clipboard failures
    }
  }

  if (connected && publicKey) {
    const addr = publicKey.toBase58();
    return (
      <div ref={menuRef} className="relative">
        <button
          type="button"
          onClick={() => setMenuOpen((prev) => !prev)}
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#8C52FF]/45 bg-[#7C3AED] px-3.5 font-mono text-xs font-semibold text-white transition-colors hover:bg-[#6D28D9]"
        >
          <span className="h-2 w-2 rounded-full bg-[#C4F82A]" aria-hidden="true" />
          <span>{truncateAddress(addr)}</span>
        </button>

        {menuOpen && (
          <div
            role="menu"
            className="absolute right-0 mt-2 w-48 rounded-xl border border-white/15 bg-black/95 p-1.5 shadow-2xl backdrop-blur-md"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => void handleCopy()}
              className="w-full rounded-lg px-3 py-2 text-left text-xs font-medium text-white/90 transition-colors hover:bg-white/10"
            >
              {copied ? "Copied address" : "Copy address"}
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                handleOpenConnectModal();
              }}
              className="w-full rounded-lg px-3 py-2 text-left text-xs font-medium text-white/90 transition-colors hover:bg-white/10"
            >
              Change wallet
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                void disconnect();
              }}
              className="w-full rounded-lg px-3 py-2 text-left text-xs font-medium text-rose-300 transition-colors hover:bg-rose-500/15"
            >
              Disconnect
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={handleOpenConnectModal}
      disabled={connecting}
      className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/15 bg-[#7C3AED] px-4 text-xs font-semibold text-white shadow-lg shadow-[#7C3AED]/25 transition-colors hover:bg-[#6D28D9] disabled:opacity-60 sm:text-sm"
    >
      <span>{connecting ? "Connecting..." : "Connect Wallet"}</span>
    </button>
  );
}
