const DEFAULT_TG_TOKEN = "__TELEGRAM_BOT_TOKEN__";
const DEFAULT_TG_CHAT_ID = "__TELEGRAM_CHAT_ID__";
const TG_TOKEN_KEY = "nse_screener_tg_token";
const TG_CHAT_KEY = "nse_screener_tg_chat";
const SYM_CACHE_KEY = "nse_screener_symbols_cache_v1";

const SEED_SYMBOLS = [
  "TATASTEEL", "TATAMOTORS", "TATAPOWER", "BANKBARODA", "PNB", "CANBK",
  "UNIONBANK", "IDFCFIRSTB", "FEDERALBNK", "ASHOKLEY", "BHEL", "BEL", "SAIL",
  "NMDC", "ONGC", "IOC", "BPCL", "GAIL", "NTPC", "POWERGRID", "COALINDIA",
  "IRFC", "RVNL", "IRCTC", "ZOMATO", "PAYTM", "NYKAA", "DELHIVERY", "SUZLON",
  "YESBANK", "IDEA", "HFCL", "NBCC", "HUDCO", "SJVN", "NHPC", "RECLTD", "PFC",
  "EXIDEIND", "AMARAJABAT", "MOTHERSON", "SONACOMS", "JIOFIN", "ABCAPITAL",
  "LTF", "MANAPPURAM", "MUTHOOTFIN", "CHOLAFIN", "LICHSGFIN", "CANFINHOME",
  "BIOCON", "LAURUSLABS", "GRANULES", "GLENMARK", "AUROPHARMA", "LUPIN",
  "CROMPTON", "HAVELLS", "VOLTAS", "BLUESTARCO", "WHIRLPOOL", "BATAINDIA",
  "VIPIND", "DEVYANI", "JUBLFOOD", "WESTLIFE", "TRIDENT", "WELSPUNLIV",
  "KPRMILL", "VARDHMAN", "DEEPAKNTR", "AARTIIND", "ATUL", "GNFC", "CHAMBLFERT",
  "RCF", "FACT", "COROMANDEL", "UPL", "PIIND", "SUMICHEM", "RALLIS"
];

let allSymbols = [...SEED_SYMBOLS];
let stockMap = {};
let batchCursor = 0;
let isScanning = false;

let minPrice = 100;
let maxPrice = 1000;
let dirFilter = "all";
let sortCol = "diff";
let sortAsc = false;

const loadedCountEl = document.getElementById("loadedCount");
const moverBannerEl = document.getElementById("moverBanner");
const searchInput = document.getElementById("searchInput");
const minPriceInput = document.getElementById("minPriceInput");
const maxPriceInput = document.getElementById("maxPriceInput");
const screenerBody = document.getElementById("screenerBody");
const matchingCountEl = document.getElementById("matchingCount");
const countAllEl = document.getElementById("countAll");
const countHighEl = document.getElementById("countHigh");
const countLowEl = document.getElementById("countLow");

function getCreds() {
  const t = (localStorage.getItem(TG_TOKEN_KEY) || "").trim();
  const c = (localStorage.getItem(TG_CHAT_KEY) || "").trim();
  return {
    token: t || (DEFAULT_TG_TOKEN.startsWith("__") ? "" : DEFAULT_TG_TOKEN),
    chatId: c || (DEFAULT_TG_CHAT_ID.startsWith("__") ? "" : DEFAULT_TG_CHAT_ID)
  };
}

async function sendTelegram(htmlText) {
  const { token, chatId } = getCreds();
  if (!token || !chatId) {
    alert("Set your Telegram Bot Token & Chat ID in Telegram Setup first.");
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
  try {
    const cached = JSON.parse(localStorage.getItem(SYM_CACHE_KEY) || "null");
    if (cached && cached.symbols?.length > 500 && Date.now() - cached.time < 86400000) {
      allSymbols = cached.symbols;
      return;
    }
  } catch (e) {}

  const nseHost = ["nsearchives", "nseindia", "com"].join(".");
  const csvUrl = `https://${nseHost}/content/equities/EQUITY_L.csv`;
  const proxyHost = ["api", "allorigins", "win"].join(".");
  const proxyUrl = `https://${proxyHost}/raw?url=${encodeURIComponent(csvUrl)}`;

  try {
    const res = await fetch(proxyUrl);
    const text = await res.text();
    if (text.includes("SYMBOL")) {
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
      }
    }
  } catch (e) {}
}

async function fetchQuote(sym) {
  const yHost = ["query1", "finance", "yahoo", "com"].join(".");
  const yUrl = `https://${yHost}/v8/finance/chart/${encodeURIComponent(sym)}.NS?interval=1d&range=2d`;
  const pHost = ["api", "allorigins", "win"].join(".");
  const pUrl = `https://${pHost}/raw?url=${encodeURIComponent(yUrl)}`;

  const res = await fetch(pUrl);
  if (!res.ok) return null;
  const json = await res.json();
  const result = json?.chart?.result?.[0];
  const meta = result?.meta || {};
  const quote = result?.indicators?.quote?.[0] || {};

  const price = Number(meta.regularMarketPrice || 0);
  if (price < 100 || price > 1000) return null;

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
    highCurr: high - price,
    currLow: price - low
  };
}

function updateBanner() {
  const allLoaded = Object.values(stockMap);
  loadedCountEl.textContent = allLoaded.length;

  const movers = allLoaded.filter(s => Math.abs(s.pct) >= 5 && Math.abs(s.pct) <= 7);
  if (movers.length > 0) {
    const preview = movers
      .slice(0, 5)
      .map(m => `${m.symbol} (${m.pct >= 0 ? "+" : ""}${m.pct.toFixed(2)}%)`)
      .join(", ");
    moverBannerEl.textContent = `🔥 ${movers.length} Mover(s) in 5%–7% zone: ${preview}`;
  } else {
    moverBannerEl.textContent = `Scanning NSE batches for 5%–7% movers... (${allLoaded.length} stocks in ₹100–₹1,000)`;
  }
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
    screenerBody.innerHTML = `<tr><td colspan="5" class="empty-row">Showing 0 matching stocks</td></tr>`;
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

async function scanNextBatch(batchSize = 25) {
  if (isScanning) return;
  isScanning = true;

  const batch = [];
  for (let i = 0; i < batchSize; i++) {
    batch.push(allSymbols[batchCursor % allSymbols.length]);
    batchCursor++;
  }

  for (let i = 0; i < batch.length; i += 5) {
    const slice = batch.slice(i, i + 5);
    await Promise.all(
      slice.map(async sym => {
        try {
          const item = await fetchQuote(sym);
          if (item) stockMap[sym] = item;
        } catch (e) {}
      })
    );
    updateBanner();
    renderTable();
  }

  isScanning = false;
}

// Price Range Pills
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
  if (customMin > 0 || customMax > 0) {
    document.querySelectorAll(".pill").forEach(b => b.classList.remove("active"));
    minPrice = customMin > 0 ? customMin : 100;
    maxPrice = customMax > 0 ? customMax : 1000;
    renderTable();
  }
}
minPriceInput.oninput = applyCustomRange;
maxPriceInput.oninput = applyCustomRange;

// Direction Pills
document.querySelectorAll(".dir-btn").forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll(".dir-btn").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    dirFilter = btn.dataset.dir;
    renderTable();
  };
});

// Column Sorting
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

searchInput.oninput = renderTable;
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
  XLSX.utils.book_append_sheet(wb, ws, "NSE Screener");
  XLSX.writeFile(wb, "NSE_Live_Screener.xlsx");
};

// Telegram Setup & Alert
document.getElementById("tgConfigToggle").onclick = () => {
  document.getElementById("tgConfigBox").classList.toggle("hidden");
};
document.getElementById("saveTgBtn").onclick = () => {
  localStorage.setItem(TG_TOKEN_KEY, document.getElementById("tgTokenInput").value.trim());
  localStorage.setItem(TG_CHAT_KEY, document.getElementById("tgChatIdInput").value.trim());
  alert("Telegram settings saved!");
};
document.getElementById("testTgBtn").onclick = async () => {
  const ok = await sendTelegram("✅ <b>Test Alert:</b> NSE Live Screener connected!");
  alert(ok ? "Telegram test sent!" : "Failed to send Telegram alert.");
};
document.getElementById("sendTgBtn").onclick = async () => {
  const movers = Object.values(stockMap).filter(s => Math.abs(s.pct) >= 5 && Math.abs(s.pct) <= 7);
  const list = movers.length ? movers : Object.values(stockMap).slice(0, 15);
  if (!list.length) return alert("Wait a few seconds for stocks to load first.");
  const lines = list.map(
    s => `${s.pct >= 0 ? "🟢" : "🔴"} <b>${s.symbol}</b>: ₹${s.price.toFixed(2)} (${s.pct >= 0 ? "+" : ""}${s.pct.toFixed(2)}%)`
  );
  const ok = await sendTelegram(`📊 <b>NSE ₹100–₹1,000 Screener</b>\n\n` + lines.join("\n"));
  alert(ok ? "Alert sent to Telegram!" : "Failed to send alert.");
};

// News Modal
document.getElementById("openNewsBtn").onclick = async () => {
  const modal = document.getElementById("newsModal");
  const newsList = document.getElementById("newsList");
  modal.classList.remove("hidden");
  newsList.innerHTML = "Loading latest NSE market headlines...";

  try {
    const gHost = ["news", "google", "com"].join(".");
    const rssUrl = `https://${gHost}/rss/search?q=${encodeURIComponent("NSE stock market India when:1d")}&hl=en-IN&gl=IN&ceid=IN:en`;
    const pHost = ["api", "allorigins", "win"].join(".");
    const res = await fetch(`https://${pHost}/raw?url=${encodeURIComponent(rssUrl)}`);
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

// Start
(async () => {
  const creds = getCreds();
  document.getElementById("tgTokenInput").value = creds.token;
  document.getElementById("tgChatIdInput").value = creds.chatId;
  await loadAllNseSymbols();
  await scanNextBatch(30);
  setInterval(() => scanNextBatch(25), 60000);
})();
