import {
  NL, CR, HEADERS, MIN_FALL_PCT, MAX_FALL_PCT, MIN_RECOVERY_PCT,
  MAX_RECOVERY_PCT, MIN_TODAY_GAIN_PCT, DEAL_PROMOTER_KEYWORDS,
  GOOD_NEWS_KEYWORDS, BAD_NEWS_KEYWORDS,
  NON_INDIAN_EXCHANGE_KEYWORDS, INDIAN_CONTEXT_KEYWORDS, INDIAN_NEWS_DOMAINS,
  FALLBACK_ENTRIES
} from "./config.js";
import {
  formatDateDmy, formatIstFull, calcWilderRsi,
  escapeRegExpSafe, hasWordMatch, cleanCompanyName, extractXmlTag
} from "./utils.js";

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

export async function fetchYahooChartSingle(sym, range = "2d", interval = "1m") {
  const hosts = [
    ["query2", "finance", "yahoo", "com"].join("."),
    ["query1", "finance", "yahoo", "com"].join(".")
  ];
  const ticker = sym.startsWith("^") ? sym : `${sym}.NS`;

  for (const host of hosts) {
    try {
      const url = `https://${host}/v8/finance/chart/${encodeURIComponent(ticker)}?interval=${interval}&range=${range}&includePrePost=true&_t=${Date.now()}`;
      const res = await fetch(url, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
          "Accept": "*/*"
        }
      });
      if (!res.ok) continue;
      const json = await res.json();
      const result = json?.chart?.result?.[0] || null;
      if (result && (result.timestamp?.length || result.meta?.regularMarketPrice > 0)) {
        return result;
      }
    } catch (e) {}
  }
  return null;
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

let cachedYahooAuth = { cookie: "", crumb: "", expiresAt: 0 };

async function getYahooAuth(forceRefresh = false) {
  if (!forceRefresh && cachedYahooAuth.crumb && Date.now() < cachedYahooAuth.expiresAt) {
    return cachedYahooAuth;
  }

  const cookieEndpoints = [
    "https://fc.yahoo.com",
    "https://finance.yahoo.com/quote/RELIANCE.NS"
  ];

  for (const endpoint of cookieEndpoints) {
    try {
      const fcRes = await fetch(endpoint, {
        headers: {
          "User-Agent": HEADERS["User-Agent"],
          "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9"
        },
        redirect: "manual"
      });

      const rawSetCookie = fcRes.headers.get("set-cookie") || "";
      const cookie = rawSetCookie
        .split(/,(?=[^;]+=[^;]+)/)
        .map(c => c.split(";")[0].trim())
        .filter(Boolean)
        .join("; ");

      if (!cookie) continue;

      const crumbRes = await fetch("https://query1.finance.yahoo.com/v1/test/getcrumb", {
        headers: {
          "User-Agent": HEADERS["User-Agent"],
          "Cookie": cookie,
          "Accept": "text/plain,*/*"
        }
      });

      if (!crumbRes.ok) continue;
      const crumb = (await crumbRes.text()).trim();

      if (crumb && !crumb.includes("<")) {
        cachedYahooAuth = {
          cookie,
          crumb,
          expiresAt: Date.now() + 25 * 60 * 1000
        };
        return cachedYahooAuth;
      }
    } catch (e) {}
  }

  return { cookie: "", crumb: "", expiresAt: 0 };
}

async function fetchNseDirectQuotes(syms, errors) {
  const quotes = [];
  const symSet = new Set(syms);

  try {
    const baseRes = await fetch("https://www.nseindia.com", {
      headers: {
        "User-Agent": HEADERS["User-Agent"],
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9"
      }
    });

    const rawSetCookie = baseRes.headers.get("set-cookie") || "";
    const cookie = rawSetCookie
      .split(/,(?=[^;]+=[^;]+)/)
      .map(c => c.split(";")[0].trim())
      .filter(Boolean)
      .join("; ");

    if (!cookie) return quotes;

    const indices = ["NIFTY%20TOTAL%20MARKET", "SECURITIES%20IN%20F%26O"];
    const seen = new Set();

    for (const idx of indices) {
      const apiRes = await fetch(`https://www.nseindia.com/api/equity-stockIndices?index=${idx}`, {
        headers: {
          "User-Agent": HEADERS["User-Agent"],
          "Accept": "application/json,*/*",
          "Referer": "https://www.nseindia.com/market-data/live-equity-market",
          "Cookie": cookie
        }
      });

      if (!apiRes.ok) continue;
      const json = await apiRes.json();
      const rows = json?.data || [];

      for (const row of rows) {
        const rawSym = String(row.symbol || "").trim().toUpperCase();
        if (!rawSym || !symSet.has(rawSym) || seen.has(rawSym)) continue;
        const price = Number(row.lastPrice || 0);
        const prevClose = Number(row.previousClose || price);
        if (price <= 0) continue;

        seen.add(rawSym);
        const diff = Number((price - prevClose).toFixed(2));
        const pct = Number(Number(row.pChange || 0).toFixed(2));
        const dayHigh = Number(row.dayHigh || price);
        const dayLow = Number(row.dayLow || price);

        quotes.push({
          symbol: rawSym,
          price: Number(price.toFixed(2)),
          diff,
          pct,
          marketState: "NSE_DIRECT",
          high: Number(dayHigh.toFixed(2)),
          low: Number(dayLow.toFixed(2)),
          highCurr: Math.max(0, Number((dayHigh - price).toFixed(2))),
          currLow: Math.max(0, Number((price - dayLow).toFixed(2)))
        });
      }
    }

    if (quotes.length > 0) {
      errors.push(`NSE Direct fallback fetched ${quotes.length} quotes`);
    }
  } catch (e) {}

  return quotes;
}

async function fetchYahooChartBatchFallback(syms, errors) {
  const quotes = [];
  const sampleSyms = syms.slice(0, 35);

  const settled = await Promise.all(
    sampleSyms.map(async sym => {
      const r = await fetchYahooChartSingle(sym, "5d", "1d");
      if (!r || !r.meta) return null;
      const meta = r.meta;
      const price = Number(meta.regularMarketPrice || 0);
      const prevClose = Number(meta.chartPreviousClose || meta.previousClose || price);
      if (price <= 0) return null;

      const diff = Number((price - prevClose).toFixed(2));
      const pct = prevClose > 0 ? Number(((diff / prevClose) * 100).toFixed(2)) : 0;
      const dayHigh = Math.max(Number(meta.regularMarketDayHigh || price), price);
      const rawLow = Number(meta.regularMarketDayLow || price);
      const dayLow = rawLow > 0 ? Math.min(rawLow, price) : price;

      return {
        symbol: sym,
        price: Number(price.toFixed(2)),
        diff,
        pct,
        marketState: "CHART_FALLBACK",
        high: Number(dayHigh.toFixed(2)),
        low: Number(dayLow.toFixed(2)),
        highCurr: Math.max(0, Number((dayHigh - price).toFixed(2))),
        currLow: Math.max(0, Number((price - dayLow).toFixed(2)))
      };
    })
  );

  for (const item of settled) {
    if (item) quotes.push(item);
  }
  if (quotes.length > 0) {
    errors.push(`Used v8 chart fallback (${quotes.length}/${sampleSyms.length} quotes)`);
  }
  return { quotes, errors };
}

export async function fetchYahooBulk(syms) {
  if (!syms || !syms.length) return { quotes: [], errors: [] };
  const host = ["query1", "finance", "yahoo", "com"].join(".");
  const quotes = [];
  const errors = [];

  let auth = await getYahooAuth(false);

  for (let i = 0; i < syms.length; i += 100) {
    const chunk = syms.slice(i, i + 100);
    const tickers = chunk.map(s => (s.startsWith("^") ? s : `${s}.NS`)).join(",");

    const fetchChunk = async currentAuth => {
      const crumbParam = currentAuth.crumb ? `&crumb=${encodeURIComponent(currentAuth.crumb)}` : "";
      const url = `https://${host}/v7/finance/quote?symbols=${encodeURIComponent(tickers)}${crumbParam}&_t=${Date.now()}`;
      const reqHeaders = {
        ...HEADERS,
        "Cache-Control": "no-cache, no-store"
      };
      if (currentAuth.cookie) {
        reqHeaders["Cookie"] = currentAuth.cookie;
      }
      return await fetch(url, {
        headers: reqHeaders,
        cf: { cacheTtl: 0, cacheEverything: false }
      });
    };

    try {
      let res = await fetchChunk(auth);

      if (res.status === 401 || res.status === 403) {
        auth = await getYahooAuth(true);
        res = await fetchChunk(auth);
      }

      if (!res.ok) {
        errors.push(`HTTP ${res.status}`);
        continue;
      }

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

  if (quotes.length === 0) {
    const nseQuotes = await fetchNseDirectQuotes(syms, errors);
    if (nseQuotes.length > 0) {
      return { quotes: nseQuotes, errors };
    }
    return await fetchYahooChartBatchFallback(syms, errors);
  }

  return { quotes, errors };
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
  const bHost = ["www", "bing", "com"].join(".");
  const gHost = ["news", "google", "com"].join(".");
  const yHost = ["feeds", "finance", "yahoo", "com"].join(".");
  const shortCo = companyName ? companyName.split(" ").slice(0, 2).join(" ") : "";
  const entityQuery = shortCo && shortCo !== sym ? `("${sym}" OR "${shortCo}")` : `"${sym}"`;

  const cutoffMs = Date.now() - 48 * 3600 * 1000;
  const nowIst = new Date(Date.now() + 5.5 * 3600 * 1000);
  const todayStr = nowIst.toISOString().slice(0, 10);

  const matched = [];
  const seen = new Set();
  const channels = new Set();
  const dealTriggers = new Set();
  const debug = { feedStatuses: {}, rawItems: 0, sampleHeadlines: [] };

  const feeds = [
    {
      source: "google_news_in",
      url: `https://${gHost}/rss/search?q=${encodeURIComponent(`${entityQuery} (NSE OR BSE OR stock OR shares) when:2d`)}&hl=en-IN&gl=IN&ceid=IN:en`
    },
    {
      source: "google_deals_promoter",
      url: `https://${gHost}/rss/search?q=${encodeURIComponent(`${entityQuery} ("bulk deal" OR "block deal" OR "promoter" OR "stake" OR "NSE filing") when:2d`)}&hl=en-IN&gl=IN&ceid=IN:en`
    },
    {
      source: "bing_latest",
      url: `https://${bHost}/news/search?q=${encodeURIComponent(`${shortCo || sym} stock India`)}&qft=interval%3d%227%22&sortby=date&format=rss`
    },
    {
      source: "bing_tier1_channels",
      url: `https://${bHost}/news/search?q=${encodeURIComponent(`${entityQuery} (Moneycontrol OR "Economic Times" OR Livemint OR "Business Standard" OR CNBC OR "NDTV Profit")`)}&sortby=date&format=rss`
    },
    {
      source: "bing_tier2_channels",
      url: `https://${bHost}/news/search?q=${encodeURIComponent(`${entityQuery} ("Financial Express" OR "Hindu BusinessLine" OR "Zee Business" OR "Business Today" OR Reuters OR Scanx)`)}&sortby=date&format=rss`
    },
    {
      source: "yahoo_in",
      url: `https://${yHost}/rss/2.0/headline?s=${encodeURIComponent(sym)}.NS&region=IN&lang=en-IN`
    }
  ];

  const responses = await Promise.all(
    feeds.map(async feed => {
      try {
        const res = await fetch(feed.url, {
          headers: {
            "User-Agent": "Mozilla/5.0 (compatible; RSSReader/1.0)",
            "Accept": "application/rss+xml, application/xml, text/xml, */*"
          }
        });
        debug.feedStatuses[feed.source] = res.status;
        if (!res.ok) return { feed, xml: "" };
        return { feed, xml: await res.text() };
      } catch (e) {
        debug.feedStatuses[feed.source] = "ERR";
        return { feed, xml: "" };
      }
    })
  );

  for (const { feed, xml } of responses) {
    if (!xml || matched.length >= 6) continue;
    const parts = xml.split("<item>");
    debug.rawItems += Math.max(0, parts.length - 1);

    for (let i = 1; i < parts.length; i++) {
      if (matched.length >= 6) break;
      const endIdx = parts[i].indexOf("</item>");
      const block = endIdx !== -1 ? parts[i].slice(0, endIdx) : parts[i];
      const titleRaw = decodeXmlEntities(extractXmlTag(block, "title"));
      const linkRaw = extractXmlTag(block, "link");
      const pubRaw = extractXmlTag(block, "pubDate");
      if (!titleRaw || !pubRaw) continue;

      if (debug.sampleHeadlines.length < 4) {
        debug.sampleHeadlines.push(`${titleRaw} (${pubRaw})`);
      }

      const pubDate = new Date(pubRaw);
      if (Number.isNaN(pubDate.getTime()) || pubDate.getTime() < cutoffMs) continue;

      let cleanLink = linkRaw.replace(/&amp;/g, "&");
      try {
        const parsedLink = new URL(cleanLink);
        const realUrl = parsedLink.searchParams.get("url");
        if (realUrl && realUrl.startsWith("http")) {
          cleanLink = realUrl;
        }
      } catch (e) {}

      let headline = titleRaw;
      let channel = decodeXmlEntities(
        extractXmlTag(block, "source") ||
        extractXmlTag(block, "News:Source") ||
        (feed.source === "yahoo_in" ? "Yahoo Finance India" : "Indian Market News")
      );

      if (titleRaw.includes(" - ")) {
        const idx = titleRaw.lastIndexOf(" - ");
        headline = titleRaw.slice(0, idx).trim();
        channel = titleRaw.slice(idx + 3).trim();
      }

      if (channel === "Indian Market News" && cleanLink.startsWith("http")) {
        try {
          const host = new URL(cleanLink).hostname.replace(/^www\./, "");
          if (host) channel = host;
        } catch (e) {}
      }

      const upper = headline.toUpperCase();
      if (feed.source !== "yahoo_in") {
        if (!isStrictlyIndianNseNews(upper, channel.toUpperCase(), sym, companyName)) continue;
      }
      if (BAD_NEWS_KEYWORDS.some(b => hasWordMatch(upper, b))) continue;
      if (!GOOD_NEWS_KEYWORDS.some(g => hasWordMatch(upper, g))) continue;

      const matchedDealKw = DEAL_PROMOTER_KEYWORDS.find(dk => hasWordMatch(upper, dk));
      if (matchedDealKw) {
        dealTriggers.add(matchedDealKw);
      }

      const key = `${channel.toUpperCase()}_${upper.slice(0, 50)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      channels.add(channel);

      const pubIstDay = new Date(pubDate.getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

      matched.push({
        dayTag: pubIstDay === todayStr ? "TODAY" : "YESTERDAY",
        channel,
        headline,
        isDealOrPromoter: Boolean(matchedDealKw),
        dealKeyword: matchedDealKw || null,
        link: cleanLink,
        tsIst: formatIstFull(pubDate)
      });
    }
  }

  return {
    passed: matched.length > 0,
    hasDealOrPromoter: dealTriggers.size > 0,
    dealTriggers: [...dealTriggers],
    items: matched,
    channels: [...channels],
    debug
  };
}

export async function analyzeFull3Gate(sym, companyName = "", sharedNiftyBanner = null, precomputedGate1 = null) {
  const [maxChart, intraChart, niftyChart, gate1] = await Promise.all([
    fetchYahooChartSingle(sym, "5y", "1d").then(r => r || fetchYahooChartSingle(sym, "2y", "1d")).then(r => r || fetchYahooChartSingle(sym, "1y", "1d")),
    fetchYahooChartSingle(sym, "2d", "5m").then(r => r || fetchYahooChartSingle(sym, "5d", "1d")),
    sharedNiftyBanner ? Promise.resolve(null) : fetchYahooChartSingle("^NSEI", "2d", "5m"),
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

  const todayGainPass = pctToday >= MIN_TODAY_GAIN_PCT;
  const gate2Pass = fallPct >= MIN_FALL_PCT && fallPct <= MAX_FALL_PCT;
  const gate3Pass = recoveryPct >= MIN_RECOVERY_PCT && recoveryPct <= MAX_RECOVERY_PCT;
  const all3Passed = gate1.passed && gate2Pass && gate3Pass && todayGainPass;

  const rejectReasons = [];
  if (!gate1.passed) {
    rejectReasons.push("Gate 1 Failed: No Indian NSE positive news found today/yesterday");
  }
  if (!todayGainPass) {
    rejectReasons.push(`Momentum Failed: Today gain is ${pctToday}% (needs >= +${MIN_TODAY_GAIN_PCT}%)`);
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

  let niftyBanner = sharedNiftyBanner || "🟡 Nifty 50: Neutral";
  if (!sharedNiftyBanner && niftyChart?.meta) {
    const nLive = extractLatest24x7Price(niftyChart, 0);
    const np = nLive.price;
    const npc = nLive.prevClose;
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

  const dealBadgeLine = a.gate1?.hasDealOrPromoter
    ? [`🏦 <b>BADGE: BULK / BLOCK DEAL &amp; PROMOTER BUYING DETECTED</b> (${a.gate1.dealTriggers.join(", ")})`]
    : [];

  const g2LineIcon = a.gate2Pass ? "✅ Gate 2 Pass" : "🔴 Gate 2 Fail";
  const g3LineIcon = a.gate3Pass ? "✅ Gate 3 Pass" : "🔴 Gate 3 Fail";

  const newsLines = a.gate1.items
    .map(it => {
      const safeTitle = it.headline.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      const link = it.link?.startsWith("http") ? it.link : nseLink;
      const itemIcon = it.isDealOrPromoter ? "🏦" : "🟢";
      return `    ${itemIcon} [${it.dayTag} | ${it.channel}] <a href="${link}">${safeTitle}</a> [${it.tsIst}]`;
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
    `${g1Top} | ${g2Top} | ${g3Top} (${statusTag})`,
    ...dealBadgeLine,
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
