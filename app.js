const DEFAULT_TG_TOKEN = "__TELEGRAM_BOT_TOKEN__";
const DEFAULT_TG_CHAT_ID = "__TELEGRAM_CHAT_ID__";
const SYM_CACHE_KEY = "nse_screener_all_symbols_v3";

const SEED_SYMBOLS = [
  "RELIANCE", "TCS", "HDFCBANK", "ICICIBANK", "BHARTIARTL", "SBIN", "INFY",
  "LICI", "ITC", "HINDUNILVR", "LT", "BAJFINANCE", "HCLTECH", "MARUTI",
  "SUNPHARMA", "ADANIENT", "KOTAKBANK", "TITAN", "ONGC", "TATAMOTORS",
  "NTPC", "AXISBANK", "DMART", "ADANIPORTS", "ULTRACEMCO", "WIPRO",
  "BAJAJFINSV", "COALINDIA", "POWERGRID", "NESTLEIND", "M&M", "JSWSTEEL",
  "TATASTEEL", "IOC", "GRASIM", "TECHM", "HINDALCO", "BEL", "HAL", "VBL",
  "TRENT", "ZOMATO", "JIOFIN", "DLF", "SIEMENS", "PIDILITIND", "SBILIFE",
  "HDFCLIFE", "BAJAJ-AUTO", "EICHERMOT", "DRREDDY", "CIPLA", "APOLLOHOSP",
  "DIVISLAB", "BPCL", "HEROMOTOCO", "BRITANNIA", "INDUSINDBK", "SHRIRAMFIN",
  "TATACONSUM", "ADANIPOWER", "ADANIGREEN", "IRFC", "RVNL", "PFC", "RECLTD",
  "GAIL", "CHOLAFIN", "BANKBARODA", "PNB", "CANBK", "UNIONBANK", "IDFCFIRSTB",
  "SUZLON", "YESBANK", "IDEA", "NHPC", "SJVN", "NBCC", "HUDCO", "MRF"
];

let allSymbols = [...SEED_SYMBOLS];
let stockMap = {};
let batchCursor = 0;
let isScanning = false;

let minPrice = 0;
let maxPrice = Infinity;
let dirFilter = "all";
let sortCol = "diff";
let sortAsc = false;

const loadedCountEl = document.getElementById("loadedCount");
const totalAvailableCountEl = document.getElementById("totalAvailableCount");
const moverBannerEl = document.getElementById("moverBanner");
const searchInput = document.getElementById("searchInput");
const minPriceInput = document.getElementById("minPriceInput");
const maxPriceInput = document.getElementById("maxPriceInput");
const screenerBody = document.getElementById("screenerBody");
const matchingCountEl = document.getElementById("matchingCount");
const nextStartNumEl = document.getElementById("nextStartNum");
const countAllEl = document.getElementById("countAll");
const countHighEl = document.getElementById("countHigh");
const countLowEl = document.getElementById("countLow");

function getCreds() {
  return {
    token: DEFAULT_TG_TOKEN.startsWith("__") ? "" : DEFAULT_TG_TOKEN.trim(),
    chatId: DEFAULT_TG_CHAT_ID.startsWith("__") ? "" : DEFAULT_TG_CHAT_ID.trim()
  };
}

// Replace "hugging.YOUR-SUBDOMAIN.workers.dev" with your actual Cloudflare Worker domain from Overview
const CF_WORKER_HOST = "hugging.karuppasamyvadivelsvbt1234.workers.dev";

async function fetchTextViaProxy(targetUrl) {
  const isCf = window.location.hostname.endsWith("workers.dev");
  const proxyEndpoint = isCf
    ? "/api/proxy?url=" + encodeURIComponent(targetUrl)
    : "https://" + CF_WORKER_HOST + "/api/proxy?url=" + encodeURIComponent(targetUrl);

  const res = await fetch(proxyEndpoint);
  if (!res.ok) throw new Error("Proxy error " + res.status);
  return await res.text();
}



  for (const ep of endpoints) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7000);
      const res = await fetch(ep.url, { signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) continue;

      if (ep.wrapped) {
        const json = await res.json();
        if (json && json.contents) return json.contents;
      } else {
        const txt = await res.text();
        if (txt && txt.length > 50) return txt;
      }
    } catch (e) {}
  }
  throw new Error("Proxy timeout");
}

async function sendTelegram(htmlText) {
  const { token, chatId } = getCreds();
  if (!token || !chatId) {
    alert("Telegram secrets not injected. Check TELEGRAM_BOT_TOKEN & TELEGRAM_CHAT_ID in GitHub Secrets.");
    return false;
  }
  const host = ["api", "telegram", "org"].join(".");
  const res = await fetch(`https://${host}/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text: htmlText,
      parse_mode: "HTML",
      disable_web_page_preview: true
    })
  });
  const data = await res.json();
  return Boolean(data.ok);
}

async function loadAllNseSymbols() {
  totalAvailableCountEl.textContent = allSymbols.length;
  try {
    const cached = JSON.parse(localStorage.getItem(SYM_CACHE_KEY) || "null");
    if (cached && cached.symbols?.length > 500 && Date.now() - cached.time < 86400000) {
      allSymbols = cached.symbols;
      totalAvailableCountEl.textContent = allSymbols.length;
      return;
    }
  } catch (e) {}

  const nseHost = ["nsearchives", "nseindia", "com"].join(".");
  const csvUrl = `https://${nseHost}/content/equities/EQUITY_L.csv`;

  try {
    const text = await fetchTextViaProxy(csvUrl);
    if (text && text.includes("SYMBOL")) {
      const lines = text.split(/\r?\n/);
      const parsed = [];
      for (let i = 1; i < lines.length; i++) {
        const cols = lines[i].split(",");
        const sym = (cols[0] || "").trim().toUpperCase();
        const ser = (cols[2] || "").trim().toUpperCase();
        if (sym && ser === "EQ") parsed.push(sym);
      }
      if (parsed.length > 500) {
        allSymbols = [...new Set(parsed)].sort();
        localStorage.setItem(SYM_CACHE_KEY, JSON.stringify({ time: Date.now(), symbols: allSymbols }));
        totalAvailableCountEl.textContent = allSymbols.length;
      }
    }
  } catch (e) {}
}

// Primary: Google Finance Live NSE Quote | Fallback: Yahoo Finance v8 Chart
async function fetchQuote(sym) {
  // 1. Google Finance Quote Page (Works 24/7 with live price & previous close)
  try {
    const gHost = ["www", "google", "com"].join(".");
    const gUrl = `https://${gHost}/finance/quote/${encodeURIComponent(sym)}:NSE`;
    const html = await fetchTextViaProxy(gUrl);

    const priceMatch = html.match(/data-last-price="([0-9.,]+)"/);
    if (priceMatch) {
      const price = parseFloat(priceMatch[1].replace(/,/g, ""));
      if (price > 0) {
        const prevMatch = html.match(/Previous close<\/div>[\s\S]{0,180}?>₹?([0-9.,]+)</i);
        const prev = prevMatch ? parseFloat(prevMatch[1].replace(/,/g, "")) : price;

        const rangeMatch = html.match(/Day range<\/div>[\s\S]{0,220}?>₹?([0-9.,]+)\s*-\s*₹?([0-9.,]+)</i);
        const low = rangeMatch ? Math.min(parseFloat(rangeMatch[1].replace(/,/g, "")), price) : price;
        const high = rangeMatch ? Math.max(parseFloat(rangeMatch[2].replace(/,/g, "")), price) : price;

        const diff = price - prev;
        const pct = prev > 0 ? (diff / prev) * 100 : 0;

        return {
          symbol: sym,
          price,
          diff,
          pct,
          high,
          low,
          highCurr: Math.max(0, high - price),
          currLow: Math.max(0, price - low)
        };
      }
    }
  } catch (e) {}

  // 2. Yahoo Finance Fallback
  try {
    const yHost = ["query2", "finance", "yahoo", "com"].join(".");
    const yUrl = `https://${yHost}/v8/finance/chart/${encodeURIComponent(sym)}.NS?interval=1d&range=2d`;
    const raw = await fetchTextViaProxy(yUrl);
    const json = JSON.parse(raw);
    const result = json?.chart?.result?.[0];
    const meta = result?.meta || {};
    const quote = result?.indicators?.quote?.[0] || {};

    const price = Number(meta.regularMarketPrice || 0);
    if (price > 0) {
      const prev = Number(meta.chartPreviousClose || meta.previousClose || price);
      const highs = (quote.high || []).filter(v => typeof v === "number");
      const lows = (quote.low || []).filter(v => typeof v === "number");
      const high = Math.max(highs.length ? highs[highs.length - 1] : price, price);
      const low = Math.min(lows.length ? lows[lows.length - 1] : price, price);
      const diff = price - prev;
      const pct = prev > 0 ? (diff / prev) * 100 : 0;

      return {
        symbol: sym,
        price,
        diff,
        pct,
        high,
        low,
        highCurr: Math.max(0, high - price),
        currLow: Math.max(0, price - low)
      };
    }
  } catch (e) {}

  return null;
}

function renderTable() {
  const query = searchInput.value.trim().toUpperCase();
  const priceFiltered = Object.values(stockMap).filter(s => {
    if (query && !s.symbol.includes(query)) return false;
    if (s.price < minPrice || s.price > maxPrice) return false;
    return true;
  });

  const highList = priceFiltered.filter(s => s.diff > 0);
  const lowList = priceFiltered.filter(s => s.diff < 0);

  countAllEl.textContent = priceFiltered.length;
  countHighEl.textContent = highList.length;
  countLowEl.textContent = lowList.length;

  let finalRows = priceFiltered;
  if (dirFilter === "high") finalRows = highList;
  if (dirFilter === "low") finalRows = lowList;

  finalRows.sort((a, b) => {
    const valA = a[sortCol];
    const valB = b[sortCol];
    if (typeof valA === "string") {
      return sortAsc ? valA.localeCompare(valB) : valB.localeCompare(valA);
    }
    return sortAsc ? valA - valB : valB - valA;
  });

  matchingCountEl.textContent = finalRows.length;

  if (!finalRows.length) {
    screenerBody.innerHTML = `<tr><td colspan="5" class="empty-row">Waiting for live stock quotes...</td></tr>`;
    return;
  }

  screenerBody.innerHTML = finalRows
    .map(s => {
      const cls = s.diff > 0 ? "pos" : s.diff < 0 ? "neg" : "";
      const sign = s.diff > 0 ? "+" : "";
      return `
        <tr>
          <td><strong>${s.symbol}</strong></td>
          <td>₹${s.price.toFixed(2)}</td>
          <td class="${cls}">${sign}₹${s.diff.toFixed(2)} (${sign}${s.pct.toFixed(2)}%)</td>
          <td>₹${s.highCurr.toFixed(2)}</td>
          <td>₹${s.currLow.toFixed(2)}</td>
        </tr>
      `;
    })
    .join("");
}

async function scanNextBatch(batchSize = 30) {
  if (isScanning) return;
  isScanning = true;

  const startNum = (batchCursor % allSymbols.length) + 1;
  const endNum = Math.min(startNum + batchSize - 1, allSymbols.length);
  const nextNum = (endNum % allSymbols.length) + 1;
  nextStartNumEl.textContent = nextNum;

  const batch = [];
  for (let i = 0; i < batchSize; i++) {
    batch.push(allSymbols[batchCursor % allSymbols.length]);
    batchCursor++;
  }

  let completedInBatch = 0;
  for (let i = 0; i < batch.length; i += 5) {
        const slice = batch.slice(i, i + 5);
    const currentEnd = Math.min(startNum + i + slice.length - 1, endNum);
    moverBannerEl.textContent = `⏳ Fetching current ${startNum}–${currentEnd} (${completedInBatch}/${batch.length} done) • Next batch: #${nextNum}...`;

    await Promise.all(
      slice.map(async sym => {
        try {
          const item = await fetchQuote(sym);
          if (item) stockMap[sym] = item;
        } catch (e) {}
        completedInBatch++;
      })
    );

    loadedCountEl.textContent = Object.keys(stockMap).length;
    renderTable();
  }

  const allLoaded = Object.values(stockMap);
  const movers = allLoaded.filter(s => Math.abs(s.pct) >= 5 && Math.abs(s.pct) <= 7);
  if (movers.length > 0) {
    const preview = movers
      .slice(0, 4)
      .map(m => `${m.symbol} (${m.pct >= 0 ? "+" : ""}${m.pct.toFixed(2)}%)`)
      .join(", ");
    moverBannerEl.textContent = `✅ Completed ${startNum}–${endNum} • Next: #${nextNum} | 🔥 5%–7% Movers: ${preview}`;
  } else {
    moverBannerEl.textContent = `✅ Completed ${startNum}–${endNum} (${allLoaded.length} live) • Next batch starts at #${nextNum}`;
  }

  isScanning = false;
}

let searchTimer = null;
searchInput.oninput = () => {
  renderTable();
  clearTimeout(searchTimer);
  const q = searchInput.value.trim().toUpperCase();
  if (q.length >= 2) {
    searchTimer = setTimeout(async () => {
      const matches = allSymbols.filter(s => s.includes(q) && !stockMap[s]).slice(0, 8);
      if (matches.length > 0) {
        moverBannerEl.textContent = `🔍 Fetching live quote for "${q}"...`;
        await Promise.all(
          matches.map(async sym => {
            try {
              const item = await fetchQuote(sym);
              if (item) stockMap[sym] = item;
            } catch (e) {}
          })
        );
        loadedCountEl.textContent = Object.keys(stockMap).length;
        renderTable();
      }
    }, 350);
  }
};

document.querySelectorAll(".pill").forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll(".pill").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    minPrice = Number(btn.dataset.min);
    maxPrice = Number(btn.dataset.max);
    minPriceInput.value = "";
    maxPriceInput.value = "";
    renderTable();
  };
});

function applyCustomRange() {
  const customMin = Number(minPriceInput.value);
  const customMax = Number(maxPriceInput.value);
  if (minPriceInput.value !== "" || maxPriceInput.value !== "") {
    document.querySelectorAll(".pill").forEach(b => b.classList.remove("active"));
    minPrice = minPriceInput.value !== "" ? customMin : 0;
    maxPrice = maxPriceInput.value !== "" ? customMax : Infinity;
    renderTable();
  }
}
minPriceInput.oninput = applyCustomRange;
maxPriceInput.oninput = applyCustomRange;

document.querySelectorAll(".dir-btn").forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll(".dir-btn").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    dirFilter = btn.dataset.dir;
    renderTable();
  };
});

document.querySelectorAll("th[data-sort]").forEach(th => {
  th.onclick = () => {
    const col = th.dataset.sort;
    if (sortCol === col) {
      sortAsc = !sortAsc;
    } else {
      sortCol = col;
      sortAsc = col === "symbol";
    }
    renderTable();
  };
});

document.getElementById("refreshBtn").onclick = () => scanNextBatch(30);

document.getElementById("exportBtn").onclick = () => {
  const rows = Object.values(stockMap).map(s => ({
    Symbol: s.symbol,
    "Live Price (INR)": Number(s.price.toFixed(2)),
    "Value Diff": Number(s.diff.toFixed(2)),
    "Change (%)": Number(s.pct.toFixed(2)),
    "High - Curr": Number(s.highCurr.toFixed(2)),
    "Curr - Low": Number(s.currLow.toFixed(2))
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "NSE All Stocks");
  XLSX.writeFile(wb, "NSE_All_Stocks_Screener.xlsx");
};

document.getElementById("sendTgBtn").onclick = async () => {
  const movers = Object.values(stockMap).filter(s => Math.abs(s.pct) >= 5 && Math.abs(s.pct) <= 7);
  const list = movers.length ? movers : Object.values(stockMap).slice(0, 15);
  if (!list.length) return alert("Wait a few seconds for stocks to load first.");
  const lines = list.map(
    s => `${s.pct >= 0 ? "🟢" : "🔴"} <b>${s.symbol}</b>: ₹${s.price.toFixed(2)} (${s.pct >= 0 ? "+" : ""}${s.pct.toFixed(2)}%)`
  );
  const ok = await sendTelegram(`📊 <b>NSE All Stocks Screener</b>\n\n` + lines.join("\n"));
  alert(ok ? "Alert sent to Telegram!" : "Failed to send alert.");
};

document.getElementById("openNewsBtn").onclick = async () => {
  const modal = document.getElementById("newsModal");
  const newsList = document.getElementById("newsList");
  modal.classList.remove("hidden");
  newsList.innerHTML = "Loading latest NSE market headlines...";

  try {
    const gHost = ["news", "google", "com"].join(".");
    const rssUrl = `https://${gHost}/rss/search?q=${encodeURIComponent("NSE stock market India when:1d")}&hl=en-IN&gl=IN&ceid=IN:en`;
    const xmlText = await fetchTextViaProxy(rssUrl);
    const doc = new DOMParser().parseFromString(xmlText, "text/xml");
    const items = Array.from(doc.querySelectorAll("item")).slice(0, 15);

    newsList.innerHTML = items.length
      ? items
          .map(it => {
            const title = it.querySelector("title")?.textContent || "";
            const link = it.querySelector("link")?.textContent || "#";
            const pub = it.querySelector("pubDate")?.textContent || "";
            return `<div class="news-item"><a href="${link}" target="_blank" rel="noopener">${title}</a><div style="color:#64748b;font-size:0.75rem;margin-top:2px;">${pub}</div></div>`;
          })
          .join("")
      : "No recent headlines found.";
  } catch (e) {
    newsList.innerHTML = "Could not load news feed right now.";
  }
};

document.getElementById("closeNewsBtn").onclick = () => {
  document.getElementById("newsModal").classList.add("hidden");
};

(async () => {
  await loadAllNseSymbols();
  await scanNextBatch(30);
  setInterval(() => scanNextBatch(30), 60000);
})();

