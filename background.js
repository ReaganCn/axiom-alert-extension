// background.js - Service worker
// 1. Opens the side panel on toolbar click
// 2. Sends Telegram alerts for new tokens
// 3. Forwards token data to the trader server (if trading is enabled)

"use strict";

// ─── Side Panel ───────────────────────────────────────────────────────────────

chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch(console.error);

// ─── Config loader ────────────────────────────────────────────────────────────

function getConfig() {
  return new Promise((resolve) => {
    chrome.storage.sync.get(
      ["botToken", "chatId", "alertsEnabled", "tradeMode", "traderServerUrl", "traderApiSecret"],
      (data) => {
        resolve({
          botToken:         data.botToken         || "",
          chatId:           data.chatId           || "",
          alertsEnabled:    data.alertsEnabled    !== false,
          tradeMode:        data.tradeMode        || "off",
          traderServerUrl:  data.traderServerUrl  || "http://localhost:3001",
          traderApiSecret:  data.traderApiSecret  || "",
        });
      }
    );
  });
}

// ─── Telegram alert ───────────────────────────────────────────────────────────

async function sendTelegramMessage(botToken, chatId, text) {
  const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method:  "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id:                  chatId,
      text,
      parse_mode:               "HTML",
      disable_web_page_preview: true,
    }),
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Telegram API ${res.status}: ${err}`);
  }
  return res.json();
}

function escapeHtml(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function formatTokenMessage(token) {
  const lines = [];
  lines.push("🚨 <b>New Token Alert</b>");
  lines.push("");
  lines.push(`<b>Symbol:</b> ${escapeHtml(token.symbol)}`);
  if (token.name && token.name !== token.symbol) {
    lines.push(`<b>Name:</b> ${escapeHtml(token.name)}`);
  }
  if (token.address) {
    const pumpUrl  = `https://pump.fun/coin/${token.address}`;
    const axiomUrl = `https://axiom.trade/meme/${token.address}`;
    lines.push(`<b>Address:</b> <code>${token.address}</code>`);
    lines.push(`📊 <a href="${axiomUrl}">Axiom</a>  |  🔗 <a href="${pumpUrl}">Pump.fun</a>`);
  }
  lines.push("");
  if (token.marketCap) lines.push(`💰 <b>MC:</b> ${escapeHtml(token.marketCap)}`);
  if (token.volume)    lines.push(`📈 <b>Vol:</b> ${escapeHtml(token.volume)}`);
  if (token.holders)   lines.push(`👥 <b>Holders:</b> ${escapeHtml(token.holders)}`);
  if (token.age)       lines.push(`⏱ <b>Age:</b> ${escapeHtml(token.age)}`);
  if (token.dexPaid)   lines.push(`✅ <b>DEX Paid</b>`);
  if (token.caller) {
    const callerLine = token.callerUrl
      ? `🐦 <b>Caller:</b> <a href="${token.callerUrl}">${escapeHtml(token.caller)}</a>`
      : `🐦 <b>Caller:</b> ${escapeHtml(token.caller)}`;
    lines.push(callerLine);
  }
  if (token.solPriceUsd) {
    lines.push(`💲 <b>SOL:</b> $${token.solPriceUsd}`);
  }
  return lines.join("\n");
}

// ─── Trader server forward ────────────────────────────────────────────────────

async function forwardToTrader(token, config) {
  if (config.tradeMode === "off") return;
  if (!config.traderServerUrl) return;

  // SOL price is required for trade sizing — skip silently if unavailable
  if (!token.solPriceUsd) {
    console.warn("[AxiomAlert] Skipping trade forward: SOL price unavailable");
    return;
  }

  try {
    const res = await fetch(`${config.traderServerUrl}/trade`, {
      method:  "POST",
      headers: {
        "Content-Type":  "application/json",
        "X-API-Secret":  config.traderApiSecret,
      },
      body: JSON.stringify({
        tokenAddress: token.address,
        tokenSymbol:  token.symbol,
        tokenName:    token.name || token.symbol,
        solPriceUsd:  token.solPriceUsd,
        marketCap:    token.marketCap,
        volume:       token.volume,
      }),
    });

    const data = await res.json();

    if (!res.ok) {
      console.error("[AxiomAlert] Trader server error:", data.error || res.status);
      return;
    }

    if (data.skipped) {
      console.log("[AxiomAlert] Trade skipped:", data.reason);
    } else {
      console.log("[AxiomAlert] Trade opened:", data.position?.id, token.symbol);
    }
  } catch (err) {
    console.error("[AxiomAlert] Failed to reach trader server:", err.message);
  }
}

// ─── Message handler ──────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type !== "NEW_TOKEN") return;

  (async () => {
    try {
      const config = await getConfig();

      // 1. Send Telegram token alert (always, if configured)
      if (config.alertsEnabled && config.botToken && config.chatId) {
        const text = formatTokenMessage(message.token);
        await sendTelegramMessage(config.botToken, config.chatId, text);
        console.log("[AxiomAlert] Telegram alert sent for:", message.token.symbol);
      }

      // 2. Forward to trader server (independent of Telegram)
      await forwardToTrader(message.token, config);

    } catch (err) {
      console.error("[AxiomAlert] Message handler error:", err.message);
    }
  })();

  sendResponse({ received: true });
  return true;
});
