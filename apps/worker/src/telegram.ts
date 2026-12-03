import type { RiskSignalEvent } from "./event-bus.js";

export interface TelegramAlertOptions {
  botToken?: string;
  chatId?: string;
  appUrl?: string;
  fetchFn?: typeof fetch;
}

export interface TelegramAlertResult {
  sent: boolean;
  reason?: string;
  blinkUrl: string;
  messageText: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function buildBlinkUrl(poolAddress: string, appUrl?: string): string {
  const base = (
    appUrl ??
    process.env.NEXT_PUBLIC_APP_URL ??
    "http://localhost:3000"
  )
    .trim()
    .replace(/\/+$/, "");
  const actionUrl = `${base}/api/actions/exit/${encodeURIComponent(poolAddress)}`;
  return `https://dial.to/?action=solana-action:${encodeURIComponent(actionUrl)}`;
}

export function formatTelegramAlert(signal: RiskSignalEvent, blinkUrl: string): string {
  const emoji = signal.action === "EXIT" ? "🚨" : "⚠️";
  const header = `${emoji} <b>Shear ${escapeHtml(signal.action)} Alert</b> (Score ${signal.score}/100)`;
  const lines = [
    header,
    `<b>Pool:</b> <code>${escapeHtml(signal.poolAddress)}</code> (${escapeHtml(signal.dex)})`,
    `<b>Primary Rule:</b> <code>${escapeHtml(signal.primaryRule)}</code>`,
    `<b>Rationale:</b> ${escapeHtml(signal.rationale)}`,
    `<b>Receipt SHA-256:</b> <code>${escapeHtml(signal.receiptHash.slice(0, 16))}...</code>`,
    ``,
    `<a href="${escapeHtml(blinkUrl)}">⚡ 1-Tap Solana Blink Emergency Exit</a>`
  ];
  return lines.join("\n");
}

export async function sendTelegramAlert(
  signal: RiskSignalEvent,
  options: TelegramAlertOptions = {}
): Promise<TelegramAlertResult> {
  const blinkUrl = buildBlinkUrl(signal.poolAddress, options.appUrl);
  const messageText = formatTelegramAlert(signal, blinkUrl);

  const token = (options.botToken ?? process.env.TELEGRAM_BOT_TOKEN ?? "").trim();
  const chatId = (options.chatId ?? process.env.TELEGRAM_CHAT_ID ?? "").trim();

  if (!token || !chatId) {
    return {
      sent: false,
      reason: "missing_config",
      blinkUrl,
      messageText
    };
  }

  const fetchFn = options.fetchFn ?? fetch;
  try {
    const res = await fetchFn(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: messageText,
        parse_mode: "HTML",
        disable_web_page_preview: true
      })
    });

    if (!res.ok) {
      return {
        sent: false,
        reason: `telegram_http_${res.status}`,
        blinkUrl,
        messageText
      };
    }

    return { sent: true, blinkUrl, messageText };
  } catch (err) {
    return {
      sent: false,
      reason: err instanceof Error ? err.message : "telegram_network_error",
      blinkUrl,
      messageText
    };
  }
}
