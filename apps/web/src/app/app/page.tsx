import { ShearDashboard } from "@/components/ShearDashboard";

export const metadata = {
  title: "Scanner — Shear App",
  description: "Scan any Solana wallet for developer rug risk and arm circuit breakers."
};

export default function AppScannerPage() {
  return <ShearDashboard />;
}
