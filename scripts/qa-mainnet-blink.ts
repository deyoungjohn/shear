interface CheckResult {
  name: string;
  passed: boolean;
  details: string;
}

function parseArgs(argv: string[]): { baseUrl: string; pool: string; account: string } {
  let baseUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").trim();
  let pool = "G9YxfMcZQiW7EmsU1Asxuomcm5iQrBDKpbozuTM2iwne";
  let account = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";

  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--url" && argv[i + 1]) {
      baseUrl = argv[i + 1]!.trim();
      i++;
    } else if (argv[i] === "--pool" && argv[i + 1]) {
      pool = argv[i + 1]!.trim();
      i++;
    } else if (argv[i] === "--account" && argv[i + 1]) {
      account = argv[i + 1]!.trim();
      i++;
    }
  }

  return { baseUrl: baseUrl.replace(/\/+$/, ""), pool, account };
}

async function main(): Promise<void> {
  const { baseUrl, pool, account } = parseArgs(process.argv.slice(2));
  const results: CheckResult[] = [];

  // Probe server reachability first
  try {
    await fetch(`${baseUrl}/actions.json`, { method: "GET" });
  } catch {
    console.log(
      [
        `Shear Mainnet Blink E2E QA — Target server not reachable at ${baseUrl}.`,
        "",
        "Start the web app locally or pass a deployed Vercel URL:",
        "  1. Terminal 1: npm run dev:web",
        "  2. Terminal 2: npm run qa:mainnet-blink -- --url http://localhost:3000",
        "  Or against production: npm run qa:mainnet-blink -- --url https://your-app.vercel.app"
      ].join("\n")
    );
    return;
  }

  // 1. GET /actions.json
  {
    const res = await fetch(`${baseUrl}/actions.json`);
    const cors = res.headers.get("access-control-allow-origin");
    const ver = res.headers.get("x-action-version");
    const ok = res.status === 200 && cors === "*" && Boolean(ver);
    results.push({
      name: "GET /actions.json",
      passed: ok,
      details: `HTTP ${res.status}, CORS=${cors ?? "missing"}, X-Action-Version=${ver ?? "missing"}`
    });
  }

  // 2. GET /api/actions/exit/[pool]
  {
    const res = await fetch(`${baseUrl}/api/actions/exit/${encodeURIComponent(pool)}`);
    const json = (await res.json().catch(() => ({}))) as {
      type?: string;
      icon?: string;
      links?: { actions?: unknown[] };
    };
    const count = json.links?.actions?.length ?? 0;
    const ok = res.status === 200 && json.type === "action" && count === 3;
    results.push({
      name: "GET /api/actions/exit/[pool]",
      passed: ok,
      details: `HTTP ${res.status}, type=${json.type ?? "none"}, actions=${count}, icon=${json.icon ?? "none"}`
    });
  }

  // 3. POST /api/actions/exit/[pool]?simulate=1
  {
    const res = await fetch(
      `${baseUrl}/api/actions/exit/${encodeURIComponent(pool)}?simulate=1&target=USDC&pct=100`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account })
      }
    );
    const json = (await res.json().catch(() => ({}))) as {
      transaction?: string;
      memoHash?: string;
    };
    const hashOk = typeof json.memoHash === "string" && /^[a-f0-9]{64}$/.test(json.memoHash);
    const txOk = typeof json.transaction === "string" && json.transaction.length > 40;
    results.push({
      name: "POST /api/actions/exit/[pool]?simulate=1",
      passed: res.status === 200 && hashOk && txOk,
      details: `HTTP ${res.status}, txBase64Len=${json.transaction?.length ?? 0}, memoHash=${json.memoHash?.slice(0, 12) ?? "missing"}...`
    });
  }

  // 4. GET /api/replay/fixtures
  {
    const res = await fetch(`${baseUrl}/api/replay/fixtures`);
    const json = (await res.json().catch(() => ({}))) as { results?: unknown[]; source?: string };
    const ok = res.status === 200 && (json.results?.length ?? 0) === 60;
    results.push({
      name: "GET /api/replay/fixtures",
      passed: ok,
      details: `HTTP ${res.status}, source=${json.source ?? "unknown"}, count=${json.results?.length ?? 0}`
    });
  }

  // 5. GET /api/stonks?demo=1
  {
    const res = await fetch(`${baseUrl}/api/stonks?demo=1`);
    const json = (await res.json().catch(() => ({}))) as { pools?: unknown[] };
    results.push({
      name: "GET /api/stonks?demo=1",
      passed: res.status === 200 && (json.pools?.length ?? 0) > 0,
      details: `HTTP ${res.status}, pools=${json.pools?.length ?? 0}`
    });
  }

  // 6. GET /api/exits
  {
    const res = await fetch(`${baseUrl}/api/exits`);
    const json = (await res.json().catch(() => ({}))) as { totalUsdSaved?: number; exits?: unknown[] };
    results.push({
      name: "GET /api/exits",
      passed: res.status === 200 && (json.exits?.length ?? 0) > 0,
      details: `HTTP ${res.status}, exits=${json.exits?.length ?? 0}, totalUsdSaved=$${json.totalUsdSaved ?? 0}`
    });
  }

  // 7. GET /api/events/stream?once=1
  {
    const res = await fetch(`${baseUrl}/api/events/stream?once=1`);
    const ct = res.headers.get("content-type") ?? "";
    const text = await res.text();
    const ok = res.status === 200 && ct.includes("text/event-stream") && text.includes("worker_status");
    results.push({
      name: "GET /api/events/stream?once=1",
      passed: ok,
      details: `HTTP ${res.status}, contentType=${ct}`
    });
  }

  const allPassed = results.every((r) => r.passed);
  console.log(`# Shear Mainnet Blink & API QA Report (${baseUrl})\n`);
  console.log(`**Overall:** ${allPassed ? "PASS" : "FAIL"}\n`);
  console.log("| Endpoint | Status | Details |");
  console.log("| :--- | :--- | :--- |");
  for (const r of results) {
    console.log(`| ${r.name} | ${r.passed ? "PASS" : "FAIL"} | ${r.details} |`);
  }

  if (!allPassed) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("[qa:mainnet-blink] Fatal error:", err);
  process.exitCode = 1;
});
