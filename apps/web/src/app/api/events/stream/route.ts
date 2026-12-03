const GLOBAL_EVENTS_KEY = "shear:events:global";

function poolEventsKey(pool: string): string {
  return `shear:events:pool:${pool}`;
}

function getUpstashConfig(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (
    !url ||
    !token ||
    url.includes("your-instance.upstash.io") ||
    token.includes("your_upstash_redis_rest_token")
  ) {
    return null;
  }
  return { url: url.replace(/\/+$/, ""), token };
}

async function fetchRecentRedisEvents(
  cfg: { url: string; token: string },
  pool: string | null,
  limit = 25
): Promise<unknown[]> {
  const key = pool ? poolEventsKey(pool) : GLOBAL_EVENTS_KEY;
  const res = await fetch(cfg.url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(["LRANGE", key, 0, Math.max(0, limit - 1)]),
    cache: "no-store"
  });
  if (!res.ok) return [];
  const payload = (await res.json()) as { result?: string[] | null };
  if (!Array.isArray(payload.result)) return [];

  const parsed: unknown[] = [];
  for (const raw of payload.result) {
    try {
      parsed.push(JSON.parse(raw));
    } catch {
      // Skip malformed entries
    }
  }
  return parsed.reverse();
}

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const { searchParams } = new URL(request.url);
  const pool = searchParams.get("pool")?.trim() || null;
  const once = searchParams.get("once") === "1";
  const upstash = getUpstashConfig();
  const encoder = new TextEncoder();

  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let keepaliveTimer: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const sendEvent = (eventName: string, data: unknown) => {
        controller.enqueue(
          encoder.encode(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`)
        );
      };

      const sendComment = (comment: string) => {
        controller.enqueue(encoder.encode(`: ${comment}\n\n`));
      };

      const seenSignatures = new Set<string>();

      const pushRecentFromRedis = async () => {
        if (!upstash) return;
        try {
          const events = await fetchRecentRedisEvents(upstash, pool, 25);
          for (const ev of events) {
            const sig = JSON.stringify(ev);
            if (!seenSignatures.has(sig)) {
              seenSignatures.add(sig);
              if (seenSignatures.size > 300) {
                const oldest = seenSignatures.values().next().value;
                if (oldest !== undefined) seenSignatures.delete(oldest);
              }
              const evType =
                typeof ev === "object" && ev !== null && "type" in ev
                  ? String((ev as { type: unknown }).type)
                  : "message";
              sendEvent(evType, ev);
            }
          }
        } catch {
          sendComment("redis-poll-retry");
        }
      };

      sendEvent("worker_status", {
        type: "worker_status",
        connected: Boolean(upstash),
        source: upstash ? "upstash-redis" : "unconfigured",
        poolFilter: pool,
        message: upstash
          ? "Subscribed to live Shear worker event stream."
          : "Upstash Redis is not configured; streaming idle status heartbeats.",
        timestampMs: Date.now()
      });

      if (upstash) {
        await pushRecentFromRedis();
      }

      if (once) {
        controller.close();
        return;
      }

      if (upstash) {
        pollTimer = setInterval(() => {
          void pushRecentFromRedis();
        }, 2_000);
      }

      keepaliveTimer = setInterval(() => {
        sendComment(`keepalive ${Date.now()}`);
      }, 15_000);

      request.signal.addEventListener("abort", () => {
        if (pollTimer) clearInterval(pollTimer);
        if (keepaliveTimer) clearInterval(keepaliveTimer);
        try {
          controller.close();
        } catch {
          // Stream may already be closed
        }
      });
    },
    cancel() {
      if (pollTimer) clearInterval(pollTimer);
      if (keepaliveTimer) clearInterval(keepaliveTimer);
    }
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive"
    }
  });
}
