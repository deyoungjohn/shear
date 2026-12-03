import { NextResponse } from "next/server";
import { listExitReceipts } from "@/lib/exits-store";

export async function GET() {
  try {
    const result = await listExitReceipts();
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to list exit receipts.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
