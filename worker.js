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
  "Accept": "application/json,text/plain,*/*",
  "Accept-Language": "en-US,en;q=0.9"
};

const RSS_HEADERS = {
  "Accept": "application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8",
  "Accept-Language": "en-IN,en;q=0.9"
};

const MIN_FALL_PCT = 50.0;
const MAX_FALL_PCT = 95.0;
const MIN_RECOVERY_PCT = 2.0;
const MAX_RECOVERY_PCT = 25.0;
const MIN_TODAY_GAIN_PCT = 1.5;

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

const NON_INDIAN_EXCHANGE_KEYWORDS = [
  "PSX", "KARACHI", "KSE-100", "KSE 100", "KSE-30", "KSE 30", "PAKISTAN",
  "ISLAMABAD", "LAHORE", "DHAKA", "DSE", "COLOMBO", "CSE",
  "NYSE", "NASDAQ", "DOW JONES", "S&P 500", "WALL STREET",
  "FTSE", "LONDON STOCK EXCHANGE", "NIKKEI", "TOKYO", "HANG SENG",
  "SHANGHAI", "KOSPI", "ASX", "TSX", "TORONTO", "EURONEXT", "DAX"
];

const FALLBACK_ENTRIES = [
  { symbol: "RELIANCE", name: "RELIANCE INDUSTRIES" },
  { symbol: "TCS", name: "TATA CONSULTANCY SERVICES" },
  { symbol: "HDFCBANK", name: "HDFC BANK" },
  { symbol: "ICICIBANK", name: "ICICI BANK" },
  { symbol: "INFY", name: "INFOSYS" },
  { symbol: "SBIN", name: "STATE BANK OF INDIA" },
  { symbol: "BHARTIARTL", name: "BHARTI AIRTEL" },
  { symbol: "ITC", name: "ITC" },
  { symbol: "LT", name: "LARSEN TOUBRO" },
  { symbol: "HINDUNILVR", name: "HINDUSTAN UNILEVER" },
  { symbol: "BAJFINANCE", name: "BAJAJ FINANCE" },
  { symbol: "MARUTI", name: "MARUTI SUZUKI" },
  { symbol: "SUNPHARMA", name: "SUN PHARMACEUTICAL" },
  { symbol: "AXISBANK", name: "AXIS BANK" },
  { symbol: "TATAMOTORS", name: "TATA MOTORS" },
  { symbol: "NTPC", name: "NTPC" },
  { symbol: "KOTAKBANK", name: "KOTAK MAHINDRA BANK" },
  { symbol: "TITAN", name: "TITAN COMPANY" },
  { symbol: "ONGC", name: "OIL AND NATURAL GAS" },
  { symbol: "ADANIENT", name: "ADANI ENTERPRISES" },
  { symbol: "ADANIPORTS", name: "ADANI PORTS" },
  { symbol: "POWERGRID", name: "POWER GRID" },
  { symbol: "ULTRACEMCO", name: "ULTRATECH CEMENT" },
  { symbol: "ASIANPAINT", name: "ASIAN PAINTS" },
  { symbol: "COALINDIA", name: "COAL INDIA" },
  { symbol: "WIPRO", name: "WIPRO" },
  { symbol: "JSWSTEEL", name: "JSW STEEL" },
  { symbol: "TATASTEEL", name: "TATA STEEL" },
  { symbol: "HCLTECH", name: "HCL TECHNOLOGIES" },
  { symbol: "ZOMATO", name: "ZOMATO" },
  { symbol: "TRENT", name: "TRENT" },
  { symbol: "BEL", name: "BHARAT ELECTRONICS" },
  { symbol: "HAL", name: "HINDUSTAN AERONAUTICS" },
  { symbol: "IRFC", name: "INDIAN RAILWAY FINANCE" },
  { symbol: "RVNL", name: "RAIL VIKAS NIGAM" },
  { symbol: "SUZLON", name: "SUZLON ENERGY" },
  { symbol: "SOLARWORLD", name: "SOLARWORLD ENERGY SOLUTIONS" }
];

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS_HEADERS
    }
  });
}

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

function hasWordMatch(upperText, keyword) {
  const pattern = new RegExp(`(?:^|[^A-Z0-9])${escapeRegExpSafe(keyword)}(?:$|[^A-Z0-9])`);
  return pattern.test(upperText);
}

function cleanCompanyName(rawName) {
  return String(rawName || "")
    .toUpperCase()
    .replace(/"/g, "")
    .replace(/\b(LIMITED|LTD|INDIA|PVT|PRIVATE|INDUSTRIES|CORP|CORPORATION)\b/g, "")
    .replace(/[^A-Z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function getNseEntries() {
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
      const map = new Map();
      for (let i = 1; i < lines.length; i++) {
        const cols = lines[i].split(",");
        const sym = (cols[0] || "").trim().toUpperCase();
        const rawName = (cols[1] || "").trim();
        const ser = (cols[2] || "").trim().toUpperCase();
        if (sym && ser === "EQ" && !map.has(sym)) {
          map.set(sym, { symbol: sym, name: cleanCompanyName(rawName) });
        }
      }
      if (map.size > 50) {
        return [...map.values()].sort((a, b) => a.symbol.localeCompare(b.symbol));
      }
    }
  } catch (e) {}
  return [...FALLBACK_ENTRIES].sort((a, b) => a.symbol.localeCompare(b.symbol));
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
          currLow: Math.max(0, price - low)
        });
      }
      if (quotes.length > 0) return quotes;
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

  const limitedSyms = syms.slice(0, 20);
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

function isStrictlyIndianNseNews(upperHeadline, sym, companyName) {
  if (NON_INDIAN_EXCHANGE_KEYWORDS.some(badEx => upperHeadline.includes(badEx))) {
    return false;
  }

  const escapedSym = escapeRegExpSafe(sym);
  const hyphenIndexRegex = new RegExp(`(?:^|[^A-Z0-9])${escapedSym}-[0-9]+(?:$|[^A-Z0-9])`);
  if (hyphenIndexRegex.test(upperHeadline)) {
    return false;
  }

  let entityMatched = hasWordMatch(upperHeadline, sym);

  if (!entityMatched && companyName && companyName.length >= 4) {
    const words = companyName.split(" ").filter(w => w.length >= 4);
    const shortName = words.slice(0, 2).join(" ");
    if (shortName.length >= 4) {
      entityMatched = hasWordMatch(upperHeadline, shortName);
    }
  }

  return entityMatched;
}


const INDIAN_NEWS_DOMAINS = [
  "ECONOMIC TIMES", "MONEYCONTROL", "LIVEMINT", "MINT", "BUSINESS STANDARD",
  "FINANCIAL EXPRESS", "CNBC", "NDTV", "ZEE BUSINESS", "HINDU BUSINESSLINE",
  "REUTERS", "BLOOMBERG", "THE HINDU", "TIMES OF INDIA", "INDIA TODAY",
  "NSE", "BSE", "INDIA", "INDIAN"
];

function isStrictlyIndianNseNews(upperHeadline, upperChannel, sym, companyName) {
  if (NON_INDIAN_EXCHANGE_KEYWORDS.some(badEx => upperHeadline.includes(badEx))) {
    return false;
  }

  const escapedSym = escapeRegExpSafe(sym);
  if (new RegExp(`(?:^|[^A-Z0-9])${escapedSym}-[0-9]+(?:$|[^A-Z0-9])`).test(upperHeadline)) {
    return false;
  }

  let entityMatched = new RegExp(`(?:^|[^A-Z0-9])${escapedSym}(?:$|[^A-Z0-9])`).test(upperHeadline);
  if (!entityMatched && companyName && companyName.length >= 4) {
    const shortName = companyName.split(" ").filter(w => w.length >= 3).slice(0, 2).join(" ");
    if (shortName.length >= 4) {
      entityMatched = new RegExp(`(?:^|[^A-Z0-9])${escapeRegExpSafe(shortName)}(?:$|[^A-Z0-9])`).test(upperHeadline);
    }
  }
  if (!entityMatched) return false;

  const isIndianChannel = INDIAN_NEWS_DOMAINS.some(src => upperChannel.includes(src));
  const hasIndianContext =
    upperHeadline.includes("₹") ||
    INDIAN_CONTEXT_KEYWORDS.some(kw =>
      new RegExp(`(?:^|[^A-Z0-9])${escapeRegExpSafe(kw)}(?:$|[^A-Z0-9])`).test(upperHeadline)
    );

  return isIndianChannel || hasIndianContext;
}


async function checkGate1GlobalNews(sym, companyName = "") {
  const gHost = ["news", "google", "com"].join(".");
  const yHost = ["feeds", "finance", "yahoo", "com"].join(".");
  const shortCo = companyName ? companyName.split(" ").slice(0, 2).join(" ") : "";
  const queryTerm = shortCo && shortCo !== sym ? `${sym} OR "${shortCo}"` : `${sym}`;
  const q = `${queryTerm} India stock when:3d`;

  const cutoffMs = Date.now() - 72 * 3600 * 1000;
  const matched = [];
  const seen = new Set();
  const channels = new Set();
  const debug = { gStatus: 0, yStatus: 0, rawItems: 0, sampleHeadlines: [] };

  const urls = [
    {
      source: "google",
      url: `https://${gHost}/rss/search?q=${encodeURIComponent(q)}&hl=en-IN&gl=IN&ceid=IN:en`
    },
    {
      source: "yahoo",
      url: `https://${yHost}/rss/2.0/headline?s=${encodeURIComponent(sym)}.NS&region=IN&lang=en-IN`
    }
  ];

  for (const feed of urls) {
    if (matched.length >= 3) break;
    try {
      const res = await fetch(feed.url, { headers: HEADERS });
      if (feed.source === "google") debug.gStatus = res.status;
      else debug.yStatus = res.status;
      if (!res.ok) continue;

      const xml = await res.text();
      const parts = xml.split("<item>");
      debug.rawItems += Math.max(0, parts.length - 1);

      for (let i = 1; i < parts.length; i++) {
        if (matched.length >= 3) break;
        const endIdx = parts[i].indexOf("</item>");
        const block = endIdx !== -1 ? parts[i].slice(0, endIdx) : parts[i];
        const titleRaw = extractXmlTag(block, "title");
        const linkRaw = extractXmlTag(block, "link");
        const pubRaw = extractXmlTag(block, "pubDate");
        if (!titleRaw || !pubRaw) continue;

        if (debug.sampleHeadlines.length < 3) debug.sampleHeadlines.push(titleRaw);

        const pubDate = new Date(pubRaw);
        if (Number.isNaN(pubDate.getTime()) || pubDate.getTime() < cutoffMs) continue;

        let headline = titleRaw;
        let channel = feed.source === "yahoo" ? "Yahoo Finance India" : "Indian Market News";
        if (titleRaw.includes(" - ")) {
          const idx = titleRaw.lastIndexOf(" - ");
          headline = titleRaw.slice(0, idx).trim();
          channel = titleRaw.slice(idx + 3).trim();
        }

        const upper = headline.toUpperCase();
        // Yahoo .NS feed is already specific to the NSE ticker
        if (feed.source === "google") {
          if (!isStrictlyIndianNseNews(upper, channel.toUpperCase(), sym, companyName)) continue;
        }
        if (BAD_NEWS_KEYWORDS.some(b => upper.includes(b))) continue;
        if (!GOOD_NEWS_KEYWORDS.some(g => upper.includes(g))) continue;

        const key = upper.slice(0, 65);
        if (seen.has(key)) continue;
        seen.add(key);
        channels.add(channel);

        const isToday =
          new Date(pubDate.getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10) ===
          new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

        matched.push({
          dayTag: isToday ? "TODAY" : "RECENT",
          channel,
          headline,
          link: linkRaw,
          tsIst: formatIstFull(pubDate)
        });
      }
    } catch (e) {
      debug.error = String(e);
    }
  }

  return { passed: matched.length > 0, items: matched, channels: [...channels], debug };
}


async function analyzeFull3Gate(sym, companyName = "", sharedNiftyBanner = null, precomputedGate1 = null) {
  const [maxChart, intraChart, niftyChart, gate1] = await Promise.all([
    fetchYahooChartSingle(sym, "max", "1d"),
    fetchYahooChartSingle(sym, "2d", "1m"),
    sharedNiftyBanner ? Promise.resolve(null) : fetchYahooChartSingle("^NSEI", "5d", "1d"),
    precomputedGate1 ? Promise.resolve(precomputedGate1) : checkGate1GlobalNews(sym, companyName)
  ]);

  if (!maxChart) {
    return {
      passed: false,
      all3Passed: false,
      symbol: sym,
      gate1,
      gate2Pass: false,
      gate3Pass: false,
      reject_reasons: ["No historical chart data found on Yahoo Finance for NSE"]
    };
  }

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
  if (valid.length < 2) {
    return {
      passed: false,
      all3Passed: false,
      symbol: sym,
      gate1,
      gate2Pass: false,
      gate3Pass: false,
      reject_reasons: ["Insufficient historical daily bars (< 2 days)"]
    };
  }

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

  const todayGainPass = pctToday >= MIN_TODAY_GAIN_PCT;
  const gate2Pass = fallPct >= MIN_FALL_PCT && fallPct <= MAX_FALL_PCT;
  const gate3Pass = recoveryPct >= MIN_RECOVERY_PCT && recoveryPct <= MAX_RECOVERY_PCT;
  const all3Passed = gate1.passed && gate2Pass && gate3Pass;

  const rejectReasons = [];
  if (!gate1.passed) {
    rejectReasons.push("Gate 1 Failed: No Indian NSE positive news found today/yesterday");
  }
  if (!gate2Pass) {
    if (fallPct < MIN_FALL_PCT) {
      rejectReasons.push(`Gate 2 Failed: Fall from IPO High is -${fallPct}% (needs -${MIN_FALL_PCT}% to -${MAX_FALL_PCT}%, too shallow)`);
    } else {
      rejectReasons.push(`Gate 2 Failed: Fall from IPO High is -${fallPct}% (needs -${MIN_FALL_PCT}% to -${MAX_FALL_PCT}%, fell >${MAX_FALL_PCT}%)`);
    }
  }
  if (!gate3Pass) {
    if (recoveryPct < MIN_RECOVERY_PCT) {
      rejectReasons.push(`Gate 3 Failed: Rebound from Post-High Low is +${recoveryPct}% (needs +${MIN_RECOVERY_PCT}% to +${MAX_RECOVERY_PCT}%, not bounced enough yet)`);
    } else {
      rejectReasons.push(`Gate 3 Failed: Rebound from Post-High Low is +${recoveryPct}% (needs +${MIN_RECOVERY_PCT}% to +${MAX_RECOVERY_PCT}%, already rallied >${MAX_RECOVERY_PCT}%)`);
    }
  }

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
    passed: all3Passed,
    all3Passed,
    reject_reasons: rejectReasons,
    gate1,
    todayGainPass,
    gate2Pass,
    gate3Pass,
    symbol: sym,
    exchange: "NSE India",
    companyName,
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

function buildTelegramMessage(a, alertNum) {
  const fmt = n => Number(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const liveInd = a.pctToday >= 0 ? "🟢" : "🔴";
  const pctSign = a.pctToday >= 0 ? "+" : "";
  const nseHost = ["www", "nseindia", "com"].join(".");
  const nseLink = `https://${nseHost}/get-quotes/equity?symbol=${encodeURIComponent(a.symbol)}`;
  const chCount = a.gate1.channels.length || 1;

  const g1Top = a.gate1?.passed ? "✅ Gate 1 Passed" : "🔴 Gate 1 Failed";
  const g2Top = a.gate2Pass ? "✅ Gate 2 Passed" : "🔴 Gate 2 Failed";
  const g3Top = a.gate3Pass ? "✅ Gate 3 Passed" : "🔴 Gate 3 Failed";
  const statusTag = a.all3Passed
    ? "All 3 Gates Complete"
    : a.gate2Pass
    ? "Gate 1+2 Passed"
    : "Gate 1 News Alert";

  const g2LineIcon = a.gate2Pass ? "✅ Gate 2 Pass" : "🔴 Gate 2 Fail";
  const g3LineIcon = a.gate3Pass ? "✅ Gate 3 Pass" : "🔴 Gate 3 Fail";

  const newsLines = a.gate1.items
    .map(it => {
      const safeTitle = it.headline.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      const link = it.link?.startsWith("http") ? it.link : nseLink;
      return `    🟢 [${it.dayTag} | ${it.channel}] <a href="${link}">${safeTitle}</a> [${it.tsIst}]`;
    })
    .join(NL);

  const rejectLine = !a.all3Passed && a.reject_reasons?.length
    ? [`  🔴 Reason: ${a.reject_reasons.join(" | ")}`]
    : [];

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
    `📉 Alert #${alertNum} Today (${chCount}/42 News Channels) | ${a.niftyBanner}`,
    ``,
    `${g1Top} | ${g2Top} | ${g3Top} (${statusTag})`,
    `🔻 [-${a.fallPct}% Low] | ${liveInd} Live Price: ₹${fmt(a.currentPrice)} (${pctSign}${a.pctToday.toFixed(2)}% today) [NSE India]`,
    `• ${a.symbol} (${pctSign}${a.pctToday.toFixed(2)}% today) | Live: ₹${fmt(a.currentPrice)}`,
    `  ✅ Gate 1 Pass (NSE India News - ${chCount} Channel(s) - Today & Yesterday):`,
    newsLines,
    `    🔗 <a href="${nseLink}">NSE Live Quote</a>`,
    `  ${g2LineIcon} (-${MIN_FALL_PCT}% to -${MAX_FALL_PCT}% IPO High → Low): ₹${fmt(a.peakHigh)} → ₹${fmt(a.postHighLow)} (${a.lowDate}) [-${a.fallPct}% | -₹${fmt(a.dropRs)}]`,
    `  🏛️ IPO Listing → Peak: ₹${fmt(a.listPrice)} (${a.listDate}) → ₹${fmt(a.peakHigh)} (${a.peakDate}) [+${a.riseFromListPct}%]`,
    `  ${g3LineIcon} (+${MIN_RECOVERY_PCT}% to +${MAX_RECOVERY_PCT}% Low → Current): ₹${fmt(a.currentPrice)} (+${a.recoveryPct}% from post-high low)`,
    ...rejectLine,
    `  🟢 Today High: ₹${a.dayHigh.toFixed(1)} | 🔴 LOW Today Low: ₹${a.dayLow.toFixed(1)}`,
    `  🟢 HIGH Buy Vol: ${a.greenVol.toLocaleString("en-IN")} (${a.buyPct}%) | Val: ₹${a.buyValCr} Cr`,
    `  🔴 LOW Sell Vol: ${a.redVol.toLocaleString("en-IN")} (${a.sellPct}%) | Val: ₹${a.sellValCr} Cr`,
    `  📊 Current Stock State (Display Only):`,
    `    ${dhdInd} Day High Dist: ${diffPct}% (₹${diffRs})`,
    `    ${vwapInd} VWAP State: ${vwapState} (₹${fmt(a.vwap)} | ${vwapDiff >= 0 ? "+" : ""}${vwapDiff.toFixed(2)}%)`,
    `    ${volInd} Volume Flow: ${a.buyPct}% Buy / ${a.sellPct}% Sell (Turnover: ₹${a.turnoverCr} Cr)`,
    `    ${rvolInd} Relative Vol: ${a.rvol}x vs Prior Avg`,
    `    ${dmaInd} DMA State: ${dmaStatus} (50D: ₹${fmt(a.dma50)} | 200D: ₹${fmt(a.dma200)})`,
    `    🟡 14D RSI: ${a.rsi14 ?? "N/A"}`,
    `    ${w52Ind} 52W Range: ₹${a.low52w.toFixed(2)} – ₹${a.high52w.toFixed(1)} (${a.dist52w}% from 52W High)`
  ].join(NL);
}

async function fetchMarketWideGoodNews(allEntries) {
  const gHost = ["news", "google", "com"].join(".");
  const queries = [
    `NSE stock order OR contract OR profit`,
    `NSE stock dividend OR bonus OR split`,
    `NSE stock approval OR partnership OR acquisition`
  ];

  const nowIst = new Date(Date.now() + 5.5 * 3600 * 1000);
  const todayStr = nowIst.toISOString().slice(0, 10);
  const yestStr = new Date(nowIst.getTime() - 86400000).toISOString().slice(0, 10);

  const results = [];
  const seenTitles = new Set();

  for (const q of queries) {
    try {
      const rssUrl = `https://${gHost}/rss/search?q=${encodeURIComponent(q)}&hl=en-IN&gl=IN&ceid=IN:en`;
      const res = await fetch(rssUrl, { headers: RSS_HEADERS });
      if (!res.ok) continue;

      const xml = await res.text();
      const parts = xml.split("<item>");

      for (let i = 1; i < parts.length; i++) {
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
        let channel = "Indian Market News";
        if (titleRaw.includes(" - ")) {
          const idx = titleRaw.lastIndexOf(" - ");
          headline = titleRaw.slice(0, idx).trim();
          channel = titleRaw.slice(idx + 3).trim();
        }

        const upper = headline.toUpperCase();
        if (seenTitles.has(upper)) continue;
        if (NON_INDIAN_EXCHANGE_KEYWORDS.some(badEx => upper.includes(badEx))) continue;
        if (BAD_NEWS_KEYWORDS.some(b => hasWordMatch(upper, b))) continue;
        if (!GOOD_NEWS_KEYWORDS.some(g => hasWordMatch(upper, g))) continue;

        const matchedEntry = allEntries.find(e => isStrictlyIndianNseNews(upper, e.symbol, e.name));
        seenTitles.add(upper);

        results.push({
          symbol: matchedEntry ? matchedEntry.symbol : null,
          companyName: matchedEntry ? matchedEntry.name : "",
          dayTag: pubDay === todayStr ? "TODAY" : "YESTERDAY",
          channel,
          headline,
          link: linkRaw,
          tsIst: formatIstFull(pubDate)
        });
      }
    } catch (e) {}
  }

  return results;
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const path = url.pathname;

    if (path === "/api/symbols") {
      const entries = await getNseEntries();
      return jsonResponse({ symbols: entries.map(e => e.symbol), entries });
    }

    if (path === "/api/quotes") {
      const symsParam = url.searchParams.get("syms") || "";
      const syms = symsParam
        .split(",")
        .map(s => s.trim().toUpperCase())
        .filter(Boolean);
      const data = await fetchYahooBulk(syms);
      return jsonResponse(data);
    }

    if (path === "/api/analyze-3gate") {
      const sym = (url.searchParams.get("sym") || "").trim().toUpperCase();
      if (!sym) return jsonResponse({ error: "Missing sym parameter" }, 400);
      const entries = await getNseEntries();
      const found = entries.find(e => e.symbol === sym);
      const analysis = await analyzeFull3Gate(sym, found?.name || "");
      return jsonResponse(analysis);
    }

    if (path === "/api/proxy") {
      const target = url.searchParams.get("url");
      if (!target) return new Response("Missing url", { status: 400, headers: CORS_HEADERS });
      try {
        const upstream = await fetch(target, { headers: RSS_HEADERS });
        const body = await upstream.text();
        return new Response(body, {
          status: upstream.status,
          headers: {
            "Content-Type": upstream.headers.get("Content-Type") || "application/xml; charset=utf-8",
            ...CORS_HEADERS
          }
        });
      } catch (err) {
        return new Response(`Proxy error: ${err.message}`, { status: 502, headers: CORS_HEADERS });
      }
    }

    if (path === "/api/scan-news") {
      const entries = await getNseEntries();
      const newsItems = await fetchMarketWideGoodNews(entries);
      return jsonResponse({ count: newsItems.length, items: newsItems });
    }

    return jsonResponse({
      status: "ok",
      endpoints: ["/api/symbols", "/api/quotes", "/api/analyze-3gate", "/api/proxy", "/api/scan-news"]
    });
  }
};
