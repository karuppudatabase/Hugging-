const WATCHLIST_KEY = "free_nse_watchlist_v1";
const ALL_NSE_CACHE_KEY = "free_all_nse_symbols_v1";
const TG_TOKEN_KEY = "free_nse_tg_token_v1";
const TG_CHAT_KEY = "free_nse_tg_chat_v1";

// Automatically injected by GitHub Actions from your repository secrets
const DEFAULT_TG_TOKEN = "__TELEGRAM_BOT_TOKEN__";
const DEFAULT_TG_CHAT_ID = "__TELEGRAM_CHAT_ID__";

const FALLBACK_NSE_SYMBOLS = [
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
  "GAIL", "CHOLAFIN", "BANKBARODA", "PNB", "CANBK", "UNIONBANK", "IDFCFIRSTB"
];

let allNseSymbols = [...FALLBACK_NSE_SYMBOLS];
let watchlist = JSON.parse(localStorage.getItem(WATCHLIST_KEY) || "null") || [
  "RELIANCE", "TCS", "HDFCBANK", "INFY", "ICICIBANK", "SBIN"
];
let priceCache = {};

const tgTokenInput = document.getElementById("tgTokenInput");
const tgChatIdInput = document.getElementById("tgChatIdInput");
const symbolInput = document.getElementById("symbolInput");
const allNseSymbolsList = document.getElementById("allNseSymbolsList");
const searchInput = document.getElementById("searchInput");
const watchlistBody = document.getElementById("watchlistBody");
const statusText = document.getElementById("statusText");
const countBadge = document.getElementById("countBadge");
const activityLog = document.getElementById("activityLog");

function logActivity(msg) {
  const ts = new Date().toLocaleTimeString();
  activityLog.textContent = `[${ts}] ${msg}\n` + activityLog.textContent;
}

function getActiveTelegramCreds() {
  const savedToken = (localStorage.getItem(TG_TOKEN_KEY) || "").trim();
  const savedChat = (localStorage.getItem(TG_CHAT_KEY) || "").trim();
  const injectedToken = DEFAULT_TG_TOKEN.startsWith("__") ? "" : DEFAULT_TG_TOKEN.trim();
  const injectedChat = DEFAULT_TG_CHAT_ID.startsWith("__") ? "" : DEFAULT_TG_CHAT_ID.trim();

  return {
    token: savedToken || injectedToken,
    chatId: savedChat || injectedChat
  };
}

function updateBadges() {
  countBadge.textContent = `${watchlist.length} Watchlist • ${allNseSymbols.length} NSE Available`;
}

function populateNseDatalist(symbols) {
  allNseSymbolsList.innerHTML = symbols
    .map(sym => `<option value="${sym}"></option>`)
    .join("");
  updateBadges();
}

function saveWatchlist() {
  watchlist = [
    ...new Set(
      watchlist
        .map(s => s.trim().toUpperCase().replace(/\.NS$/, ""))
        .filter(Boolean)
    )
  ];
  localStorage.setItem(WATCHLIST_KEY, JSON.stringify(watchlist));
  updateBadges();
  renderTable();
}

async function loadAllNseEquitySymbols() {
  try {
    const cached = JSON.parse(localStorage.getItem(ALL_NSE_CACHE_KEY) || "null");
    if (
      cached &&
      Array.isArray(cached.symbols) &&
      cached.symbols.length > 500 &&
      Date.now() - cached.time < 86400000
    ) {
      allNseSymbols = cached.symbols;
      populateNseDatalist(allNseSymbols);
      logActivity(`Loaded ${allNseSymbols.length} NSE EQ stocks from cache.`);
      return;
    }
  } catch (e) {}

  const nseHost = ["nsearchives", "nseindia", "com"].join(".");
  const nseCsvUrl = `https://${nseHost}/content/equities/EQUITY_L.csv`;
  const proxyHost = ["api", "allorigins", "win"].join(".");
  const proxyUrl = `https://${proxyHost}/raw?url=${encodeURIComponent(nseCsvUrl)}`;

  try {
    const res = await fetch(proxyUrl);
    const csvText = await res.text();
    if (csvText && csvText.includes("SYMBOL")) {
      const lines = csvText.split(/\r?\n/);
      const excludedSeries = new Set(["ST", "BE", "SM", "RR", "BZ", "IT", "GC"]);
      const parsed = [];

      for (let i = 1; i < lines.length; i++) {
        const cols = lines[i].split(",");
        const sym = (cols[0] || "").trim().toUpperCase();
        const series = (cols[2] || "").trim().toUpperCase();
        if (sym && series === "EQ" && !excludedSeries.has(series)) {
          parsed.push(sym);
        }
      }

      if (parsed.length > 500) {
        allNseSymbols = [...new Set(parsed)].sort();
        localStorage.setItem(
          ALL_NSE_CACHE_KEY,
          JSON.stringify({ time: Date.now(), symbols: allNseSymbols })
        );
        populateNseDatalist(allNseSymbols);
        logActivity(`✅ Fetched all ${allNseSymbols.length} active NSE EQ stocks!`);
        return;
      }
    }
  } catch (err) {
    logActivity("Using built-in NSE symbol list (NSE CSV relay busy).");
  }

  populateNseDatalist(allNseSymbols);
}

function renderTable() {
  const filter = searchInput.value.trim().toUpperCase();
  const filtered = watchlist.filter(s => s.includes(filter));

  if (!filtered.length) {
    watchlistBody.innerHTML = `<tr><td colspan="8" style="text-align:center;color:#9ca3af;padding:20px;">No stocks matching filter.</td></tr>`;
    return;
  }

  const visibleRows = filtered.slice(0, 300);

  watchlistBody.innerHTML = visibleRows
    .map((sym, idx) => {
      const d = priceCache[sym] || {};
      const hasPrice = typeof d.price === "number" && d.price > 0;
      const chg = Number(d.change || 0);
      const pct = Number(d.pct || 0);
      const cls = pct > 0 ? "pos" : pct < 0 ? "neg" : "";

      return `
        <tr>
          <td style="color:#9ca3af;">${idx + 1}</td>
          <td><strong>${sym}</strong></td>
          <td>${hasPrice ? "₹" + d.price.toFixed(2) : "—"}</td>
          <td class="${cls}">${hasPrice ? (chg > 0 ? "+" : "") + chg.toFixed(2) : "—"}</td>
          <td class="${cls}">${hasPrice ? (pct > 0 ? "+" : "") + pct.toFixed(2) + "%" : "—"}</td>
          <td>${d.high ? "₹" + Number(d.high).toFixed(2) : "—"}</td>
          <td>${d.low ? "₹" + Number(d.low).toFixed(2) : "—"}</td>
          <td><button class="btn-del" onclick="removeSymbol('${sym}')">Remove</button></td>
        </tr>
      `;
    })
    .join("");

  if (filtered.length > 300) {
    watchlistBody.innerHTML += `<tr><td colspan="8" style="text-align:center;color:#9ca3af;padding:12px;">Showing first 300 of ${filtered.length} stocks. Use the filter box above to search any symbol instantly.</td></tr>`;
  }
}

window.removeSymbol = function (sym) {
  watchlist = watchlist.filter(s => s !== sym);
  saveWatchlist();
};

async function fetchSingleQuote(sym) {
  const yahooHost = ["query1", "finance", "yahoo", "com"].join(".");
  const yahooUrl = `https://${yahooHost}/v8/finance/chart/${encodeURIComponent(sym)}.NS?interval=1d&range=2d`;
  const proxyHost = ["api", "allorigins", "win"].join(".");
  const proxyUrl = `https://${proxyHost}/raw?url=${encodeURIComponent(yahooUrl)}`;

  const res = await fetch(proxyUrl);
  if (!res.ok) throw new Error("Network error");
  const json = await res.json();

  const result = json?.chart?.result?.[0];
  const meta = result?.meta || {};
  const quote = result?.indicators?.quote?.[0] || {};

  const price = Number(meta.regularMarketPrice || 0);
  const prev = Number(meta.chartPreviousClose || meta.previousClose || price);
  const highs = (quote.high || []).filter(v => typeof v === "number");
  const lows = (quote.low || []).filter(v => typeof v === "number");

  const high = highs.length ? highs[highs.length - 1] : Number(meta.regularMarketDayHigh || price);
  const low = lows.length ? lows[lows.length - 1] : Number(meta.regularMarketDayLow || price);
  const change = price - prev;
  const pct = prev > 0 ? (change / prev) * 100 : 0;

  return { symbol: sym, price, change, pct, high, low };
}

let isFetching = false;
async function refreshAllPrices() {
  if (!watchlist.length || isFetching) return;
  isFetching = true;

  const filter = searchInput.value.trim().toUpperCase();
  const targetList = watchlist.filter(s => s.includes(filter)).slice(0, 100);

  statusText.textContent = `Fetching live prices for ${targetList.length} visible stocks...`;

  for (let i = 0; i < targetList.length; i += 5) {
    const batch = targetList.slice(i, i + 5);
    await Promise.all(
      batch.map(async sym => {
        try {
          priceCache[sym] = await fetchSingleQuote(sym);
        } catch (e) {}
      })
    );
    renderTable();
  }

  isFetching = false;
  statusText.textContent = `Updated ${new Date().toLocaleTimeString()} • Auto-refresh every 10s`;
}

async function sendTelegramMessage(htmlText) {
  const { token, chatId } = getActiveTelegramCreds();

  if (!token || !chatId) {
    logActivity("Enter and save your Telegram Bot Token & Chat ID first (or add GitHub Secrets).");
    return false;
  }

  try {
    const tgHost = ["api", "telegram", "org"].join(".");
    const tgApi = `https://${tgHost}/bot${token}/sendMessage`;
    const res = await fetch(tgApi, {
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
    if (data.ok) {
      logActivity("✅ Telegram alert sent!");
      return true;
    } else {
      logActivity(`❌ Telegram error: ${data.description}`);
      return false;
    }
  } catch (err) {
    logActivity(`❌ Telegram network error: ${err.message}`);
    return false;
  }
}

document.getElementById("saveTgBtn").onclick = () => {
  localStorage.setItem(TG_TOKEN_KEY, tgTokenInput.value.trim());
  localStorage.setItem(TG_CHAT_KEY, tgChatIdInput.value.trim());
  logActivity("Saved Telegram credentials locally in browser.");
};

document.getElementById("testTgBtn").onclick = () => {
  sendTelegramMessage("✅ <b>Test Alert:</b> Free Hugging Face Static Space connected to Telegram!");
};

document.getElementById("addSymbolBtn").onclick = () => {
  symbolInput.value.split(/[\s,]+/).forEach(s => {
    if (s.trim()) watchlist.push(s.trim());
  });
  symbolInput.value = "";
  saveWatchlist();
  refreshAllPrices();
};

document.getElementById("loadAllNseBtn").onclick = () => {
  watchlist = [...allNseSymbols];
  saveWatchlist();
  logActivity(`Loaded all ${watchlist.length} NSE EQ stocks into your watchlist!`);
  refreshAllPrices();
};

document.getElementById("clearWatchlistBtn").onclick = () => {
  watchlist = ["RELIANCE", "TCS", "HDFCBANK", "INFY", "ICICIBANK", "SBIN"];
  saveWatchlist();
  refreshAllPrices();
  logActivity("Reset watchlist to default 6 stocks.");
};

symbolInput.onkeydown = e => {
  if (e.key === "Enter") document.getElementById("addSymbolBtn").click();
};

searchInput.oninput = renderTable;
document.getElementById("refreshNowBtn").onclick = refreshAllPrices;

document.getElementById("scanWatchlistBtn").onclick = async () => {
  logActivity("Preparing Telegram snapshot...");
  await refreshAllPrices();

  const lines = watchlist
    .map(sym => priceCache[sym])
    .filter(d => d && d.price > 0)
    .slice(0, 40)
    .map(d => {
      const icon = d.pct >= 0 ? "🟢" : "🔴";
      return `${icon} <b>${d.symbol}</b>: ₹${d.price.toFixed(2)} (${d.pct >= 0 ? "+" : ""}${d.pct.toFixed(2)}%)`;
    });

  if (!lines.length) {
    logActivity("No live prices loaded yet.");
    return;
  }

  const msg =
    `📊 <b>NSE Watchlist Snapshot (${new Date().toLocaleTimeString()})</b>\n\n` +
    lines.join("\n");
  await sendTelegramMessage(msg);
};

document.getElementById("excelUploadInput").onchange = e => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = evt => {
    const wb = XLSX.read(evt.target.result, { type: "binary" });
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1 });
    let count = 0;
    rows.flat().forEach(cell => {
      const val = String(cell || "").trim().toUpperCase().replace(/\.NS$/, "");
      if (val && val !== "SYMBOL" && /^[A-Z0-9&-]{2,20}$/.test(val)) {
        watchlist.push(val);
        count++;
      }
    });
    saveWatchlist();
    refreshAllPrices();
    logActivity(`Imported ${count} symbols from ${file.name}`);
  };
  reader.readAsBinaryString(file);
  e.target.value = "";
};

document.getElementById("exportExcelBtn").onclick = () => {
  const rows = watchlist.map(sym => {
    const d = priceCache[sym] || {};
    return {
      Symbol: sym,
      "Live Price (INR)": d.price ? Number(d.price.toFixed(2)) : "",
      "Change (INR)": d.change ? Number(d.change.toFixed(2)) : 0,
      "Change (%)": d.pct ? Number(d.pct.toFixed(2)) : 0,
      "Day High": d.high ? Number(d.high.toFixed(2)) : "",
      "Day Low": d.low ? Number(d.low.toFixed(2)) : ""
    };
  });
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "NSE All Stocks");
  XLSX.writeFile(wb, "NSE_All_Stocks_Watchlist.xlsx");
};

document.getElementById("clearLogBtn").onclick = () => {
  activityLog.textContent = "";
};

// Initialize
const initialCreds = getActiveTelegramCreds();
tgTokenInput.value = initialCreds.token;
tgChatIdInput.value = initialCreds.chatId;
saveWatchlist();
loadAllNseEquitySymbols();
refreshAllPrices();
setInterval(refreshAllPrices, 10000);
