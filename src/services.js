import {
  NL, CR, HEADERS, MIN_FALL_PCT, MAX_FALL_PCT, MIN_RECOVERY_PCT,
  MAX_RECOVERY_PCT, MIN_TODAY_GAIN_PCT, MAX_TODAY_GAIN_PCT,
  DEAL_PROMOTER_KEYWORDS, GOOD_NEWS_KEYWORDS, BAD_NEWS_KEYWORDS,
  NON_INDIAN_EXCHANGE_KEYWORDS, INDIAN_CONTEXT_KEYWORDS, INDIAN_NEWS_DOMAINS,
  FALLBACK_ENTRIES
} from "./config.js";
import {
  formatDateDmy, formatIstFull, calcWilderRsi,
  escapeRegExpSafe, hasWordMatch, cleanCompanyName, extractXmlTag
} from "./utils.js";

let cachedYahooAuth = { cookie: "", crumb: "", ts: 0 };

function decodeXmlEntities(str) {
  return String(str || "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
}

export async function getNseEntries() {
  try {
    const nseHost = ["nsearchives", "nseindia", "com"].join(".");
    const csvUrl = `https://${nseHost}/content/equities/EQUITY_L.csv`;
    const res = await fetch(csvUrl, {
      headers: {
        ...HEADERS,
        Referer: "https://nseindia.com",
        Origin: "https://nseindia.com"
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

function extractCookiePairs(res) {
  const pairs = [];
  if (typeof res.headers.getSetCookie === "function") {
    for (const c of res.headers.getSetCookie()) {
      const pair = c.split(";")[0].trim();
      if (pair.includes("=")) pairs.push(pair);
    }
  } else {
    const sc = res.headers.get("set-cookie") || "";
    for (const c of sc.split(/,(?=[^;]+=[^;]+)/)) {
      const pair = c.split(";")[0].trim();
      if (pair.includes("=")) pairs.push(pair);
    }
  }
  return pairs;
}

async function getYahooAuth(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedYahooAuth.crumb && cachedYahooAuth.cookie && now - cachedYahooAuth.ts < 20 * 60 * 1000) {
    return cachedYahooAuth;
  }

  const cookieUrls = [
    "https://fc.yahoo.com",
    "https://finance.yahoo.com/quote/RELIANCE.NS"
  ];

  for (const seedUrl of cookieUrls) {
    try {
      const fcRes = await fetch(seedUrl, {
        headers: {
          "User-Agent": HEADERS["User-Agent"],
          "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9"
        },
        redirect: "manual"
      });

      const pairs = extractCookiePairs(fcRes);
      if (!pairs.length) continue;
      const rawCookie = pairs.join("; ");

      for (const qHost of ["query2.finance.yahoo.com", "query1.finance.yahoo.com"]) {
        const crumbRes = await fetch(`https://${qHost}/v1/test/getcrumb`, {
          headers: {
            "User-Agent": HEADERS["User-Agent"],
            "Accept": "*/*",
            "Cookie": rawCookie,
            "Referer": "https://finance.yahoo.com/"
          }
        });
        if (!crumbRes.ok) continue;
        const crumb = (await crumbRes.text()).trim();
        if (crumb && !crumb.includes("<") && !crumb.includes("{") && crumb.length < 40) {
          cachedYahooAuth = { cookie: rawCookie, crumb, ts: now };
          return cachedYahooAuth;
        }
      }
    } catch (e) {}
  }

  cachedYahooAuth = { cookie: "", crumb: "", ts: 0 };
  return cachedYahooAuth;
}

export async function fetchYahooChartSingle(sym, range = "10y", interval = "1d") {
  const hosts = ["query2.finance.yahoo.com", "query1.finance.yahoo.com"];
  const ticker = sym.startsWith("^") ? sym : `${sym}.NS`;

  for (const host of hosts) {
    try {
      const url = `https://${host}/v8/finance/chart/${encodeURIComponent(ticker)}?interval=${interval}&range=${range}&includePrePost=true`;
      const res = await fetch(url, {
        headers: {
          "User-Agent": HEADERS["User-Agent"],
          "Accept": "application/json,*/*",
          "Accept-Language": "en-US,en;q=0.9"
        }
      });
      if (!res.ok) continue;
      const json = await res.json();
      const result = json?.chart?.result?.[0];
      if (result && Array.isArray(result.timestamp) && result.timestamp.length > 0) {
        return result;
      }
    } catch (e) {}
  }
  return null;
}

async function fetchYahooSparkChunk(syms) {
  const quotes = [];
  const errors = [];
  const hosts = ["query2.finance.yahoo.com", "query1.finance.yahoo.com"];

  // Yahoo /v8/finance/spark supports up to ~20-50 symbols per call WITHOUT needing a cookie or crumb!
  for (let i = 0; i < syms.length; i += 50) {
    const chunk = syms.slice(i, i + 50);
    const tickers = chunk.map(s => (s.startsWith("^") ? s : `${s}.NS`)).join(",");
    let fetched = false;

    for (const host of hosts) {
      try {
        const url = `https://${host}/v8/finance/spark?symbols=${encodeURIComponent(tickers)}&range=2d&interval=1d`;
        const res = await fetch(url, {
          headers: {
            "User-Agent": HEADERS["User-Agent"],
            "Accept": "application/json,*/*"
          }
        });
        if (!res.ok) continue;
        const json = await res.json();

        for (const sym of chunk) {
          const ticker = sym.startsWith("^") ? sym : `${sym}.NS`;
          const item = json?.[ticker];
          if (!item) continue;
          const closes = (item.close || []).filter(v => typeof v === "number" && v > 0);
          const price = closes.length ? closes[closes.length - 1] : 0;
          const prevClose = Number(item.chartPreviousClose || (closes.length >= 2 ? closes[closes.length - 2] : price));
          if (price <= 0) continue;

          const diff = Number((price - prevClose).toFixed(2));
          const pct = prevClose > 0 ? Number(((diff / prevClose) * 100).toFixed(2)) : 0;

          quotes.push({
            symbol: sym.toUpperCase(),
            price: Number(price.toFixed(2)),
            diff,
            pct,
            marketState: "LIVE",
            high: Number(price.toFixed(2)),
            low: Number(price.toFixed(2)),
            highCurr: 0,
            currLow: 0
          });
        }
        fetched = true;
        break;
      } catch (e) {}
    }

    if (!fetched) {
      errors.push("SPARK_FAILED");
    }
  }

  return { quotes, errors };
}

export async function fetchYahooBulk(syms) {
  if (!syms || !syms.length) return { quotes: [], errors: [] };
  const hosts = ["query2.finance.yahoo.com", "query1.finance.yahoo.com"];
  const quotes = [];
  const errors = [];

  let auth = await getYahooAuth(false);

  // If cookie/crumb auth failed upfront, use cookie-free /v8/finance/spark fallback immediately
  if (!auth.crumb || !auth.cookie) {
    return await fetchYahooSparkChunk(syms);
  }

  for (let i = 0; i < syms.length; i += 100) {
    const chunk = syms.slice(i, i + 100);
    const tickers = chunk.map(s => (s.startsWith("^") ? s : `${s}.NS`)).join(",");

    let res = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      const host = hosts[attempt % hosts.length];
      const crumbParam = auth.crumb ? `&crumb=${encodeURIComponent(auth.crumb)}` : "";
      const url = `https://${host}/v7/finance/quote?symbols=${encodeURIComponent(tickers)}${crumbParam}`;
      const reqHeaders = {
        "User-Agent": HEADERS["User-Agent"],
        "Accept": "application/json,*/*",
        "Referer": "https://finance.yahoo.com/"
      };
      if (auth.cookie) reqHeaders["Cookie"] = auth.cookie;

      try {
        res = await fetch(url, { headers: reqHeaders });
        if (res.status === 401 || res.status === 403) {
          auth = await getYahooAuth(true);
          if (!auth.crumb) break;
          continue;
        }
        break;
      } catch (e) {
        errors.push(String(e));
      }
    }

    if (!res || !res.ok) {
      // Fallback to cookie-free /v8/finance/spark for this chunk if v7 returns 401/403
      const sparkFallback = await fetchYahooSparkChunk(chunk);
      if (sparkFallback.quotes.length > 0) {
        quotes.push(...sparkFallback.quotes);
      } else {
        errors.push(`HTTP ${res ? res.status : "NET_ERR"}`);
      }
      continue;
    }

    try {
      const json = await res.json();
      const results = json?.quoteResponse?.result || [];

      for (const q of results) {
        const rawSym = String(q.symbol || "").replace(/\.NS$/i, "").toUpperCase();
        const regPrice = Number(q.regularMarketPrice || 0);
        const postPrice = Number(q.postMarketPrice || 0);
        const prePrice = Number(q.preMarketPrice || 0);
        const price = postPrice > 0 ? postPrice : prePrice > 0 ? prePrice : regPrice;

        const prevClose = Number(q.regularMarketPreviousClose || regPrice || price);
        if (!rawSym || price <= 0) continue;

        const diff = Number((price - prevClose).toFixed(2));
        const pct =
          prevClose > 0
            ? Number(((diff / prevClose) * 100).toFixed(2))
            : Number(Number(q.regularMarketChangePercent || 0).toFixed(2));

        const dayHigh = Math.max(Number(q.regularMarketDayHigh || price), price);
        const rawLow = Number(q.regularMarketDayLow || price);
        const dayLow = rawLow > 0 ? Math.min(rawLow, price) : price;

        quotes.push({
          symbol: rawSym,
          price: Number(price.toFixed(2)),
          diff,
          pct,
          marketState: q.marketState || "CLOSED",
          high: Number(dayHigh.toFixed(2)),
          low: Number(dayLow.toFixed(2)),
          highCurr: Math.max(0, Number((dayHigh - price).toFixed(2))),
          currLow: Math.max(0, Number((price - dayLow).toFixed(2)))
        });
      }
    } catch (e) {
      errors.push(String(e));
    }
  }

  return { quotes, errors };
}

export function extractLatest24x7Price(chartResult, fallbackClose = 0) {
  if (!chartResult) {
    return {
      price: fallbackClose,
      prevClose: fallbackClose,
      dayHigh: fallbackClose,
      dayLow: fallbackClose
    };
  }

  const meta = chartResult.meta || {};
  const ts = chartResult.timestamp || [];
  const quote = chartResult.indicators?.quote?.[0] || {};
  const closes = quote.close || [];
  const highs = quote.high || [];
  const lows = quote.low || [];

  let lastCandlePrice = 0;
  let lastCandleTs = 0;
  for (let i = closes.length - 1; i >= 0; i--) {
    if (typeof closes[i] === "number" && closes[i] > 0) {
      lastCandlePrice = closes[i];
      lastCandleTs = ts[i] || 0;
      break;
    }
  }

  const metaPrice = Number(meta.regularMarketPrice || 0);
  const metaTs = Number(meta.regularMarketTime || 0);

  let livePrice = metaPrice > 0 ? metaPrice : lastCandlePrice;
  if (lastCandlePrice > 0 && lastCandleTs >= metaTs) {
    livePrice = lastCandlePrice;
  }
  if (livePrice <= 0) livePrice = fallbackClose;

  const prevClose = Number(
    (meta.chartPreviousClose || meta.previousClose || fallbackClose || livePrice).toFixed(2)
  );

  const validHighs = highs.filter(v => typeof v === "number" && v > 0);
  const validLows = lows.filter(v => typeof v === "number" && v > 0);
  const dayHigh = Math.max(
    validHighs.length ? Math.max(...validHighs) : livePrice,
    Number(meta.regularMarketDayHigh || 0),
    livePrice
  );
  const rawLow = validLows.length ? Math.min(...validLows) : Number(meta.regularMarketDayLow || livePrice);
  const dayLow = rawLow > 0 ? Math.min(rawLow, livePrice) : livePrice;

  return {
    price: Number(livePrice.toFixed(2)),
    prevClose,
    dayHigh: Number(dayHigh.toFixed(2)),
    dayLow: Number(dayLow.toFixed(2))
  };
}

export async function fetchSharedNiftyBanner() {
  try {
    const niftyChart = await fetchYahooChartSingle("^NSEI", "2d", "1m");
    if (niftyChart?.meta) {
      const nLive = extractLatest24x7Price(niftyChart, 0);
      const np = nLive.price;
      const npc = nLive.prevClose;
      const npct = npc > 0 ? (((np - npc) / npc) * 100).toFixed(2) : "0.00";
      const nIcon = Number(npct) >= 0 ? "🟢" : "🔴";
      return `${nIcon} Nifty 50: ${np.toLocaleString("en-IN", { maximumFractionDigits: 1 })} (${Number(npct) >= 0 ? "+" : ""}${npct}%)`;
    }
  } catch (e) {}
  return "🟡 Nifty 50: Neutral";
}

export function isStrictlyIndianNseNews(upperHeadline, upperChannel, sym, companyName) {
  if (NON_INDIAN_EXCHANGE_KEYWORDS.some(badEx => upperHeadline.includes(badEx))) {
    return false;
  }

  const escapedSym = escapeRegExpSafe(sym);
  if (new RegExp(`(?:^|[^A-Z0-9])${escapedSym}-[0-9]+(?:$|[^A-Z0-9])`).test(upperHeadline)) {
    return false;
  }

  let entityMatched = hasWordMatch(upperHeadline, sym);
  if (!entityMatched && companyName && companyName.length >= 4) {
    const words = companyName.split(" ").filter(w => w.length >= 3);
    const shortName2 = words.slice(0, 2).join(" ");
    const shortName1 = words[0] || "";
    if (shortName2.length >= 4) {
      entityMatched = hasWordMatch(upperHeadline, shortName2);
    }
    if (!entityMatched && shortName1.length >= 5) {
      entityMatched = hasWordMatch(upperHeadline, shortName1);
    }
  }
  if (!entityMatched) return false;

  const isIndianChannel = INDIAN_NEWS_DOMAINS.some(src => upperChannel.includes(src));
  const hasIndianContext =
    upperHeadline.includes("₹") ||
    INDIAN_CONTEXT_KEYWORDS.some(kw => hasWordMatch(upperHeadline, kw));

  return isIndianChannel || hasIndianContext;
}

export async function checkGate1GlobalNews(sym, companyName = "") {
  const gHost = ["news", "google", "com"].join(".");
  const shortCo = companyName ? companyName.split(" ").slice(0, 2).join(" ") : "";
  const entityQuery = shortCo && shortCo !== sym ? `("${sym}" OR "${shortCo}")` : `"${sym}"`;

  const cutoffMs = Date.now() - 48 * 3600 * 1000;
  const nowIst = new Date(Date.now() + 5.5 * 3600 * 1000);
  const todayStr = nowIst.toISOString().slice(0, 10);

  const matched = [];
  const seen = new Set();
  const channels = new Set();
  const dealMatches = [];
  const debug = { feedStatuses: {}, rawItems: 0 };

  const url = `https://${gHost}/rss/search?q=${encodeURIComponent(`${entityQuery} (NSE OR BSE OR stock OR shares OR "bulk deal" OR "block deal" OR promoter) when:2d`)}&hl=en-IN&gl=IN&ceid=IN:en`;

  let xml = "";
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; RSSReader/1.0)",
        "Accept": "application/rss+xml, application/xml, text/xml, */*"
      }
    });
    debug.feedStatuses.google_news_in = res.status;
    if (res.ok) xml = await res.text();
  } catch (e) {
    debug.feedStatuses.google_news_in = "ERR";
  }

  if (xml) {
    const parts = xml.split("<item>");
    debug.rawItems = Math.max(0, parts.length - 1);

    for (let i = 1; i < parts.length; i++) {
      if (matched.length >= 6) break;
      const endIdx = parts[i].indexOf("</item>");
      const block = endIdx !== -1 ? parts[i].slice(0, endIdx) : parts[i];
      const titleRaw = decodeXmlEntities(extractXmlTag(block, "title"));
      const linkRaw = extractXmlTag(block, "link");
      const pubRaw = extractXmlTag(block, "pubDate");
      if (!titleRaw || !pubRaw) continue;

      const pubDate = new Date(pubRaw);
      if (Number.isNaN(pubDate.getTime()) || pubDate.getTime() < cutoffMs) continue;

      let cleanLink = linkRaw.replace(/&amp;/g, "&");
      let headline = titleRaw;
      let channel = decodeXmlEntities(extractXmlTag(block, "source") || "Indian Market News");

      if (titleRaw.includes(" - ")) {
        const idx = titleRaw.lastIndexOf(" - ");
        headline = titleRaw.slice(0, idx).trim();
        channel = titleRaw.slice(idx + 3).trim();
      }

      const upper = headline.toUpperCase();
      if (!isStrictlyIndianNseNews(upper, channel.toUpperCase(), sym, companyName)) continue;
      if (BAD_NEWS_KEYWORDS.some(b => hasWordMatch(upper, b))) continue;
      if (!GOOD_NEWS_KEYWORDS.some(g => hasWordMatch(upper, g))) continue;

      const isDealOrPromoter = DEAL_PROMOTER_KEYWORDS.some(d => hasWordMatch(upper, d));
      if (isDealOrPromoter) dealMatches.push(headline);

      const key = `${channel.toUpperCase()}_${upper.slice(0, 50)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      channels.add(channel);

      const pubIstDay = new Date(pubDate.getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

      matched.push({
        dayTag: pubIstDay === todayStr ? "TODAY" : "YESTERDAY",
        channel,
        headline,
        link: cleanLink,
        tsIst: formatIstFull(pubDate),
        isDealOrPromoter
      });
    }
  }

  return {
    passed: matched.length > 0,
    hasDealOrPromoter: dealMatches.length > 0,
    dealHeadlines: dealMatches,
    items: matched,
    channels: [...channels],
    debug
  };
}

export async function analyzeFull3Gate(sym, companyName = "", sharedNiftyBanner = null, precomputedGate1 = null) {
  const gate1 = precomputedGate1 ? precomputedGate1 : await checkGate1GlobalNews(sym, companyName);

  if (!gate1.passed) {
    return {
      passed: false,
      all3Passed: false,
      symbol: sym,
      companyName,
      gate1,
      gate2Pass: false,
      gate3Pass: false,
      skippedChartBecauseNoNews: true,
      reject_reasons: ["Gate 1 Failed: No Indian NSE positive news found today/yesterday"]
    };
  }

  const [chart10y, intraChart] = await Promise.all([
    fetchYahooChartSingle(sym, "10y", "1d"),
    fetchYahooChartSingle(sym, "2d", "1m")
  ]);

  let maxChart = chart10y;
  if (!maxChart) {
    maxChart = await fetchYahooChartSingle(sym, "2y", "1d");
  }

  if (!maxChart) {
    return {
      passed: false,
      all3Passed: false,
      symbol: sym,
      companyName,
      gate1,
      gate2Pass: false,
      gate3Pass: false,
      reject_reasons: ["No historical chart data found on Yahoo Finance for NSE"]
    };
  }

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
      companyName,
      gate1,
      gate2Pass: false,
      gate3Pass: false,
      reject_reasons: ["Insufficient historical daily bars (< 2 days)"]
    };
  }

  const live = extractLatest24x7Price(intraChart, valid[valid.length - 1].c);
  const currentPrice = live.price;
  const prevClose = live.prevClose;
  const pctToday = prevClose > 0
    ? Number((((currentPrice - prevClose) / prevClose) * 100).toFixed(2))
    : 0;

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

  const todayGainPass = pctToday >= MIN_TODAY_GAIN_PCT && pctToday <= MAX_TODAY_GAIN_PCT;
  const gate2Pass = fallPct >= MIN_FALL_PCT && fallPct <= MAX_FALL_PCT;
  const gate3Pass = recoveryPct >= MIN_RECOVERY_PCT && recoveryPct <= MAX_RECOVERY_PCT;
  const all3Passed = gate1.passed && gate2Pass && gate3Pass && todayGainPass;

  const rejectReasons = [];
  if (!todayGainPass) {
    rejectReasons.push(`Gain Range Failed: Today gain is ${pctToday}% (needs +${MIN_TODAY_GAIN_PCT}% to +${MAX_TODAY_GAIN_PCT}%)`);
  }
  if (!gate2Pass) {
    if (fallPct < MIN_FALL_PCT) {
      rejectReasons.push(`Gate 2 Failed: Fall from Peak is -${fallPct}% (needs -${MIN_FALL_PCT}% to -${MAX_FALL_PCT}%)`);
    } else {
      rejectReasons.push(`Gate 2 Failed: Fall from Peak is -${fallPct}% (exceeds -${MAX_FALL_PCT}%)`);
    }
  }
  if (!gate3Pass) {
    if (recoveryPct < MIN_RECOVERY_PCT) {
      rejectReasons.push(`Gate 3 Failed: Rebound from Low is +${recoveryPct}% (needs +${MIN_RECOVERY_PCT}% to +${MAX_RECOVERY_PCT}%)`);
    } else {
      rejectReasons.push(`Gate 3 Failed: Rebound from Low is +${recoveryPct}% (already rallied >${MAX_RECOVERY_PCT}%)`);
    }
  }

  const dayHigh = live.dayHigh;
  const dayLow = live.dayLow;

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
  const rvol = avg20Vol > 0 ? Number(((totVol || valid[valid.length - 1].v) / avg20Vol).toFixed(2)) : 1.0;

  const allCloses = valid.map(x => x.c);
  const dma50 = allCloses.length >= 50 ? Number((allCloses.slice(-50).reduce((a, b) => a + b, 0) / 50).toFixed(2)) : currentPrice;
  const dma200 = allCloses.length >= 200 ? Number((allCloses.slice(-200).reduce((a, b) => a + b, 0) / 200).toFixed(2)) : dma50;
  const rsi14 = calcWilderRsi(allCloses, 14);

  const hist1y = valid.slice(-252);
  const high52w = Number(Math.max(...hist1y.map(x => x.h), currentPrice).toFixed(2));
  const low52w = Number(Math.min(...hist1y.map(x => x.l), currentPrice).toFixed(2));
  const dist52w = high52w > 0 ? Number((((currentPrice - high52w) / high52w) * 100).toFixed(1)) : 0;

  const niftyBanner = sharedNiftyBanner || (await fetchSharedNiftyBanner());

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
    prevClose,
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

export function buildTelegramMessage(a, alertNum) {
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

  const dealBadgeLines = a.gate1?.hasDealOrPromoter
    ? [`🏦 <b>BADGE: BULK / BLOCK DEAL &amp; PROMOTER BUYING DETECTED</b>`]
    : [];

  const g2LineIcon = a.gate2Pass ? "✅ Gate 2 Pass" : "🔴 Gate 2 Fail";
  const g3LineIcon = a.gate3Pass ? "✅ Gate 3 Pass" : "🔴 Gate 3 Fail";

  const newsLines = a.gate1.items
    .map(it => {
      const safeTitle = it.headline.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      const link = it.link?.startsWith("http") ? it.link : nseLink;
      const badgeTag = it.isDealOrPromoter ? "🏦 [DEAL/PROMOTER] " : "";
      return `    🟢 ${badgeTag}[${it.dayTag} | ${it.channel}] <a href="${link}">${safeTitle}</a> [${it.tsIst}]`;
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

  let dmaStatus = "Below 50 & 200 DMA";
  let dmaInd = "🔴";
  if (a.currentPrice > a.dma50 && a.currentPrice > a.dma200) {
    dmaStatus = "Above 50 & 200 DMA";
    dmaInd = "🟢";
  } else if (a.currentPrice > a.dma200 || a.currentPrice > a.dma50) {
    dmaStatus = a.currentPrice > a.dma200 ? "Above 200 DMA / Below 50 DMA" : "Above 50 DMA / Below 200 DMA";
    dmaInd = "🟡";
  }

  const w52Ind = Math.abs(a.dist52w) <= 15 ? "🟢" : Math.abs(a.dist52w) <= 40 ? "🟡" : "🔴";

  return [
    `📉 Alert #${alertNum} Today (${chCount}/42 News Channels) | ${a.niftyBanner}`,
    ``,
    ...dealBadgeLines,
    `${g1Top} | ${g2Top} | ${g3Top} (${statusTag})`,
    `🔻 [-${a.fallPct}% Low] | ${liveInd} Live Price: ₹${fmt(a.currentPrice)} (${pctSign}${a.pctToday}% today) [24/7 Live Feed]`,
    `• <b>${a.symbol}</b> (${pctSign}${a.pctToday}% today) | Live: ₹${fmt(a.currentPrice)}`,
    `  ${a.gate1.passed ? "✅ Gate 1 Pass" : "🔴 Gate 1 Fail"} (Event / Good News - ${chCount} Channel(s) - Today & Yesterday):`,
    newsLines || `    🔴 No qualifying Indian NSE news found in last 48h`,
    `    🔗 <a href="${nseLink}">NSE Live Quote</a>`,
    `  ${g2LineIcon} (Peak → Post-High Low): ₹${fmt(a.peakHigh)} (${a.peakDate}) → ₹${fmt(a.postHighLow)} (${a.lowDate}) [-${a.fallPct}% | -₹${fmt(a.dropRs)}]`,
    `  🏛️ Listing → Peak: ₹${fmt(a.listPrice)} (${a.listDate}) → ₹${fmt(a.peakHigh)} (${a.peakDate}) [+${a.riseFromListPct}%]`,
    `  ${g3LineIcon} (Low → Current): ₹${fmt(a.postHighLow)} → ₹${fmt(a.currentPrice)} (+${a.recoveryPct}% rebound)`,
    ...rejectLine,
    `  🟢 Today High: ₹${a.dayHigh} | 🔴 Today Low: ₹${a.dayLow}`,
    `  🟢 Buy Vol: ${a.greenVol.toLocaleString("en-IN")} (${a.buyPct}%) | Val: ₹${a.buyValCr} Cr`,
    `  🔴 Sell Vol: ${a.redVol.toLocaleString("en-IN")} (${a.sellPct}%) | Val: ₹${a.sellValCr} Cr`,
    `  📊 Current Stock State:`,
    `    ${dhdInd} Day High Dist: ${diffPct}% (₹${diffRs})`,
    `    ${vwapInd} VWAP State: ${vwapState} (₹${fmt(a.vwap)} | ${vwapDiff >= 0 ? "+" : ""}${vwapDiff}%)`,
    `    ${volInd} Volume Flow: ${a.buyPct}% Buy / ${a.sellPct}% Sell (Turnover: ₹${a.turnoverCr} Cr)`,
    `    ${rvolInd} Relative Vol: ${a.rvol}x vs Prior Avg`,
    `    ${dmaInd} DMA State: ${dmaStatus} (50D: ₹${fmt(a.dma50)} | 200D: ₹${fmt(a.dma200)})`,
    `    🟡 14D RSI: ${a.rsi14 ?? "N/A"}`,
    `    ${w52Ind} 52W Range: ₹${a.low52w} – ₹${a.high52w} (${a.dist52w}% from 52W High)`
  ].join(NL);
}
