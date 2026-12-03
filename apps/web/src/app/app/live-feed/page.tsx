import { AppShell } from "@/components/AppShell";
import { LiveFeedReceiptsView } from "@/components/LiveFeedReceiptsView";

export const metadata = {
  title: "Live Feed & Receipts — Shear App",
  description: "Real-time SSE telemetry stream, active alerts, and Solscan Memo SHA-256 receipts."
};

export default function AppLiveFeedPage() {
  return (
    <AppShell
      title="Live Feed & Receipts"
      subtitle="Real-time CoinGecko WS telemetry stream and verifiable Solana Memo exit receipts."
    >
      <LiveFeedReceiptsView />
    </AppShell>
  );
}
