import { NextResponse } from "next/server";
import { evaluateFixtureWithCore } from "@/lib/replay-calibration";
import { loadReplayDataset } from "@/lib/replay-store";

interface RouteContext {
  params: Promise<{ slug: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  const { slug } = await context.params;
  if (!slug?.trim()) {
    return NextResponse.json({ error: "Fixture slug is required." }, { status: 400 });
  }

  try {
    const dataset = await loadReplayDataset();
    const match = dataset.items.find((item) => item.fixture.slug === slug.trim());
    if (!match) {
      return NextResponse.json({ error: `Replay fixture "${slug}" not found.` }, { status: 404 });
    }

    const playback = evaluateFixtureWithCore(match.fixture, match.events);
    return NextResponse.json(
      {
        source: dataset.source,
        ...playback
      },
      { status: 200 }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to evaluate replay fixture.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
