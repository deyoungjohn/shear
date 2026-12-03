import { AppShell } from "@/components/AppShell";
import { ReplayLabView } from "@/components/ReplayLabView";

export const metadata = {
  title: "Replay Lab — Shear App",
  description: "60-token empirical calibration and trade-by-trade rug playback."
};

export default function AppReplayPage() {
  return (
    <AppShell
      title="60-Token Replay Lab"
      subtitle="Empirical precision/recall calibration and trade-by-trade drain velocity playback."
    >
      <ReplayLabView />
    </AppShell>
  );
}
