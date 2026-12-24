import {
  CORS_HEADERS,
  MIN_TODAY_GAIN_PCT,
  MAX_TODAY_GAIN_PCT,
  BATCH_SIZE,
  MAX_CANDIDATES_PER_RUN
} from "./config.js";

import {
  getNseEntries,
  fetchYahooBulk,
  fetchSharedNiftyBanner,
  analyzeFull3Gate
} from "./services.js";

import { formatIstFull } from "./utils.js";

const local = {
  day: "",
  nextIdx: 0,
  alerted: new Set(),
  results: []
};

function todayIst() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date());
}

function getSession() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(new Date());

  const value = key => parts.find(part => part.type === key)?.value;
  const minutes = Number(value("hour")) * 60 + Number(value("minute"));

  if (["Sat", "Sun"].includes(value("weekday"))) {
    return { marketOpen: false, session: "WEEKEND_CLOSED" };
  }
  if (minutes >= 540 && minutes < 555) {
    return { marketOpen: true, session: "PRE_OPEN_09:00-09:15_IST" };
  }
  if (minutes >= 555 && minutes <= 930) {
    return { marketOpen: true, session: "LIVE_MARKET_09:15-15:30_IST" };
  }
  if (minutes > 930 && minutes <= 960) {
    return { marketOpen: false, session: "POST_CLOSE" };
  }
  return { marketOpen: false, session: "AFTER_HOURS" };
}

function reply(data, status = 200) {
  return Response.json(data, {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

function errText(error) {
  return String(error?.message || error || "Unknown error").slice(0, 500);
}

async function readState(env, total) {
  const day = todayIst();
  let saved;

  if (env.SCREENER_KV) {
    try {
      saved = await env.SCREENER_KV.get(`screener:${day}`, "json");
    } catch (error) {
      console.error("Unable to read screener KV state:", errText(error));
    }
  }

  if (saved?.day === day) {
    local.day = day;
    local.nextIdx = Math.min(
      Math.max(0, Number(saved.nextIdx || 0)),
      Math.max(0, total - 1)
    );
    local.alerted = new Set(saved.alerted || []);
    local.results = saved.results || [];
  } else if (local.day !== day) {
    local.day = day;
    local.nextIdx = 0;
    local.alerted = new Set();
    local.results = [];
  }

  return {
    day,
    nextIdx: Math.min(
      Math.max(0, local.nextIdx),
      Math.max(0, total - 1)
    ),
    alerted: local.alerted,
    results: local.results
  };
}

async function writeState(env, state) {
  local.day = state.day;
  local.nextIdx = state.nextIdx;
  local.alerted = state.alerted;
  local.results = state.results.slice(-500);

  if (!env.SCREENER_KV) return;

  try {
    await env.SCREENER_KV.put(
      `screener:${state.day}`,
      JSON.stringify({
        day: state.day,
        nextIdx: state.nextIdx,
        alerted: [...state.alerted],
        results: state.results.slice(-500)
      }),
      { expirationTtl: 691200 }
    );
  } catch (error) {
    console.error("Unable to save screener KV state:", errText(error));
  }
}

async function runBatch(env) {
  const started = Date.now();
  const entries = await getNseEntries();

  if (!entries.length) {
    throw new Error("NSE equity list is empty.");
  }

  const state = await readState(env, entries.length);
  const session = getSession();

  const slots = Math.ceil(entries.length / BATCH_SIZE);
  const start = state.nextIdx;
  const slot = Math.floor(start / BATCH_SIZE);
  const end = Math.min((slot + 1) * BATCH_SIZE, entries.length);
  const batch = entries.slice(start, end);

  // Fetch quotes for the current stock range in one bulk operation.
  const [bulk, nifty] = await Promise.all([
    fetchYahooBulk(batch.map(stock => stock.symbol)),
    fetchSharedNiftyBanner()
  ]);

  const quoteMap = new Map(
    (bulk.quotes || []).map(quote => [quote.symbol, quote])
  );

  const candidates = [];
  const skipped = [];
  const missing = [];

  batch.forEach((stock, offset) => {
    const quote = quoteMap.get(stock.symbol);
    const index = start + offset;

    if (!quote) {
      missing.push(stock.symbol);
      return;
    }

    if (
      quote.pct < MIN_TODAY_GAIN_PCT ||
      quote.pct > MAX_TODAY_GAIN_PCT
    ) {
      return;
    }

    if (state.alerted.has(stock.symbol)) {
      skipped.push({
        stockNumber: index + 1,
        symbol: stock.symbol,
        pct: quote.pct
      });
      return;
    }

    candidates.push({
      stockNumber: index + 1,
      index,
      symbol: stock.symbol,
      name: stock.name,
      pct: quote.pct
    });
  });

  let checked = 0;
  let analysisSubrequestsEstimated = 0;
  let gate1Count = 0;
  let gate2Count = 0;
  let gate3Count = 0;
  let deferred = 0;

  const diagnostics = [];
  const qualified = [];

  // A small, fixed candidate cap leaves room for the quote, news and chart
  // requests inside Cloudflare's per-invocation subrequest budget.
  const candidatesToProcess = candidates.slice(0, MAX_CANDIDATES_PER_RUN);
  const remainingCandidates = candidates.slice(MAX_CANDIDATES_PER_RUN);

  for (const candidate of candidatesToProcess) {
    let analysis;

    try {
      analysis = await analyzeFull3Gate(
        candidate.symbol,
        candidate.name,
        nifty
      );
    } catch (error) {
      checked++;
      analysisSubrequestsEstimated += 1;
      diagnostics.push({
        stockNumber: candidate.stockNumber,
        symbol: candidate.symbol,
        status: "ANALYSIS_ERROR",
        error: errText(error)
      });
      continue;
    }

    checked++;
    analysisSubrequestsEstimated += Number(analysis.subrequestsUsed || 1);

    const gate1Pass = Boolean(analysis.gate1?.passed);
    const gate2Pass = Boolean(analysis.gate2Pass);
    const gate3Pass = Boolean(analysis.gate3Pass);

    if (gate1Pass) gate1Count++;
    if (gate2Pass) gate2Count++;
    if (gate3Pass) gate3Count++;

    if (
      analysis.all3Passed &&
      gate1Pass &&
      gate2Pass &&
      gate3Pass
    ) {
      const row = {
        stockNumber: candidate.stockNumber,
        symbol: candidate.symbol,
        companyName: candidate.name,
        currentPrice: analysis.currentPrice,
        todayGainPct: analysis.pctToday,
        fallFromPeakPct: analysis.fallPct,
        recoveryFromLowPct: analysis.recoveryPct,
        peakPrice: analysis.peakHigh,
        postPeakLow: analysis.postHighLow,
        gates: {
          gate1: true,
          gate2: true,
          gate3: true
        },
        news: (analysis.gate1.items || []).map(item => ({
          date: item.dayTag,
          source: item.channel,
          headline: item.headline,
          url: item.link,
          publishedAt: item.tsIst
        })),
        dealOrPromoterNews: Boolean(analysis.gate1.hasDealOrPromoter),
        technicals: {
          vwap: analysis.vwap,
          rsi14: analysis.rsi14,
          dma50: analysis.dma50,
          dma200: analysis.dma200,
          turnoverCr: analysis.turnoverCr
        },
        niftyBanner: nifty,
        qualifiedAt: formatIstFull(new Date())
      };

      state.alerted.add(candidate.symbol);
      state.results.push(row);
      qualified.push(row);

      diagnostics.push({
        stockNumber: candidate.stockNumber,
        symbol: candidate.symbol,
        pct: analysis.pctToday,
        status: "QUALIFIED_ALL_3_GATES",
        gate1Pass,
        gate2Pass,
        gate3Pass,
        newsCount: row.news.length
      });
    } else {
      const status = !gate1Pass
        ? "REJECTED_GATE_1_NEWS"
        : !gate2Pass
          ? "REJECTED_GATE_2"
          : !gate3Pass
            ? "REJECTED_GATE_3"
            : "REJECTED";

      diagnostics.push({
        stockNumber: candidate.stockNumber,
        symbol: candidate.symbol,
        pct: analysis.pctToday ?? candidate.pct,
        status,
        gate1Pass,
        gate2Pass,
        gate3Pass,
        newsCount: analysis.gate1?.items?.length || 0,
        reasons: analysis.reject_reasons || []
      });
    }
  }

  // Resume at the first candidate that was not analysed. Stocks before this
  // position have already had their quote/gain filter evaluated in this run.
  if (remainingCandidates.length > 0) {
    deferred = remainingCandidates.length;
    state.nextIdx = remainingCandidates[0].index;
  } else {
    state.nextIdx = end >= entries.length ? 0 : end;
  }

  await writeState(env, state);

  const progressEnd = deferred > 0
    ? state.nextIdx
    : end;

  return {
    dateIst: todayIst(),
    istTime: formatIstFull(new Date()),
    mode: session.session,
    runs24x7: true,
    dataNote: session.marketOpen
      ? "Market-session quotes; provider delays/coverage may apply."
      : "The worker scans off-hours, but NSE prices are not live while the exchange is closed.",
    orderFlow:
      "1. +1% to +10% -> 2. Skip already-qualified -> 3. Positive Indian company news -> 4. Gate 2 and Gate 3; all three required",

    totalNseStocks: entries.length,
    batchSize: BATCH_SIZE,
    maxCandidatesPerRun: MAX_CANDIDATES_PER_RUN,
    slotExecuted: `${slot + 1}/${slots}`,
    slotCompleted: deferred === 0,
    nextSlotUp: `${Math.floor(state.nextIdx / BATCH_SIZE) + 1}/${slots}`,
    nextResumeStockNumber: state.nextIdx + 1,

    // Quote coverage and deeper candidate analysis are reported separately.
    quoteRangeFetchedThisRun: `${start + 1} to ${end}`,
    stockRangeCheckedThisRun: `${start + 1} to ${progressEnd}`,
    scannedInBatch: batch.length,
    candidatesFound: candidates.length,
    candidatesAnalysedThisRun: checked,
    deferredCount: deferred,

    quotesFetched: (bulk.quotes || []).length,
    quoteMissingCount: missing.length,
    quoteMissingSymbols: missing.slice(0, 50),

    alreadyQualifiedSkippedCount: skipped.length,
    alreadyQualifiedSkipped: skipped,

    gainRangeCandidates: candidates.length,
    newsCheckedCount: checked,
    gate1PassedCount: gate1Count,
    gate2PassedCount: gate2Count,
    gate3PassedCount: gate3Count,
    allGatesPassedCount: qualified.length,
    qualifiedCountThisRun: qualified.length,
    qualifiedStocks: qualified,

    alertedTodayCount: state.alerted.size,
    alertedSymbolsToday: [...state.alerted],
    totalQualifiedToday: state.results.length,

    // This is an estimate from the service functions, not Cloudflare's
    // authoritative subrequest counter.
    subrequestsUsedEstimated:
      Number(bulk.subrequestsUsed || 0) + 1 + analysisSubrequestsEstimated,
    quoteErrors: bulk.errors?.length ? bulk.errors : undefined,
    persistence: env.SCREENER_KV
      ? "Cloudflare KV"
      : "In-memory only; configure SCREENER_KV for durable state",

    diagnostics,
    durationMs: Date.now() - started
  };
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: CORS_HEADERS });
    }

    const url = new URL(request.url);

    if (url.pathname === "/") {
      return reply({
        status: "ok",
        application: "NSE 3-Gate Stock Screener",
        telegram: "removed",
        cron: "Every minute",
        endpoints: [
          "/api/health",
          "/api/scan-news",
          "/api/analyze-3gate?sym=RELIANCE",
          "/api/qualified-today",
          "/api/state"
        ],
        note:
          "Off-hours scanning does not mean live exchange prices outside market hours."
      });
    }

    if (url.pathname === "/api/health") {
      return reply({
        status: "ok",
        dateIst: todayIst(),
        timeIst: formatIstFull(new Date()),
        session: getSession(),
        telegram: "disabled",
        batchSize: BATCH_SIZE,
        maxCandidatesPerRun: MAX_CANDIDATES_PER_RUN
      });
    }

    if (url.pathname === "/api/scan-news") {
      try {
        return reply({
          status: "ok",
          ...(await runBatch(env))
        });
      } catch (error) {
        return reply({
          status: "error",
          message: errText(error),
          stack: error?.stack || null
        }, 500);
      }
    }

    if (url.pathname === "/api/analyze-3gate") {
      const symbol = (url.searchParams.get("sym") || "")
        .trim()
        .toUpperCase();

      if (!symbol) {
        return reply({ error: "Missing sym parameter" }, 400);
      }

      const entries = await getNseEntries();
      const stock = entries.find(entry => entry.symbol === symbol);

      if (!stock) {
        return reply({
          error: "Symbol not found in current NSE equity list",
          symbol
        }, 404);
      }

      try {
        return reply(await analyzeFull3Gate(symbol, stock.name));
      } catch (error) {
        return reply({
          error: errText(error),
          symbol
        }, 500);
      }
    }

    if (url.pathname === "/api/qualified-today") {
      const entries = await getNseEntries();
      const state = await readState(env, entries.length);

      return reply({
        dateIst: state.day,
        count: state.results.length,
        alertedSymbols: [...state.alerted],
        qualifiedStocks: state.results
      });
    }

    if (url.pathname === "/api/state") {
      const entries = await getNseEntries();
      const state = await readState(env, entries.length);

      return reply({
        dateIst: state.day,
        totalNseStocks: entries.length,
        nextResumeStockNumber: state.nextIdx + 1,
        alertedTodayCount: state.alerted.size,
        alertedSymbolsToday: [...state.alerted],
        totalQualifiedToday: state.results.length,
        persistence: env.SCREENER_KV
          ? "Cloudflare KV"
          : "In-memory only"
      });
    }

    return reply({ error: "Not found" }, 404);
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(
      runBatch(env).catch(error => {
        console.error("Scheduled scan failed:", errText(error));
      })
    );
  }
};
