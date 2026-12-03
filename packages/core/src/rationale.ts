import type { PoolRiskEvaluation } from "./engine.js";

export type RationaleSource = "openrouter" | "openai" | "gemini" | "template";

export interface IncidentRationaleResult {
  rationale: string;
  source: RationaleSource;
}

export interface GenerateRationaleOptions {
  useLlm?: boolean;
  openrouterApiKey?: string;
  openrouterModel?: string;
  openaiApiKey?: string;
  geminiApiKey?: string;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
}

function formatUsdCompact(usd: number): string {
  if (usd >= 1_000_000) return `$${(usd / 1_000_000).toFixed(2)}M`;
  if (usd >= 1_000) return `$${(usd / 1_000).toFixed(1)}K`;
  return `$${usd.toFixed(0)}`;
}

/**
 * Deterministic 1–2 sentence incident rationale grounded strictly in evaluation evidence.
 */
export function buildDeterministicRationale(evaluation: PoolRiskEvaluation): string {
  const ev = evaluation.evidence;
  const parts: string[] = [];

  if (ev.lp_removed_pct_5m > 0) {
    parts.push(
      `${formatUsdCompact(ev.lp_removed_usd_5m)} (${ev.lp_removed_pct_5m.toFixed(1)}%) of LP was removed in 5m`
    );
  }
  if (ev.dev_sell_supply_pct_2m > 0) {
    parts.push(`developer/top-10 wallets sold ${ev.dev_sell_supply_pct_2m.toFixed(2)}% of supply in 2m`);
  }
  if (ev.reserve_drop_pct > 0) {
    parts.push(`pool reserve dropped ${ev.reserve_drop_pct.toFixed(1)}%`);
  }
  if (ev.m5_sell_ratio > 0.85) {
    parts.push(`5m sell pressure reached ${(ev.m5_sell_ratio * 100).toFixed(1)}%`);
  }
  if (ev.serial_rug_count >= 3) {
    parts.push(`developer has ${ev.serial_rug_count} prior profitable dead-token exits`);
  }

  const evidenceSummary =
    parts.length > 0 ? parts.join("; ") : "elevated drain velocity signals detected";
  const blockNote = ev.block_number != null ? ` at block ${ev.block_number}` : "";
  const overrideNote = evaluation.instantExitOverride
    ? " (Hard Tripwire A >=30% LP instant EXIT override)"
    : "";

  return `Shear triggered ${evaluation.action} (score ${evaluation.score}/100, primary rule ${evaluation.primaryRule}${overrideNote}) on ${evaluation.dex} pool ${evaluation.poolAddress}${blockNote}: ${evidenceSummary}.`;
}

function buildLlmPrompt(evaluation: PoolRiskEvaluation): string {
  const payload = {
    action: evaluation.action,
    score: evaluation.score,
    primaryRule: evaluation.primaryRule,
    instantExitOverride: evaluation.instantExitOverride,
    dex: evaluation.dex,
    poolAddress: evaluation.poolAddress,
    evidence: evaluation.evidence
  };
  return [
    "Write a concise 1-2 sentence plain-English incident summary for a Solana DeFi alert card.",
    "Use ONLY the numbers and facts in the JSON below. Do not suggest changing the action or score.",
    JSON.stringify(payload)
  ].join("\n");
}

async function fetchWithTimeout(
  fetchFn: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchFn(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Advisory LLM incident rationale writer (Rule 5).
 * Strictly read-only on `evaluation`: never computes scores or alters OK/WARN/EXIT.
 */
export async function generateIncidentRationale(
  evaluation: Readonly<PoolRiskEvaluation>,
  options: GenerateRationaleOptions = {}
): Promise<IncidentRationaleResult> {
  const fallback = buildDeterministicRationale(evaluation);
  if (options.useLlm === false) {
    return { rationale: fallback, source: "template" };
  }

  const fetchFn = options.fetchFn ?? fetch;
  const timeoutMs = options.timeoutMs ?? 4_000;
  const openrouterKey = (options.openrouterApiKey ?? process.env.OPENROUTER_API_KEY ?? "").trim();
  const openrouterModel = (
    options.openrouterModel ??
    process.env.OPENROUTER_MODEL ??
    "nvidia/nemotron-nano-12b-v2-vl:free"
  ).trim();
  const openaiKey = (options.openaiApiKey ?? process.env.OPENAI_API_KEY ?? "").trim();
  const geminiKey = (options.geminiApiKey ?? process.env.GEMINI_API_KEY ?? "").trim();

  if (openrouterKey) {
    try {
      const res = await fetchWithTimeout(
        fetchFn,
        "https://openrouter.ai/api/v1/chat/completions",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${openrouterKey}`,
            "Content-Type": "application/json",
            "HTTP-Referer": process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://shear.incepture.dev",
            "X-Title": "Shear"
          },
          body: JSON.stringify({
            model: openrouterModel,
            temperature: 0.1,
            max_tokens: 120,
            messages: [
              {
                role: "system",
                content:
                  "You write factual 1-2 sentence Solana liquidity-drain incident rationales grounded strictly in provided JSON evidence."
              },
              { role: "user", content: buildLlmPrompt(evaluation) }
            ]
          })
        },
        timeoutMs
      );
      if (res.ok) {
        const json = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const text = json.choices?.[0]?.message?.content?.trim();
        if (text) return { rationale: text, source: "openrouter" };
      }
    } catch {
      // Fall through to OpenAI, Gemini, or deterministic template
    }
  }

  if (openaiKey) {
    try {
      const res = await fetchWithTimeout(
        fetchFn,
        "https://api.openai.com/v1/chat/completions",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${openaiKey}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            model: "gpt-4o-mini",
            temperature: 0.1,
            max_tokens: 120,
            messages: [
              {
                role: "system",
                content:
                  "You write factual 1-2 sentence Solana liquidity-drain incident rationales grounded strictly in provided JSON evidence."
              },
              { role: "user", content: buildLlmPrompt(evaluation) }
            ]
          })
        },
        timeoutMs
      );
      if (res.ok) {
        const json = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const text = json.choices?.[0]?.message?.content?.trim();
        if (text) return { rationale: text, source: "openai" };
      }
    } catch {
      // Fall through to Gemini or deterministic template
    }
  }

  if (geminiKey) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(geminiKey)}`;
      const res = await fetchWithTimeout(
        fetchFn,
        url,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: buildLlmPrompt(evaluation) }] }],
            generationConfig: { temperature: 0.1, maxOutputTokens: 120 }
          })
        },
        timeoutMs
      );
      if (res.ok) {
        const json = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const text = json.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (text) return { rationale: text, source: "gemini" };
      }
    } catch {
      // Fall through to deterministic template
    }
  }

  return { rationale: fallback, source: "template" };
}
