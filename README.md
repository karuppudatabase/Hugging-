# 📈 NSE 3-Gate Live Stock Scanner & Telegram Alert Bot (Cloudflare Workers)

![System Architecture Diagram](./architecture.png)

A 24/7 **Edge Serverless, Event-Driven & Pipeline** stock screener and automated Telegram alert bot running on **Cloudflare Workers**. Every **1 minute**, it rotates through all **~2,459 NSE equities** (`300 stocks/minute`, completing a full market sweep every **9 minutes**), filters stocks through a strict **3-Gate Flowchart Engine**, and sends clean alerts directly to Telegram without duplicate spam.

---

## 🏗️ System Architecture Overview

* **Edge & Serverless:** Runs on Cloudflare's global edge network (`worker.js`) with zero server management and instant wake-up.
* **Event-Driven Scheduler:** Wakes up every 60 seconds via Cloudflare Cron Trigger (`* * * * *`).
* **Pipes & Filters Pipeline:** Processes 300 stocks/minute sequentially through **Mover Pre-Filter → Gate 1 (Global News) → Gate 2 (-60% to -90% Drawdown) → Gate 3 (+5% to +20% Rebound) → Telegram Bot API**.
* **Zero-Database State Memory:** Uses a pinned Telegram tracker message (`ALERTED_YYYY-MM-DD`) to prevent duplicate alerts on the same trading day.

---

## 🌐 Live Endpoints & Verification URLs

* **Live NSE Stock Screener Webpage:**  
  https://workers.dev
* **Manual 1-Minute Cron & Telegram Test:**  
  https://workers.dev
* **Single-Stock 3-Gate Deep Analysis (Example: `SOLARWORLD`):**  
  https://workers.dev
* **Full NSE Equity Symbols List (`EQUITY_L.csv`):**  
  https://workers.dev
* **Bulk Live Quotes API:**  
  https://workers.dev

---

## ⚙️ How the 3-Gate Workflow Works

1. **Trigger & Ingestion (`* * * * *` Cron):**
   * Fetches all active `EQ` symbols and official company names from NSE `EQUITY_L.csv`.
   * Rotates through **9 slices** (`300 stocks/minute`) automatically using `Math.floor(Date.now() / 60000) % 9`.
2. **Live Data & Pre-Filter:**
   * Fetches live prices via Yahoo Finance in parallel chunks and filters for active movers (`|pct| >= 0.5%`).
   * Reads the pinned `ALERTED_YYYY-MM-DD` message in Telegram to skip stocks already alerted today.
3. **3-Gate Flowchart Filter:**
   * **Gate 1 — Global News Check:** Searches Today & Yesterday RSS news across global financial channels matching either the NSE ticker or official company name, requiring positive catalyst keywords and zero negative keywords.
   * **Gate 2 — Peak-to-Low Drawdown:** Verifies a **-60% to -90%** drop from the stock's All-Time IPO High to its post-peak low.
   * **Gate 3 — Early Rebound:** Verifies a **+5% to +20%** recovery from the post-peak low to the current live price.
4. **Telegram Alert & State Display:**
   * Sends a clean alert **only when all 3 gates pass**, including Nifty 50 context, news channel count, VWAP state, Buy/Sell volume flow (₹ Cr), Relative Volume, 50/200 DMA, 14-Day Wilder RSI, and 52-Week range.

---

## 🚀 Setup & Deployment

1. **Upload Files to GitHub:**
   * Add `worker.js`, `wrangler.toml`, `index.html`, `README.md`, and the architecture diagram image (`architecture.png`).
2. **Configure `wrangler.toml`:**
   ```toml
   name = "hugging"
   main = "worker.js"
   compatibility_date = "2024-12-01"

   [triggers]
   crons = ["* * * * *"]
   ```
3. **Add Encrypted Secrets in Cloudflare Dashboard:**
   * Go to **Workers & Pages → `hugging` → Settings → Variables and Secrets**.
   * Add `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` as **Type: Secret** (encrypted so future Git deploys never overwrite them).
