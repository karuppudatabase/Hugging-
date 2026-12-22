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

