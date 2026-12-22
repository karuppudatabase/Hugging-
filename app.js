const DEFAULT_TG_TOKEN = "__TELEGRAM_BOT_TOKEN__";
const DEFAULT_TG_CHAT_ID = "__TELEGRAM_CHAT_ID__";
const CF_WORKER_HOST = "hugging.karuppasamyvadivelsvbt1234.workers.dev";
const SYM_CACHE_KEY = "nse_screener_all_symbols_v6";
const QUOTES_CACHE_KEY = "nse_screener_quotes_cache_v1";

const logList = [];
function appLog(msg, level = "INFO") {
  const time = new Date().toLocaleTimeString("en-IN", { hour12: false });
  const entry = `${time} [${level}] ${msg}`;
  logList.unshift(entry);
  if (logList.length > 150) logList.pop();

  const countEl = document.getElementById("logCount");
  const outEl = document.getElementById("logOutput");
  if (countEl) countEl.textContent = logList.length;
  if (outEl) outEl.textContent = logList.join("\n");

  if (level === "ERROR" || level === "TYPE_ERROR") {
    console.error(entry);
  } else {
    console.log(entry);
  }
}

window.addEventListener("error", event => {
  const errType = event.error?.name || "RuntimeError";
  const loc = event.filename ? ` (${event.filename.split("/").pop()}:${event.lineno}:${event.colno})` : "";
  appLog(`${errType}: ${event.message}${loc}`, "TYPE_ERROR");
});

window.addEventListener("unhandledrejection", event => {
  const reason = event.reason;
  const errType = reason?.name || "PromiseRejection";
  const msg = reason?.message || String(reason);
  appLog(`${errType}: ${msg}`, "TYPE_ERROR");
});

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
try {
  const savedQuotes = JSON.parse(localStorage.getItem(QUOTES_CACHE_KEY) || "null");
  if (savedQuotes && typeof savedQuotes === "object") stockMap = savedQuotes;
} catch (e) {}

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

function getApiBase() {
  return window.location.hostname.endsWith("workers.dev")
    ? ""
    : "https://" + CF_WORKER_HOST;
}

function getCreds() {
  return {
    token: DEFAULT_TG_TOKEN.startsWith("__") ? "" : DEFAULT_TG_TOKEN.trim(),
    chatId: DEFAULT_TG_CHAT_ID.startsWith("__") ? "" : DEFAULT_TG_CHAT_ID.trim()
  };
}

async function safeFetchJson(url, options) {
  const res = await fetch(url, options);
  const rawText = await res.text();
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} on ${url}: ${rawText.slice(0, 120)}`);
  }
  try {
    return JSON.parse(rawText);
  } catch (e) {
    throw new TypeError(`Invalid JSON from ${url}: ${rawText.slice(0, 120)}`);
  }
}

async function sendTelegram(htmlText) {
  const { token, chatId } = getCreds();
  if (!token || !chatId) {
    appLog("Telegram secrets missing (check TELEGRAM_BOT_TOKEN & TELEGRAM_CHAT_ID)", "ERROR");
    alert("Telegram secrets not injected. Check GitHub Secrets.");
    return false;
  }
  const host = ["api", "telegram", "org"].join(".");
  const data = await safeFetchJson(`https://${host}/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text: htmlText,
      parse_mode: "HTML",
      disable_web_page_preview: true
    })
  });
  appLog(
    data.ok ? "Telegram alert sent successfully" : `Telegram API error: ${data.description}`,
    data.ok ? "INFO" : "ERROR"
  );
  return Boolean(data.ok);
}

async function loadAllNseSymbols() {
  if (totalAvailableCountEl) totalAvailableCountEl.textContent = allSymbols.length;
  try {
    const cached = JSON.parse(localStorage.getItem(SYM_CACHE_KEY) || "null");
    if (
      cached &&
      Array.isArray(cached.symbols) &&
      cached.symbols.length > 500 &&
      Date.now() - cached.time < 86400000
    ) {
      allSymbols = cached.symbols;
      if (totalAvailableCountEl) totalAvailableCountEl.textContent = allSymbols.length;
      appLog(`Loaded ${allSymbols.length} NSE EQ symbols from cache`);
      return;
    }
  } catch (err) {
    appLog(`Cache parse error: ${err.message}`, "ERROR");
  }

  try {
    const data = await safeFetchJson(`${getApiBase()}/api/symbols`);
    const list = Array.isArray(data) ? data : data?.symbols || [];
    if (data?.error) appLog(`Worker /api/symbols warning: ${data.error}`, "ERROR");
    if (list.length > 500) {
      allSymbols = list;
      localStorage.setItem(SYM_CACHE_KEY, JSON.stringify({ time: Date.now(), symbols: allSymbols }));
      if (totalAvailableCountEl) totalAvailableCountEl.textContent = allSymbols.length;
      appLog(`Fetched ${allSymbols.length} NSE EQ symbols from worker`);
    } else {
      appLog(`Using ${allSymbols.length} seed symbols (worker returned ${list.length})`, "ERROR");
    }
  } catch (err) {
    appLog(`loadAllNseSymbols failed: ${err.name} - ${err.message}`, "ERROR");
  }
}

function renderTable() {
  const query = (searchInput?.value || "").trim().toUpperCase();
  const priceFiltered = Object.values(stockMap).filter(s => {
    if (!s || typeof s.price !== "number") return false;
    if (query && !String(s.symbol || "").includes(query)) return false;
    if (s.price < minPrice || s.price > maxPrice) return false;
    return true;
  });

  const highList = priceFiltered.filter(s => s.diff > 0);
  const lowList = priceFiltered.filter(s => s.diff < 0);

  if (countAllEl) countAllEl.textContent = priceFiltered.length;
  if (countHighEl) countHighEl.textContent = highList.length;
  if (countLowEl) countLowEl.textContent = lowList.length;

  let finalRows = priceFiltered;
  if (dirFilter === "high") finalRows = highList;
  if (dirFilter === "low") finalRows = lowList;

  finalRows.sort((a, b) => {
    const valA = a[sortCol];
    const valB = b[sortCol];
    if (typeof valA === "string") {
      return sortAsc ? valA.localeCompare(valB) : valB.localeCompare(valA);
    }
    return sortAsc ? Number(valA || 0) - Number(valB || 0) : Number(valB || 0) - Number(valA || 0);
  });

  if (matchingCountEl) matchingCountEl.textContent = finalRows.length;
  if (loadedCountEl) loadedCountEl.textContent = Object.keys(stockMap).length;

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
          <td>₹${Number(s.price).toFixed(2)}</td>
          <td class="${cls}">${sign}₹${Number(s.diff).toFixed(2)} (${sign}${Number(s.pct).toFixed(2)}%)</td>
          <td>₹${Number(s.highCurr).toFixed(2)}</td>
          <td>₹${Number(s.currLow).toFixed(2)}</td>
        </tr>
      `;
    })
    .join("");
}

async function scanNextBatch(batchSize = 500) {
  if (isScanning) return;
  isScanning = true;

  try {
    const total = allSymbols.length;
    const startNum = (batchCursor % total) + 1;
    const endNum = Math.min(startNum + batchSize - 1, total);
    const nextNum = (endNum % total) + 1;
    if (nextStartNumEl) nextStartNumEl.textContent = nextNum;

    const batch = [];
    for (let i = 0; i < batchSize; i++) {
      batch.push(allSymbols[batchCursor % total]);
      batchCursor++;
    }

    const chunks = [];
    for (let i = 0; i < batch.length; i += 50) {
      chunks.push(batch.slice(i, i + 50));
    }

    let completed = 0;
    for (let c = 0; c < chunks.length; c += 2) {
      const pair = chunks.slice(c, c + 2);
      const curEnd = Math.min(startNum + completed + pair.flat().length - 1, endNum);
      moverBannerEl.textContent = `⚡ Scanning ${startNum}–${curEnd} (${completed}/${batch.length} done) • Next 500 at #${nextNum}...`;

      await Promise.all(
        pair.map(async chunk => {
          try {
            const payload = await safeFetchJson(
              `${getApiBase()}/api/quotes?syms=${encodeURIComponent(chunk.join(","))}`
            );
            const items = Array.isArray(payload) ? payload : payload?.quotes || [];
            items.forEach(item => {
              if (item && item.symbol) stockMap[item.symbol] = item;
            });
          } catch (err) {
            appLog(`50-stock chunk error: ${err.message}`, "ERROR");
          }
          completed += chunk.length;
        })
      );

      renderTable();
    }

        try {
      localStorage.setItem(QUOTES_CACHE_KEY, JSON.stringify(stockMap));
    } catch (e) {}

    appLog(`Completed 500-stock scan (${startNum}–${endNum}). Total cached: ${Object.keys(stockMap).length}`);

    const allLoaded = Object.values(stockMap);
    const movers = allLoaded.filter(s => Math.abs(s.pct) >= 5 && Math.abs(s.pct) <= 7);
    moverBannerEl.textContent = movers.length > 0
      ? `✅ Scanned ${startNum}–${endNum} • Next 500 at #${nextNum} | 🔥 5%–7% Movers: ${movers.slice(0, 4).map(m => `${m.symbol} (${m.pct >= 0 ? "+" : ""}${m.pct.toFixed(2)}%)`).join(", ")}`
      : `✅ Scanned ${startNum}–${endNum} (${allLoaded.length} live) • Next 500 starts at #${nextNum}`;
  } finally {
    isScanning = false;
  }
}

const toggleLogsBtn = document.getElementById("toggleLogsBtn");
if (toggleLogsBtn) {
  toggleLogsBtn.onclick = () => document.getElementById("logPanel")?.classList.toggle("hidden");
}

const clearLogsBtn = document.getElementById("clearLogsBtn");
if (clearLogsBtn) {
  clearLogsBtn.onclick = () => {
    logList.length = 0;
    const countEl = document.getElementById("logCount");
    const outEl = document.getElementById("logOutput");
    if (countEl) countEl.textContent = "0";
    if (outEl) outEl.textContent = "Logs cleared.";
  };
}

let searchTimer = null;
if (searchInput) {
  searchInput.oninput = () => {
    renderTable();
    clearTimeout(searchTimer);
    const q = searchInput.value.trim().toUpperCase();
    if (q.length >= 2) {
      searchTimer = setTimeout(async () => {
        const matches = allSymbols.filter(s => s.includes(q) && !stockMap[s]).slice(0, 20);
        if (matches.length > 0) {
          moverBannerEl.textContent = `🔍 Fetching live quote for "${q}"...`;
          try {
            const payload = await safeFetchJson(
              `${getApiBase()}/api/quotes?syms=${encodeURIComponent(matches.join(","))}`
            );
            const items = Array.isArray(payload) ? payload : (payload?.quotes || []);
            items.forEach(item => {
              if (item && item.symbol) stockMap[item.symbol] = item;
            });
            appLog(`Search "${q}": fetched ${items.length} quote(s)`);
          } catch (err) {
            appLog(`Search fetch error: ${err.message}`, "ERROR");
          }
          renderTable();
        }
      }, 350);
    }
  };
}

document.querySelectorAll(".pill").forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll(".pill").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    minPrice = Number(btn.dataset.min);
    maxPrice = Number(btn.dataset.max);
    if (minPriceInput) minPriceInput.value = "";
    if (maxPriceInput) maxPriceInput.value = "";
    renderTable();
  };
});

function applyCustomRange() {
  const customMin = Number(minPriceInput?.value);
  const customMax = Number(maxPriceInput?.value);
  if ((minPriceInput && minPriceInput.value !== "") || (maxPriceInput && maxPriceInput.value !== "")) {
    document.querySelectorAll(".pill").forEach(b => b.classList.remove("active"));
    minPrice = minPriceInput.value !== "" ? customMin : 0;
    maxPrice = maxPriceInput.value !== "" ? customMax : Infinity;
    renderTable();
  }
}
if (minPriceInput) minPriceInput.oninput = applyCustomRange;
if (maxPriceInput) maxPriceInput.oninput = applyCustomRange;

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

const refreshBtn = document.getElementById("refreshBtn");
if (refreshBtn) refreshBtn.onclick = () => scanNextBatch(500);

const exportBtn = document.getElementById("exportBtn");
if (exportBtn) {
  exportBtn.onclick = () => {
    if (typeof XLSX === "undefined") {
      appLog("TypeError: XLSX library not loaded (check SheetJS script tag in index.html)", "TYPE_ERROR");
      return;
    }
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
    appLog(`Exported ${rows.length} stocks to Excel`);
  };
}

const sendTgBtn = document.getElementById("sendTgBtn");
if (sendTgBtn) {
  sendTgBtn.onclick = async () => {
    const movers = Object.values(stockMap).filter(s => Math.abs(s.pct) >= 5 && Math.abs(s.pct) <= 7);
    const list = movers.length ? movers : Object.values(stockMap).slice(0, 15);
    if (!list.length) return alert("Wait a few seconds for stocks to load first.");
    const lines = list.map(
      s => `${s.pct >= 0 ? "🟢" : "🔴"} <b>${s.symbol}</b>: ₹${s.price.toFixed(2)} (${s.pct >= 0 ? "+" : ""}${s.pct.toFixed(2)}%)`
    );
    const ok = await sendTelegram(`📊 <b>NSE All Stocks Screener</b>\n\n` + lines.join("\n"));
    alert(ok ? "Alert sent to Telegram!" : "Failed to send alert.");
  };
}

const openNewsBtn = document.getElementById("openNewsBtn");
if (openNewsBtn) {
  openNewsBtn.onclick = async () => {
    const modal = document.getElementById("newsModal");
    const newsList = document.getElementById("newsList");
    modal?.classList.remove("hidden");
    if (newsList) newsList.innerHTML = "Loading latest NSE market headlines...";

    try {
      const gHost = ["news", "google", "com"].join(".");
      const rssUrl = `https://${gHost}/rss/search?q=${encodeURIComponent("NSE stock market India when:1d")}&hl=en-IN&gl=IN&ceid=IN:en`;
      const res = await fetch(`${getApiBase()}/api/proxy?url=${encodeURIComponent(rssUrl)}`);
      const xmlText = await res.text();
      const doc = new DOMParser().parseFromString(xmlText, "text/xml");
      const items = Array.from(doc.querySelectorAll("item")).slice(0, 15);

      if (newsList) {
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
      }
      appLog(`Loaded ${items.length} market news items`);
    } catch (err) {
      appLog(`News load error: ${err.message}`, "ERROR");
      if (newsList) newsList.innerHTML = "Could not load news feed right now.";
    }
  };
}

const closeNewsBtn = document.getElementById("closeNewsBtn");
if (closeNewsBtn) {
  closeNewsBtn.onclick = () => document.getElementById("newsModal")?.classList.add("hidden");
}

(async () => {
  appLog(`App booted on ${window.location.hostname || "local"}`);
  renderTable();
  await loadAllNseSymbols();
  await scanNextBatch(500);
  setInterval(() => scanNextBatch(500), 60000);
})();

