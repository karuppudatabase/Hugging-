import { CORS_HEADERS, MIN_TODAY_GAIN_PCT, MAX_TODAY_GAIN_PCT } from "./config.js";
import {
  getNseEntries,
  fetchYahooBulk,
  fetchSharedNiftyBanner,
  analyzeFull3Gate,
  buildTelegramMessage
} from "./services.js";

const memoryAlertCache = new Map();
const TOP_BATCH_SIZE = 45; // Single 1/1 batch: Top 1 to 45 High-to-Low stocks
const MAX_TOTAL_SUBREQUESTS = 44; // Safe ceiling below Cloudflare's 50 subrequest limit

function getTodayIstStr() {
  return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

function getNseSessionInfo() {
  const istNow = new Date(Date.now() + 5.5 * 3600 * 1000);
  const day = istNow.getUTCDay();
  const mins = istNow.getUTCHours() * 60 + istNow.getUTCMinutes();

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
    return {
      todayTag,
      set: fallbackSet,
      messageId: null,
      subrequestsUsed: 0
    };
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
        if (
          trimmed.startsWith("NEXT_IDX:") ||
          trimmed.startsWith("NEXT_SLOT:") ||
          trimmed.startsWith("BATCH:")
        ) {
          continue;
        }
        const parts = trimmed.split(/[\s,]+/).map(s => s.trim().toUpperCase());
        for (const p of parts) {
          if (p && p !== "NONE") symTokens.push(p);
        }
      }

      const merged = new Set([...fallbackSet, ...symTokens]);
      memoryAlertCache.set(todayTag, merged);

      return {
        todayTag,
        set: merged,
        messageId: pinned.message_id,
        subrequestsUsed
      };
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

  return {
    todayTag,
    set: fallbackSet,
    messageId: null,
    subrequestsUsed
  };
}

async function saveTrackerState(env, state) {
  memoryAlertCache.set(state.todayTag, state.set);

  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return 0;

  let subrequestsUsed = 0;
  const listStr = [...state.set].join(", ");
  const text = `${state.todayTag}\nBATCH:1/1 (TOP 1-45 HIGH-TO-LOW)\n${listStr || "NONE"}`.slice(0, 4000);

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

async function runTop1To45Batch1of1Scan(env) {
  let subrequestsActual = 0;

  // 1. Load all NSE entries
  subrequestsActual += 4;
  const entries = await getNseEntries();
  if (!entries.length) return { scanned: 0, alertsSent: 0 };

  const sessionInfo = getNseSessionInfo();
  const entryMap = new Map(entries.map(e => [e.symbol, e]));

  // 2. Load today's already-alerted symbols from pinned Telegram message
  const trackerState = await getTrackerState(env);
  subrequestsActual += trackerState.subrequestsUsed;

  // 3. Fetch live bulk quotes for all NSE stocks + Nifty 50 banner in parallel
  const [bulkRes, sharedNiftyBanner] = await Promise.all([
    fetchYahooBulk(entries.map(e => e.symbol)),
    fetchSharedNiftyBanner()
  ]);
  const { quotes, errors, subrequestsUsed: bulkSubreqs } = bulkRes;
  subrequestsActual += (bulkSubreqs || 20) + 1;

  // 4. Filter +1% to +10% gainers and sort strictly TOP HIGH TO LOW (% gain descending)
  const allGainersHighToLow = quotes
    .filter(q => q.pct >= MIN_TODAY_GAIN_PCT && q.pct <= MAX_TODAY_GAIN_PCT)
    .sort((a, b) => b.pct - a.pct);

  const alreadyHitSkipped = [];
  const unhitHighToLow = [];

  for (let i = 0; i < allGainersHighToLow.length; i++) {
    const q = allGainersHighToLow[i];
    const marketRank = i + 1;
    const meta = entryMap.get(q.symbol);

    if (trackerState.set.has(q.symbol)) {
      alreadyHitSkipped.push({
        marketRank,
        symbol: q.symbol,
        pct: q.pct
      });
      continue;
    }

    unhitHighToLow.push({
      marketRank,
      unhitRank: unhitHighToLow.length + 1,
      symbol: q.symbol,
      name: meta?.name || "",
      pct: q.pct,
      price: q.price
    });
  }

  // 5. Select ONLY Batch 1/1: Top 1 to 45 High-to-Low unhit stocks
  const top45Candidates = unhitHighToLow.slice(0, TOP_BATCH_SIZE);

  const matchedQueue = [];
  const diagnostics = [];
  let checkedCount = 0;
  let stoppedEarlyDueToSubrequests = false;

  for (let c = 0; c < top45Candidates.length; c++) {
    const cand = top45Candidates[c];

    // Keep safe headroom below Cloudflare's 50-subrequest limit
    const reservedForSendingAndSave = matchedQueue.length + 2;
    if (subrequestsActual + 4 + reservedForSendingAndSave > MAX_TOTAL_SUBREQUESTS) {
      stoppedEarlyDueToSubrequests = true;
      break;
    }

    const result = await analyzeFull3Gate(cand.symbol, cand.name, sharedNiftyBanner);
    subrequestsActual += result.subrequestsUsed || (result.skippedChartBecauseNoNews ? 1 : 4);
    checkedCount++;

    const hasPositiveNews = Boolean(result.gate1?.passed);

    if (hasPositiveNews) {
      trackerState.set.add(cand.symbol);
      const alertNumberToday = trackerState.set.size;
      const msg = buildTelegramMessage(result, alertNumberToday);

      matchedQueue.push({
        queueOrder: matchedQueue.length + 1,
        posInBatch: `${cand.unhitRank}/${top45Candidates.length}`,
        marketGainerRank: cand.marketRank,
        symbol: cand.symbol,
        pct: result.pctToday || cand.pct,
        all3Passed: result.all3Passed,
        gate2Pass: result.gate2Pass,
        gate3Pass: result.gate3Pass,
        alertNum: alertNumberToday,
        msg
      });

      diagnostics.push({
        posInBatch: `${cand.unhitRank}/${top45Candidates.length}`,
        marketGainerRank: cand.marketRank,
        symbol: cand.symbol,
        pct: result.pctToday || cand.pct,
        alertNum: alertNumberToday,
        status: result.all3Passed ? "ALL_3_GATES_PASSED" : "NEWS_MATCH_SENT",
        gate1Pass: true,
        gate2Pass: result.gate2Pass,
        gate3Pass: result.gate3Pass,
        newsCount: result.gate1.items.length
      });
    } else {
      diagnostics.push({
        posInBatch: `${cand.unhitRank}/${top45Candidates.length}`,
        marketGainerRank: cand.marketRank,
        symbol: cand.symbol,
        pct: cand.pct,
        status: "REJECTED_GATE_1_NEWS",
        newsDebug: result.gate1?.debug,
        reasons: ["No positive Indian NSE news found today/yesterday"]
      });
    }
  }

  // 6. Send Telegram alerts in exact Top High-to-Low order
  let alertsSent = 0;
  const telegramErrors = [];

  for (const qItem of matchedQueue) {
    if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
      telegramErrors.push("Missing TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID");
      break;
    }
    if (subrequestsActual + 2 >= 48) {
      telegramErrors.push(`Deferred ${qItem.symbol} to protect Cloudflare 50-subrequest limit`);
      trackerState.set.delete(qItem.symbol);
      break;
    }
    subrequestsActual += 1;
    const res = await tgApi(env, "sendMessage", {
      chat_id: env.TELEGRAM_CHAT_ID,
      text: qItem.msg.slice(0, 4096),
      parse_mode: "HTML",
      disable_web_page_preview: true
    });
    if (res?.ok) {
      alertsSent++;
    } else {
      telegramErrors.push(`${qItem.symbol}: ${res?.description || res?.error || "Unknown TG error"}`);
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
    rankingOrder: "Top High to Low (% Gain Descending)",
    batchExecuted: "1/1",
    stockRangeChecked: `Top 1 to ${top45Candidates.length} (Max 45)`,
    orderFlow: "1. Bulk Quote All NSE -> 2. Filter +1% to +10% & Sort Top High-to-Low -> 3. Skip Already Hit -> 4. Check Batch 1/1 (Top 1-45: News -> Gate 2 & 3 -> Telegram)",
    totalNseStocks: entries.length,
    quotesFetched: quotes.length,
    totalGainersInRange: allGainersHighToLow.length,
    alreadyHitSkippedCount: alreadyHitSkipped.length,
    alreadyHitSkipped,
    unhitHighToLowAvailable: unhitHighToLow.length,
    scannedInBatch: top45Candidates.length,
    newsCheckedCount: checkedCount,
    stoppedEarlyDueToSubrequests,
    subrequestsUsed: subrequestsActual,
    matchedQueueCount: matchedQueue.length,
    alertsSent,
    telegramErrors: telegramErrors.length ? telegramErrors : undefined,
    alertedTodayCount: trackerState.set.size,
    alertedSymbolsToday: [...trackerState.set],
    quoteErrors: errors.length ? errors : undefined,
    diagnostics
  };
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: CORS_HEADERS });
    }

    const url = new URL(request.url);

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
        return Response.json({ symbol: sym, telegram: tgRes }, { headers: CORS_HEADERS });
      }

      const testMsg = `✅ <b>NSE Batch 1/1 (Top 1–45 High-to-Low) Screener Connected!</b>\nTime: ${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST`;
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
        const summary = await runTop1To45Batch1of1Scan(env);
        return Response.json({ status: "ok", ...summary }, { headers: CORS_HEADERS });
      } catch (err) {
        return Response.json(
          {
            status: "error",
            message: String(err),
            stack: err?.stack || "No stack trace"
          },
          { status: 500, headers: CORS_HEADERS }
        );
      }
    }

    return Response.json(
      {
        status: "ok",
        mode: "Batch 1/1 Top High-to-Low Screener (Top 1 to 45, +1% to +10%, Skip Already Hit -> News -> Gates)",
        batchExecuted: "1/1",
        cron: "Every 1 minute (* * * * *)",
        endpoints: ["/api/test-telegram", "/api/analyze-3gate", "/api/scan-news"]
      },
      { headers: CORS_HEADERS }
    );
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(runTop1To45Batch1of1Scan(env));
  }
};

