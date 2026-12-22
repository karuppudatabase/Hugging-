const DEFAULT_TG_TOKEN = "__TELEGRAM_BOT_TOKEN__";
const DEFAULT_TG_CHAT_ID = "__TELEGRAM_CHAT_ID__";
const CF_WORKER_HOST = "hugging.karuppasamyvadivelsvbt1234.workers.dev";
const SYM_CACHE_KEY = "nse_screener_all_symbols_v7";
const QUOTES_CACHE_KEY = "nse_screener_quotes_cache_v2";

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

  if (level === "ERROR" || level === "TYPE_ERROR") console.error(entry);
  else console.log(entry);
}

window.addEventListener("error", event => {
  const errType = event.error?.name || "RuntimeError";
  const loc = event.filename ? ` (${event.filename.split("/").pop()}:${event.lineno}:${event.colno})` : "";
  appLog(`${errType}: ${event.message}${loc}`, "TYPE_ERROR");
});

window.addEventListener("unhandledrejection", event => {
  const reason = event.reason;
  appLog(`${reason?.name || "PromiseRejection"}: ${reason?.message || String(reason)}`, "TYPE_ERROR");
});

let allSymbols = ["WENDT", "RELIANCE", "TCS", "HDFCBANK", "INFY", "SBIN", "TATASTEEL"];
let stockMap = {};
try {
  const saved = JSON.parse(localStorage.getItem(QUOTES_CACHE_KEY) || "null");
  if (saved && typeof saved === "object") stockMap = saved;
} catch (e) {}

let batchCursor = 0;
let isScanning = false;
let isGateScanning = false;

let minPrice = 0;
let maxPrice = Infinity;
let dirFilter = "all";
let sortCol = "pct";
let sortAsc = false;

const loadedCountEl = document.getElementById("loadedCount");
const totalAvailableCountEl = document.getElementById("totalAvailableCount");
const moverBannerEl = document.getElementById("moverBanner");
const searchInput = document.getElementById("searchInput");
const minPriceInput = document.getElementById("minPriceInput");
const maxPriceInput = document.getElementById("maxPriceInput");
const screenerBody = document.getElementById("screenerBody");
const matchingCountEl = document.getElementById("matchingCount");
const countAllEl = document.getElementById("countAll");
const countHighEl = document.getElementById("countHigh");
const countLowEl = document.getElementById("countLow");

function getApiBase() {
  return window.location.hostname.endsWith("workers.dev") ? "" : "https://" + CF_WORKER_HOST;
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
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${rawText.slice(0, 120)}`);
  try {
    return JSON.parse(rawText);
  } catch (e) {
    throw new TypeError(`Invalid JSON: ${rawText.slice(0, 120)}`);
  }
}

async function tgApi(method, payload = {}) {
  const { token } = getCreds();
  if (!token) return null;
  const host = ["api", "telegram", "org"].join(".");
  try {
    const data = await safeFetchJson(`https://${host}/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    return data.ok ? data.result : null;
  } catch (err) {
    appLog(`Telegram ${method} error: ${err.message}`, "ERROR");
    return null;
  }
}

function getIstDateStr() {
  const nowIst = new Date(Date.now() + 5.5 * 3600 * 1000);
  return nowIst.toISOString().slice(0, 10);
}

async function getAlertedFromTelegram() {
  const { chatId } = getCreds();
  if (!chatId) return { symbols: [], pinnedId: null };
  const todayStr = getIstDateStr();
  const chatInfo = await tgApi("getChat", { chat_id: chatId });
  const pinned = chatInfo?.pinned_message || {};
  const text = pinned.text || "";
  const pinnedId = text.includes("ALERTED_") ? pinned.message_id : null;
  const symbols = [];

  if (text.includes(`ALERTED_${todayStr}:`)) {
    const raw = text.split(`ALERTED_${todayStr}:`)[1].trim();
    if (raw && raw !== "None") {
      raw.split(",").forEach(s => {
        const clean = s.trim().toUpperCase();
        if (clean && !symbols.includes(clean)) symbols.push(clean);
      });
    }
  }
  return { symbols, pinnedId };
}

async function syncAlertedToTelegram(symbolsList, pinnedId) {
  const { chatId } = getCreds();
  if (!chatId) return;
  const todayStr = getIstDateStr();
  const unique = [...new Set(symbolsList)];
  const trackerText = `📋 ALERTED_${todayStr}: ${unique.length ? unique.join(", ") : "None"}`.slice(0, 4096);

  if (pinnedId) {
    await tgApi("editMessageText", { chat_id: chatId, message_id: pinnedId, text: trackerText });
  } else {
    const sent = await tgApi("sendMessage", { chat_id: chatId, text: trackerText, disable_notification: true });
    if (sent?.message_id) {
      await tgApi("pinChatMessage", { chat_id: chatId, message_id: sent.message_id, disable_notification: true });
    }
  }
}

function formatTelegram3GateMessage(a, alertNum) {
  const fmt = n => Number(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const liveInd = a.pctToday >= 0 ? "🟢" : "🔴";
  const pctSign = a.pctToday >= 0 ? "+" : "";
  const nseHost = ["www", "nseindia", "com"].join(".");
  const nseLink = `https://${nseHost}/get-quotes/equity?symbol=${encodeURIComponent(a.symbol)}`;

  const newsLines = a.gate1.items
    .map(it => {
      const safeTitle = it.headline.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      const link = it.link?.startsWith("http") ? it.link : nseLink;
      return `    🟢 [<b>${it.dayTag} | ${it.channel}</b>] <a href="${link}">${safeTitle}</a> [${it.tsIst}]`;
    })
    .join("\n");

  const diffRs = Number((a.currentPrice - a.dayHigh).toFixed(2));
  const diffPct = a.dayHigh > 0 ? Number((((a.currentPrice - a.dayHigh) / a.dayHigh) * 100).toFixed(2)) : 0;
  const dhdInd = Math.abs(diffPct) <= 1.5 ? "🟢" : Math.abs(diffPct) <= 4.0 ? "🟡" : "🔴";

  const vwapDiff = a.vwap > 0 ? Number((((a.currentPrice - a.vwap) / a.vwap) * 100).toFixed(2)) : 0;
  const vwapState = a.currentPrice >= a.vwap ? "Above VWAP" : "Below VWAP";
  const vwapInd = a.currentPrice > a.vwap ? "🟢" : a.currentPrice === a.vwap ? "🟡" : "🔴";

  const volInd = a.buyPct >= 60 ? "🟢" : a.buyPct >= 45 ? "🟡" : "🔴";
  const rvolInd = a.rvol >= 1.5 ? "🟢" : a.rvol >= 0.8 ? "🟡" : "🔴";

  let dmaStatus = "Below 50/200 DMA";
  let dmaInd = "🔴";
  if (a.currentPrice > a.dma50 && a.currentPrice > a.dma200) {
    dmaStatus = "Above 50 & 200 DMA";
    dmaInd = "🟢";
  } else if (a.currentPrice > a.dma50 || a.currentPrice > a.dma200) {
    dmaStatus = a.currentPrice > a.dma50 ? "Above 50 DMA" : "Above 200 DMA";
    dmaInd = "🟡";
  }

  let rsiLine = "    🟡 14D RSI: N/A";
  if (a.rsi14 !== null) {
    let rsiTag = "Neutral/Momentum";
    let rsiInd = "🟡";
    if (a.rsi14 >= 50 && a.rsi14 <= 70) { rsiTag = "Bullish Momentum"; rsiInd = "🟢"; }
    else if (a.rsi14 < 35) { rsiTag = "Oversold"; rsiInd = "🟡"; }
    else if (a.rsi14 > 70) { rsiTag = "Overbought"; rsiInd = "🔴"; }
    rsiLine = `    ${rsiInd} 14D RSI: ${a.rsi14} (${rsiTag})`;
  }

  const w52Ind = Math.abs(a.dist52w) <= 15 ? "🟢" : Math.abs(a.dist52w) <= 40 ? "🟡" : "🔴";

  return [
    `📉 <b>Alert #${alertNum} Today (${a.gate1.channels.length}/42 News Channels)</b> | ${a.niftyBanner}`,
    ``,
    `🔻 <b>[-${a.fallPct}% Low]</b> | ${liveInd} <b>Live Price: ₹${fmt(a.currentPrice)}</b> (${pctSign}${a.pctToday.toFixed(2)}% today) [24/7 Live Feed]`,
    `• <b>${a.symbol}</b> (${pctSign}${a.pctToday.toFixed(2)}% today) | Live: ₹${fmt(a.currentPrice)}`,
    `  ✅ <b>Gate 1 Pass (Event / Good News - ${a.gate1.channels.length} Channel(s) - Today &amp; Yesterday):</b>`,
    newsLines,
    `    🔗 <a href="${nseLink}">NSE Live Quote</a>`,
    `  ✅ <b>Gate 2 Pass (Peak → Post-High Low):</b> ₹${fmt(a.peakHigh)} → ₹${fmt(a.postHighLow)} (${a.lowDate}) [<b>-${a.fallPct}%</b> | -₹${fmt(a.dropRs)}]`,
    `  🏛️ <b>Listing → Peak:</b> ₹${fmt(a.listPrice)} (${a.listDate}) → ₹${fmt(a.peakHigh)} (${a.peakDate}) [+${a.riseFromListPct}%]`,
    `  ✅ <b>Gate 3 Pass (0% to +20% Low → Current):</b> ₹${fmt(a.currentPrice)} (<b>+${a.recoveryPct}%</b> from post-high low)`,
    `  🟢 Today High: ₹${a.dayHigh.toFixed(1)} | 🔴 LOW Today Low: ₹${a.dayLow.toFixed(1)}`,
    `  🟢 HIGH Buy Vol: ${a.greenVol.toLocaleString("en-IN")} (${a.buyPct}%) | Val: ₹${a.buyValCr} Cr`,
    `  🔴 LOW Sell Vol: ${a.redVol.toLocaleString("en-IN")} (${a.sellPct}%) | Val: ₹${a.sellValCr} Cr`,
    `  📊 <b>Current Stock State (Display Only):</b>`,
    `    ${dhdInd} Day High Dist: ${diffPct}% (₹${diffRs})`,
    `    ${vwapInd} VWAP State: ${vwapState} (₹${fmt(a.vwap)} | ${vwapDiff >= 0 ? "+" : ""}${vwapDiff.toFixed(2)}%)`,
    `    ${volInd} Volume Flow: ${a.buyPct}% Buy / ${a.sellPct}% Sell (Turnover: ₹${a.turnoverCr} Cr)`,
    `    ${rvolInd} Relative Vol: ${a.rvol}x vs Prior Avg`,
    `    ${dmaInd} DMA State: ${dmaStatus} (50D: ₹${fmt(a.dma50)} | 200D: ₹${fmt(a.dma200)})`,
    rsiLine,
    `    ${w52Ind} 52W Range: ₹${a.low52w.toFixed(2)} – ₹${a.high52w.toFixed(1)} (${a.dist52w}% from 52W High)`
  ].join("\n");
}

async function run3GateScannerOnCandidates(candidateSyms) {
  if (isGateScanning || !candidateSyms.length) return;
  isGateScanning = true;

  try {
    const { chatId } = getCreds();
    if (!chatId) return;

    const { symbols: alertedList, pinnedId } = await getAlertedFromTelegram();
    const pending = candidateSyms.filter(s => !alertedList.includes(s)).slice(0, 15);

    for (const sym of pending) {
      try {
      try {
        const analysis = await safeFetchJson(`${getApiBase()}/api/analyze-3gate?sym=${encodeURIComponent(sym)}`);
        if (analysis?.passed) {
          alertedList.push(sym);
          await syncAlertedToTelegram(alertedList, pinnedId);
          const msg = formatTelegram3GateMessage(analysis, alertedList.length);
          const sent = await tgApi("sendMessage", {
            chat_id: chatId,
            text: msg.slice(0, 4096),
            parse_mode: "HTML",
            disable_web_page_preview: true
          });
          if (sent) appLog(`🚀 Sent 3-Gate Telegram Alert #${alertedList.length} for ${sym}!`);
        }
      } catch (err) {
        appLog(`3-Gate check error (${sym}): ${err.message}`, "ERROR");
      }
    }
  } finally {
    isGateScanning = false;
  }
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
  } catch (err) {}

  try {
    const data = await safeFetchJson(`${getApiBase()}/api/symbols`);
    const list = Array.isArray(data) ? data : (data?.symbols || []);
    if (list.length > 500) {
      allSymbols = list;
      localStorage.setItem(SYM_CACHE_KEY, JSON.stringify({ time: Date.now(), symbols: allSymbols }));
      if (totalAvailableCountEl) totalAvailableCountEl.textContent = allSymbols.length;
      appLog(`Fetched ${allSymbols.length} NSE EQ symbols from worker`);
    }
  } catch (err) {
    appLog(`loadAllNseSymbols failed: ${err.message}`, "ERROR");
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

  const highList = priceFiltered.filter(s => s.pct > 0);
  const lowList = priceFiltered.filter(s => s.pct < 0);

  if (countAllEl) countAllEl.textContent = priceFiltered.length;
  if (countHighEl) countHighEl.textContent = highList.length;
  if (countLowEl) countLowEl.textContent = lowList.length;

  let finalRows = priceFiltered;
  if (dirFilter === "high") finalRows = highList;
  if (dirFilter === "low") finalRows = lowList;

  finalRows.sort((a, b) => {
    const valA = a[sortCol];
    const valB = b[sortCol];
    if (typeof valA === "string") return sortAsc ? valA.localeCompare(valB) : valB.localeCompare(valA);
    return sortAsc ? Number(valA || 0) - Number(valB || 0) : Number(valB || 0) - Number(valA || 0);
  });

  if (matchingCountEl) matchingCountEl.textContent = finalRows.length;
  if (loadedCountEl) loadedCountEl.textContent = Object.keys(stockMap).length;

  if (!finalRows.length) {
    screenerBody.innerHTML = `<tr><td colspan="5" class="empty-row">Loading all NSE stocks...</td></tr>`;
    return;
  }

  screenerBody.innerHTML = finalRows
    .map(s => {
      const cls = s.pct > 0 ? "pos" : s.pct < 0 ? "neg" : "";
      const sign = s.pct > 0 ? "+" : "";
      return `
        <tr>
          <td><strong>${s.symbol}</strong></td>
          <td>₹${Number(s.price).toFixed(2)}</td>
          <td class="${cls}">${sign}${Number(s.pct).toFixed(2)}% (${sign}₹${Number(s.diff).toFixed(2)})</td>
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
      moverBannerEl.textContent = `⚡ Scanning NSE stocks ${startNum}–${curEnd} (${completed}/${batch.length} done)...`;

      await Promise.all(
        pair.map(async chunk => {
          try {
            const payload = await safeFetchJson(
              `${getApiBase()}/api/quotes?syms=${encodeURIComponent(chunk.join(","))}`
            );
            const items = Array.isArray(payload) ? payload : (payload?.quotes || []);
            items.forEach(item => {
              if (item && item.symbol) stockMap[item.symbol] = item;
            });
          } catch (err) {
            appLog(`Chunk error: ${err.message}`, "ERROR");
          }
          completed += chunk.length;
        })
      );

      renderTable();
    }

    try {
      localStorage.setItem(QUOTES_CACHE_KEY, JSON.stringify(stockMap));
    } catch (e) {}

    const allLoaded = Object.values(stockMap);
    moverBannerEl.textContent = `✅ Active: ${allLoaded.length} / ${total} NSE stocks loaded • 3-Gate Telegram Scanner Running`;

    const batchMovers = batch.filter(s => stockMap[s] && Math.abs(stockMap[s].pct) >= 0.5);
    await run3GateScannerOnCandidates(batchMovers);
  } finally {
    isScanning = false;
  }
}

document.getElementById("toggleLogsBtn").onclick = () => document.getElementById("logPanel")?.classList.toggle("hidden");
document.getElementById("clearLogsBtn").onclick = () => {
  logList.length = 0;
  document.getElementById("logCount").textContent = "0";
  document.getElementById("logOutput").textContent = "Logs cleared.";
};

let searchTimer = null;
searchInput.oninput = () => {
  renderTable();
  clearTimeout(searchTimer);
  const q = searchInput.value.trim().toUpperCase();
  if (q.length >= 2) {
    searchTimer = setTimeout(async () => {
      const matches = allSymbols.filter(s => s.includes(q) && !stockMap[s]).slice(0, 20);
      if (matches.length > 0) {
        try {
          const payload = await safeFetchJson(`${getApiBase()}/api/quotes?syms=${encodeURIComponent(matches.join(","))}`);
          const items = Array.isArray(payload) ? payload : (payload?.quotes || []);
          items.forEach(item => { if (item && item.symbol) stockMap[item.symbol] = item; });
          renderTable();
        } catch (err) {}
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
  if (minPriceInput.value !== "" || maxPriceInput.value !== "") {
    document.querySelectorAll(".pill").forEach(b => b.classList.remove("active"));
    minPrice = minPriceInput.value !== "" ? Number(minPriceInput.value) : 0;
    maxPrice = maxPriceInput.value !== "" ? Number(maxPriceInput.value) : Infinity;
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
    sortCol = "pct";
    sortAsc = dirFilter === "low";
    renderTable();
  };
});

document.querySelectorAll("th[data-sort]").forEach(th => {
  th.onclick = () => {
    const col = th.dataset.sort === "diff" ? "pct" : th.dataset.sort;
    if (sortCol === col) {
      sortAsc = !sortAsc;
    } else {
      sortCol = col;
      sortAsc = col === "symbol";
    }
    renderTable();
  };
});

document.getElementById("exportBtn").onclick = () => {
  if (typeof XLSX === "undefined") {
    appLog("TypeError: XLSX library not loaded", "TYPE_ERROR");
    return;
  }
  const rows = Object.values(stockMap).map(s => ({
    Symbol: s.symbol,
    "Live Price (INR)": Number(s.price.toFixed(2)),
    "Change (%)": Number(s.pct.toFixed(2)),
    "Value Diff": Number(s.diff.toFixed(2)),
    "High - Curr": Number(s.highCurr.toFixed(2)),
    "Curr - Low": Number(s.currLow.toFixed(2))
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "NSE All Stocks");
  XLSX.writeFile(wb, "NSE_All_Stocks_Screener.xlsx");
};

document.getElementById("scanGateBtn").onclick = async () => {
  moverBannerEl.textContent = "🚀 Running 3-Gate Deep Scan (60%-90% ATH Low + 0%-20% Recovery + News)...";
  const q = searchInput.value.trim().toUpperCase();
  const targets = q && allSymbols.includes(q)
    ? [q]
    : Object.keys(stockMap).slice(0, 25);
  await run3GateScannerOnCandidates(targets);
  moverBannerEl.textContent = `✅ 3-Gate Deep Scan finished (${Object.keys(stockMap).length} / ${allSymbols.length} stocks loaded)`;
};

document.getElementById("openNewsBtn").onclick = async () => {
  const modal = document.getElementById("newsModal");
  const newsList = document.getElementById("newsList");
  modal.classList.remove("hidden");
  newsList.innerHTML = "Loading latest NSE market headlines...";
  try {
    const gHost = ["news", "google", "com"].join(".");
        const rssUrl = `https://${gHost}/rss/search?q=${encodeURIComponent("NSE stock market India when:1d")}&hl=en-IN&gl=IN&ceid=IN:en`;
    const res = await fetch(`${getApiBase()}/api/proxy?url=${encodeURIComponent(rssUrl)}`);
    const xmlText = await res.text();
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
  appLog(`App booted on ${window.location.hostname || "local"}`);
  renderTable();
  await loadAllNseSymbols();
  await scanNextBatch(500);
  setInterval(() => scanNextBatch(500), 60000);
})();
