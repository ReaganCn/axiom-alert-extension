# Axiom Token Alert — Chrome Extension

Monitors Axiom (axiom.trade) for new token listings and sends instant Telegram alerts with key metrics.

## What it alerts you on

Each alert includes:
- **Token symbol & name**
- **Token address** (+ direct links to Axiom & Pump.fun)
- **Market Cap**
- **Volume**
- **Holder count**
- **Age** of the token
- **DEX Paid** status
- **Caller** (Twitter handle that called the token)

---

## Installation

### 1. Set up your Telegram bot

1. Open Telegram and message **[@BotFather](https://t.me/BotFather)**
2. Send `/newbot` and follow the prompts
3. Copy the **bot token** it gives you (looks like `123456:ABCdefGH...`)
4. Message **[@userinfobot](https://t.me/userinfobot)** to get your **Chat ID**
5. Start your bot by sending it any message (so it can message you back)

### 2. Load the extension in Chrome

1. Open Chrome and go to `chrome://extensions`
2. Enable **Developer mode** (top-right toggle)
3. Click **Load unpacked**
4. Select this folder (`axiom-alert-extension/`)

### 3. Configure the extension

1. Click the extension icon in your Chrome toolbar
2. Paste your **Telegram Bot Token**
3. Paste your **Chat ID**
4. Click **Test** to verify it works — you should receive a test message
5. Click **Save**

### 4. Start monitoring

1. Navigate to **[axiom.trade](https://axiom.trade)** — any page with a token list (Pulse, New Pairs, etc.)
2. The extension starts watching automatically
3. When a new token card appears, you'll receive a Telegram alert within seconds

---

## How it works

```
axiom.trade page
      │
      ▼
 content.js  ──── MutationObserver watches token card container
      │              New card detected → parse token data
      │
      ▼
background.js ──── Formats Telegram message
      │             Calls Telegram Bot API
      │
      ▼
 Your Telegram 🔔
```

**Key implementation details:**
- Uses `MutationObserver` to watch the virtualised scroll container for DOM changes
- Deduplicates by token address — you'll never get the same token twice per session
- Handles SPA navigation (Axiom is a single-page app)
- All Telegram API calls happen in the background service worker to avoid CORS issues

---

## Files

```
axiom-alert-extension/
├── manifest.json     # Extension config (Manifest V3)
├── content.js        # DOM watcher + token parser
├── background.js     # Telegram sender
├── popup.html        # Settings UI
├── popup.js          # Settings UI logic
├── icon16.png        # Extension icons
├── icon48.png
└── icon128.png
```

---

## Troubleshooting

**Not receiving alerts?**
- Make sure you're on a page with a token list (e.g., axiom.trade → Pulse → New)
- Check the extension is enabled in the popup (green dot = active)
- Open DevTools → Console on the Axiom page and look for `[AxiomAlert]` messages

**Test button returns an error?**
- Double-check your bot token has no extra spaces
- Make sure you've sent the bot at least one message so it can reply to you
- For a group/channel chat ID, the ID must start with `-100`

**Duplicate alerts?**
- Addresses are deduplicated per browser session — reopening the tab clears the seen list
