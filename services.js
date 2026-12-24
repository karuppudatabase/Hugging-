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

async function fetchWithTimeout(url, opts = {}, timeoutMs = 4500) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...opts, signal: controller.signal });
    clearTimeout(id);
    return res;
  } catch (e) {
    clearTimeout(id);
    throw e;
  }
}

export async function getNseEntries() {
  const cache = caches.default;
  const cacheKey = new Request("https://nse-entries-cache.internal");
  const cachedRes = await cache.match(cacheKey);
  if (cachedRes) {
    const cachedJson = await cachedRes.json();
    if (Array.isArray(cachedJson) && cachedJson.length > 50) {
      return cachedJson;
    }
  }

  const ghHost = ["raw", "githubusercontent", "com"].join(".");
  const nseArchHost = ["nsearchives", "nseindia", "com"].join(".");
  const sources = [
    `https://${nseArchHost}/content/equities/EQUITY_L.csv`,
    `https://${ghHost}/navikaran2/Schedule_data/main/EQUITY_L.csv`,
    `https://${ghHost}/feroze/YFinance-stock-history/master/EQUITY_L.csv`,
    `https://${ghHost}/pkjmesra/PKScreener/main/results/Data/EQUITY_L.csv`
  ];

  for (const csvUrl of sources) {
    try {
      const res = await fetchWithTimeout(
        csvUrl,
        {
          headers: {
            "User-Agent": HEADERS["User-Agent"],
            "Accept": "text/csv,text/plain,*/*"
          }
        },
        4500
      );
      if (!res || !res.ok) continue;
      const text = await res.text();
      const lines = text.split(CR).join("").split(NL);
      const map = new Map();

      for (let i = 1; i < lines.length; i++) {
        const cols = lines.at(i).split(",");
        const sym = (cols.at(0) || "").trim().toUpperCase();
        const rawName = (cols.at(1) || "").trim();
        const ser = (cols.at(2) || "").trim().toUpperCase();
        if (sym && (!ser || ser === "EQ") && !map.has(sym)) {
          map.set(sym, { symbol: sym, name: cleanCompanyName(rawName) });
        }
      }

      if (map.size > 50) {
        const sortedList = [...map.values()].sort((a, b) => a.symbol.localeCompare(b.symbol));
        await cache.put(
          cacheKey,
          new Response(JSON.stringify(sortedList), {
            headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=21600" }
          })
        );
        return sortedList;
      }
    } catch (e) {}
  }

  return [...FALLBACK_ENTRIES].sort((a, b) => a.symbol.localeCompare(b.symbol));
}

export async function fetchYahooChartSingle(sym, range = "10y", interval = "1d") {
  const ticker = sym.startsWith("^") ? sym : `${sym}.NS`;
  const yHost = ["query1", "finance", "yahoo", "com"].join(".");
  try {
    const url = `https://${yHost}/v8/finance/chart/${encodeURIComponent(ticker)}?interval=${interval}&range=${range}&includePrePost=true`;
    const res = await fetchWithTimeout(
      url,
      {
        headers: {
          "User-Agent": HEADERS["User-Agent"],
          "Accept": "application/json,*/*",
          "Accept-Language": "en-US,en;q=0.9"
        }
      },
      4500
    );
    if (!res.ok) return null;
    const json = await res.json();
    const resultList = json?.chart?.result;
    const result = Array.isArray(resultList) ? resultList.at(0) : null;
    if (result && Array.isArray(result.timestamp) && result.timestamp.length > 0) {
      return result;
    }
  } catch (e) {}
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
  const ts = chartResult.timestamp || new Array();
  const quoteList = chartResult.indicators?.quote;
  const quote = Array.isArray(quoteList) ? quoteList.at(0) || {} : {};
  const closes = quote.close || new Array();
  const highs = quote.high || new Array();
  const lows = quote.low || new Array();

  let lastCandlePrice = 0;
  let lastCandleTs = 0;
  for (let i = closes.length - 1; i >= 0; i--) {
    if (typeof closes.at(i) === "number" && closes.at(i) > 0) {
      lastCandlePrice = closes.at(i);
      lastCandleTs = ts.at(i) || 0;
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
    const shortName1 = words.at(0) || "";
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

export async function fetchMarketNewsCandidatesFirst(entries) {
  const cutoffMs = Date.now() - 48 * 3600 * 1000;
  const nowIst = new Date(Date.now() + 5.5 * 3600 * 1000);
  const todayStr = nowIst.toISOString().slice(0, 10);

  const etHost = ["economictimes", "indiatimes", "com"].join(".");
  const mintHost = ["www", "livemint", "com"].join(".");
  const bsHost = ["www", "business-standard", "com"].join(".");
  const bingHost = ["www", "bing", "com"].join(".");

  const feedSources = [
    {
      name: "ET Markets Top News",
      isTopNews: true,
      url: `https://${etHost}/markets/stocks/rssfeeds/2146842.cms`
    },
    {
      name: "Livemint Markets Top News",
      isTopNews: true,
      url: `https://${mintHost}/rss/markets`
    },
    {
      name: "Business Standard Markets",
      isTopNews: true,
      url: `https://${bsHost}/rss/markets-106.rss`
    },
    {
      name: "Bing NSE Corporate Catalysts",
      isTopNews: false,
      url: `https://${bingHost}/news/search?q=${encodeURIComponent("NSE BSE stock shares order profit dividend approval")}&format=rss&mkt=en-IN`
    },
    {
      name: "Bing Bulk & Promoter Deals",
      isTopNews: false,
      url: `https://${bingHost}/news/search?q=${encodeURIComponent("NSE BSE bulk deal block deal promoter buying stake hike")}&format=rss&mkt=en-IN`
    },
    {
      name: "Bing Market Movers & Rallies",
      isTopNews: false,
      url: `https://${bingHost}/news/search?q=${encodeURIComponent("NSE India share price rally surge bonus buyback results")}&format=rss&mkt=en-IN`
    }
  ];

  const debug = { feedStatuses: {}, rawItemsTotal: 0, matchedArticlesCount: 0 };
  let subrequestsUsed = 0;
  const rawArticles = new Array();
  const seenHeadlines = new Set();

  await Promise.all(
    feedSources.map(async src => {
      try {
        subrequestsUsed++;
        const res = await fetchWithTimeout(
          src.url,
          {
            headers: {
              "User-Agent": HEADERS["User-Agent"],
              "Accept": "application/rss+xml, application/xml, text/xml, */*"
            }
          },
          4500
        );
                debug.feedStatuses[src.name] = res.status;
        if (!res.ok) return;

        const xml = await res.text();
        const openItemTag = "<" + "item" + ">";
        const closeItemTag = "</" + "item" + ">";
        const parts = xml.split(openItemTag);
        debug.rawItemsTotal += Math.max(0, parts.length - 1);

        for (let i = 1; i < parts.length; i++) {
          const itemStr = parts.at(i);
          const endIdx = itemStr.indexOf(closeItemTag);
          const block = endIdx !== -1 ? itemStr.slice(0, endIdx) : itemStr;
          const titleRaw = decodeXmlEntities(extractXmlTag(block, "title"));
          const linkRaw = extractXmlTag(block, "link");
          const pubRaw = extractXmlTag(block, "pubDate");
          if (!titleRaw || !pubRaw) continue;

          const pubDate = new Date(pubRaw);
          if (Number.isNaN(pubDate.getTime()) || pubDate.getTime() < cutoffMs) continue;

          let headline = titleRaw;
          let channel = decodeXmlEntities(
            extractXmlTag(block, "source") || extractXmlTag(block, "news:source") || src.name
          );
          if (titleRaw.includes(" - ")) {
            const idx = titleRaw.lastIndexOf(" - ");
            headline = titleRaw.slice(0, idx).trim();
            channel = titleRaw.slice(idx + 3).trim();
          }

          const upper = headline.toUpperCase();
          if (seenHeadlines.has(upper)) continue;
          seenHeadlines.add(upper);

          if (NON_INDIAN_EXCHANGE_KEYWORDS.some(badEx => upper.includes(badEx))) continue;
          if (BAD_NEWS_KEYWORDS.some(b => hasWordMatch(upper, b))) continue;
          if (!GOOD_NEWS_KEYWORDS.some(g => hasWordMatch(upper, g))) continue;

          const pubIstDay = new Date(pubDate.getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
          rawArticles.push({
            upper,
            dayTag: pubIstDay === todayStr ? "TODAY" : "YESTERDAY",
            channel: src.isTopNews ? `TOP NEWS • ${channel}` : channel,
            isTopNews: src.isTopNews,
            headline,
            link: linkRaw.replace(/&amp;/g, "&"),
            tsIst: formatIstFull(pubDate),
            isDealOrPromoter: DEAL_PROMOTER_KEYWORDS.some(d => hasWordMatch(upper, d))
          });
        }
      } catch (e) {
        debug.feedStatuses[src.name] = "ERR";
      }
    })
  );

  rawArticles.sort((a, b) => Number(b.isTopNews) - Number(a.isTopNews));
  debug.matchedArticlesCount = rawArticles.length;

  const candidateMap = new Map();

  for (const art of rawArticles) {
    for (const entry of entries) {
      if (!isStrictlyIndianNseNews(art.upper, art.channel.toUpperCase(), entry.symbol, entry.name)) {
        continue;
      }

      if (!candidateMap.has(entry.symbol)) {
        candidateMap.set(entry.symbol, {
          symbol: entry.symbol,
          name: entry.name,
          isTopNews: art.isTopNews,
          gate1: {
            passed: true,
            hasDealOrPromoter: false,
            dealHeadlines: new Array(),
            items: new Array(),
            channels: new Array(),
            debug
          }
        });
      }

      const cand = candidateMap.get(entry.symbol);
      if (art.isTopNews) cand.isTopNews = true;

      if (cand.gate1.items.length < 6) {
        cand.gate1.items.push({
          dayTag: art.dayTag,
          channel: art.channel,
          headline: art.headline,
          link: art.link,
          tsIst: art.tsIst,
          isDealOrPromoter: art.isDealOrPromoter
        });
        if (!cand.gate1.channels.includes(art.channel)) {
          cand.gate1.channels.push(art.channel);
        }
        if (art.isDealOrPromoter) {
          cand.gate1.hasDealOrPromoter = true;
          cand.gate1.dealHeadlines.push(art.headline);
        }
      }
    }
  }

  return {
    candidates: [...candidateMap.values()],
    debug,
    subrequestsUsed
  };
}

export async function checkGate1GlobalNews(sym, companyName = "") {
  const bHost = ["www", "bing", "com"].join(".");
  const cutoffMs = Date.now() - 48 * 3600 * 1000;
  const nowIst = new Date(Date.now() + 5.5 * 3600 * 1000);
  const todayStr = nowIst.toISOString().slice(0, 10);

  const matched = new Array();
  const seen = new Set();
  const channels = new Set();
  const dealMatches = new Array();
  const debug = { feedStatuses: {}, rawItems: 0 };

  const bQuery = `${sym} NSE share news`;
  const bUrl = `https://${bHost}/news/search?q=${encodeURIComponent(bQuery)}&format=rss&mkt=en-IN`;

  let xml = "";
  try {
    const bRes = await fetchWithTimeout(
      bUrl,
      {
        headers: {
          "User-Agent": HEADERS["User-Agent"],
          "Accept": "application/rss+xml, application/xml, text/xml, */*"
        }
      },
      4500
    );
    debug.feedStatuses.bing_news_in = bRes.status;
    if (bRes.ok) xml = await bRes.text();
  } catch (e) {
    debug.feedStatuses.bing_news_in = `ERR: ${e.message || e}`;
  }

  if (xml) {
    const openItemTag = "<" + "item" + ">";
    const closeItemTag = "</" + "item" + ">";
    const parts = xml.split(openItemTag);
    debug.rawItems = Math.max(0, parts.length - 1);

    for (let i = 1; i < parts.length; i++) {
      if (matched.length >= 6) break;
      const itemStr = parts.at(i);
      const endIdx = itemStr.indexOf(closeItemTag);
      const block = endIdx !== -1 ? itemStr.slice(0, endIdx) : itemStr;
      const titleRaw = decodeXmlEntities(extractXmlTag(block, "title"));
      const linkRaw = extractXmlTag(block, "link");
      const pubRaw = extractXmlTag(block, "pubDate");
      if (!titleRaw || !pubRaw) continue;

      const pubDate = new Date(pubRaw);
      if (Number.isNaN(pubDate.getTime()) || pubDate.getTime() < cutoffMs) continue;

      let cleanLink = linkRaw.replace(/&amp;/g, "&");
      let headline = titleRaw;
      let channel = decodeXmlEntities(
        extractXmlTag(block, "source") || extractXmlTag(block, "news:source") || "Indian Market News"
      );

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
      subrequestsUsed: precomputedGate1 ? 0 : 1,
      reject_reasons: ["Gate 1 Failed: No Indian NSE positive news found today/yesterday"]
    };
  }

  let subrequestsUsed = precomputedGate1 ? 0 : 1;
  const [chart10y, intraChart] = await Promise.all([
    fetchYahooChartSingle(sym, "10y", "1d"),
    fetchYahooChartSingle(sym, "2d", "1m")
  ]);
  subrequestsUsed += 2;

  let maxChart = chart10y;
  if (!maxChart) {
    maxChart = await fetchYahooChartSingle(sym, "2y", "1d");
    subrequestsUsed += 1;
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
      subrequestsUsed,
      reject_reasons: ["No historical chart data found on Yahoo Finance for NSE"]
    };
  }

  const ts = maxChart.timestamp || new Array();
  const quoteArr = maxChart.indicators?.quote;
  const q = Array.isArray(quoteArr) ? quoteArr.at(0) || {} : {};
  const opens = q.open || new Array();
  const highs = q.high || new Array();
  const lows = q.low || new Array();
  const closes = q.close || new Array();
  const vols = q.volume || new Array();

  const valid = new Array();
  for (let i = 0; i < ts.length; i++) {
    if (highs.at(i) > 0 && lows.at(i) > 0 && closes.at(i) > 0) {
      valid.push({
        t: ts.at(i),
        o: opens.at(i) > 0 ? opens.at(i) : closes.at(i),
        h: highs.at(i),
        l: lows.at(i),
        c: closes.at(i),
        v: vols.at(i) || 0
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
      subrequestsUsed,
      reject_reasons: ["Insufficient historical daily bars (< 2 days)"]
    };
  }

  const lastValid = valid.at(valid.length - 1);
  const firstValid = valid.at(0);
  const live = extractLatest24x7Price(intraChart, lastValid.c);
  const currentPrice = live.price;
  const prevClose = live.prevClose;
  const pctToday = prevClose > 0
    ? Number((((currentPrice - prevClose) / prevClose) * 100).toFixed(2))
    : 0;

  const listPrice = Number(firstValid.o.toFixed(2));
  const listDate = formatDateDmy(firstValid.t);

    let peakIdx = 0;
  for (let i = 1; i < valid.length; i++) {
    if (valid.at(i).h > valid.at(peakIdx).h) peakIdx = i;
  }
  let peakHigh = Number(valid.at(peakIdx).h.toFixed(2));
  let peakDate = formatDateDmy(valid.at(peakIdx).t);
  if (currentPrice > peakHigh) {
    peakHigh = Number(currentPrice.toFixed(2));
    peakDate = formatDateDmy(Math.floor(Date.now() / 1000));
    peakIdx = valid.length - 1;
  }

  const riseFromListPct = listPrice > 0 ? Number((((peakHigh - listPrice) / listPrice) * 100).toFixed(1)) : 0;

  let lowIdx = peakIdx;
  for (let i = peakIdx; i < valid.length; i++) {
    if (valid.at(i).l < valid.at(lowIdx).l) lowIdx = i;
  }
  let postHighLow = Number(valid.at(lowIdx).l.toFixed(2));
  let lowDate = formatDateDmy(valid.at(lowIdx).t);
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

  const rejectReasons = new Array();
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
    const iqArr = intraChart.indicators?.quote;
    const iq = Array.isArray(iqArr) ? iqArr.at(0) || {} : {};
    const its = intraChart.timestamp;
    const lastDayStr = new Date((its.at(its.length - 1) + 19800) * 1000).toISOString().slice(0, 10);
    let typVolSum = 0;

    for (let i = 0; i < its.length; i++) {
      const dStr = new Date((its.at(i) + 19800) * 1000).toISOString().slice(0, 10);
      if (dStr !== lastDayStr) continue;
      const c = iq.close?.at(i);
      const o = iq.open?.at(i) ?? c;
      const h = iq.high?.at(i) ?? c;
      const l = iq.low?.at(i) ?? c;
      const v = iq.volume?.at(i) || 0;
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
  const rvol = avg20Vol > 0 ? Number(((totVol || lastValid.v) / avg20Vol).toFixed(2)) : 1.0;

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
    subrequestsUsed,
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
    : new Array();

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
    : new Array();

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


