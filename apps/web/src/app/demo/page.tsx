import { InteractiveDemoFlow } from "@/components/InteractiveDemoFlow";

export const metadata = {
  title: "Interactive Demo — Shear",
  description:
    "Test Shear's Solana liquidity-drain circuit breaker in 60 seconds with a built-in test wallet."
};

export default function DemoPage() {
  return <InteractiveDemoFlow />;
}
