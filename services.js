import {
  NL, CR, HEADERS, MIN_LISTING_TO_PEAK_PCT, MIN_FALL_PCT, MAX_FALL_PCT,
  MIN_RECOVERY_PCT, MAX_RECOVERY_PCT, MIN_TODAY_GAIN_PCT, MAX_TODAY_GAIN_PCT,
  DEAL_PROMOTER_KEYWORDS, GOOD_NEWS_KEYWORDS, BAD_NEWS_KEYWORDS,
  NON_INDIAN_EXCHANGE_KEYWORDS, INDIAN_CONTEXT_KEYWORDS, INDIAN_NEWS_DOMAINS,
  FALLBACK_ENTRIES
} from "./config.js";
import {
  formatDateDmy, formatIstFull, calcWilderRsi,
  escapeRegExpSafe, hasWordMatch, cleanCompanyName, extractXmlTag
} from "./utils.js";

const memorySeenArticles = new Set();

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

export async function fetchYahooChartSingle(sym, range = "max", interval = "1d") {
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
  const ts = chartResult.timestamp || [];
  const quoteList = chartResult.indicators?.quote;
  const quote = Array.isArray(quoteList) ? quoteList.at(0) || {} : {};
  const closes = quote.close || [];
  const highs = quote.high || [];
  const lows = quote.low || [];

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

export async function fetchBatchGainMap(symbols, maxChecks = 27, isOffHours = false) {
  const gainMap = new Map();
  if (!Array.isArray(symbols) || symbols.length === 0 || maxChecks <= 0) {
    return { gainMap, subrequestsUsed: 0 };
  }

  let subrequestsUsed = 0;
  const cache = caches.default;
  const todayStr = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
  const uncachedSymbols = [];

  // Reuse cached closing quotes during after-hours/holidays (0 subrequests)
  if (isOffHours) {
    for (const sym of symbols) {
      const qKey = new Request(`https://nse-quote-cache.internal{todayStr}/${encodeURIComponent(sym)}`);
      const cached = await cache.match(qKey);
      if (cached) {
        gainMap.set(sym, await cached.json());
      } else {
        uncachedSymbols.push(sym);
      }
    }
  } else {
    uncachedSymbols.push(...symbols);
  }

  if (uncachedSymbols.length === 0) {
    return { gainMap, subrequestsUsed: 0 };
  }

  const yHost = ["query1", "finance", "yahoo", "com"].join(".");
  const total = uncachedSymbols.length;
  const count = Math.min(maxChecks, total);
  const start = total > count ? (new Date().getMinutes() * count) % total : 0;
  const rotated = [...uncachedSymbols.slice(start), ...uncachedSymbols.slice(0, start)];
  const targets = rotated.slice(0, count);

  await Promise.all(
    targets.map(async sym => {
      const url = `https://${yHost}/v8/finance/chart/${encodeURIComponent(sym + ".NS")}?interval=1d&range=2d`;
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
          4000
        );
        if (!res.ok) return;
        const json = await res.json();
        const meta = json?.chart?.result?.[0]?.meta;
        const price = Number(meta?.regularMarketPrice || 0);
        const prevClose = Number(meta?.chartPreviousClose || meta?.previousClose || 0);
        if (price > 0 && prevClose > 0) {
          const pctToday = Number((((price - prevClose) / prevClose) * 100).toFixed(2));
          const quoteObj = { price, prevClose, pctToday };
          gainMap.set(sym, quoteObj);

          if (isOffHours) {
            const qKey = new Request(`https://nse-quote-cache.internal{todayStr}/${encodeURIComponent(sym)}`);
            await cache.put(
              qKey,
              new Response(JSON.stringify(quoteObj), {
                headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=43200" }
              })
            );
          }
        }
      } catch (e) {}
    })
  );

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
    if (words.length >= 2 && shortName2.length >= 5) {
      entityMatched = hasWordMatch(upperHeadline, shortName2);
    } else if (words.length === 1 && words[0].length >= 6) {
      entityMatched = hasWordMatch(upperHeadline, words[0]);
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
  // ONLY fetch latest news from the last 30 minutes (instead of 48 hours)
  const cutoffMs = Date.now() - 30 * 60 * 1000;
  const nowIst = new Date(Date.now() + 5.5 * 3600 * 1000);
  const todayStr = nowIst.toISOString().slice(0, 10);

  // Load already-seen articles for today from Cache API + Memory so old news never repeats
  const cache = caches.default;
  const seenCacheKey = new Request(`https://nse-seen-articles.internal{todayStr}`);
  const cachedSeenRes = await cache.match(seenCacheKey);
  if (cachedSeenRes) {
    const arr = await cachedSeenRes.json();
    if (Array.isArray(arr)) {
      for (const item of arr) memorySeenArticles.add(item);
    }
  }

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
      url: `https://${bingHost}/news/search?q=${encodeURIComponent("NSE BSE stock shares order profit dividend approval")}&format=rss&mkt=en-IN&sortby=date&qft=interval%3d%224%22`
    },
    {
      name: "Bing Bulk & Promoter Deals",
      isTopNews: false,
      url: `https://${bingHost}/news/search?q=${encodeURIComponent("NSE BSE bulk deal block deal promoter buying stake hike")}&format=rss&mkt=en-IN&sortby=date&qft=interval%3d%224%22`
    },
    {
      name: "Bing Market Movers & Rallies",
      isTopNews: false,
      url: `https://${bingHost}/news/search?q=${encodeURIComponent("NSE India share price rally surge bonus buyback results")}&format=rss&mkt=en-IN&sortby=date&qft=interval%3d%224%22`
    }
  ];

  const debug = { feedStatuses: {}, rawItemsTotal: 0, matchedArticlesCount: 0, badNewsSkippedCount: 0 };
  let subrequestsUsed = 0;
  const rawArticles = [];
  const seenHeadlines = new Set();
  const cbToken = Math.floor(Date.now() / 60000);

  await Promise.all(
    feedSources.map(async src => {
      try {
        subrequestsUsed++;
        const sep = src.url.includes("?") ? "&" : "?";
        const bustedUrl = `${src.url}${sep}_cb=${cbToken}`;
        const res = await fetchWithTimeout(
          bustedUrl,
          {
            headers: {
              "User-Agent": HEADERS["User-Agent"],
              "Accept": "application/rss+xml, application/xml, text/xml, */*",
              "Cache-Control": "no-cache, no-store, must-revalidate",
              "Pragma": "no-cache"
            },
            cf: { cacheTtl: 0, cacheEverything: false }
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
          const articleKey = `${upper}_${linkRaw.trim().toLowerCase()}`;
          if (seenHeadlines.has(upper) || memorySeenArticles.has(articleKey)) continue;
          seenHeadlines.add(upper);
          memorySeenArticles.add(articleKey);

          if (NON_INDIAN_EXCHANGE_KEYWORDS.some(badEx => upper.includes(badEx))) continue;
          if (BAD_NEWS_KEYWORDS.some(b => hasWordMatch(upper, b))) {
            debug.badNewsSkippedCount++;
            continue;
          }
          if (!GOOD_NEWS_KEYWORDS.some(g => hasWordMatch(upper, g))) continue;

          const pubIstDay = new Date(pubDate.getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
          rawArticles.push({
            upper,
            sentiment: "GOOD NEWS",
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

  // Persist seen articles so they are never re-evaluated on subsequent runs
  await cache.put(
    seenCacheKey,
    new Response(JSON.stringify([...memorySeenArticles].slice(-2000)), {
      headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=86400" }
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
            sentiment: "GOOD NEWS",
            hasDealOrPromoter: false,
            dealHeadlines: [],
            items: [],
            channels: [],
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
  const cutoffMs = Date.now() - 30 * 60 * 1000;
  const nowIst = new Date(Date.now() + 5.5 * 3600 * 1000);
  const todayStr = nowIst.toISOString().slice(0, 10);

  const matched = [];
  const seen = new Set();
  const channels = new Set();
  const dealMatches = [];
  const debug = { feedStatuses: {}, rawItems: 0 };

  const bQuery = `${sym} NSE share news`;
  const bUrl = `https://${bHost}/news/search?q=${encodeURIComponent(bQuery)}&format=rss&mkt=en-IN&sortby=date&qft=interval%3d%224%22`;

  let xml = "";
  try {
    const bRes = await fetchWithTimeout(
      bUrl,
      {
        headers: {
          "User-Agent": HEADERS["User-Agent"],
          "Accept": "application/rss+xml, application/xml, text/xml, */*",
          "Cache-Control": "no-cache"
        },
        cf: { cacheTtl: 0, cacheEverything: false }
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
    sentiment: matched.length > 0 ? "GOOD NEWS" : "NO POSITIVE NEWS",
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
      reject_reasons: ["Gate 1 Failed: No Indian NSE positive news found in last 30 mins"]
    };
  }

  let subrequestsUsed = precomputedGate1 ? 0 : 1;
  const [chartMax, intraChart] = await Promise.all([
    fetchYahooChartSingle(sym, "max", "1d"),
    fetchYahooChartSingle(sym, "2d", "1m")
  ]);
  subrequestsUsed += 2;

  let maxChart = chartMax;
  if (!maxChart) {
    maxChart = await fetchYahooChartSingle(sym, "10y", "1d");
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
      reject_reasons: ["Yahoo historical chart unavailable"]
    };
  }

  const ts = maxChart.timestamp || [];
  const quote = maxChart.indicators?.quote?.[0] || {};
  const opens = quote.open || [];
  const closes = quote.close || [];
  const highs = quote.high || [];
  const lows = quote.low || [];
  const volumes = quote.volume || [];

  const validBars = [];
  for (let i = 0; i < ts.length; i++) {
    const c = closes[i];
    if (typeof c === "number" && c > 0) {
      validBars.push({
        ts: ts[i],
        open: typeof opens[i] === "number" && opens[i] > 0 ? opens[i] : c,
        close: c,
        high: typeof highs[i] === "number" && highs[i] > 0 ? highs[i] : c,
        low: typeof lows[i] === "number" && lows[i] > 0 ? lows[i] : c,
        volume: typeof volumes[i] === "number" ? volumes[i] : 0
      });
    }
  }

  if (validBars.length < 2) {
    return {
      passed: false,
      all3Passed: false,
      symbol: sym,
      companyName,
      gate1,
      gate2Pass: false,
      gate3Pass: false,
      subrequestsUsed,
      reject_reasons: ["Insufficient historical price bars"]
    };
  }

  const lastBar = validBars[validBars.length - 1];
  const prevBar = validBars[validBars.length - 2];
  const live = extractLatest24x7Price(intraChart, lastBar.close);
  const price = live.price;
  const prevClose = live.prevClose > 0 ? live.prevClose : prevBar.close;
  const pctToday = prevClose > 0 ? Number((((price - prevClose) / prevClose) * 100).toFixed(2)) : 0;

  // 1. IPO / NSE Opening Listing Start Price
  const listingPrice = Number((validBars[0].open > 0 ? validBars[0].open : validBars[0].close).toFixed(2));
  const listingDate = formatDateDmy(validBars[0].ts);

  // 2. Highest Peak after IPO / Listing Start
  let athIdx = 0;
  for (let i = 1; i < validBars.length; i++) {
    if (validBars[i].high > validBars[athIdx].high) athIdx = i;
  }
  const athPrice = Number(validBars[athIdx].high.toFixed(2));
  const athDate = formatDateDmy(validBars[athIdx].ts);
  const listingToPeakPct = listingPrice > 0
    ? Number((((athPrice - listingPrice) / listingPrice) * 100).toFixed(1))
    : 0;

  // 3. Lowest Point AFTER reaching that Peak
  let lowIdx = athIdx;
  for (let i = athIdx; i < validBars.length; i++) {
    if (validBars[i].low < validBars[lowIdx].low) lowIdx = i;
  }
  const lowPrice = Number(Math.min(validBars[lowIdx].low, price).toFixed(2));
  const lowDate = formatDateDmy(validBars[lowIdx].ts);

  const fallFromPeakDiff = Number((lowPrice - athPrice).toFixed(2));
  const fallFromPeakPct = athPrice > 0
    ? Number((((lowPrice - athPrice) / athPrice) * 100).toFixed(1))
    : 0;
  const absFallPct = Math.abs(fallFromPeakPct);
  const recoveryPct = lowPrice > 0
    ? Number((((price - lowPrice) / lowPrice) * 100).toFixed(1))
    : 0;

  // Gate 2 requires: IPO/Listing Start -> Higher Peak, then -60% to -95% Fall from Peak
  const ipoRallyPass = listingToPeakPct > MIN_LISTING_TO_PEAK_PCT;
  const fallRangePass = absFallPct >= MIN_FALL_PCT && absFallPct <= MAX_FALL_PCT;
  const gate2Pass = ipoRallyPass && fallRangePass;

  const gainPass = pctToday >= MIN_TODAY_GAIN_PCT && pctToday <= MAX_TODAY_GAIN_PCT;
  const gate3Pass = recoveryPct >= MIN_RECOVERY_PCT && recoveryPct <= MAX_RECOVERY_PCT;
  const all3Passed = Boolean(gate1.passed && gainPass && gate2Pass && gate3Pass);

  const reject_reasons = [];
  if (!gainPass) {
    reject_reasons.push(`Gain Range Failed: Today gain is ${pctToday}% (needs +${MIN_TODAY_GAIN_PCT}% to +${MAX_TODAY_GAIN_PCT}%)`);
  }
  if (!ipoRallyPass) {
    reject_reasons.push(`Gate 2A Failed: No rally above IPO/Listing start (Listing ₹${listingPrice} -> Peak ₹${athPrice}, +${listingToPeakPct}%)`);
  }
  if (!fallRangePass) {
    reject_reasons.push(`Gate 2B Failed: Fall from Peak is ${fallFromPeakPct}% (needs -${MIN_FALL_PCT}% to -${MAX_FALL_PCT}%)`);
  }
  if (!gate3Pass) {
    reject_reasons.push(`Gate 3 Failed: Rebound from Low is +${recoveryPct}% (needs +${MIN_RECOVERY_PCT}% to +${MAX_RECOVERY_PCT}%)`);
  }

  let buyVol = 0;
  let sellVol = 0;
  let pvSum = 0;
  let totalIntraVol = 0;

  if (intraChart?.timestamp?.length) {
    const iTs = intraChart.timestamp;
    const iQuote = intraChart.indicators?.quote?.[0] || {};
    const iOpens = iQuote.open || [];
    const iCloses = iQuote.close || [];
    const iHighs = iQuote.high || [];
    const iLows = iQuote.low || [];
    const iVols = iQuote.volume || [];
    const latestDay = new Date((iTs[iTs.length - 1] + 19800) * 1000).toISOString().slice(0, 10);

    for (let i = 0; i < iTs.length; i++) {
      const barDay = new Date((iTs[i] + 19800) * 1000).toISOString().slice(0, 10);
      if (barDay !== latestDay) continue;
      const c = Number(iCloses[i] || 0);
      const o = Number(iOpens[i] || c);
      const h = Number(iHighs[i] || c);
      const l = Number(iLows[i] || c);
      const v = Number(iVols[i] || 0);
      if (c > 0 && v > 0) {
        const typical = (h + l + c) / 3;
        pvSum += typical * v;
        totalIntraVol += v;
        if (c >= o) buyVol += v;
        else sellVol += v;
      }
    }
  }

  const effectiveTotalVol = totalIntraVol > 0 ? totalIntraVol : (lastBar.volume || 0);
  if (totalIntraVol === 0 && effectiveTotalVol > 0) {
    if (price >= prevClose) buyVol = effectiveTotalVol;
    else sellVol = effectiveTotalVol;
  }

  const buyPct = effectiveTotalVol > 0 ? Math.round((buyVol / effectiveTotalVol) * 100) : 50;
  const sellPct = effectiveTotalVol > 0 ? 100 - buyPct : 50;
  const buyValCr = Number(((buyVol * price) / 1e7).toFixed(2));
  const sellValCr = Number(((sellVol * price) / 1e7).toFixed(2));
  const turnoverCr = Number(((effectiveTotalVol * price) / 1e7).toFixed(2));
  const vwap = totalIntraVol > 0 ? Number((pvSum / totalIntraVol).toFixed(2)) : price;
  const vwapDiffPct = vwap > 0 ? Number((((price - vwap) / vwap) * 100).toFixed(2)) : 0;

  const dayHighDiff = Number((price - live.dayHigh).toFixed(2));
  const dayHighDistPct = live.dayHigh > 0 ? Number((((price - live.dayHigh) / live.dayHigh) * 100).toFixed(2)) : 0;

  const prior20Vols = validBars.slice(-21, -1).map(b => b.volume).filter(v => v > 0);
  const avg20Vol = prior20Vols.length ? prior20Vols.reduce((a, b) => a + b, 0) / prior20Vols.length : 0;
  const relVol = avg20Vol > 0 ? Number((effectiveTotalVol / avg20Vol).toFixed(2)) : 1.0;

  const closeSeries = validBars.map(b => b.close);
  const sma50 = closeSeries.length >= 50
    ? Number((closeSeries.slice(-50).reduce((a, b) => a + b, 0) / 50).toFixed(2))
    : null;
  const sma200 = closeSeries.length >= 200
    ? Number((closeSeries.slice(-200).reduce((a, b) => a + b, 0) / 200).toFixed(2))
    : null;

  const bars52w = validBars.slice(-252);
  const high52w = Number(Math.max(...bars52w.map(b => b.high), live.dayHigh).toFixed(2));
  const low52w = Number(Math.min(...bars52w.map(b => b.low), live.dayLow).toFixed(2));
  const from52wHighPct = high52w > 0 ? Number((((price - high52w) / high52w) * 100).toFixed(1)) : 0;

  const rsi14 = calcWilderRsi(closeSeries, 14);
  const niftyBanner = sharedNiftyBanner || "🟡 Nifty 50: Neutral";

  return {
    passed: all3Passed,
    all3Passed,
    symbol: sym,
    companyName,
    price,
    prevClose,
    pctToday,
    dayHigh: live.dayHigh,
    dayLow: live.dayLow,
    dayHighDiff,
    dayHighDistPct,
    listingPrice,
    listingDate,
    listingToPeakPct,
    athPrice,
    athDate,
    lowPrice,
    lowDate,
    fallFromPeakDiff,
    fallFromPeakPct,
    recoveryPct,
    buyVol,
    sellVol,
    buyPct,
    sellPct,
    buyValCr,
    sellValCr,
    turnoverCr,
    vwap,
    vwapDiffPct,
    relVol,
    sma50,
    sma200,
    high52w,
    low52w,
    from52wHighPct,
    rsi14,
    niftyBanner,
    gate1,
    gainPass,
    ipoRallyPass,
    fallRangePass,
    gate2Pass,
    gate3Pass,
    subrequestsUsed,
    reject_reasons
  };
}

export function buildTelegramMessage(res, alertNumberToday = 1) {
  const sign = res.pctToday >= 0 ? "+" : "";
  const channelCount = res.gate1?.channels?.length || 1;
  const nseHost = ["www", "nseindia", "com"].join(".");
  const nseUrl = `https://${nseHost}/get-quotes/equity?symbol=${encodeURIComponent(res.symbol)}`;

  let dmaLine = "🟡 DMA State: Insufficient history";
  if (res.sma50 && res.sma200) {
    if (res.price >= res.sma50 && res.price >= res.sma200) {
      dmaLine = `🟢 DMA State: Above 50 & 200 DMA (50D: ₹${res.sma50} | 200D: ₹${res.sma200})`;
    } else if (res.price < res.sma50 && res.price < res.sma200) {
      dmaLine = `🔴 DMA State: Below 50 & 200 DMA (50D: ₹${res.sma50} | 200D: ₹${res.sma200})`;
    } else {
      dmaLine = `🟡 DMA State: Mixed 50/200 DMA (50D: ₹${res.sma50} | 200D: ₹${res.sma200})`;
    }
  }

  const vwapIcon = res.price >= res.vwap ? "🟢" : "🔴";
  const vwapLabel = res.price >= res.vwap ? "Above VWAP" : "Below VWAP";
  const vwapSign = res.vwapDiffPct >= 0 ? "+" : "";
  const relVolIcon = res.relVol >= 1.5 ? "🟢" : "🟡";
  const rsiIcon = res.rsi14 !== null && res.rsi14 >= 50 ? "🟢" : "🟡";

  const lines = [
    `📉 <b>Alert #${alertNumberToday} Today</b> (${channelCount}/42 News Channels) | ${res.niftyBanner}`,
    ``,
    `✅ <b>Gate 1 Passed</b> | ✅ <b>Gate 2 Passed</b> | ✅ <b>Gate 3 Passed</b> (All 3 Gates Complete)`,
    `🔻 <b>[${res.fallFromPeakPct}% Low]</b> | 🟢 <b>Live Price: ₹${res.price} (${sign}${res.pctToday}% today)</b> [24/7 Live Feed]`,
    `• <b>${res.symbol}</b> (${sign}${res.pctToday}% today) | Live: ₹${res.price}`,
    `  ✅ <b>Gate 1 Pass</b> (Event / Good News - ${channelCount} Channel(s) - Today & Yesterday):`
  ];

  const items = res.gate1?.items || [];
  for (const item of items.slice(0, 3)) {
    const safeTitle = item.headline.replace(/</g, "&lt;").replace(/>/g, "&gt;");
    lines.push(
      `    🟢 [${item.dayTag} | ${item.channel}] <a href="${item.link}">${safeTitle}</a> [${item.tsIst}]`
    );
  }

  lines.push(
    `    🔗 <a href="${nseUrl}">NSE Live Quote</a>`,
    `  ✅ <b>Gate 2 Pass</b> (Peak → Post-High Low): ₹${res.athPrice} (${res.athDate}) → ₹${res.lowPrice} (${res.lowDate}) [${res.fallFromPeakPct}% | ₹${res.fallFromPeakDiff}]`,
    `  🏛️ <b>IPO / Listing → Peak:</b> ₹${res.listingPrice} (${res.listingDate}) → ₹${res.athPrice} (${res.athDate}) [+${res.listingToPeakPct}%]`,
    `  ✅ <b>Gate 3 Pass</b> (Low → Current): ₹${res.lowPrice} → ₹${res.price} (+${res.recoveryPct}% rebound)`,
    `  🟢 <b>Today High:</b> ₹${res.dayHigh} | 🔴 <b>Today Low:</b> ₹${res.dayLow}`,
    `  🟢 <b>Buy Vol:</b> ${res.buyVol.toLocaleString("en-IN")} (${res.buyPct}%) | <b>Val:</b> ₹${res.buyValCr} Cr`,
    `  🔴 <b>Sell Vol:</b> ${res.sellVol.toLocaleString("en-IN")} (${res.sellPct}%) | <b>Val:</b> ₹${res.sellValCr} Cr`,
    `  📊 <b>Current Stock State:</b>`,
    `    🟢 Day High Dist: ${res.dayHighDistPct}% (₹${res.dayHighDiff})`,
    `    ${vwapIcon} VWAP State: ${vwapLabel} (₹${res.vwap} | ${vwapSign}${res.vwapDiffPct}%)`,
    `    🟢 Volume Flow: ${res.buyPct}% Buy / ${res.sellPct}% Sell (Turnover: ₹${res.turnoverCr} Cr)`,
    `    ${relVolIcon} Relative Vol: ${res.relVol}x vs Prior Avg`,
    `    ${dmaLine}`,
    `    ${rsiIcon} 14D RSI: ${res.rsi14 ?? "N/A"}`,
    `    🔴 52W Range: ₹${res.low52w} – ₹${res.high52w} (${res.from52wHighPct}% from 52W High)`
  );

  return lines.join("\n");
}
