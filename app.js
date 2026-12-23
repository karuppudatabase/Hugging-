const SYM_CACHE_KEY = "nse_all_symbols_cache_v1";
const DATA_CACHE_KEY = "nse_stock_data_cache_v1";

let allSymbols = [];
let stockData = {};
try {
  const saved = JSON.parse(localStorage.getItem(DATA_CACHE_KEY) || "null");
  if (saved && typeof saved === "object") stockData = saved;
} catch (e) {}

let minRange = null;
let maxRange = null;
let dirFilter = "all";
let sortCol = "pct";
let sortAsc = false;
let isFetching = false;
let isAlertPolling = false;
let newsOpen = false;
let logsOpen = false;
let scanCursor = 0;

const checkedAlertSyms = new Set();
const MIN_REFRESH_SEC = 60;
const AUTO_REFRESH_SEC = Math.max(MIN_REFRESH_SEC, 60);
const RANGE_BTNS = ["rng-all", "rng-0-100", "rng-100-500", "rng-500-1000", "rng-1000-plus"];
const logBuffer = [];

function getApiBase() {
  return "";
}

function appLog(msg, level = "INFO") {
  const t = new Date().toLocaleTimeString("en-IN", { hour12: false });
  logBuffer.unshift(`${t} [${level}] ${msg}`);
  if (logBuffer.length > 150) logBuffer.pop();
  const cEl = document.getElementById("logCount");
  const oEl = document.getElementById("logsContent");
  if (cEl) cEl.textContent = logBuffer.length;
  if (oEl) oEl.textContent = logBuffer.join("\n");
}

window.addEventListener("error", ev => {
  appLog(`${ev.error?.name || "RuntimeError"}: ${ev.message} (${ev.lineno || 0})`, "TYPE_ERROR");
});
window.addEventListener("unhandledrejection", ev => {
  appLog(`${ev.reason?.name || "PromiseRejection"}: ${ev.reason?.message || String(ev.reason)}`, "TYPE_ERROR");
});

async function init() {
  appLog("Initializing NSE All Stocks Screener...");
  renderTable();
  updateStatus();

  try {
    const cached = JSON.parse(localStorage.getItem(SYM_CACHE_KEY) || "null");
    if (cached && Array.isArray(cached.symbols) && cached.symbols.length > 500 && Date.now() - cached.time < 86400000) {
      allSymbols = cached.symbols;
    }
  } catch (e) {}

  if (allSymbols.length === 0) {
    try {
      const res = await fetch(`${getApiBase()}/api/symbols`);
      const payload = await res.json();
      allSymbols = Array.isArray(payload) ? payload : (payload?.symbols || []);
      if (allSymbols.length > 500) {
        localStorage.setItem(SYM_CACHE_KEY, JSON.stringify({ time: Date.now(), symbols: allSymbols }));
      }
      appLog(`Loaded ${allSymbols.length} NSE EQ symbols`);
    } catch (err) {
      appLog(`Symbol fetch failed: ${err.message}`, "ERROR");
    }
  }

  updateStatus();
  await loadAllStocks(false);
  setInterval(() => loadAllStocks(false), AUTO_REFRESH_SEC * 1000);

  pollAlertsBatch();
  setInterval(pollAlertsBatch, 60000);
}

function updateStatus() {
  const valid = Object.values(stockData).filter(r => r && typeof r.price === "number" && r.price > 0).length;
  const total = allSymbols.length || valid;
  const statusEl = document.getElementById("statusText");
  if (statusEl) {
    statusEl.innerHTML =
      `Loaded <span>${valid}</span> of <span>${total}</span> NSE stocks (All Prices) • Auto-refresh every ${AUTO_REFRESH_SEC}s`;
  }
}

async function loadAllStocks(forceFull = false) {
  if (isFetching || allSymbols.length === 0) return;
  isFetching = true;

  try {
    const sliceSize = forceFull ? allSymbols.length : 500;
    const targetSyms = [];
    for (let i = 0; i < sliceSize; i++) {
      targetSyms.push(allSymbols[scanCursor % allSymbols.length]);
      scanCursor++;
    }

    await fetchInParallelBatches(targetSyms, 50, 3);
    try {
      localStorage.setItem(DATA_CACHE_KEY, JSON.stringify(stockData));
    } catch (e) {}
  } finally {
    isFetching = false;
  }
}

async function fetchInParallelBatches(symbols, batchSize, concurrency) {
  const batches = [];
  for (let i = 0; i < symbols.length; i += batchSize) {
    batches.push(symbols.slice(i, i + batchSize));
  }

  let index = 0;
  async function worker() {
    while (index < batches.length) {
      const batch = batches[index++];
      try {
        const res = await fetch(`${getApiBase()}/api/quotes?syms=${encodeURIComponent(batch.join(","))}`);
        const payload = await res.json();
        const rows = Array.isArray(payload) ? payload : (payload?.quotes || []);
        rows.forEach(r => {
          if (!r || !r.symbol) return;
          stockData[r.symbol] = {
            symbol: r.symbol,
            price: Number(r.price),
            change: Number(r.diff),
            pct: Number(r.pct),
            day_high: Number(r.high),
            day_low: Number(r.low),
            from_high: Number(r.highCurr),
            from_low: Number(r.currLow)
          };
        });
        updateStatus();
        renderTable();
      } catch (e) {
        appLog(`Batch fetch failed: ${e.message}`, "ERROR");
      }
    }
  }

  const workers = Array.from({ length: concurrency }, () => worker());
  await Promise.all(workers);
}

function setRange(min, max, btnId) {
  minRange = min;
  maxRange = max;
  document.getElementById("minPrice").value = min !== null ? min : "";
  document.getElementById("maxPrice").value = max !== null ? max : "";
  RANGE_BTNS.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle("active", id === btnId);
  });
  renderTable();
}

function applyCustomRange() {
  const minVal = parseFloat(document.getElementById("minPrice").value);
  const maxVal = parseFloat(document.getElementById("maxPrice").value);
  minRange = isNaN(minVal) ? null : minVal;
  maxRange = isNaN(maxVal) ? null : maxVal;
  RANGE_BTNS.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.remove("active");
  });
  renderTable();
}

function setDir(dir) {
  dirFilter = dir;
  ["all", "high", "low"].forEach(d => {
    document.getElementById("dir-" + d).classList.toggle("active", d === dir);
  });
  sortCol = "pct";
  sortAsc = dir === "low";
  renderTable();
}

function sortBy(col) {
  if (sortCol === col) {
    sortAsc = !sortAsc;
  } else {
    sortCol = col;
    sortAsc = col === "symbol";
  }
  renderTable();
}

function getFilteredRows() {
  const q = (document.getElementById("searchInput")?.value || "").trim().toUpperCase();
  const base = Object.values(stockData).filter(r => {
    if (!r || typeof r.price !== "number" || r.price <= 0) return false;
    if (q && !r.symbol.includes(q)) return false;
    if (minRange !== null && r.price < minRange) return false;
    if (maxRange !== null && r.price > maxRange) return false;
    return true;
  });

  const cntAll = document.getElementById("cnt-all");
  const cntHigh = document.getElementById("cnt-high");
  const cntLow = document.getElementById("cnt-low");
  if (cntAll) cntAll.textContent = base.length;
  if (cntHigh) cntHigh.textContent = base.filter(r => r.pct > 0).length;
  if (cntLow) cntLow.textContent = base.filter(r => r.pct < 0).length;

  return base
    .filter(r => {
      if (dirFilter === "high" && r.pct <= 0) return false;
      if (dirFilter === "low" && r.pct >= 0) return false;
      return true;
    })
    .sort((a, b) => {
      const valA = a[sortCol];
      const valB = b[sortCol];
      if (typeof valA === "string") return sortAsc ? valA.localeCompare(valB) : valB.localeCompare(valA);
      return sortAsc ? valA - valB : valB - valA;
    });
}

function renderTable() {
  const rows = getFilteredRows();
  const matchEl = document.getElementById("matchInfo");
  if (matchEl) matchEl.textContent = `Showing ${rows.length} matching stocks`;

  const tbody = document.getElementById("stockBody");
  if (!tbody) return;
  tbody.innerHTML = rows
    .map(r => {
      const cls = r.pct >= 0 ? "pos" : "neg";
      const sign = r.pct >= 0 ? "+" : "";
      return `
        <tr>
          <td class="sym">${r.symbol}</td>
          <td class="price">₹${r.price.toFixed(2)}</td>
          <td class="${cls}">${sign}${r.pct.toFixed(2)}% (${sign}₹${r.change.toFixed(2)})</td>
          <td>-₹${r.from_high.toFixed(2)}<span class="sub-val">H: ₹${r.day_high.toFixed(2)}</span></td>
          <td class="pos">+₹${r.from_low.toFixed(2)}<span class="sub-val">L: ₹${r.day_low.toFixed(2)}</span></td>
        </tr>
      `;
    })
    .join("");
}

function exportExcel() {
  const rows = getFilteredRows().map(r => ({
    Symbol: r.symbol,
    "Live Price (INR)": r.price,
    "Change (%)": r.pct,
    "Value Diff": r.change,
    "Day High": r.day_high,
    "Day Low": r.day_low
  }));

  if (rows.length === 0) {
    alert("No stocks to export.");
    return;
  }

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "NSE Live Screener");
  XLSX.writeFile(wb, "NSE_Live_Screener.xlsx");
}

function toggleNewsPanel() {
  newsOpen = !newsOpen;
  const panel = document.getElementById("newsPanel");
  const btn = document.getElementById("newsToggleBtn");
  panel.style.display = newsOpen ? "block" : "none";
  btn.textContent = newsOpen ? "✕ Close News" : "📰 Open News";
  btn.classList.toggle("active", newsOpen);
  if (newsOpen) loadNewsPanel();
}

function toggleLogsPanel() {
  logsOpen = !logsOpen;
  document.getElementById("logsPanel").style.display = logsOpen ? "block" : "none";
  document.getElementById("logsToggleBtn").classList.toggle("active", logsOpen);
}

function clearLogs() {
  logBuffer.length = 0;
  document.getElementById("logCount").textContent = "0";
  document.getElementById("logsContent").textContent = "Logs cleared.";
}

async function loadNewsPanel() {
  const box = document.getElementById("newsContent");
  const sym = (document.getElementById("searchInput")?.value || "").trim().toUpperCase();
  box.innerHTML = "Loading latest NSE filings & news...";
  try {
    const gHost = ["news", "google", "com"].join(".");
    const query = sym ? `${sym} NSE OR BSE stock` : "NSE stock market India";
    const rssUrl = `https://${gHost}/rss/search?q=${encodeURIComponent(query)}&hl=en-IN&gl=IN&ceid=IN:en`;

    const res = await fetch(`${getApiBase()}/api/proxy?url=${encodeURIComponent(rssUrl)}`);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} from /api/proxy`);
    }

    const xml = await res.text();
    const doc = new DOMParser().parseFromString(xml, "text/xml");

    if (doc.querySelector("parsererror")) {
      appLog("News RSS returned invalid XML (check /api/proxy response)", "ERROR");
      box.innerHTML = "Error: Proxy did not return valid RSS XML.";
      return;
    }

    const items = Array.from(doc.querySelectorAll("item")).slice(0, 15);
    if (items.length > 0) {
      box.innerHTML = items
        .map(it => {
          const title = it.querySelector("title")?.textContent || "";
          const link = it.querySelector("link")?.textContent || "#";
          return `<div class="news-row"><a href="${link}" target="_blank" rel="noopener noreferrer">${title}</a></div>`;
        })
        .join("");
    } else {
      box.innerHTML = "No new headlines or NSE announcements found.";
    }
  } catch (e) {
    appLog(`News load failed: ${e.message}`, "ERROR");
    box.innerHTML = "Failed to load news: " + e.message;
  }
}

async function pollAlertsBatch() {
  if (isAlertPolling) return;
  isAlertPolling = true;
  const bar = document.getElementById("alertFeedBar");

  try {
    let candidates = Object.values(stockData)
      .filter(r => Math.abs(r.pct) >= 0.5 && !checkedAlertSyms.has(r.symbol))
      .slice(0, 12)
      .map(r => r.symbol);

    if (candidates.length === 0) {
      checkedAlertSyms.clear();
      candidates = Object.values(stockData)
        .filter(r => Math.abs(r.pct) >= 0.5)
        .slice(0, 12)
        .map(r => r.symbol);
    }

    if (!candidates.length) return;

    const triggered = [];
    for (const sym of candidates) {
      checkedAlertSyms.add(sym);
      const res = await fetch(`${getApiBase()}/api/analyze-3gate?sym=${encodeURIComponent(sym)}`);
      if (!res.ok) continue;
      const analysis = await res.json();
      if (analysis?.passed) {
        triggered.push(`${sym} (${analysis.pctToday >= 0 ? "+" : ""}${analysis.pctToday}% @ ₹${analysis.currentPrice})`);
        appLog(`3-Gate Match: ${sym} (-${analysis.fallPct}% from ATH, +${analysis.recoveryPct}% from low)`);
      }
    }

    if (bar) {
      bar.textContent = triggered.length > 0
        ? `🚨 Triggered: ${triggered.join(", ")}`
        : `Scanned ${candidates.length} movers (${checkedAlertSyms.size} total) • No new 3-Gate alerts in this batch`;
    }
  } catch (e) {
    appLog(`Alert poll error: ${e.message}`, "ERROR");
  } finally {
    isAlertPolling = false;
  }
}

init();
