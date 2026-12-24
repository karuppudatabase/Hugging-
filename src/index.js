import { CORS_HEADERS, MIN_TODAY_GAIN_PCT, MAX_TODAY_GAIN_PCT } from "./config.js";
import {
  getNseEntries,
  fetchYahooBulk,
  fetchSharedNiftyBanner,
  analyzeFull3Gate,
  buildTelegramMessage
} from "./services.js";

const memoryAlertCache = new Map();
let memoryIndexCursor = 0;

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

async function getTrackerState(env, totalStocks) {
  const todayStr = getTodayIstStr();
  const todayTag = `ALERTED_${todayStr}`;

  for (const key of memoryAlertCache.keys()) {
    if (key !== todayTag) memoryAlertCache.delete(key);
  }

  const fallbackSet = memoryAlertCache.get(todayTag) || new Set();
  const safeTotal = Math.max(1, totalStocks);
  const defaultIdx = memoryIndexCursor % safeTotal;

  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
    return {
      todayTag,
      set: fallbackSet,
      nextIdx: defaultIdx,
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
      let parsedIdx = defaultIdx;
      const symTokens = [];

      for (const line of lines.slice(1)) {
        const trimmed = line.trim();
        if (trimmed.startsWith("NEXT_IDX:")) {
          const val = parseInt(trimmed.split(":")[1], 10);
          if (!Number.isNaN(val) && val >= 0) {
            parsedIdx = val % safeTotal;
          }
        } else if (trimmed.startsWith("NEXT_SLOT:")) {
          const val = parseInt(trimmed.split(":")[1], 10);
          if (!Number.isNaN(val) && val >= 0) {
            parsedIdx = (val * 300) % safeTotal;
          }
        } else {
          const parts = trimmed.split(/[\s,]+/).map(s => s.trim().toUpperCase());
          for (const p of parts) {
            if (p && p !== "NONE") symTokens.push(p);
          }
        }
      }

      const merged = new Set([...fallbackSet, ...symTokens]);
      memoryAlertCache.set(todayTag, merged);
      memoryIndexCursor = parsedIdx;

      return {
        todayTag,
        set: merged,
        nextIdx: parsedIdx,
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
      memoryIndexCursor = 0;
    }
  } catch (e) {}

  return {
    todayTag,
    set: fallbackSet,
    nextIdx: 0,
    messageId: null,
    subrequestsUsed
  };
}

async function saveTrackerState(env, state) {
  memoryAlertCache.set(state.todayTag, state.set);
  memoryIndexCursor = state.nextIdx;

  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return 0;

  let subrequestsUsed = 0;
  const listStr = [...state.set].join(", ");
  const text = `${state.todayTag}\nNEXT_IDX:${state.nextIdx}\n${listStr || "NONE"}`.slice(0, 4000);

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

async function runMinuteBatchScan(env) {
  let subrequestsActual = 0;

  subrequestsActual += 1;
  const entries = await getNseEntries();
  if (!entries.length) return { scanned: 0, alertsSent: 0 };

  const sessionInfo = getNseSessionInfo();
  const BATCH_SIZE = 300;
  const totalSlots = Math.max(1, Math.ceil(entries.length / BATCH_SIZE));

  const trackerState = await getTrackerState(env, entries.length);
  subrequestsActual += trackerState.subrequestsUsed;

  const startCursor = trackerState.nextIdx % entries.length;
  const currentSlot = Math.floor(startCursor / BATCH_SIZE);
  const slotStartIdx = currentSlot * BATCH_SIZE;
  const slotEndIdx = Math.min(slotStartIdx + BATCH_SIZE, entries.length);

  const remainingInSlot = entries.slice(startCursor, slotEndIdx);

  const [bulkRes, sharedNiftyBanner] = await Promise.all([
    fetchYahooBulk(remainingInSlot.map(e => e.symbol)),
    fetchSharedNiftyBanner()
  ]);
  const { quotes, errors, subrequestsUsed: bulkSubreqs } = bulkRes;
  // Count actual spark chunks (6) + worst-case Nifty banner host rotation (2)
  subrequestsActual += (bulkSubreqs || 6) + 2;

  const quoteMap = new Map(quotes.map(q => [q.symbol, q]));

  const orderedCandidates = [];
  const alreadyHitSkipped = [];

  for (let i = 0; i < remainingInSlot.length; i++) {
    const globalIdx = startCursor + i;
    const posInSlot = globalIdx - slotStartIdx + 1;
    const slotLen = slotEndIdx - slotStartIdx;
    const item = remainingInSlot[i];
    const q = quoteMap.get(item.symbol);
    if (!q) continue;

    if (q.pct < MIN_TODAY_GAIN_PCT || q.pct > MAX_TODAY_GAIN_PCT) continue;

    if (trackerState.set.has(item.symbol)) {
      alreadyHitSkipped.push({
        posInSlot: `${posInSlot}/${slotLen}`,
        globalIndex: globalIdx + 1,
        symbol: item.symbol,
        pct: q.pct
      });
      continue;
    }

    orderedCandidates.push({
      globalIdx,
      globalIndex: globalIdx + 1,
      posInSlot: `${posInSlot}/${slotLen}`,
      symbol: item.symbol,
      name: item.name,
      pct: q.pct
    });
  }

  // Worst-case cost if news passes: 1 news + 6 chart host attempts + 1 TG sendMessage = 8 subrequests
  const MAX_TOTAL_SUBREQUESTS = 44;
  const matchedQueue = [];
  const diagnostics = [];
  let checkedCount = 0;
  let resumeGlobalIdx = slotEndIdx % entries.length;
  let slotCompleted = true;

  for (let c = 0; c < orderedCandidates.length; c++) {
    const cand = orderedCandidates[c];

    const reservedForSendingAndSave = matchedQueue.length + 2;
    if (subrequestsActual + 8 + reservedForSendingAndSave > MAX_TOTAL_SUBREQUESTS) {
      resumeGlobalIdx = cand.globalIdx;
      slotCompleted = false;
      break;
    }

    const result = await analyzeFull3Gate(cand.symbol, cand.name, sharedNiftyBanner);
    subrequestsActual += result.subrequestsUsed || (result.skippedChartBecauseNoNews ? 1 : 7);
    checkedCount++;

    const hasPositiveNews = Boolean(result.gate1?.passed);

    if (hasPositiveNews) {
      trackerState.set.add(cand.symbol);
      const alertNumberToday = trackerState.set.size;
      const msg = buildTelegramMessage(result, alertNumberToday);
      matchedQueue.push({
        queueOrder: matchedQueue.length + 1,
        posInSlot: cand.posInSlot,
        globalIndex: cand.globalIndex,
        symbol: cand.symbol,
        pct: result.pctToday || cand.pct,
        all3Passed: result.all3Passed,
        gate2Pass: result.gate2Pass,
        gate3Pass: result.gate3Pass,
        alertNum: alertNumberToday,
        msg
      });
      diagnostics.push({
        posInSlot: cand.posInSlot,
        globalIndex: cand.globalIndex,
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
        posInSlot: cand.posInSlot,
        globalIndex: cand.globalIndex,
        symbol: cand.symbol,
        pct: cand.pct,
        status: "REJECTED_STEP_3_NEWS",
        newsDebug: result.gate1?.debug,
        reasons: ["No positive Indian NSE news found today/yesterday"]
      });
    }
  }

  let alertsSent = 0;
  const telegramErrors = [];
  for (const qItem of matchedQueue) {
    if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
      telegramErrors.push("Missing TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID");
      break;
    }
    if (subrequestsActual + 2 >= 48) {
      telegramErrors.push(`Deferred ${qItem.symbol} to protect subrequest limit`);
      trackerState.set.delete(qItem.symbol);
      if (slotCompleted || qItem.globalIndex - 1 < resumeGlobalIdx) {
        resumeGlobalIdx = qItem.globalIndex - 1;
        slotCompleted = false;
      }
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

  trackerState.nextIdx = resumeGlobalIdx;
  if (subrequestsActual < 48) {
    subrequestsActual += await saveTrackerState(env, trackerState);
  }

  const nextSlotNum = Math.floor(resumeGlobalIdx / BATCH_SIZE) + 1;

  return {
    dateIst: getTodayIstStr(),
    istTime: new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) + " IST",
    mode: sessionInfo.session,
    runs24x7: true,
    orderFlow: "1. +1% to +10% -> 2. Skip Already Hit -> 3. News Check -> 4. Gate 2 & 3 Check",
    totalNseStocks: entries.length,
    slotExecuted: `${currentSlot + 1}/${totalSlots}`,
    slotCompleted,
    nextSlotUp: `${nextSlotNum}/${totalSlots}`,
    nextResumeStockNumber: resumeGlobalIdx + 1,
    stockRangeCheckedThisRun: `${startCursor + 1} to ${slotCompleted ? slotEndIdx : resumeGlobalIdx}`,
    scannedInBatch: remainingInSlot.length,
    quotesFetched: quotes.length,
    alreadyHitSkippedCount: alreadyHitSkipped.length,
    alreadyHitSkipped,
    unhitInRangeCandidates: orderedCandidates.length,
    newsCheckedCount: checkedCount,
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

      const testMsg = `✅ <b>NSE 24/7 Live Market Screener Connected!</b>\nTime: ${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST`;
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
        const summary = await runMinuteBatchScan(env);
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
        mode: "24/7 Live + Off-Hours Sequential Screener (300/slot, +1% to +10%, Skip Already Hit -> News -> Gates)",
        cron: "Every 1 minute (* * * * *)",
        endpoints: ["/api/test-telegram", "/api/analyze-3gate", "/api/scan-news"]
      },
      { headers: CORS_HEADERS }
    );
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(runMinuteBatchScan(env));
  }
};
