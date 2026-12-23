import {
  NL, CR, HEADERS, MIN_FALL_PCT, MAX_FALL_PCT, MIN_RECOVERY_PCT,
  MAX_RECOVERY_PCT, MIN_TODAY_GAIN_PCT, GOOD_NEWS_KEYWORDS, BAD_NEWS_KEYWORDS,
  NON_INDIAN_EXCHANGE_KEYWORDS, INDIAN_CONTEXT_KEYWORDS, INDIAN_NEWS_DOMAINS,
  FALLBACK_ENTRIES
} from "./config.js";
import {
  formatDateDmy, formatIstFull, calcWilderRsi,
  escapeRegExpSafe, cleanCompanyName, extractXmlTag
} from "./utils.js";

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

export async function fetchYahooChartSingle(sym, range = "2d", interval = "1d") {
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

export async function fetchYahooBulk(syms) {
  if (!syms || !syms.length) return { quotes: [], errors: [] };
  const limitedSyms = syms.slice(0, 25);

  const settled = await Promise.all(
    limitedSyms.map(async sym => {
      const r = await fetchYahooChartSingle(sym, "1d", "1m");
      if (!r) return null;
      const { price, prevClose, dayHigh, dayLow } = extractLatest24x7Price(r, 0);
      if (price <= 0) return null;

      const diff = Number((price - prevClose).toFixed(2));
      const pct = prevClose > 0 ? Number(((diff / prevClose) * 100).toFixed(2)) : 0;

      return {
        symbol: sym,
        price,
        diff,
        pct,
        high: dayHigh,
        low: dayLow,
        highCurr: Math.max(0, Number((dayHigh - price).toFixed(2))),
        currLow: Math.max(0, Number((price - dayLow).toFixed(2)))
      };
    })
  );

  return { quotes: settled.filter(Boolean), errors: [] };
}


export function isStrictlyIndianNseNews(upperHeadline, upperChannel, sym, companyName) {
  if (NON_INDIAN_EXCHANGE_KEYWORDS.some(badEx => upperHeadline.includes(badEx))) {
    return false;
  }

  const escapedSym = escapeRegExpSafe(sym);
  if (new RegExp(`(?:^|[^A-Z0-9])${escapedSym}-[0-9]+(?:$|[^A-Z0-9])`).test(upperHeadline)) {
    return false;
  }

  let entityMatched = new RegExp(`(?:^|[^A-Z0-9])${escapedSym}(?:$|[^A-Z0-9])`).test(upperHeadline);
  if (!entityMatched && companyName && companyName.length >= 4) {
    const words = companyName.split(" ").filter(w => w.length >= 3);
    const shortName2 = words.slice(0, 2).join(" ");
    const shortName1 = words[0] || "";
    if (shortName2.length >= 4) {
      entityMatched = new RegExp(`(?:^|[^A-Z0-9])${escapeRegExpSafe(shortName2)}(?:$|[^A-Z0-9])`).test(upperHeadline);
    }
    if (!entityMatched && shortName1.length >= 5) {
      entityMatched = new RegExp(`(?:^|[^A-Z0-9])${escapeRegExpSafe(shortName1)}(?:$|[^A-Z0-9])`).test(upperHeadline);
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

export async function checkGate1GlobalNews(sym, companyName = "") {
  const bHost = ["www", "bing", "com"].join(".");
  const yHost = ["feeds", "finance", "yahoo", "com"].join(".");
  const shortCo = companyName ? companyName.split(" ").slice(0, 2).join(" ") : "";
  const entityQuery = shortCo && shortCo !== sym ? `("${sym}" OR "${shortCo}")` : `"${sym}"`;

  // Checks Today + Yesterday (rolling 48 hours)
  const cutoffMs = Date.now() - 48 * 3600 * 1000;
  const nowIst = new Date(Date.now() + 5.5 * 3600 * 1000);
  const todayStr = nowIst.toISOString().slice(0, 10);

  const matched = [];
  const seen = new Set();
  const channels = new Set();
  const debug = { feedStatuses: {}, rawItems: 0, sampleHeadlines: [] };

  // Multiple targeted RSS feeds covering top Indian market channels
  const feeds = [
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

  // Fetch all channel feeds in parallel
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
      const titleRaw = extractXmlTag(block, "title");
      const linkRaw = extractXmlTag(block, "link");
      const pubRaw = extractXmlTag(block, "pubDate");
      if (!titleRaw || !pubRaw) continue;

      if (debug.sampleHeadlines.length < 4) {
        debug.sampleHeadlines.push(`${titleRaw} (${pubRaw})`);
      }

      const pubDate = new Date(pubRaw);
      if (Number.isNaN(pubDate.getTime()) || pubDate.getTime() < cutoffMs) continue;

      // Unwrap Bing redirect URL to get direct publisher link
      let cleanLink = linkRaw.replace(/&amp;/g, "&");
      try {
        const parsedLink = new URL(cleanLink);
        const realUrl = parsedLink.searchParams.get("url");
        if (realUrl && realUrl.startsWith("http")) {
          cleanLink = realUrl;
        }
      } catch (e) {}

      let headline = titleRaw;
      let channel =
        extractXmlTag(block, "source") ||
        extractXmlTag(block, "News:Source") ||
        (feed.source === "yahoo_in" ? "Yahoo Finance India" : "Indian Market News");

      if (titleRaw.includes(" - ")) {
        const idx = titleRaw.lastIndexOf(" - ");
        headline = titleRaw.slice(0, idx).trim();
        channel = titleRaw.slice(idx + 3).trim();
      }

      // Fallback channel detection from cleanLink domain if generic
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
      if (BAD_NEWS_KEYWORDS.some(b => upper.includes(b))) continue;
      if (!GOOD_NEWS_KEYWORDS.some(g => upper.includes(g))) continue;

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
        tsIst: formatIstFull(pubDate)
      });
    }
  }

  return { passed: matched.length > 0, items: matched, channels: [...channels], debug };
}
function extractLatest24x7Price(chartResult, fallbackClose = 0) {
  if (!chartResult) return { price: fallbackClose, prevClose: fallbackClose, dayHigh: fallbackClose, dayLow: fallbackClose };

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

  // Pick whichever tick is newer (1m candle vs regularMarketPrice)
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


export async function analyzeFull3Gate(sym, companyName = "", sharedNiftyBanner = null, precomputedGate1 = null) {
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

  // 1. Live 24/7 price & true yesterday close
  const live = extractLatest24x7Price(intraChart, valid[valid.length - 1].c);
  const currentPrice = live.price;
  const prevClose = live.prevClose;
  const pctToday = prevClose > 0
    ? Number((((currentPrice - prevClose) / prevClose) * 100).toFixed(2))
    : 0;

  // ... (peakHigh, postHighLow, fallPct, recoveryPct, gate2Pass, gate3Pass calculations stay unchanged) ...

  // 2. Use live dayHigh & dayLow from extractLatest24x7Price
  let dayHigh = live.dayHigh;
  let dayLow = live.dayLow;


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
