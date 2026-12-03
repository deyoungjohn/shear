import { NextResponse } from "next/server";
import { runCalibrationSuite } from "@/lib/replay-calibration";
import { loadReplayDataset } from "@/lib/replay-store";

export async function GET() {
  try {
    const dataset = await loadReplayDataset();
    const suite = runCalibrationSuite(dataset.items);
    return NextResponse.json(
      {
        source: dataset.source,
        metrics: suite.metrics,
        featuredSlugs: suite.featuredSlugs,
        results: suite.results
      },
      { status: 200 }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load replay fixtures.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
