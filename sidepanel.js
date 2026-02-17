// sidepanel.js - Logic for the persistent side panel settings UI

(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);

  // ── Element refs — IDs match sidepanel.html exactly ───────────────────────

  // Alerts section
  const botTokenInput   = $("botToken");
  const chatIdInput     = $("chatId");
  const alertsToggle    = $("alertsEnabled");
  const btnSaveAlerts   = $("btnSaveAlerts");       // was: btnSave
  const btnTestTelegram = $("btnTestTelegram");      // was: btnTest
  const alertsStatusMsg = $("alertsStatusMsg");      // was: statusMsg
  const statusDot       = $("statusDot");
  const statusLabel     = $("statusLabel");
  const toggleBotToken  = $("toggleBotToken");

  // Trading section
  const modeButtons       = document.querySelectorAll(".mode-btn");
  const traderUrlInput    = $("traderServerUrl");
  const traderSecretInput = $("traderApiSecret");
  const toggleApiSecret   = $("toggleApiSecret");    // was: toggleTraderSecret
  const btnTestServer     = $("btnTestServer");
  const btnSaveTrading    = $("btnSaveTrading");      // was: btnSaveTrade
  const tradingStatusMsg  = $("tradingStatusMsg");    // was: tradeStatusMsg
  const positionsPanel    = $("positionsPanel");      // the panel itself (has display:none inline)
  const positionsList     = $("positionsList");       // inner list div
  const btnRefreshPositions = $("btnRefreshPositions");

  // Memory section
  const memoryCount    = $("memoryCount");
  const btnClearMemory = $("btnClearMemory");
  const memoryStatusMsg = $("memoryStatusMsg");

  let currentTradeMode = "off";
  let positionsRefreshTimer = null;

  // ── Load all saved config on open ─────────────────────────────────────────

  chrome.storage.sync.get(
    ["botToken", "chatId", "alertsEnabled", "tradeMode", "traderServerUrl", "traderApiSecret"],
    (data) => {
      if (data.botToken) botTokenInput.value = data.botToken;
      if (data.chatId)   chatIdInput.value   = data.chatId;
      alertsToggle.checked = data.alertsEnabled !== false;

      currentTradeMode = data.tradeMode || "off";
      traderUrlInput.value    = data.traderServerUrl  || "http://localhost:3001";
      traderSecretInput.value = data.traderApiSecret  || "";

      updateStatus();
      updateModeButtons(currentTradeMode);
      updatePositionsVisibility();
      if (currentTradeMode !== "off") refreshPositions();
    }
  );

  // ── Alerts: Save ──────────────────────────────────────────────────────────

  btnSaveAlerts.addEventListener("click", () => {
    const botToken = botTokenInput.value.trim();
    const chatId   = chatIdInput.value.trim();
    if (!botToken || !chatId) {
      showAlertsMsg("Bot token and chat ID are both required", "err");
      return;
    }
    chrome.storage.sync.set(
      { botToken, chatId, alertsEnabled: alertsToggle.checked },
      () => { showAlertsMsg("✓ Settings saved", "ok"); updateStatus(); }
    );
  });

  // ── Alerts: Test Telegram ─────────────────────────────────────────────────

  btnTestTelegram.addEventListener("click", async () => {
    const botToken = botTokenInput.value.trim();
    const chatId   = chatIdInput.value.trim();
    if (!botToken || !chatId) {
      showAlertsMsg("Fill in both fields before testing", "err");
      return;
    }
    btnTestTelegram.disabled = true;
    showAlertsMsg("Sending test message…", "ok");
    try {
      const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          text: "✅ <b>Axiom Token Alert</b> is connected!\n\nYou'll receive alerts here when new tokens appear.",
          parse_mode: "HTML",
          disable_web_page_preview: true,
        }),
      });
      if (res.ok) {
        showAlertsMsg("✓ Test message sent!", "ok");
      } else {
        const err = await res.json();
        showAlertsMsg(`Error: ${err.description || res.status}`, "err");
      }
    } catch (e) {
      showAlertsMsg(`Network error: ${e.message}`, "err");
    } finally {
      btnTestTelegram.disabled = false;
    }
  });

  alertsToggle.addEventListener("change", updateStatus);

  toggleBotToken.addEventListener("click", () => {
    const hidden = botTokenInput.type === "password";
    botTokenInput.type = hidden ? "text" : "password";
    toggleBotToken.textContent = hidden ? "🙈" : "👁";
  });

  // ── Trading: Mode buttons ─────────────────────────────────────────────────

  modeButtons.forEach(btn => {
    btn.addEventListener("click", () => {
      const mode = btn.dataset.mode;
      if (mode === "live" && currentTradeMode !== "live") {
        const ok = confirm(
          "⚠️ Live mode will use REAL wallet funds.\n\n" +
          "Make sure your server is running and configured correctly.\n\n" +
          "Are you sure you want to enable Live mode?"
        );
        if (!ok) return;
      }
      currentTradeMode = mode;
      updateModeButtons(mode);
      updatePositionsVisibility();
      chrome.storage.sync.set({ tradeMode: mode });
      showTradingMsg(
        mode === "off"    ? "Trading off — alerts only" :
        mode === "shadow" ? "👻 Shadow mode — simulated trades" :
                            "⚡ Live mode enabled — real trades!",
        "ok"
      );
      if (mode !== "off") refreshPositions();
    });
  });

  function updateModeButtons(mode) {
    modeButtons.forEach(btn => {
      btn.classList.remove("active-off", "active-shadow", "active-live");
      if (btn.dataset.mode === mode) btn.classList.add(`active-${mode}`);
    });
  }

  // positionsPanel already exists in HTML with display:none — show/hide it directly
  function updatePositionsVisibility() {
    positionsPanel.style.display = currentTradeMode !== "off" ? "block" : "none";
    if (currentTradeMode === "off") {
      clearInterval(positionsRefreshTimer);
      positionsRefreshTimer = null;
    } else if (!positionsRefreshTimer) {
      positionsRefreshTimer = setInterval(refreshPositions, 15000);
    }
  }

  // ── Trading: Save server config ───────────────────────────────────────────

  btnSaveTrading.addEventListener("click", () => {
    const url    = traderUrlInput.value.trim();
    const secret = traderSecretInput.value.trim();
    if (!url)    { showTradingMsg("Server URL is required", "err"); return; }
    if (!secret) { showTradingMsg("API Secret is required", "err"); return; }
    chrome.storage.sync.set(
      { traderServerUrl: url, traderApiSecret: secret, tradeMode: currentTradeMode },
      () => showTradingMsg("✓ Trade settings saved", "ok")
    );
  });

  toggleApiSecret.addEventListener("click", () => {
    const hidden = traderSecretInput.type === "password";
    traderSecretInput.type = hidden ? "text" : "password";
    toggleApiSecret.textContent = hidden ? "🙈" : "👁";
  });

  // ── Trading: Ping server ──────────────────────────────────────────────────

  btnTestServer.addEventListener("click", async () => {
    const url    = traderUrlInput.value.trim();
    const secret = traderSecretInput.value.trim();
    if (!url || !secret) { showTradingMsg("Fill in URL and secret first", "err"); return; }
    btnTestServer.disabled = true;
    showTradingMsg("Pinging…", "ok");
    try {
      const res = await fetch(`${url}/health`, {
        headers: { "X-API-Secret": secret }
      });
      if (res.ok) {
        const data = await res.json();
        showTradingMsg(`✓ Online — Mode: ${data.mode} · Up: ${data.uptimeHuman}`, "ok");
        refreshPositions();
      } else {
        showTradingMsg(`Error ${res.status} — check API secret`, "err");
      }
    } catch {
      showTradingMsg("Cannot reach server — is it running?", "err");
    } finally {
      btnTestServer.disabled = false;
    }
  });

  // ── Trading: Positions panel ──────────────────────────────────────────────

  if (btnRefreshPositions) {
    btnRefreshPositions.addEventListener("click", refreshPositions);
  }

  async function refreshPositions() {
    const url    = traderUrlInput.value.trim() || "http://localhost:3001";
    const secret = traderSecretInput.value.trim();
    if (!secret || currentTradeMode === "off") return;
    try {
      const res = await fetch(`${url}/status`, {
        headers: { "X-API-Secret": secret }
      });
      if (!res.ok) { renderPositionsError("Server error " + res.status); return; }
      const data = await res.json();
      renderPositions(data.openPositions || []);
    } catch {
      renderPositionsError("Server offline");
    }
  }

  function renderPositions(positions) {
    if (!positionsList) return;
    if (!positions.length) {
      positionsList.innerHTML = '<div class="positions-empty">No open positions</div>';
      return;
    }
    positionsList.innerHTML = positions.map(p => {
      const ageSec = Math.floor((Date.now() - p.openedAt) / 1000);
      const age    = ageSec < 60 ? `${ageSec}s` : ageSec < 3600 ? `${Math.floor(ageSec/60)}m` : `${Math.floor(ageSec/3600)}h`;
      const pnlStr = p.pnlPercent !== undefined
        ? `${p.pnlPercent >= 0 ? "+" : ""}${p.pnlPercent.toFixed(1)}%` : "—";
      const pnlCls = p.pnlPercent === undefined ? "" : p.pnlPercent >= 0 ? "pos" : "neg";
      return `
        <div class="position-row">
          <div>
            <div class="position-symbol">${esc(p.tokenSymbol)}</div>
            <div class="position-mode">${p.mode === "shadow" ? "👻" : "⚡"} · $${(p.usdValueAtEntry||0).toFixed(2)}</div>
          </div>
          <div style="text-align:right;">
            <div class="position-pnl ${pnlCls}">${pnlStr}</div>
            <div class="position-age">${age}</div>
          </div>
        </div>`;
    }).join("");
  }

  function renderPositionsError(msg) {
    if (!positionsList) return;
    positionsList.innerHTML = `<div class="positions-error">⚠ ${msg}</div>`;
  }

  // ── Memory ────────────────────────────────────────────────────────────────

  function refreshMemoryCount() {
    chrome.storage.local.get("seenAddresses", (result) => {
      const count = Array.isArray(result.seenAddresses) ? result.seenAddresses.length : 0;
      memoryCount.textContent = `${count} token${count === 1 ? "" : "s"} remembered`;
    });
  }

  btnClearMemory.addEventListener("click", () => {
    chrome.storage.local.remove("seenAddresses", () => {
      refreshMemoryCount();
      if (memoryStatusMsg) {
        memoryStatusMsg.textContent = "✓ Memory cleared";
        memoryStatusMsg.className = "status-msg ok";
        setTimeout(() => { memoryStatusMsg.className = "status-msg"; }, 4000);
      }
    });
  });

  refreshMemoryCount();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.seenAddresses) refreshMemoryCount();
  });

  // ── Helpers ───────────────────────────────────────────────────────────────

  function showAlertsMsg(text, type) {
    alertsStatusMsg.textContent = text;
    alertsStatusMsg.className   = `status-msg ${type}`;
    clearTimeout(alertsStatusMsg._t);
    alertsStatusMsg._t = setTimeout(() => { alertsStatusMsg.className = "status-msg"; }, 4000);
  }

  function showTradingMsg(text, type) {
    tradingStatusMsg.textContent = text;
    tradingStatusMsg.className   = `status-msg ${type}`;
    clearTimeout(tradingStatusMsg._t);
    tradingStatusMsg._t = setTimeout(() => { tradingStatusMsg.className = "status-msg"; }, 4000);
  }

  function updateStatus() {
    const hasConfig = botTokenInput.value.trim() && chatIdInput.value.trim();
    const enabled   = alertsToggle.checked;
    if (!enabled) {
      statusDot.className     = "status-dot";
      statusLabel.textContent = "Paused";
    } else if (hasConfig) {
      statusDot.className     = "status-dot active";
      statusLabel.textContent = "Active";
    } else {
      statusDot.className     = "status-dot error";
      statusLabel.textContent = "Not configured";
    }
  }

  function esc(str) {
    return String(str || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

})();
