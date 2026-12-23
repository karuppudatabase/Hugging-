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

const INDIAN_CONTEXT_KEYWORDS = [
  "NSE", "BSE", "INDIA", "INDIAN", "MUMBAI", "SEBI", "NIFTY", "SENSEX",
  "RS", "INR", "CRORE", "CR", "LAKH", "SHARES", "STOCK", "EQUITY",
  "LIMITED", "LTD", "BOARD", "AGM", "EGM", "DIVIDEND", "QUARTERLY",
  "Q1", "Q2", "Q3", "Q4", "FY25", "FY26", "FY27", "PROMOTER", "FILING"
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

  const symRegex = new RegExp(`(?:^|[^A-Z0-9])${escapedSym}(?:$|[^A-Z0-9])`);
  let entityMatched = symRegex.test(upperHeadline);

  if (!entityMatched && companyName && companyName.length >= 4) {
    const words = companyName.split(" ").filter(w => w.length >= 3);
    const shortName = words.slice(0, 2).join(" ");
    if (shortName.length >= 5) {
      const escapedCo = escapeRegExpSafe(shortName);
      const coRegex = new RegExp(`(?:^|[^A-Z0-9])${escapedCo}(?:$|[^A-Z0-9])`);
      entityMatched = coRegex.test(upperHeadline);
    }
  }

  if (!entityMatched) return false;

  const hasIndianContext =
    upperHeadline.includes("₹") ||
    INDIAN_CONTEXT_KEYWORDS.some(kw => {
      const kwRegex = new RegExp(`(?:^|[^A-Z0-9])${escapeRegExpSafe(kw)}(?:$|[^A-Z0-9])`);
      return kwRegex.test(upperHeadline);
    });

  return hasIndianContext;
}

async function checkGate1GlobalNews(sym, companyName = "") {
  const gHost = ["news", "google", "com"].join(".");
  const shortCo = companyName ? companyName.split(" ").slice(0, 2).join(" ") : "";
  const queryTerm = shortCo && shortCo !== sym ? `("${sym}" OR "${shortCo}")` : `"${sym}"`;
  const q = `${queryTerm} (NSE OR BSE OR India OR crore OR lakh OR share OR stock OR order OR dividend OR profit OR approval OR contract OR AGM OR JV) when:2d`;

  const nowIst = new Date(Date.now() + 5.5 * 3600 * 1000);
  const todayStr = nowIst.toISOString().slice(0, 10);
  const yestStr = new Date(nowIst.getTime() - 86400000).toISOString().slice(0, 10);

  const matched = [];
  const seen = new Set();
  const channels = new Set();

  try {
    const rssUrl = `https://${gHost}/rss/search?q=${encodeURIComponent(q)}&hl=en-IN&gl=IN&ceid=IN:en`;
    const res = await fetch(rssUrl, { headers: HEADERS });
    if (res.ok) {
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
        let channel = "Indian Market News";
        if (titleRaw.includes(" - ")) {
          const idx = titleRaw.lastIndexOf(" - ");
          headline = titleRaw.slice(0, idx).trim();
          channel = titleRaw.slice(idx + 3).trim();
        }

        const upper = headline.toUpperCase();
        if (!isStrictlyIndianNseNews(upper, sym, companyName)) continue;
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
    }
  } catch (e) {}

  return { passed: matched.length > 0, items: matched, channels: [...channels] };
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
    `(NSE OR BSE) India (order OR contract OR profit OR dividend OR approval OR JV OR AGM) when:2d`,
    `(NSE OR BSE) stock India (bags OR wins OR surges OR bonus OR split OR acquisition) when:2d`
  ];

  const nowIst = new Date(Date.now() + 5.5 * 3600 * 1000);
  const todayStr = nowIst.toISOString().slice(0, 10);
  const yestStr = new Date(nowIst.getTime() - 86400000).toISOString().slice(0, 10);

  const matchedMap = new Map();

  for (const q of queries) {
    try {
      const rssUrl = `https://${gHost}/rss/search?q=${encodeURIComponent(q)}&hl=en-IN&gl=IN&ceid=IN:en`;
      const res = await fetch(rssUrl, { headers: HEADERS });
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
        if (NON_INDIAN_EXCHANGE_KEYWORDS.some(b => upper.includes(b))) continue;
        if (BAD_NEWS_KEYWORDS.some(b => upper.includes(b))) continue;
        if (!GOOD_NEWS_KEYWORDS.some(g => upper.includes(g))) continue;

        for (const entry of allEntries) {
          if (matchedMap.has(entry.symbol)) continue;
          if (isStrictlyIndianNseNews(upper, entry.symbol, entry.name)) {
            matchedMap.set(entry.symbol, {
              symbol: entry.symbol,
              companyName: entry.name,
              gate1: {
                passed: true,
                channels: [channel],
                items: [
                  {
                    dayTag: pubDay === todayStr ? "TODAY" : "YESTERDAY",
                    channel,
                    headline,
                    link: linkRaw,
                    tsIst: formatIstFull(pubDate)
                  }
                ]
              }
            });
            break;
          }
        }
      }
    } catch (e) {}
  }

  return [...matchedMap.values()];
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
  const timestampIst = formatIstFull(new Date());
  try {
    const token = (env?.TELEGRAM_BOT_TOKEN || "").trim();
    const chatId = (env?.TELEGRAM_CHAT_ID || "").trim();
    if (!token || !chatId) {
      return {
        status: "skipped",
        timestamp_ist: timestampIst,
        reason: "Missing TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID in Cloudflare Worker Secrets"
      };
    }

    const allEntries = await getNseEntries();
    if (!allEntries.length) {
      return { status: "error", timestamp_ist: timestampIst, reason: "Empty NSE symbol list" };
    }

    const sliceSize = 300;
    const totalSlices = Math.ceil(allEntries.length / sliceSize);
    const minuteIdx = Math.floor(Date.now() / 60000);
    const sliceIdx = minuteIdx % totalSlices;
    const sliceEntries = allEntries.slice(sliceIdx * sliceSize, (sliceIdx + 1) * sliceSize);
    const sliceSyms = sliceEntries.map(e => e.symbol);
    const nameMap = new Map(sliceEntries.map(e => [e.symbol, e.name]));

    const bulk = await fetchYahooBulk(sliceSyms);
    const movers = (bulk.quotes || [])
      .filter(q => q.pct >= MIN_TODAY_GAIN_PCT)
      .sort((a, b) => b.pct - a.pct)
      .map(q => q.symbol);

    const todayStr = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
    const chatInfo = await callTelegram(token, "getChat", { chat_id: chatId });
    if (chatInfo?._error) {
      return { status: "telegram_error", timestamp_ist: timestampIst, reason: chatInfo._error };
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

    const unalertedMovers = movers.filter(s => !alerted.includes(s)).slice(0, 25);
    const newsChecks = await Promise.all(
      unalertedMovers.map(async sym => ({
        sym,
        gate1: await checkGate1GlobalNews(sym, nameMap.get(sym) || "")
      }))
    );

    const newsPassed = newsChecks.filter(x => x.gate1.passed);
    const detectedChannels = new Set();
    for (const item of newsPassed) {
      for (const ch of item.gate1.channels) detectedChannels.add(ch);
    }

    let sharedNiftyBanner = "🟡 Nifty 50: Neutral";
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

    const sentSymbols = [];
    const goodNewsReport = [];

    for (const item of newsPassed.slice(0, 6)) {
      if (alerted.includes(item.sym)) {
        goodNewsReport.push({
          symbol: item.sym,
          headline: item.gate1.items[0]?.headline || "",
          channel: item.gate1.items[0]?.channel || "",
          result: "SKIPPED (Already alerted today)"
        });
        continue;
      }

      const analysis = await analyzeFull3Gate(
        item.sym,
        nameMap.get(item.sym) || "",
        sharedNiftyBanner,
        item.gate1
      );

      if (analysis?.gate1?.passed) {
        alerted.push(item.sym);
        sentSymbols.push(item.sym);

        const gateStatusLabel = analysis.all3Passed
          ? "ALL 3 GATES PASSED"
          : analysis.gate2Pass
          ? "GATE 1+2 PASSED | GATE 3 FAILED"
          : "GATE 1 PASSED | GATE 2 & 3 FAILED";

        goodNewsReport.push({
          symbol: item.sym,
          headline: item.gate1.items[0]?.headline || "",
          channel: item.gate1.items[0]?.channel || "",
          live_price: analysis.currentPrice,
          pct_today: `+${analysis.pctToday}%`,
          fall_pct: `-${analysis.fallPct}%`,
          recovery_pct: `+${analysis.recoveryPct}%`,
          gate_summary: `${analysis.gate1.passed ? "✅" : "🔴"} Gate 1 | ${analysis.gate2Pass ? "✅" : "🔴"} Gate 2 | ${analysis.gate3Pass ? "✅" : "🔴"} Gate 3`,
          result: `SENT TO TELEGRAM (${gateStatusLabel})`,
          rejected_reason: analysis.all3Passed ? "None" : analysis.reject_reasons.join(" | ")
        });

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
          text: buildTelegramMessage(analysis, alerted.length).slice(0, 4096),
          parse_mode: "HTML",
          disable_web_page_preview: true
        });
      }
    }

    return {
      status: "ok",
      exchange: "NSE India Only",
      active_filters: {
        fall_range: `-${MIN_FALL_PCT}% to -${MAX_FALL_PCT}%`,
        recovery_range: `+${MIN_RECOVERY_PCT}% to +${MAX_RECOVERY_PCT}%`,
        min_today_gain: `>= +${MIN_TODAY_GAIN_PCT}%`
      },
      timestamp_ist: timestampIst,
      slice: `${sliceIdx + 1}/${totalSlices}`,
      symbols_in_slice: sliceSyms.length,
      quotes_fetched: (bulk.quotes || []).length,
      green_movers_found: movers.length,
      news_checked: unalertedMovers.length,
      good_news_stocks_count: newsPassed.length,
      good_news_stocks_details: goodNewsReport,
      channels_count: detectedChannels.size,
      matched: sentSymbols.length > 0 ? `YES (${sentSymbols.join(", ")})` : "NO",
      alerts_sent: sentSymbols
    };
  } catch (err) {
    return { status: "error", timestamp_ist: timestampIst, reason: String(err?.stack || err?.message || err) };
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
      const entries = await getNseEntries();
      return new Response(JSON.stringify({ exchange: "NSE India", symbols: entries.map(e => e.symbol), error: null }), {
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
      const entries = await getNseEntries();
      const found = entries.find(e => e.symbol === sym);
      const analysis = await analyzeFull3Gate(sym, found?.name || "");
      return new Response(JSON.stringify(analysis, null, 2), {
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" }
      });
    }

    if (reqUrl.pathname === "/api/good-news") {
      const timestampIst = formatIstFull(new Date());
      const allEntries = await getNseEntries();
      const candidates = await fetchMarketWideGoodNews(allEntries);
      const audited = [];
      for (const item of candidates.slice(0, 12)) {
        const analysis = await analyzeFull3Gate(item.symbol, item.companyName, "🟡 Nifty 50: Audit", item.gate1);
        audited.push({
          symbol: item.symbol,
          company_name: item.companyName,
          news_day: item.gate1.items[0]?.dayTag || "",
          channel: item.gate1.items[0]?.channel || "",
          headline: item.gate1.items[0]?.headline || "",
          live_price: analysis?.currentPrice ?? null,
          pct_today: analysis?.pctToday !== undefined ? `${analysis.pctToday >= 0 ? "+" : ""}${analysis.pctToday}%` : "N/A",
          ipo_peak: analysis?.peakHigh ?? null,
          post_high_low: analysis?.postHighLow ?? null,
          fall_pct: analysis?.fallPct !== undefined ? `-${analysis.fallPct}%` : "N/A",
          recovery_pct: analysis?.recoveryPct !== undefined ? `+${analysis.recoveryPct}%` : "N/A",
          gate_summary: `${analysis?.gate1?.passed ? "✅" : "🔴"} Gate 1 | ${analysis?.gate2Pass ? "✅" : "🔴"} Gate 2 | ${analysis?.gate3Pass ? "✅" : "🔴"} Gate 3`,
          status: analysis?.all3Passed ? "PASSED (ALL 3 GATES)" : "GATE 1 PASSED (PARTIAL)",
          rejected_reason: analysis?.all3Passed
            ? "None — Passed all 3 gates!"
            : (analysis?.reject_reasons || ["Failed gate check"]).join(" | ")
        });
      }
      return new Response(
        JSON.stringify(
          {
            status: "ok",
            exchange: "NSE India Only",
            active_filters: {
              fall_range: `-${MIN_FALL_PCT}% to -${MAX_FALL_PCT}%`,
              recovery_range: `+${MIN_RECOVERY_PCT}% to +${MAX_RECOVERY_PCT}%`,
              min_today_gain: `>= +${MIN_TODAY_GAIN_PCT}%`
            },
            timestamp_ist: timestampIst,
            total_good_news_stocks_found: candidates.length,
            audited_count: audited.length,
            stocks: audited
          },
          null,
          2
        ),
        { headers: { ...CORS_HEADERS, "Content-Type": "application/json" } }
      );
    }

    if (reqUrl.pathname === "/api/test-telegram") {
      const token = (env?.TELEGRAM_BOT_TOKEN || "").trim();
      const chatId = (env?.TELEGRAM_CHAT_ID || "").trim();
      if (!token || !chatId) {
        return new Response(JSON.stringify({ status: "error", reason: "Missing TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID" }), {
          status: 400,
          headers: { ...CORS_HEADERS, "Content-Type": "application/json" }
        });
      }
      const sym = (reqUrl.searchParams.get("sym") || "SOLARWORLD").trim().toUpperCase();
      const entries = await getNseEntries();
      const found = entries.find(e => e.symbol === sym);
      let analysis = await analyzeFull3Gate(sym, found?.name || "SOLARWORLD ENERGY SOLUTIONS");
      if (!analysis?.gate1?.passed) {
        analysis = {
          ...analysis,
          passed: true,
          all3Passed: true,
          gate1: {
            passed: true,
            channels: ["scanx.trade"],
            items: [
              {
                dayTag: "TODAY",
                channel: "scanx.trade",
                headline: `${sym} test alert: Gate 1 + Gate 2 + Gate 3 verification`,
                link: `https://www.nseindia.com/get-quotes/equity?symbol=${encodeURIComponent(sym)}`,
                tsIst: formatIstFull(new Date())
              }
            ]
          },
          gate2Pass: true,
          gate3Pass: true,
          reject_reasons: []
        };
      }
      const sent = await callTelegram(token, "sendMessage", {
        chat_id: chatId,
        text: buildTelegramMessage(analysis, 1).slice(0, 4096),
        parse_mode: "HTML",
        disable_web_page_preview: true
      });
      return new Response(JSON.stringify({ status: "ok", message: "Test alert sent to Telegram!", symbol: sym, telegram_response: sent }, null, 2), {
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
