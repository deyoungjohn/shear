import { describe, expect, it } from "vitest";
import { GET as getEventsStream } from "@/app/api/events/stream/route";

describe("Phase 3 — GET /api/events/stream SSE endpoint", () => {
  it("returns text/event-stream with initial worker_status event and never leaks secrets", async () => {
    const res = await getEventsStream(
      new Request("http://localhost:3000/api/events/stream?pool=Pool123&once=1")
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    expect(res.headers.get("cache-control")).toContain("no-cache");

    const text = await res.text();
    expect(text).toContain("event: worker_status");
    expect(text).toContain("Pool123");
    expect(text).not.toContain("CG_PRO_API_KEY");
  });
});
