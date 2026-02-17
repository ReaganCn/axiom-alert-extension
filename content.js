// content.js - Runs on axiom.trade pages
// Monitors the token list for new entries and sends Telegram alerts.
// Seen addresses are persisted to chrome.storage.local so refreshing the page
// never re-sends tokens that have already been alerted on.

(function () {
  "use strict";

  const seenAddresses = new Set();
  let storageReady = false;

  let observer = null;
  let scanTimer = null;
  let initAttempts = 0;
  const MAX_INIT_ATTEMPTS = 40;
  const STORAGE_KEY = "seenAddresses";

  // ─── Persistent storage helpers ────────────────────────────────────────────

  function loadSeenAddresses(cb) {
    chrome.storage.local.get(STORAGE_KEY, (result) => {
      const saved = result[STORAGE_KEY];
      if (Array.isArray(saved)) {
        saved.forEach((addr) => seenAddresses.add(addr));
      }
      console.log(`[AxiomAlert] Loaded ${seenAddresses.size} seen addresses from storage`);
      storageReady = true;
      cb();
    });
  }

  function saveSeenAddresses() {
    chrome.storage.local.set({ [STORAGE_KEY]: Array.from(seenAddresses) });
  }

  // ─── SOL price scraper ─────────────────────────────────────────────────────
  // Reads the SOL price from the Axiom header ticker.
  // Looks for <img alt="SOL"> → parent <button> → sibling <span> with "$XX.XX"

  function scrapeSolPrice() {
    try {
      const solImg = document.querySelector('img[alt="SOL"]');
      if (!solImg) return null;

      const btn = solImg.closest("button");
      if (!btn) return null;

      const priceSpan = btn.querySelector("span");
      if (!priceSpan) return null;

      const text = priceSpan.textContent.trim().replace(/[$,]/g, "");
      const price = parseFloat(text);
      return isNaN(price) ? null : price;
    } catch {
      return null;
    }
  }

  // ─── Token Parser ──────────────────────────────────────────────────────────

  function parseTokenCard(cardEl) {
    try {
      const token = {};

      // ── Address ───────────────────────────────────────────────────────────
      const pumpLink = cardEl.querySelector('a[href*="pump.fun/coin/"]');
      if (pumpLink) {
        const match = pumpLink.getAttribute("href").match(/\/coin\/([A-Za-z0-9]+)/);
        if (match) token.address = match[1];
      }

      if (!token.address) {
        const img = cardEl.querySelector('img[src*="axiomtrading"]');
        if (img) {
          const match = img.getAttribute("src").match(/\/([A-Za-z0-9]{32,})\./);
          if (match) token.address = match[1];
        }
      }

      if (!token.address) return null;

      // ── Symbol & Name ─────────────────────────────────────────────────────
      const symbolEl = cardEl.querySelector('div[style*="max-width: calc(120px)"]');
      token.symbol = symbolEl ? symbolEl.textContent.trim() : "?";

      const nameEl = cardEl.querySelector('div[style*="max-width: calc(48px)"]');
      token.name = nameEl ? nameEl.textContent.trim() : token.symbol;

      // ── Market Cap ────────────────────────────────────────────────────────
      const mcLabel = Array.from(cardEl.querySelectorAll("span")).find(
        (s) => s.textContent.trim() === "MC"
      );
      if (mcLabel) {
        const mcValueEl = mcLabel.parentElement?.querySelector("span:not(.text-textTertiary)");
        token.marketCap = mcValueEl ? mcValueEl.textContent.trim() : "?";
      }

      // ── Volume ────────────────────────────────────────────────────────────
      const vLabel = Array.from(cardEl.querySelectorAll("span")).find(
        (s) => s.textContent.trim() === "V"
      );
      if (vLabel) {
        const vValueEl = vLabel.parentElement?.querySelector("span.text-textPrimary");
        token.volume = vValueEl ? vValueEl.textContent.trim() : "?";
      }

      // ── Holders ───────────────────────────────────────────────────────────
      const groupIcon = cardEl.querySelector("i.ri-group-line");
      if (groupIcon) {
        token.holders = groupIcon.nextElementSibling?.textContent.trim() ?? "?";
      }

      // ── Dex Paid ──────────────────────────────────────────────────────────
      const dexPaidIcon = cardEl.querySelector("i.icon-dex-paid");
      const paidSpan = Array.from(cardEl.querySelectorAll("span")).find(
        (s) => s.textContent.trim() === "Paid"
      );
      token.dexPaid = !!(dexPaidIcon || paidSpan);

      // ── Caller ────────────────────────────────────────────────────────────
      const callerLink = cardEl.querySelector("a[class*='IBM_Plex_Sans']");
      if (callerLink) {
        token.caller    = callerLink.textContent.trim();
        token.callerUrl = callerLink.getAttribute("href") || "";
      }

      // ── Age ───────────────────────────────────────────────────────────────
      const ageEl = cardEl.querySelector("span.text-primaryGreen");
      if (ageEl) {
        const txt = ageEl.textContent.trim();
        if (/^\d+[smhd]$/.test(txt)) token.age = txt;
      }

      return token;
    } catch (err) {
      console.warn("[AxiomAlert] parseTokenCard error:", err);
      return null;
    }
  }


  // ─── SOL Price Scraper ─────────────────────────────────────────────────────

  // Reads the live SOL price from the Axiom header price bar.
  // Looks for <img alt="SOL"> → parent button → span with "$XX.XX" text.
  function scrapeSolPrice() {
    try {
      const solImg = document.querySelector('img[alt="SOL"]')
      if (!solImg) return null
      const btn = solImg.closest('button')
      if (!btn) return null
      const span = btn.querySelector('span')
      if (!span) return null
      const text = span.textContent.trim().replace('$', '').replace(/,/g, '')
      const price = parseFloat(text)
      return isNaN(price) ? null : price
    } catch {
      return null
    }
  }

  // ─── Scan ──────────────────────────────────────────────────────────────────

  function scheduleScan(innerContainer) {
    if (!storageReady) return;
    clearTimeout(scanTimer);
    scanTimer = setTimeout(() => scanContainer(innerContainer), 120);
  }

  function scanContainer(innerContainer) {
    const slots = innerContainer.querySelectorAll(
      ':scope > div[style*="position: absolute"]'
    );

    for (const slot of slots) {
      const token = parseTokenCard(slot);
      if (!token || !token.address) continue;
      if (seenAddresses.has(token.address)) continue;

      seenAddresses.add(token.address);
      saveSeenAddresses();

      // Attach current SOL price at detection time
      token.solPriceUsd = scrapeSolPrice();

      console.log("[AxiomAlert] New token:", token.symbol, token.address,
        token.solPriceUsd ? `| SOL $${token.solPriceUsd}` : "| SOL price unavailable");

      chrome.runtime.sendMessage({ type: "NEW_TOKEN", token });
    }
  }

  // ─── Find containers ───────────────────────────────────────────────────────

  function findInnerContainer() {
    for (const el of document.querySelectorAll('div[style*="position: relative"]')) {
      const style = el.getAttribute("style") || "";
      if (
        style.includes("width: 100%") &&
        el.querySelectorAll(':scope > div[style*="position: absolute"]').length >= 2
      ) {
        return el;
      }
    }
    return null;
  }

  function findScrollParent(el) {
    let node = el.parentElement;
    while (node && node !== document.body) {
      const oy = window.getComputedStyle(node).overflowY;
      if (oy === "auto" || oy === "scroll") return node;
      node = node.parentElement;
    }
    return el;
  }

  // ─── Observer setup ────────────────────────────────────────────────────────

  function startObserver() {
    const innerContainer = findInnerContainer();
    if (!innerContainer) return false;

    const watchTarget = findScrollParent(innerContainer);

    if (observer) observer.disconnect();

    scanContainer(innerContainer);

    observer = new MutationObserver(() => scheduleScan(innerContainer));

    observer.observe(watchTarget, {
      childList:     true,
      subtree:       true,
      attributes:    true,
      characterData: true,
    });

    console.log("[AxiomAlert] Observer active on", watchTarget.tagName, watchTarget.className.slice(0, 60));
    return true;
  }

  // ─── Init with retry ───────────────────────────────────────────────────────

  function tryInit() {
    if (startObserver()) return;
    initAttempts++;
    if (initAttempts < MAX_INIT_ATTEMPTS) {
      setTimeout(tryInit, 750);
    } else {
      console.warn("[AxiomAlert] Could not find token list. Is the list visible on this page?");
    }
  }

  // ─── SPA navigation ────────────────────────────────────────────────────────

  let lastUrl = location.href;

  new MutationObserver(() => {
    if (location.href === lastUrl) return;
    lastUrl = location.href;
    console.log("[AxiomAlert] URL changed, re-initialising observer...");
    if (observer) { observer.disconnect(); observer = null; }
    initAttempts = 0;
    setTimeout(tryInit, 2000);
  }).observe(document.body, { childList: true, subtree: true });

  loadSeenAddresses(() => tryInit());
})();
