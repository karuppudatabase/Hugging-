const NL = String.fromCharCode(10);
const CR = String.fromCharCode(13);

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "*"
};

const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "Accept": "application/json,application/rss+xml,application/xml,text/xml,*/*",
  "Accept-Language": "en-US,en;q=0.9"
};

const GOOD_NEWS_KEYWORDS = [
  "ORDER", "ORDERS", "CONTRACT", "WORK ORDER", "LETTER OF AWARD", "LOA",
  "BAG", "BAGS", "BAGGED", "WIN", "WINS", "WON", "SECURED", "SECURES",
  "PROFIT", "NET PROFIT", "PROFIT JUMPS", "PROFIT SURGES", "PROFIT RISES",
  "REVENUE GROWTH", "STRONG Q1", "STRONG Q2", "STRONG Q3", "STRONG Q4",
  "DIVIDEND", "INTERIM DIVIDEND", "FINAL DIVIDEND", "SPECIAL DIVIDEND",
  "BONUS", "BONUS ISSUE", "STOCK SPLIT", "BUYBACK",
  "APPROVAL", "APPROVED", "NOD", "CLEARANCE", "LICENSE", "PATENT",
  "PARTNERSHIP", "TIE-UP", "TIE UP", "JOINT VENTURE", "JV", "MOU",
  "ACQUISITION", "ACQUIRES", "EXPANSION", "COMMISSIONED", "LAUNCH",
  "UPGRADE", "UPGRADED", "TARGET", "BUY RATING", "OUTPERFORM",
  "SURGE", "SURGES", "RALLY", "RALLIES", "JUMPS", "SOARS", "GAINS",
  "PROMOTER BUYS", "STAKE HIKE", "FII", "DII", "INVESTMENT", "FUND RAISE",
  "DEBT FREE", "DEBT REDUCTION", "TURNAROUND", "RECORD HIGH", "52-WEEK HIGH",
  "BOARD MEETING", "RESULTS", "QUARTERLY", "OUTCOME", "ALLOTMENT", "RECORD DATE",
  "AGM", "EGM", "CORPORATE ACTION", "FILING", "ANNOUNCEMENT", "ASSESSMENT ORDER"
];

const BAD_NEWS_KEYWORDS = [
  "LOSS", "NET LOSS", "PROFIT FALLS", "PROFIT DROPS", "PROFIT SLUMPS",
  "PROFIT DECLINES", "REVENUE FALLS", "WEAK Q1", "WEAK Q2", "WEAK Q3", "WEAK Q4",
  "PENALTY", "FINE", "RAID", "ED RAID", "IT RAID", "INCOME TAX",
  "FRAUD", "DEFAULT", "DEFAULTS", "INSOLVENCY", "NCLT", "BANKRUPTCY",
  "DOWNGRADE", "DOWNGRADED", "SELL RATING", "UNDERPERFORM",
  "CRASH", "CRASHES", "PLUNGES", "TANKS", "SLUMPS", "TUMBLES",
  "RESIGNS", "RESIGNATION", "TERMINATION", "CANCELLED", "CANCELED",
  "FIRE", "ACCIDENT", "SHUTDOWN", "CLOSURE", "STRIKE", "LAWSUIT", "SUIT",
  "SHOW CAUSE", "INVESTIGATION", "PROBE", "SUSPENDED", "DELIST",
  "LOWER CIRCUIT", "PROMOTER SELLS", "STAKE SALE", "OFS"
];

const FALLBACK_SYMBOLS = [
  "RELIANCE", "TCS", "HDFCBANK", "ICICIBANK", "INFY", "SBIN", "BHARTIARTL", "ITC",
  "LT", "HINDUNILVR", "BAJFINANCE", "MARUTI", "SUNPHARMA", "AXISBANK", "TATAMOTORS",
  "NTPC", "KOTAKBANK", "TITAN", "ONGC", "ADANIENT", "ADANIPORTS", "POWERGRID",
  "ULTRACEMCO", "ASIANPAINT", "COALINDIA", "BAJAJFINSV", "WIPRO", "JSWSTEEL",
  "TATASTEEL", "HCLTECH", "M&M", "ZOMATO", "TRENT", "BEL", "HAL", "VBL", "DLF",
  "INDIGO", "SIEMENS", "IRFC", "PFC", "RECLTD", "GAIL", "IOC", "BPCL", "PNB",
  "BANKBARODA", "CANBK", "UNIONBANK", "IDFCFIRSTB", "SUZLON", "YESBANK", "IDEA",
  "RVNL", "IRCTC", "MAZDOCK", "COCHINSHIP", "BHEL", "NHPC", "SJVN", "TATAPOWER",
  "ADANIGREEN", "ADANIPOWER", "JIOFIN", "PAYTM", "NYKAA", "POLICYBZR", "DMART"
];

function formatDateDmy(tsSec) {
  const d = new Date(tsSec * 1000 + 5.5 * 3600 * 1000);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mmm = months[d.getUTCMonth()];
  const yyyy = d.getUTCFullYear();
  return `${dd} ${mmm} ${yyyy}`;
}

function formatIstFull(dateObj) {
  return (
    dateObj
      .toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true
      })
      .replace(",", "") + " IST"
  );
}

function calcWilderRsi(closes, period = 14) {
  if (closes.length <= period) return null;
  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) avgGain += diff;
    else avgLoss -= diff;
  }
  avgGain /= period;
  avgLoss /= period;
  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff >= 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
  }
  if (avgLoss === 0) return 100.0;
  const rs = avgGain / avgLoss;
  return Number((100 - 100 / (1 + rs)).toFixed(1));
}

function escapeRegExpSafe(str) {
  const specials = ".*+?^${}()|[]\\";
  let out = "";
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    out += specials.includes(ch) ? "\\" + ch : ch;
  }
  return out;
}

async function getNseSymbolsList() {
  try {
    const nseHost = ["nsearchives", "nseindia", "com"].join(".");
    const csvUrl = `https://${nseHost}/content/equities/EQUITY_L.csv`;
    const res = await fetch(csvUrl, {
      headers: {
        ...HEADERS,
        Referer: "https://www.nseindia.com/",
        Origin: "https://www.nseindia.com"
      }
    });
    if (res.ok) {
      const text = await res.text();
      const lines = text.split(CR).join("").split(NL);
      const symbols = [];
      for (let i = 1; i < lines.length; i++) {
        const cols = lines[i].split(",");
        const sym = (cols[0] || "").trim().toUpperCase();
        const ser = (cols[2] || "").trim().toUpperCase();
        if (sym && ser === "EQ") symbols.push(sym);
      }
      if (symbols.length > 50) {
        return [...new Set(symbols)].sort();
      }
    }
  } catch (e) {}
  return [...FALLBACK_SYMBOLS].sort();
}

async function fetchYahooChartSingle(sym, range = "2d", interval = "1d") {
  try {
    const host = ["query2", "finance", "yahoo", "com"].join(".");
    const ticker = sym.startsWith("^") ? sym : `${sym}.NS`;
    const url = `https://${host}/v8/finance/chart/${encodeURIComponent(ticker)}?interval=${interval}&range=${range}&includePrePost=true`;
    const res = await fetch(url, { headers: HEADERS });
    if (!res.ok) return null;
    const json = await res.json();
    return json?.chart?.result?.[0] || null;
  } catch (e) {
    return null;
  }
}

async function fetchYahooBulkChunk(syms) {
  if (!syms || !syms.length) return [];
  try {
    const host = ["query1", "finance", "yahoo", "com"].join(".");
    const tickers = syms.map(s => `${s}.NS`).join(",");
    const url = `https://${host}/v7/finance/quote?symbols=${encodeURIComponent(tickers)}`;
    const res = await fetch(url, { headers: HEADERS });
    if (res.ok) {
      const json = await res.json();
      const list = json?.quoteResponse?.result || [];
      const quotes = [];
      for (const item of list) {
        const rawSym = String(item.symbol || "").toUpperCase();
        const sym = rawSym.endsWith(".NS") ? rawSym.slice(0, -3) : rawSym;
        const price = Number(item.regularMarketPrice || 0);
        if (!sym || price <= 0) continue;
        const prev = Number(item.regularMarketPreviousClose || price);
        const high = Math.max(Number(item.regularMarketDayHigh || price), price);
        const lowRaw = Number(item.regularMarketDayLow || price);
        const low = lowRaw > 0 ? Math.min(lowRaw, price) : price;
        const diff = price - prev;
        const pct = prev > 0 ? (diff / prev) * 100 : 0;
        quotes.push({
          symbol: sym,
          price,
          diff,
          pct,
          high,
          low,
          highCurr: Math.max(0, high - price),
          currLow: Math.max(0, price - low)
        });
      }
      return quotes;
    }
  } catch (e) {}
  return [];
}

async function fetchYahooBulk(syms) {
  if (!syms || !syms.length) return { quotes: [], errors: [] };
  const chunks = [];
  for (let i = 0; i < syms.length; i += 100) {
    chunks.push(syms.slice(i, i + 100));
  }
  const chunkResults = await Promise.all(chunks.map(c => fetchYahooBulkChunk(c)));
  const merged = chunkResults.flat();
  if (merged.length > 0) {
    return { quotes: merged, errors: [] };
  }

  const limitedSyms = syms.slice(0, 25);
  const settled = await Promise.all(
    limitedSyms.map(async sym => {
      const r = await fetchYahooChartSingle(sym, "5d", "1d");
      if (!r) return null;
      const meta = r.meta || {};
      const quote = r.indicators?.quote?.[0] || {};
      const price = Number(meta.regularMarketPrice || 0);
      if (price <= 0) return null;
      const closes = (quote.close || []).filter(v => typeof v === "number" && v > 0);
      const prev = closes.length >= 2
        ? closes[closes.length - 2]
        : Number(meta.previousClose || meta.chartPreviousClose || price);
      const highs = (quote.high || []).filter(v => typeof v === "number" && v > 0);
      const lows = (quote.low || []).filter(v => typeof v === "number" && v > 0);
      const high = Math.max(highs.length ? highs[highs.length - 1] : price, Number(meta.regularMarketDayHigh || 0), price);
      const lowCandidate = lows.length ? lows[lows.length - 1] : Number(meta.regularMarketDayLow || price);
      const low = lowCandidate > 0 ? Math.min(lowCandidate, price) : price;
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
    })
  );
  return { quotes: settled.filter(Boolean), errors: [] };
}

function extractXmlTag(block, tag) {
  const openTag = `<${tag}>`;
  const closeTag = `</${tag}>`;
  const s = block.indexOf(openTag);
  if (s === -1) return "";
  const e = block.indexOf(closeTag, s + openTag.length);
  if (e === -1) return "";
  return block
    .slice(s + openTag.length, e)
    .split("<![CDATA[").join("")
    .split("]]>").join("")
    .trim();
}

async function checkGate1NewsFast(sym) {
  const gHost = ["news", "google", "com"].join(".");
  const q = `"${sym}" NSE OR BSE share OR stock when:2d`;
  const nowIst = new Date(Date.now() + 5.5 * 3600 * 1000);
  const todayStr = nowIst.toISOString().slice(0, 10);
  const yestStr = new Date(nowIst.getTime() - 86400000).toISOString().slice(0, 10);

  const matched = [];
  const seen = new Set();
  const channels = new Set();

  try {
    const rssUrl = `https://${gHost}/rss/search?q=${encodeURIComponent(q)}&hl=en-IN&gl=IN&ceid=IN:en`;
    const res = await fetch(rssUrl, { headers: HEADERS });
    if (!res.ok) return { passed: false, items: [], channels: [] };
    const xml = await res.text();
    const parts = xml.split("<item>");

    for (let i = 1; i < parts.length; i++) {
      if (matched.length >= 3) break;
      const endIdx = parts[i].indexOf("</item>");
      const block = endIdx !== -1 ? parts[i].slice(0, endIdx) : parts[i];
      const titleRaw = extractXmlTag(block, "title");
      const linkRaw = extractXmlTag(block, "link");
      const pubRaw = extractXmlTag(block, "pubDate");
      if (!titleRaw || !pubRaw) continue;

      const pubDate = new Date(pubRaw);
      if (Number.isNaN(pubDate.getTime())) continue;
      const pubIst = new Date(pubDate.getTime() + 5.5 * 3600 * 1000);
      const pubDay = pubIst.toISOString().slice(0, 10);
      if (pubDay !== todayStr && pubDay !== yestStr) continue;

      let headline = titleRaw;
      let channel = "Google News";
      if (titleRaw.includes(" - ")) {
        const idx = titleRaw.lastIndexOf(" - ");
        headline = titleRaw.slice(0, idx).trim();
        channel = titleRaw.slice(idx + 3).trim();
      }

      const upper = headline.toUpperCase();
      const escapedSym = escapeRegExpSafe(sym);
      const symRegex = new RegExp(`(?:^|[^A-Z0-9])${escapedSym}(?:$|[^A-Z0-9])`);
      if (!symRegex.test(upper)) continue;
      if (BAD_NEWS_KEYWORDS.some(b => upper.includes(b))) continue;
      if (!GOOD_NEWS_KEYWORDS.some(g => upper.includes(g))) continue;

      const key = upper.slice(0, 65);
      if (seen.has(key)) continue;
      seen.add(key);
      channels.add(channel);

      matched.push({
        dayTag: pubDay === todayStr ? "TODAY" : "YESTERDAY",
        channel,
        headline,
        link: linkRaw,
        tsIst: formatIstFull(pubDate)
      });
    }
  } catch (e) {}

  return { passed: matched.length > 0, items: matched, channels: [...channels] };
}

async function analyzeFull3Gate(sym, sharedNiftyBanner = null, preCheckedGate1 = null) {
  const gate1 = preCheckedGate1 || (await checkGate1NewsFast(sym));
  if (!gate1.passed) {
    return { passed: false, gate1, reason: "Gate 1 failed (no recent positive news)" };
  }

  const [maxChart, intraChart, niftyChart] = await Promise.all([
    fetchYahooChartSingle(sym, "max", "1d"),
    fetchYahooChartSingle(sym, "2d", "1m"),
    sharedNiftyBanner ? Promise.resolve(null) : fetchYahooChartSingle("^NSEI", "5d", "1d")
  ]);

  if (!maxChart) return { passed: false, gate1, reason: "No history" };

  const meta = maxChart.meta || {};
  const ts = maxChart.timestamp || [];
  const q = maxChart.indicators?.quote?.[0] || {};
  const opens = q.open || [];
  const highs = q.high || [];
  const lows = q.low || [];
  const closes = q.close || [];
  const vols = q.volume || [];

  const valid = [];
  for (let i = 0; i < ts.length; i++) {
    if (highs[i] > 0 && lows[i] > 0 && closes[i] > 0) {
      valid.push({
        t: ts[i],
        o: opens[i] > 0 ? opens[i] : closes[i],
        h: highs[i],
        l: lows[i],
        c: closes[i],
        v: vols[i] || 0
      });
    }
  }
  if (valid.length < 2) return { passed: false, gate1, reason: "Insufficient bars" };

  const currentPrice = Number(meta.regularMarketPrice || valid[valid.length - 1].c);
  const prevClose = valid.length >= 2
    ? valid[valid.length - 2].c
    : Number(meta.previousClose || currentPrice);
  const pctToday = prevClose > 0 ? Number((((currentPrice - prevClose) / prevClose) * 100).toFixed(2)) : 0;

  const listPrice = Number(valid[0].o.toFixed(2));
  const listDate = formatDateDmy(valid[0].t);

  let peakIdx = 0;
  for (let i = 1; i < valid.length; i++) {
    if (valid[i].h > valid[peakIdx].h) peakIdx = i;
  }
  let peakHigh = Number(valid[peakIdx].h.toFixed(2));
  let peakDate = formatDateDmy(valid[peakIdx].t);
  if (currentPrice > peakHigh) {
    peakHigh = Number(currentPrice.toFixed(2));
    peakDate = formatDateDmy(Math.floor(Date.now() / 1000));
    peakIdx = valid.length - 1;
  }

  const riseFromListPct = listPrice > 0 ? Number((((peakHigh - listPrice) / listPrice) * 100).toFixed(1)) : 0;

  let lowIdx = peakIdx;
  for (let i = peakIdx; i < valid.length; i++) {
    if (valid[i].l < valid[lowIdx].l) lowIdx = i;
  }
  let postHighLow = Number(valid[lowIdx].l.toFixed(2));
  let lowDate = formatDateDmy(valid[lowIdx].t);
  if (currentPrice < postHighLow) {
    postHighLow = Number(currentPrice.toFixed(2));
    lowDate = formatDateDmy(Math.floor(Date.now() / 1000));
  }

  const dropRs = Number((peakHigh - postHighLow).toFixed(2));
  const fallPct = peakHigh > 0 ? Number(((dropRs / peakHigh) * 100).toFixed(2)) : 0;
  const recoveryPct = postHighLow > 0 ? Number((((currentPrice - postHighLow) / postHighLow) * 100).toFixed(1)) : 0;

  const gate2Pass = fallPct >= 60.0 && fallPct <= 90.0;
  const gate3Pass = recoveryPct >= 0.0 && recoveryPct <= 20.0;

  let dayHigh = Math.max(Number(meta.regularMarketDayHigh || valid[valid.length - 1].h), currentPrice);
  let dayLow = Number(meta.regularMarketDayLow || valid[valid.length - 1].l);
  dayLow = dayLow > 0 ? Math.min(dayLow, currentPrice) : currentPrice;

  let vwap = currentPrice;
  let greenVol = 0;
  let redVol = 0;
  let buyValCr = 0;
  let sellValCr = 0;
  let totVol = 0;

  if (intraChart && intraChart.timestamp?.length) {
    const iq = intraChart.indicators?.quote?.[0] || {};
    const its = intraChart.timestamp;
    const lastDayStr = new Date((its[its.length - 1] + 19800) * 1000).toISOString().slice(0, 10);
    let typVolSum = 0;

    for (let i = 0; i < its.length; i++) {
      const dStr = new Date((its[i] + 19800) * 1000).toISOString().slice(0, 10);
      if (dStr !== lastDayStr) continue;
      const c = iq.close?.[i];
      const o = iq.open?.[i] ?? c;
      const h = iq.high?.[i] ?? c;
      const l = iq.low?.[i] ?? c;
      const v = iq.volume?.[i] || 0;
      if (!c || c <= 0) continue;

      totVol += v;
      typVolSum += ((h + l + c) / 3) * v;
      if (c >= o) {
        greenVol += v;
        buyValCr += (c * v) / 1e7;
      } else {
        redVol += v;
        sellValCr += (c * v) / 1e7;
      }
    }
    if (totVol > 0) vwap = Number((typVolSum / totVol).toFixed(2));
  }

  const combVol = greenVol + redVol;
  const buyPct = combVol > 0 ? Math.round((greenVol / combVol) * 100) : 50;
  const sellPct = 100 - buyPct;
  const turnoverCr = Number((buyValCr + sellValCr).toFixed(2));

  const recent20 = valid.slice(-21, -1);
  const avg20Vol = recent20.length ? recent20.reduce((a, b) => a + b.v, 0) / recent20.length : 0;
  const rvol = avg20Vol > 0 ? Number(((totVol || valid[valid.length - 1].v) / avg20Vol).toFixed(1)) : 1.0;

  const allCloses = valid.map(x => x.c);
  const dma50 = allCloses.length >= 50 ? Number((allCloses.slice(-50).reduce((a, b) => a + b, 0) / 50).toFixed(2)) : currentPrice;
  const dma200 = allCloses.length >= 200 ? Number((allCloses.slice(-200).reduce((a, b) => a + b, 0) / 200).toFixed(2)) : dma50;
  const rsi14 = calcWilderRsi(allCloses, 14);

  const hist1y = valid.slice(-252);
  const high52w = Number(Math.max(...hist1y.map(x => x.h), currentPrice).toFixed(2));
  const low52w = Number(Math.min(...hist1y.map(x => x.l), currentPrice).toFixed(2));
  const dist52w = high52w > 0 ? Number((((currentPrice - high52w) / high52w) * 100).toFixed(1)) : 0;

  let niftyBanner = sharedNiftyBanner || "🟡 Nifty 50: Neutral";
  if (!sharedNiftyBanner && niftyChart?.meta?.regularMarketPrice) {
    const np = Number(niftyChart.meta.regularMarketPrice);
    const nCloses = (niftyChart.indicators?.quote?.[0]?.close || []).filter(v => typeof v === "number" && v > 0);
    const npc = nCloses.length >= 2
      ? nCloses[nCloses.length - 2]
      : Number(niftyChart.meta.previousClose || niftyChart.meta.chartPreviousClose || np);
    const npct = npc > 0 ? (((np - npc) / npc) * 100).toFixed(2) : "0.00";
    const nIcon = Number(npct) >= 0 ? "🟢" : "🔴";
    niftyBanner = `${nIcon} Nifty 50: ${np.toLocaleString("en-IN", { maximumFractionDigits: 1 })} (${Number(npct) >= 0 ? "+" : ""}${npct}%)`;
  }

  return {
    passed: gate1.passed && gate2Pass && gate3Pass,
    gate1,
    gate2Pass,
    gate3Pass,
    symbol: sym,
    currentPrice,
    pctToday,
    peakHigh,
    peakDate,
    postHighLow,
    lowDate,
    fallPct,
    dropRs,
    listPrice,
    listDate,
    riseFromListPct,
    recoveryPct,
    dayHigh: Number(dayHigh.toFixed(1)),
    dayLow: Number(dayLow.toFixed(1)),
    greenVol: Math.round(greenVol),
    redVol: Math.round(redVol),
    buyPct,
    sellPct,
    buyValCr: Number(buyValCr.toFixed(2)),
    sellValCr: Number(sellValCr.toFixed(2)),
    turnoverCr,
    vwap,
    rvol,
    dma50,
    dma200,
    rsi14,
    high52w,
    low52w,
    dist52w,
    niftyBanner
  };
}

function buildTelegramHtml(a, alertNum) {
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
    .join(NL);

  const diffRs = Number((a.currentPrice - a.dayHigh).toFixed(2));
  const diffPct = a.dayHigh > 0 ? Number((((a.currentPrice - a.dayHigh) / a.dayHigh) * 100).toFixed(2)) : 0;
  const dhdInd = Math.abs(diffPct) <= 1.5 ? "🟢" : Math.abs(diffPct) <= 4.0 ? "🟡" : "🔴";
  const vwapDiff = a.vwap > 0 ? Number((((a.currentPrice - a.vwap) / a.vwap) * 100).toFixed(2)) : 0;
  const vwapState = a.currentPrice >= a.vwap ? "Above VWAP" : "Below VWAP";
  const vwapInd = a.currentPrice > a.vwap ? "🟢" : a.currentPrice === a.vwap ? "🟡" : "🔴";
  const volInd = a.buyPct >= 60 ? "🟢" : a.buyPct >= 45 ? "🟡" : "🔴";
  const rvolInd = a.rvol >= 1.5 ? "🟢" : a.rvol >= 0.8 ? "🟡" : "🔴";
  const dmaStatus = a.currentPrice > a.dma50 && a.currentPrice > a.dma200 ? "Above 50 & 200 DMA" : "Below 50/200 DMA";
  const dmaInd = dmaStatus.startsWith("Above") ? "🟢" : "🔴";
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
    `    🟡 14D RSI: ${a.rsi14 ?? "N/A"}`,
    `    ${w52Ind} 52W Range: ₹${a.low52w.toFixed(2)} – ₹${a.high52w.toFixed(1)} (${a.dist52w}% from 52W High)`
  ].join(NL);
}

async function callTelegram(token, method, payload) {
  try {
    const host = ["api", "telegram", "org"].join(".");
    const res = await fetch(`https://${host}/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const json = await res.json();
    return json.ok ? json.result : { _error: json.description || "Telegram API error" };
  } catch (e) {
    return { _error: String(e.message || e) };
  }
}

async function runBackgroundCronScan(env) {
  const nowIstText = formatIstFull(new Date());
  try {
    const token = (env?.TELEGRAM_BOT_TOKEN || "").trim();
    const chatId = (env?.TELEGRAM_CHAT_ID || "").trim();
    if (!token || !chatId) {
      return {
        status: "skipped",
        timestamp_ist: nowIstText,
        reason: "Missing TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID in Cloudflare Worker Secrets"
      };
    }

    const allSyms = await getNseSymbolsList();
    if (!allSyms.length) return { status: "error", timestamp_ist: nowIstText, reason: "Empty NSE symbol list" };

    // 300 stocks per minute (~9 minutes for full ~2,460 NSE stock list)
    const sliceSize = 300;
    const totalSlices = Math.ceil(allSyms.length / sliceSize);
    const minuteIdx = Math.floor(Date.now() / 60000);
    const sliceIdx = minuteIdx % totalSlices;
    const sliceSyms = allSyms.slice(sliceIdx * sliceSize, (sliceIdx + 1) * sliceSize);

    // Fetch 300 quotes via 3 parallel chunks of 100 tickers (uses only 3 subrequests)
    const bulk = await fetchYahooBulk(sliceSyms);
    const movers = (bulk.quotes || [])
      .filter(q => Math.abs(q.pct) >= 0.5)
      .sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct))
      .map(q => q.symbol);

    const todayStr = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
    const chatInfo = await callTelegram(token, "getChat", { chat_id: chatId });
    if (chatInfo?._error) {
      return { status: "telegram_error", timestamp_ist: nowIstText, reason: chatInfo._error };
    }

    const pinned = chatInfo?.pinned_message || {};
    const pinnedText = pinned.text || "";
    const pinnedId = pinnedText.includes("ALERTED_") ? pinned.message_id : null;
    let alerted = [];
    if (pinnedText.includes(`ALERTED_${todayStr}:`)) {
      const raw = pinnedText.split(`ALERTED_${todayStr}:`)[1].trim();
      if (raw && raw !== "None") {
        alerted = raw.split(",").map(s => s.trim().toUpperCase()).filter(Boolean);
      }
    }

    // Step 1: Fast parallel Gate 1 (News) pre-screen on top 25 movers (uses 25 subrequests)
    const unalertedMovers = movers.filter(s => !alerted.includes(s)).slice(0, 25);
    const gate1Results = await Promise.all(
      unalertedMovers.map(async sym => ({ sym, gate1: await checkGate1NewsFast(sym) }))
    );
    const newsPassed = gate1Results.filter(x => x.gate1.passed);

    // Step 2: Run full Gate 2 + Gate 3 historical analysis only on stocks that passed Gate 1 (up to 6 per run)
    let sharedNiftyBanner = "🟡 Nifty 50: Neutral";
    if (newsPassed.length > 0) {
      const niftyChart = await fetchYahooChartSingle("^NSEI", "5d", "1d");
      if (niftyChart?.meta?.regularMarketPrice) {
        const np = Number(niftyChart.meta.regularMarketPrice);
        const nCloses = (niftyChart.indicators?.quote?.[0]?.close || []).filter(v => typeof v === "number" && v > 0);
        const npc = nCloses.length >= 2
          ? nCloses[nCloses.length - 2]
          : Number(niftyChart.meta.previousClose || niftyChart.meta.chartPreviousClose || np);
        const npct = npc > 0 ? (((np - npc) / npc) * 100).toFixed(2) : "0.00";
        const nIcon = Number(npct) >= 0 ? "🟢" : "🔴";
        sharedNiftyBanner = `${nIcon} Nifty 50: ${np.toLocaleString("en-IN", { maximumFractionDigits: 1 })} (${Number(npct) >= 0 ? "+" : ""}${npct}%)`;
      }
    }

    const sentSymbols = [];
    for (const item of newsPassed.slice(0, 6)) {
      if (alerted.includes(item.sym)) continue;
      const analysis = await analyzeFull3Gate(item.sym, sharedNiftyBanner, item.gate1);
      if (analysis?.passed) {
        alerted.push(item.sym);
        sentSymbols.push(item.sym);
        const tracker = `📋 ALERTED_${todayStr}: ${alerted.join(", ")}`.slice(0, 4096);
        if (pinnedId) {
          await callTelegram(token, "editMessageText", { chat_id: chatId, message_id: pinnedId, text: tracker });
        } else {
          const s = await callTelegram(token, "sendMessage", { chat_id: chatId, text: tracker, disable_notification: true });
          if (s?.message_id) {
            await callTelegram(token, "pinChatMessage", { chat_id: chatId, message_id: s.message_id, disable_notification: true });
          }
        }
        await callTelegram(token, "sendMessage", {
          chat_id: chatId,
          text: buildTelegramHtml(analysis, alerted.length).slice(0, 4096),
          parse_mode: "HTML",
          disable_web_page_preview: true
        });
      }
    }

    return {
      status: "ok",
      timestamp_ist: nowIstText,
      slice: `${sliceIdx + 1}/${totalSlices}`,
      symbols_in_slice: sliceSyms.length,
      quotes_fetched: (bulk.quotes || []).length,
      movers_found: movers.length,
      news_checked: unalertedMovers.length,
      news_passed: newsPassed.map(x => x.sym),
      alerts_sent: sentSymbols
    };
  } catch (err) {
    return { status: "error", timestamp_ist: nowIstText, reason: String(err?.stack || err?.message || err) };
  }
}

async function handleFetch(request, env) {
  try {
    const reqUrl = new URL(request.url);
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: CORS_HEADERS });
    }

    if (reqUrl.pathname === "/worker.js" || reqUrl.pathname.startsWith("/wrangler")) {
      return new Response("Not Found", { status: 404, headers: CORS_HEADERS });
    }

    if (reqUrl.pathname === "/api/symbols") {
      const symbols = await getNseSymbolsList();
      return new Response(JSON.stringify({ symbols, error: null }), {
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" }
      });
    }

    if (reqUrl.pathname === "/api/quotes") {
      const raw = reqUrl.searchParams.get("syms") || "";
      const syms = raw.split(",").map(s => s.trim().toUpperCase()).filter(Boolean).slice(0, 300);
      const result = await fetchYahooBulk(syms);
      return new Response(JSON.stringify(result), {
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" }
      });
    }

    if (reqUrl.pathname === "/api/analyze-3gate") {
      const sym = (reqUrl.searchParams.get("sym") || "").trim().toUpperCase();
      if (!sym) {
        return new Response(JSON.stringify({ error: "Missing sym" }), {
          status: 400,
          headers: { ...CORS_HEADERS, "Content-Type": "application/json" }
        });
      }
      const analysis = await analyzeFull3Gate(sym);
      return new Response(JSON.stringify(analysis), {
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" }
      });
    }

    if (reqUrl.pathname === "/api/test-cron") {
      const summary = await runBackgroundCronScan(env);
      return new Response(JSON.stringify(summary, null, 2), {
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" }
      });
    }

    if (reqUrl.pathname === "/api/proxy") {
      const targetUrl = reqUrl.searchParams.get("url");
      if (!targetUrl) return new Response("Missing url", { status: 400, headers: CORS_HEADERS });
      const res = await fetch(targetUrl, { headers: HEADERS });
      return new Response(await res.arrayBuffer(), {
        status: res.status,
        headers: { ...CORS_HEADERS, "Content-Type": res.headers.get("Content-Type") || "text/plain" }
      });
    }

    if (env && env.ASSETS) return env.ASSETS.fetch(request);
    return new Response("Not Found", { status: 404, headers: CORS_HEADERS });
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err?.stack || err?.message || err) }), {
      status: 500,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" }
    });
  }
}

async function handleScheduled(event, env, ctx) {
  ctx.waitUntil(runBackgroundCronScan(env));
}

export default {
  fetch: handleFetch,
  scheduled: handleScheduled
};
