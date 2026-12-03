import { NextResponse } from "next/server";
import { ACTIONS_CORS_HEADERS } from "@/lib/actions-cors";

export async function OPTIONS() {
  return new Response(null, { status: 200, headers: ACTIONS_CORS_HEADERS });
}

export async function GET() {
  return NextResponse.json(
    {
      rules: [
        {
          pathPattern: "/api/actions/exit/**",
          apiPath: "/api/actions/exit/**"
        }
      ]
    },
    { status: 200, headers: ACTIONS_CORS_HEADERS }
  );
}
