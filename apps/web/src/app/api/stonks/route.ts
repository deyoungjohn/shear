import { NextResponse } from "next/server";
import { fetchStonkPools } from "@/lib/stonks";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const demo = searchParams.get("demo") === "1" || searchParams.get("demo") === "true";

  try {
    const result = await fetchStonkPools({ demo });
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to fetch Stonk Pools.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
