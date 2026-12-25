import { CORS_HEADERS, MIN_TODAY_GAIN_PCT, MAX_TODAY_GAIN_PCT } from "./config.js";
import {
  getNseEntries,
  fetchMarketNewsCandidatesFirst,
  fetchSharedNiftyBanner,
  fetchBatchGainMap,
  analyzeFull3Gate,
  buildTelegramMessage
} from "./services.js";

const memoryAlertCache = new Map();
const MAX_TOTAL_SUBREQUESTS = 44;
const NSE_HOLIDAYS = new Set(["2026-12-25"]);

function getTodayIstStr() {
  return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

function getNseSessionInfo() {
  const todayStr = getTodayIstStr();
  const istNow = new Date(Date.now() + 5.5 * 3600 * 1000);
  const day = istNow.getUTCDay();
  const mins = istNow.getUTCHours() * 60 + istNow.getUTCMinutes();

  if (NSE_HOLIDAYS.has(todayStr)) {
    return { isLive: false, session: "HOLIDAY_OFF_HOURS (24/7 Active)" };
  }
  if (day === 0 || day === 6) {
    return { isLive: false, session: "WEEKEND_OFF_HOURS (24/7 Active)" };
  }
  if (mins >= 9 * 60 && mins < 9 * 60 + 15) {
    return { isLive: true, session: "LIVE_PRE_OPEN (09:00-09:15 IST)" };
  }
  if (mins >= 9 * 60 + 15 && mins <= 15 * 60 + 30) {
    return { isLive: true, session: "LIVE_NORMAL_MARKET (09:15-15:30 IST)" };
  }
  if (mins > 15 * 60 + 30 && mins <= 16 * 60) {
    return { isLive: true, session: "LIVE_POST_CLOSE (15:30-16:00 IST)" };
  }
  return { isLive: false, session: "AFTER_HOURS (24/7 Active)" };
}

async function tgApi(env, method, payload = null) {
  const token = env.TELEGRAM_BOT_TOKEN;
  if (!token) return { ok: false, error: "Missing TELEGRAM_BOT_TOKEN" };
  const tgHost = ["api", "telegram", "org"].join(".");
  const url = `https://${tgHost}/bot${token}/${method}`;
  const opts = payload
    ? {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      }
    : { method: "GET" };
  const res = await fetch(url, opts);
  return await res.json();
}

async function getTrackerState(env) {
  const todayStr = getTodayIstStr();
  const todayTag = `ALERTED_${todayStr}`;

  for (const key of memoryAlertCache.keys()) {
    if (key !== todayTag) memoryAlertCache.delete(key);
  }

  const fallbackSet = memoryAlertCache.get(todayTag) || new Set();

  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
    return { todayTag, set: fallbackSet, messageId: null, subrequestsUsed: 0 };
  }

  let subrequestsUsed = 0;
  try {
    subrequestsUsed++;
    const chatInfo = await tgApi(env, "getChat", { chat_id: env.TELEGRAM_CHAT_ID });
    const pinned = chatInfo?.result?.pinned_message;
    const pinnedText = pinned?.text || "";

    if (pinnedText.startsWith(todayTag)) {
      const lines = pinnedText.split("\n");
      const symTokens = [];

      for (const line of lines.slice(1)) {
        const trimmed = line.trim();
        if (trimmed.startsWith("MODE:") || trimmed.startsWith("BATCH:")) continue;
        const parts = trimmed.split(/[\s,]+/).map(s => s.trim().toUpperCase());
        for (const p of parts) {
          if (p && p !== "NONE") symTokens.push(p);
        }
      }

      const merged = new Set([...fallbackSet, ...symTokens]);
      memoryAlertCache.set(todayTag, merged);

      return { todayTag, set: merged, messageId: pinned.message_id, subrequestsUsed };
    }

    if (pinnedText.startsWith("ALERTED_") && !pinnedText.startsWith(todayTag) && pinned?.message_id) {
      subrequestsUsed++;
      await tgApi(env, "unpinChatMessage", {
        chat_id: env.TELEGRAM_CHAT_ID,
        message_id: pinned.message_id
      });
      subrequestsUsed++;
      await tgApi(env, "deleteMessage", {
        chat_id: env.TELEGRAM_CHAT_ID,
        message_id: pinned.message_id
      });
    }
  } catch (e) {}

  return { todayTag, set: fallbackSet, messageId: null, subrequestsUsed };
}

async function saveTrackerState(env, state) {
  memoryAlertCache.set(state.todayTag, state.set);
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return 0;

  let subrequestsUsed = 0;
  const listStr = [...state.set].join(", ");
  const text = `${state.todayTag}\nMODE:24x7_TOP_NEWS_ALL_3_GATES_ONLY\n${listStr || "NONE"}`.slice(0, 4000);

  try {
    if (state.messageId) {
      subrequestsUsed++;
      await tgApi(env, "editMessageText", {
        chat_id: env.TELEGRAM_CHAT_ID,
        message_id: state.messageId,
        text
      });
    } else {
      subrequestsUsed++;
      const sent = await tgApi(env, "sendMessage", {
        chat_id: env.TELEGRAM_CHAT_ID,
        text,
        disable_notification: true
      });
      if (sent?.ok && sent.result?.message_id) {
        state.messageId = sent.result.message_id;
        subrequestsUsed++;
        await tgApi(env, "pinChatMessage", {
          chat_id: env.TELEGRAM_CHAT_ID,
          message_id: state.messageId,
          disable_notification: true
        });
      }
    }
  } catch (e) {}
  return subrequestsUsed;
}

async function run24x7NewsFirstThenStockScan(env) {
  const sessionInfo = getNseSessionInfo();
  let subrequestsActual = 0;

  const entries = await getNseEntries();
  if (!entries.length) return { scanned: 0, alertsSent: 0 };

  // 1. Check Fresh News FIRST (last 30 mins + skip already-seen articles)
  const newsScanRes = await fetchMarketNewsCandidatesFirst(entries);
  const { candidates: newsCandidates, debug: newsFeedDebug, subrequestsUsed: newsSubreqs } = newsScanRes;
  subrequestsActual += (newsSubreqs || 6);

  // GATE 0 EARLY EXIT: If 0 new articles arrived in the last 30 mins, stop here (saves ~24 subrequests!)
  if (newsCandidates.length === 0) {
    return {
      dateIst: getTodayIstStr(),
      istTime: new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) + " IST",
      mode: sessionInfo.session,
      runs24x7: true,
      strictAll3GatesOnly: true,
      earlyExit: "NO_NEW_NEWS_IN_LAST_30_MINS",
      orderFlow: `1. Fresh News First (Last 30m, Skip Seen & Alerted -> New Only) -> 2. Select +${MIN_TODAY_GAIN_PCT}% to +${MAX_TODAY_GAIN_PCT}% Gain Only -> 3. Continue Gate 2 & Gate 3 -> 4. Send Telegram`,
      totalNseStocks: entries.length,
      newsFeedDebug,
      totalStocksWithNewsFound: 0,
      alreadyHitSkippedCount: 0,
      alreadyHitSkipped: [],
      newNewsCandidatesCount: 0,
      batchGainEvaluatedCount: 0,
      gainFilterPassedCount: 0,
      deepChartCheckedCount: 0,
      all3GatesPassedCount: 0,
      alertsSent: 0,
      subrequestsUsed: subrequestsActual,
      diagnostics: []
    };
  }

  const [trackerState, sharedNiftyBanner] = await Promise.all([
    getTrackerState(env),
    fetchSharedNiftyBanner()
  ]);
  subrequestsActual += trackerState.subrequestsUsed + 1;

  const alreadyHitSkipped = [];
  const newNewsOnlyCandidates = [];

  for (const cand of newsCandidates) {
    if (trackerState.set.has(cand.symbol)) {
      alreadyHitSkipped.push(cand.symbol);
      continue;
    }
    newNewsOnlyCandidates.push(cand);
  }

  // 2. Select ONLY stocks within +MIN_TODAY_GAIN_PCT% to +MAX_TODAY_GAIN_PCT% increase
  const remainingBudgetForQuotes = Math.max(0, MAX_TOTAL_SUBREQUESTS - subrequestsActual - 10);
  const { gainMap, subrequestsUsed: batchSubreqs } = await fetchBatchGainMap(
    newNewsOnlyCandidates.map(c => c.symbol),
    remainingBudgetForQuotes,
    !sessionInfo.isLive
  );
  subrequestsActual += batchSubreqs;

  const selectedGainCandidates = [];
  const diagnostics = [];

  for (const cand of newNewsOnlyCandidates) {
    const q = gainMap.get(cand.symbol);
    if (q) {
      const inRange = q.pctToday >= MIN_TODAY_GAIN_PCT && q.pctToday <= MAX_TODAY_GAIN_PCT;
      if (!inRange) {
        diagnostics.push({
          symbol: cand.symbol,
          isTopNews: cand.isTopNews,
          pctToday: q.pctToday,
          gate1Pass: true,
          gate2Pass: "SKIPPED_GAIN_FILTER",
          gate3Pass: "SKIPPED_GAIN_FILTER",
          status: "REJECTED_GAIN_RANGE",
          reasons: [
            `Gain Range Failed: Today gain is ${q.pctToday}% (needs +${MIN_TODAY_GAIN_PCT}% to +${MAX_TODAY_GAIN_PCT}%)`
          ]
        });
        continue;
      }
      cand.prePctToday = q.pctToday;
      selectedGainCandidates.push(cand);
    } else {
      diagnostics.push({
        symbol: cand.symbol,
        isTopNews: cand.isTopNews,
        pctToday: "QUOTE_UNAVAILABLE",
        gate1Pass: true,
        gate2Pass: "SKIPPED_NO_QUOTE",
        gate3Pass: "SKIPPED_NO_QUOTE",
        status: "SKIPPED_QUOTE_UNAVAILABLE",
        reasons: ["Quote not fetched within subrequest budget or unavailable"]
      });
    }
  }

  selectedGainCandidates.sort((a, b) => (b.prePctToday ?? -999) - (a.prePctToday ?? -999));

  // 3. Continue Gate 2 & Gate 3 ONLY for selected gain stocks
  const all3GatesPassedStocks = [];
  let deepCheckedCount = 0;

  for (const cand of selectedGainCandidates) {
    if (subrequestsActual + 4 > MAX_TOTAL_SUBREQUESTS) break;
    deepCheckedCount++;

    const result = await analyzeFull3Gate(cand.symbol, cand.name, sharedNiftyBanner, cand.gate1);
    subrequestsActual += result.subrequestsUsed || 2;

    if (result.all3Passed) {
      all3GatesPassedStocks.push(result);
    } else {
      diagnostics.push({
        symbol: cand.symbol,
        isTopNews: cand.isTopNews,
        pctToday: result.pctToday ?? cand.prePctToday ?? "N/A",
        gate1Pass: Boolean(result.gate1?.passed),
        gate2Pass: Boolean(result.gate2Pass),
        gate3Pass: Boolean(result.gate3Pass),
        status: "REJECTED_REQUIRES_ALL_3_GATES",
        reasons: result.reject_reasons || ["Did not pass all 3 gates"]
      });
    }
  }

  // 4. Sort High-to-Low & Send Telegram Alerts
  all3GatesPassedStocks.sort((a, b) => b.pctToday - a.pctToday);

  let alertsSent = 0;
  const telegramErrors = [];

  for (const stock of all3GatesPassedStocks) {
    if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
      telegramErrors.push("Missing TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID");
      break;
    }
        if (subrequestsActual + 3 >= 49) {
      telegramErrors.push(`Deferred ${stock.symbol} to protect Cloudflare subrequest limit`);
      break;
    }

    trackerState.set.add(stock.symbol);
    const alertNumberToday = trackerState.set.size;
    const msg = buildTelegramMessage(stock, alertNumberToday);

    subrequestsActual += 1;
    const res = await tgApi(env, "sendMessage", {
      chat_id: env.TELEGRAM_CHAT_ID,
      text: msg.slice(0, 4096),
      parse_mode: "HTML",
      disable_web_page_preview: true
    });

    if (res?.ok) {
      alertsSent++;
      diagnostics.push({
        symbol: stock.symbol,
        pctToday: stock.pctToday,
        alertNum: alertNumberToday,
        status: "ALL_3_GATES_PASSED_SENT",
        gate1Pass: true,
        gate2Pass: true,
        gate3Pass: true,
        newsCount: stock.gate1.items.length
      });
    } else {
      trackerState.set.delete(stock.symbol);
      telegramErrors.push(`${stock.symbol}: ${res?.description || res?.error || "Unknown TG error"}`);
    }
  }

  if (subrequestsActual < 49) {
    subrequestsActual += await saveTrackerState(env, trackerState);
  }

  return {
    dateIst: getTodayIstStr(),
    istTime: new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) + " IST",
    mode: sessionInfo.session,
    runs24x7: true,
    strictAll3GatesOnly: true,
    orderFlow: `1. Fresh News First (Last 30m, Skip Seen & Alerted -> New Only) -> 2. Select +${MIN_TODAY_GAIN_PCT}% to +${MAX_TODAY_GAIN_PCT}% Gain Only -> 3. Continue Gate 2 & Gate 3 -> 4. Send Telegram`,
    totalNseStocks: entries.length,
    newsFeedDebug,
    totalStocksWithNewsFound: newsCandidates.length,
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

      const testMsg = `✅ <b>NSE 24/7 Fresh News-First -> +${MIN_TODAY_GAIN_PCT}% to +${MAX_TODAY_GAIN_PCT}% Gain -> All-3-Gates Screener Connected!</b>`;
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
        mode: `24/7 Fresh News-First -> +${MIN_TODAY_GAIN_PCT}% to +${MAX_TODAY_GAIN_PCT}% Gain Filter -> Strict All-3-Gates Screener`,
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

