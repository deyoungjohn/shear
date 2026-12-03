"use client";

import React, { useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import type { Guard } from "@shear/db";
import type { WalletHoldingRisk } from "@/lib/scanner";
import { AppShell } from "@/components/AppShell";
import { GuardSettingsDrawer } from "@/components/GuardSettingsDrawer";
import { StonkPoolsView } from "@/components/StonkPoolsView";

const DEMO_WALLET = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";

export default function AppStonkPage() {
  const { publicKey } = useWallet();
  const [guards, setGuards] = useState<Guard[]>([]);
  const [drawerTarget, setDrawerTarget] = useState<{
    holding: WalletHoldingRisk;
    guard?: Guard;
  } | null>(null);

  const guardsByPool = new Map(guards.map((g) => [g.poolAddress, g]));
  const effectiveWallet = publicKey?.toBase58() ?? DEMO_WALLET;

  return (
    <AppShell
      title="Stonk Pools (MEME / TSLAx)"
      subtitle="Dual-risk tokenized-equity pools on Meteora DAMM v2 and PumpSwap."
    >
      <StonkPoolsView
        guardsByPool={guardsByPool}
        onConfigureGuard={(h, g) => setDrawerTarget({ holding: h, guard: g })}
      />
      {drawerTarget && (
        <GuardSettingsDrawer
          walletAddress={effectiveWallet}
          holding={drawerTarget.holding}
          existingGuard={drawerTarget.guard}
          onClose={() => setDrawerTarget(null)}
          onSaved={(saved) => {
            setGuards((prev) => {
              const exists = prev.some((g) => g.id === saved.id);
              return exists ? prev.map((g) => (g.id === saved.id ? saved : g)) : [saved, ...prev];
            });
            setDrawerTarget(null);
          }}
          onDeleted={(id) => {
            setGuards((prev) => prev.filter((g) => g.id !== id));
            setDrawerTarget(null);
          }}
        />
      )}
    </AppShell>
  );
}
