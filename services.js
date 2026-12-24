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

export async function fetchBatchGainMap(symbols) {
  const gainMap = new Map();
  if (!Array.isArray(symbols) || symbols.length === 0) {
    return { gainMap, subrequestsUsed: 0 };
  }

  let subrequestsUsed = 0;
  const yHost = ["query1", "finance", "yahoo", "com"].join(".");
  const chunkSize = 80;

  for (let i = 0; i < symbols.length; i += chunkSize) {
    const chunk = symbols.slice(i, i + chunkSize);
    const tickers = chunk.map(s => `${s}.NS`).join(",");
    const url = `https://${yHost}/v7/finance/quote?symbols=${encodeURIComponent(tickers)}`;

    try {
      subrequestsUsed++;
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

      if (res.ok) {
        const json = await res.json();
        const results = json?.quoteResponse?.result || [];
        for (const q of results) {
          const sym = String(q.symbol || "").replace(/\.NS$/i, "").toUpperCase();
          const price = Number(q.regularMarketPrice || 0);
          const prevClose = Number(q.regularMarketPreviousClose || 0);
          const pct = prevClose > 0
            ? Number((((price - prevClose) / prevClose) * 100).toFixed(2))
            : Number((q.regularMarketChangePercent || 0).toFixed(2));
          if (sym && price > 0) {
            gainMap.set(sym, { price, prevClose, pctToday: pct });
          }
        }
      }
    } catch (e) {}
  }

  return { gainMap, subrequestsUsed };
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
    alreadyHitSkippedCount: alreadyHitSkipped.length,
    alreadyHitSkipped,
    newNewsCandidatesCount: newNewsOnlyCandidates.length,
    batchGainEvaluatedCount: gainMap.size,
    gainFilterPassedCount: selectedGainCandidates.length,
    deepChartCheckedCount: deepCheckedCount,
    all3GatesPassedCount: all3GatesPassedStocks.length,
    alertsSent,
    subrequestsUsed: subrequestsActual,
    telegramErrors: telegramErrors.length ? telegramErrors : undefined,
    alertedTodayCount: trackerState.set.size,
    alertedSymbolsToday: [...trackerState.set],
    diagnostics
  };
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: CORS_HEADERS });
    }

    const url = new URL(request.url);

    if (url.pathname === "/api/top-news") {
      const entries = await getNseEntries();
      const newsRes = await fetchMarketNewsCandidatesFirst(entries);
      return Response.json(
        {
          status: "ok",
          istTime: new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) + " IST",
          feedStatuses: newsRes.debug.feedStatuses,
          totalRawHeadlines: newsRes.debug.rawItemsTotal,
          matchedArticlesCount: newsRes.debug.matchedArticlesCount,
          matchedStocksCount: newsRes.candidates.length,
          stocksWithNews: newsRes.candidates.map(c => ({
            symbol: c.symbol,
            name: c.name,
            isTopNews: c.isTopNews,
            hasDealOrPromoter: c.gate1.hasDealOrPromoter,
            headlines: c.gate1.items
          }))
        },
        { headers: CORS_HEADERS }
      );
    }

    if (url.pathname === "/api/test-telegram") {
      const sym = (url.searchParams.get("sym") || "").trim().toUpperCase();
      if (sym) {
        const entries = await getNseEntries();
        const found = entries.find(e => e.symbol === sym);
        const result = await analyzeFull3Gate(sym, found?.name || "");
        const msg = buildTelegramMessage(result, 1);
        const tgRes = await tgApi(env, "sendMessage", {
          chat_id: env.TELEGRAM_CHAT_ID,
          text: msg.slice(0, 4096),
          parse_mode: "HTML",
          disable_web_page_preview: true
        });
        return Response.json(
          {
            symbol: sym,
            all3Passed: result.all3Passed,
            telegram: tgRes
          },
          { headers: CORS_HEADERS }
        );
      }

      const testMsg = `✅ <b>NSE 24/7 News-First (New Only) -> +2.5% to +5.0% Gain -> All-3-Gates Screener Connected!</b>`;
      const tgRes = await tgApi(env, "sendMessage", {
        chat_id: env.TELEGRAM_CHAT_ID,
        text: testMsg,
        parse_mode: "HTML"
      });
      return Response.json({ telegram: tgRes }, { headers: CORS_HEADERS });
    }

    if (url.pathname === "/api/analyze-3gate") {
      const sym = (url.searchParams.get("sym") || "").trim().toUpperCase();
      if (!sym) {
        return Response.json({ error: "Missing sym parameter" }, { status: 400, headers: CORS_HEADERS });
      }
      const entries = await getNseEntries();
      const found = entries.find(e => e.symbol === sym);
      const result = await analyzeFull3Gate(sym, found?.name || "");
      return Response.json(result, { headers: CORS_HEADERS });
    }

    if (url.pathname === "/api/scan-news") {
      try {
        const summary = await run24x7NewsFirstThenStockScan(env);
        return Response.json({ status: "ok", ...summary }, { headers: CORS_HEADERS });
      } catch (err) {
        return Response.json(
          { status: "error", message: String(err), stack: err?.stack || "No stack trace" },
          { status: 500, headers: CORS_HEADERS }
        );
      }
    }

    return Response.json(
      {
        status: "ok",
        mode: "24/7 News-First (New Only) -> +2.5% to +5.0% Gain Filter -> Strict All-3-Gates Screener",
        runs24x7: true,
        strictAll3GatesOnly: true,
        cron: "Every 1 minute (* * * * *)",
        endpoints: ["/api/top-news", "/api/test-telegram", "/api/analyze-3gate", "/api/scan-news"]
      },
      { headers: CORS_HEADERS }
    );
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(run24x7NewsFirstThenStockScan(env));
  }
};
