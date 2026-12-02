import { NextResponse } from "next/server";
import { GuardValidationError, validateUpdateGuardInput } from "@shear/db";
import { getGuardRepository } from "@/lib/guard-store";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  const { id } = await context.params;
  if (!id?.trim()) {
    return NextResponse.json({ error: "Guard id is required." }, { status: 400 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
  }

  try {
    const validated = validateUpdateGuardInput(body);
    const repo = getGuardRepository();
    const updated = await repo.update(id, validated);
    if (!updated) {
      return NextResponse.json({ error: "Guard not found." }, { status: 404 });
    }
    return NextResponse.json({ guard: updated }, { status: 200 });
  } catch (err) {
    if (err instanceof GuardValidationError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    const message = err instanceof Error ? err.message : "Failed to update guard.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  const { id } = await context.params;
  if (!id?.trim()) {
    return NextResponse.json({ error: "Guard id is required." }, { status: 400 });
  }

  const repo = getGuardRepository();
  const deleted = await repo.delete(id);
  if (!deleted) {
    return NextResponse.json({ error: "Guard not found." }, { status: 404 });
  }
  return NextResponse.json({ deleted: true, id }, { status: 200 });
}
