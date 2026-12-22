const WATCHLIST_KEY = "free_nse_watchlist_v1";
const TG_TOKEN_KEY = "free_nse_tg_token_v1";
const TG_CHAT_KEY = "free_nse_tg_chat_v1";

let watchlist = JSON.parse(localStorage.getItem(WATCHLIST_KEY) || "null") || [
  "RELIANCE",
  "TCS",
  "HDFCBANK",
  "INFY",
  "ICICIBANK",
  "SBIN"
];
let priceCache = {};

const tgTokenInput = document.getElementById("tgTokenInput");
const tgChatIdInput = document.getElementById("tgChatIdInput");
const symbolInput = document.getElementById("symbolInput");
const searchInput = document.getElementById("searchInput");
const watchlistBody = document.getElementById("watchlistBody");
const statusText = document.getElementById("statusText");
const countBadge = document.getElementById("countBadge");
const activityLog = document.getElementById("activityLog");

function logActivity(msg) {
  const ts = new Date().toLocaleTimeString();
  activityLog.textContent = `[${ts}] ${msg}\n` + activityLog.textContent;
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
  countBadge.textContent = `${watchlist.length} Stocks`;
  renderTable();
}

function renderTable() {
  const filter = searchInput.value.trim().toUpperCase();
  const filtered = watchlist.filter(s => s.includes(filter));

  if (!filtered.length) {
    watchlistBody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:#9ca3af;padding:20px;">No stocks in watchlist. Add a symbol above.</td></tr>`;
    return;
  }

  watchlistBody.innerHTML = filtered
    .map(sym => {
      const d = priceCache[sym] || {};
      const hasPrice = typeof d.price === "number" && d.price > 0;
      const chg = Number(d.change || 0);
      const pct = Number(d.pct || 0);
      const cls = pct > 0 ? "pos" : pct < 0 ? "neg" : "";

      return `
        <tr>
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
}

window.removeSymbol = function (sym) {
  watchlist = watchlist.filter(s => s !== sym);
  saveWatchlist();
};

// Fetch NSE quote directly from browser using free public CORS relay + Yahoo chart API
async function fetchSingleQuote(sym) {
  const target = `https://yahoo.com{encodeURIComponent(sym)}.NS?interval=1d&range=2d`;
  const proxyUrl = `https://allorigins.win{encodeURIComponent(target)}`;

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

async function refreshAllPrices() {
  if (!watchlist.length) return;
  statusText.textContent = "Fetching live NSE prices...";

  // Fetch in small batches of 5 to stay fast and rate-limit safe
  for (let i = 0; i < watchlist.length; i += 5) {
    const batch = watchlist.slice(i, i + 5);
    await Promise.all(
      batch.map(async sym => {
        try {
          priceCache[sym] = await fetchSingleQuote(sym);
        } catch (e) {
          // Keep last known value if a single request hiccups
        }
      })
    );
    renderTable();
  }

  statusText.textContent = `Updated ${new Date().toLocaleTimeString()} • Auto-refresh every 10s`;
}

// Direct browser-to-Telegram API call (100% free, no backend server needed)
async function sendTelegramMessage(htmlText) {
  const token = (localStorage.getItem(TG_TOKEN_KEY) || "").trim();
  const chatId = (localStorage.getItem(TG_CHAT_KEY) || "").trim();

  if (!token || !chatId) {
    logActivity("Enter and save your Telegram Bot Token & Chat ID first.");
    return false;
  }

  try {
    const res = await fetch(`https://telegram.org{token}/sendMessage`, {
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
      logActivity("✅ Telegram alert sent successfully!");
      return true;
    } else {
      logActivity(`❌ Telegram error: ${data.description}`);
      return false;
    }
  } catch (err) {
    logActivity(`❌ Network error sending Telegram message: ${err.message}`);
    return false;
  }
}

// Button handlers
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

symbolInput.onkeydown = e => {
  if (e.key === "Enter") document.getElementById("addSymbolBtn").click();
};

searchInput.oninput = renderTable;
document.getElementById("refreshNowBtn").onclick = refreshAllPrices;

document.getElementById("scanWatchlistBtn").onclick = async () => {
  logActivity("Scanning watchlist for gainers/movers...");
  await refreshAllPrices();

  const lines = watchlist
    .map(sym => priceCache[sym])
    .filter(d => d && d.price > 0)
    .map(d => {
      const icon = d.pct >= 0 ? "🟢" : "🔴";
      return `${icon} <b>${d.symbol}</b>: ₹${d.price.toFixed(2)} (${d.pct >= 0 ? "+" : ""}${d.pct.toFixed(2)}%)`;
    });

  if (!lines.length) {
    logActivity("No live prices loaded yet to send.");
    return;
  }

  const msg = `📊 <b>NSE Watchlist Snapshot (${new Date().toLocaleTimeString()})</b>\n\n` + lines.join("\n");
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
  XLSX.utils.book_append_sheet(wb, ws, "NSE Watchlist");
  XLSX.writeFile(wb, "NSE_Live_Watchlist.xlsx");
};

document.getElementById("clearLogBtn").onclick = () => {
  activityLog.textContent = "";
};

// Initialize
tgTokenInput.value = localStorage.getItem(TG_TOKEN_KEY) || "";
tgChatIdInput.value = localStorage.getItem(TG_CHAT_KEY) || "";
saveWatchlist();
refreshAllPrices();
setInterval(refreshAllPrices, 10000);
