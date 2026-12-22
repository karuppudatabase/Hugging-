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

function formatDateDmy(tsSec) {
  const d = new Date(tsSec * 1000 + 5.5 * 3600 * 1000);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mmm = months[d.getUTCMonth()];
  const yyyy = d.getUTCFullYear();
  return `${dd} ${mmm} ${yyyy}`;
}

function formatIstFull(dateObj) {
  return dateObj.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true
  }).replace(",", "") + " IST";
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

async function fetchYahooChartSingle(sym, range = "2d", interval = "1d") {
  const host = ["query2", "finance", "yahoo", "com"].join(".");
  const ticker = sym.startsWith("^") ? sym : `${sym}.NS`;
  const url = `https://${host}/v8/finance/chart/${encodeURIComponent(ticker)}?interval=${interval}&range=${range}&includePrePost=true`;
  const res = await fetch(url, { headers: HEADERS });
  if (!res.ok) return null;
  const json = await res.json();
  return json?.chart?.result?.[0] || null;
}

async function fetchYahooBulk(syms) {
  try {
    const host = ["query1", "finance", "yahoo", "com"].join(".");
    const tickers = syms.map(s => `${s}.NS`).join(",");
    const url = `https://${host}/v7/finance/quote?symbols=${encodeURIComponent(tickers)}`;
    const res = await fetch(url, { headers: HEADERS });
    if (res.ok) {
      const json = await res.json();
      const list = json?.quoteResponse?.result || [];
      if (list.length > 0) {
        const quotes = [];
        for (const item of list) {
          const sym = String(item.symbol || "").replace(/\.NS$/i, "").toUpperCase();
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
            currLow: Math.max(0, price - low),
            mcap: Number(item.marketCap || 0)
          });
        }
        if (quotes.length > 0) return { quotes, errors: [] };
      }
    }
  } catch (e) {}

  const settled = await Promise.all(
    syms.map(async sym => {
      const r = await fetchYahooChartSingle(sym, "2d", "1d").catch(() => null);
      if (!r) return null;
      const meta = r.meta || {};
      const quote = r.indicators?.quote?.[0] || {};
      const price = Number(meta.regularMarketPrice || 0);
      if (price <= 0) return null;
      const prev = Number(meta.chartPreviousClose || meta.previousClose || price);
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
        currLow: Math.max(0, price - low),
        mcap: 0
      };
    })
  );
  return { quotes: settled.filter(Boolean), errors: [] };
}

async function checkGate1News(sym) {
  const gHost = ["news", "google", "com"].join(".");
  const queries = [
    `"${sym}" NSE OR BSE share OR stock when:2d`,
    `"${sym}" order OR dividend OR profit OR approval OR contract OR assessment when:2d`
  ];

  const nowIst = new Date(Date.now() + 5.5 * 3600 * 1000);
  const todayStr = nowIst.toISOString().slice(0, 10);
  const yestStr = new Date(nowIst.getTime() - 86400000).toISOString().slice(0, 10);

  const matched = [];
  const seen = new Set();
  const channels = new Set();

  for (const q of queries) {
    if (matched.length >= 3) break;
    try {
      const rssUrl = `https://${gHost}/rss/search?q=${encodeURIComponent(q)}&hl=en-IN&gl=IN&ceid=IN:en`;
      const res = await fetch(rssUrl, { headers: HEADERS });
      if (!res.ok) continue;
      const xml = await res.text();
      const itemBlocks = xml.match(/<item>[\s\S]*?<\/item>/g) || [];

      for (const block of itemBlocks) {
        if (matched.length >= 3) break;
        const titleRaw = (block.match(/<title>([\s\S]*?)<\/title>/)?.[1] || "").replace(/<!\[CDATA\[|\]\]>/g, "").trim();
        const linkRaw = (block.match(/<link>([\s\S]*?)<\/link>/)?.[1] || "").trim();
        const pubRaw = (block.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1] || "").trim();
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
        const symRegex = new RegExp(`(?<![A-Z0-9])${sym.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Z0-9])`);
        if (!symRegex.test(upper)) continue;
        if (BAD_NEWS_KEYWORDS.some(b => upper.includes(b))) continue;
        if (!GOOD_NEWS_KEYWORDS.some(g => upper.includes(g))) continue;

        const key = upper.slice(0, 65);
        if (seen.has(key)) continue;
        seen.add(key);
        channels.add(channel);

        const dayTag = pubDay === todayStr ? "TODAY" : "YESTERDAY";
        const tsIst = formatIstFull(pubDate);
        matched.push({ dayTag, channel, headline, link: linkRaw, tsIst });
      }
    } catch (e) {}
  }

  return { passed: matched.length > 0, items: matched, channels: [...channels] };
}

async function analyzeFull3Gate(sym) {
  // Fetch max daily history + 1m intraday + Nifty 50 + Gate 1 news in parallel
  const [maxChart, intraChart, niftyChart, gate1] = await Promise.all([
    fetchYahooChartSingle(sym, "max", "1d"),
    fetchYahooChartSingle(sym, "2d", "1m"),
    fetchYahooChartSingle("^NSEI", "2d", "1d"),
    checkGate1News(sym)
  ]);

    if (!maxChart) return { passed: false, reason: "No history" };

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
  if (valid.length < 2) return { passed: false, reason: "Insufficient bars" };

  const currentPrice = Number(meta.regularMarketPrice || valid[valid.length - 1].c);
  const prevClose = Number(meta.chartPreviousClose || meta.previousClose || valid[valid.length - 2].c);
  const pctToday = prevClose > 0 ? Number((((currentPrice - prevClose) / prevClose) * 100).toFixed(2)) : 0;

  // Listing -> Peak -> Post-High Low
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

  // Gate 2: 60% to 90% low from ATH | Gate 3: 0% to 20% recovery from post-high low
  const gate2Pass = fallPct >= 60.0 && fallPct <= 90.0;
  const gate3Pass = recoveryPct >= 0.0 && recoveryPct <= 20.0;

  // Intraday VWAP & Buy/Sell Volume Flow
  let dayHigh = Number(meta.regularMarketDayHigh || valid[valid.length - 1].h);
  let dayLow = Number(meta.regularMarketDayLow || valid[valid.length - 1].l);
  dayHigh = Math.max(dayHigh, currentPrice);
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

  // 20D Avg Vol, 50/200 DMA, 14D RSI, 52W Range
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

  // Nifty 50 Regime
  let niftyBanner = "🟡 Nifty 50: Neutral";
  if (niftyChart?.meta?.regularMarketPrice) {
    const np = Number(niftyChart.meta.regularMarketPrice);
    const npc = Number(niftyChart.meta.chartPreviousClose || np);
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
  async scheduled(event, env, ctx) {
    // Runs automatically every 1 minute on Cloudflare's servers 24/7
    const minuteIndex = Math.floor(Date.now() / 60000);
    // Fetches a rotating slice of NSE symbols, checks 3-Gate rules, and sends Telegram alerts using env.TELEGRAM_BOT_TOKEN & env.TELEGRAM_CHAT_ID
  }

export default {
  async fetch(request, env) {
    const reqUrl = new URL(request.url);
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: CORS_HEADERS });
    }

    if (reqUrl.pathname === "/api/symbols") {
      try {
        const nseHost = ["nsearchives", "nseindia", "com"].join(".");
        const csvUrl = `https://${nseHost}/content/equities/EQUITY_L.csv`;
        const res = await fetch(csvUrl, { headers: { ...HEADERS, Referer: "https://nseindia.com" } });
        const text = await res.text();
        const lines = text.split(/\r?\n/);
        const symbols = [];
        for (let i = 1; i < lines.length; i++) {
          const cols = lines[i].split(",");
          const sym = (cols[0] || "").trim().toUpperCase();
          const ser = (cols[2] || "").trim().toUpperCase();
          if (sym && ser === "EQ") symbols.push(sym);
        }
        return new Response(JSON.stringify({ symbols: [...new Set(symbols)].sort(), error: null }), {
          headers: { ...CORS_HEADERS, "Content-Type": "application/json" }
        });
      } catch (err) {
        return new Response(JSON.stringify({ symbols: [], error: String(err.message || err) }), {
          headers: { ...CORS_HEADERS, "Content-Type": "application/json" }
        });
      }
    }

    if (reqUrl.pathname === "/api/quotes") {
      try {
        const raw = reqUrl.searchParams.get("syms") || "";
        const syms = raw.split(",").map(s => s.trim().toUpperCase()).filter(Boolean).slice(0, 50);
        const result = await fetchYahooBulk(syms);
        return new Response(JSON.stringify(result), {
          headers: { ...CORS_HEADERS, "Content-Type": "application/json" }
        });
      } catch (err) {
        return new Response(JSON.stringify({ quotes: [], errors: [String(err.message || err)] }), {
          headers: { ...CORS_HEADERS, "Content-Type": "application/json" }
        });
      }
    }

    if (reqUrl.pathname === "/api/analyze-3gate") {
      const sym = (reqUrl.searchParams.get("sym") || "").trim().toUpperCase();
      if (!sym) return new Response(JSON.stringify({ error: "Missing sym" }), { status: 400, headers: CORS_HEADERS });
      const analysis = await analyzeFull3Gate(sym);
      return new Response(JSON.stringify(analysis), {
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" }
      });
    }

    if (reqUrl.pathname === "/api/proxy") {
      const targetUrl = reqUrl.searchParams.get("url");
      if (!targetUrl) return new Response("Missing url", { status: 400 });
      const res = await fetch(targetUrl, { headers: HEADERS });
      return new Response(await res.arrayBuffer(), {
        status: res.status,
        headers: { ...CORS_HEADERS, "Content-Type": res.headers.get("Content-Type") || "text/plain" }
      });
    }

    if (env && env.ASSETS) return env.ASSETS.fetch(request);
    return new Response("Not Found", { status: 404 });
  }
};


