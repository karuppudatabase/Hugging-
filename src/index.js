import { CORS_HEADERS, MIN_TODAY_GAIN_PCT, MAX_TODAY_GAIN_PCT } from "./config.js";
import {
  getNseEntries,
  fetchYahooBulk,
  fetchSharedNiftyBanner,
  analyzeFull3Gate,
  buildTelegramMessage
} from "./services.js";

const memoryAlertCache = new Map();
let memorySlotCursor = 0;

function getTodayIstStr() {
  return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

function isLiveNseMarketHours() {
  const istNow = new Date(Date.now() + 5.5 * 3600 * 1000);
  const day = istNow.getUTCDay(); // 0 = Sun, 6 = Sat
  if (day === 0 || day === 6) return false;
  const mins = istNow.getUTCHours() * 60 + istNow.getUTCMinutes();
  return mins >= 9 * 60 + 15 && mins <= 15 * 60 + 30;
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

async function getTrackerState(env, totalSlots) {
  const todayStr = getTodayIstStr();
  const todayTag = `ALERTED_${todayStr}`;

  for (const key of memoryAlertCache.keys()) {
    if (key !== todayTag) memoryAlertCache.delete(key);
  }

  const fallbackSet = memoryAlertCache.get(todayTag) || new Set();
  const defaultSlot = memorySlotCursor % Math.max(1, totalSlots);

  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
    return {
      todayTag,
      set: fallbackSet,
      nextSlot: defaultSlot,
      messageId: null
    };
  }

  try {
    const chatInfo = await tgApi(env, "getChat", { chat_id: env.TELEGRAM_CHAT_ID });
    const pinned = chatInfo?.result?.pinned_message;
    const pinnedText = pinned?.text || "";

    if (pinnedText.startsWith(todayTag)) {
      const lines = pinnedText.split("\n");
      let parsedSlot = defaultSlot;
      const symTokens = [];

      for (const line of lines.slice(1)) {
        const trimmed = line.trim();
        if (trimmed.startsWith("NEXT_SLOT:")) {
          const val = parseInt(trimmed.split(":")[1], 10);
          if (!Number.isNaN(val) && val >= 0) {
            parsedSlot = val % Math.max(1, totalSlots);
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
      memorySlotCursor = parsedSlot;

      return {
        todayTag,
        set: merged,
        nextSlot: parsedSlot,
        messageId: pinned.message_id
      };
    }

    // Automatically unpin and delete yesterday's tracker message at midnight IST
    if (pinnedText.startsWith("ALERTED_") && !pinnedText.startsWith(todayTag) && pinned?.message_id) {
      await tgApi(env, "unpinChatMessage", {
        chat_id: env.TELEGRAM_CHAT_ID,
        message_id: pinned.message_id
      });
      await tgApi(env, "deleteMessage", {
        chat_id: env.TELEGRAM_CHAT_ID,
        message_id: pinned.message_id
      });
      memorySlotCursor = 0;
    }
  } catch (e) {}

  return {
    todayTag,
    set: fallbackSet,
    nextSlot: 0,
    messageId: null
  };
}

async function saveTrackerState(env, state) {
  memoryAlertCache.set(state.todayTag, state.set);
  memorySlotCursor = state.nextSlot;

  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return;

  const listStr = [...state.set].join(", ");
  const text = `${state.todayTag}\nNEXT_SLOT:${state.nextSlot}\n${listStr || "NONE"}`.slice(0, 4000);

  try {
    if (state.messageId) {
      await tgApi(env, "editMessageText", {
        chat_id: env.TELEGRAM_CHAT_ID,
        message_id: state.messageId,
        text
      });
    } else {
      const sent = await tgApi(env, "sendMessage", {
        chat_id: env.TELEGRAM_CHAT_ID,
        text,
        disable_notification: true
      });
      if (sent?.ok && sent.result?.message_id) {
        state.messageId = sent.result.message_id;
        await tgApi(env, "pinChatMessage", {
          chat_id: env.TELEGRAM_CHAT_ID,
          message_id: state.messageId,
          disable_notification: true
        });
      }
    }
  } catch (e) {}
}

async function runMinuteBatchScan(env) {
  const entries = await getNseEntries();
  if (!entries.length) return { scanned: 0, alertsSent: 0 };

  const liveMarket = isLiveNseMarketHours();
  const BATCH_SIZE = 300;
  const totalSlots = Math.max(1, Math.ceil(entries.length / BATCH_SIZE));

  const trackerState = await getTrackerState(env, totalSlots);
  const currentSlot = trackerState.nextSlot % totalSlots;
  const startIdx = currentSlot * BATCH_SIZE;
  const batch = entries.slice(startIdx, startIdx + BATCH_SIZE);

  // Step 1: Fetch quotes for all 300 stocks + shared Nifty 50 banner (only 4 subrequests!)
  const [{ quotes, errors }, sharedNiftyBanner] = await Promise.all([
    fetchYahooBulk(batch.map(e => e.symbol)),
    fetchSharedNiftyBanner()
  ]);
  const quoteMap = new Map(quotes.map(q => [q.symbol, q]));

  // Step 2: Walk strictly 1 -> 300:
  //   a) First check +1% to +10% percentage range
  //   b) Next check if stock ALREADY HIT today (skip if already hit so we save subrequests & never duplicate)
  //   c) Queue remaining unhit stocks for Positive News check
  const orderedCandidates = [];
  const alreadyHitSkipped = [];

  for (let i = 0; i < batch.length; i++) {
    const item = batch[i];
    const q = quoteMap.get(item.symbol);
    if (!q) continue;

    // Filter 1: +1% to +10% gain range
    if (q.pct < MIN_TODAY_GAIN_PCT || q.pct > MAX_TODAY_GAIN_PCT) continue;

    // Filter 2: Already hit today? Skip immediately and continue scanning remaining 1 -> 300
    if (trackerState.set.has(item.symbol)) {
      alreadyHitSkipped.push({
        posInSlot: `${i + 1}/${batch.length}`,
        symbol: item.symbol,
        pct: q.pct
      });
      continue;
    }

    orderedCandidates.push({
      slotPosition: i + 1,
      globalIndex: startIdx + i + 1,
      symbol: item.symbol,
      name: item.name,
      pct: q.pct
    });
  }

  // Step 3: Filter 3 — Check Positive News ONLY (1 subrequest per stock via Google News India RSS)
  const matchedQueue = [];
  const diagnostics = [];
  let subrequestsUsedEstimate = 7;
  let checkedCount = 0;

  for (const cand of orderedCandidates) {
    if (subrequestsUsedEstimate > 45) break;

    const result = await analyzeFull3Gate(cand.symbol, cand.name, sharedNiftyBanner);
    subrequestsUsedEstimate += result.skippedChartBecauseNoNews ? 1 : 3;
    checkedCount++;

    // Positive News Only Mode: if positive Indian NSE news is found (+1% to +10% gain & not yet hit today),
    // queue it for Telegram (chart metrics & Gate 2/3 levels are still shown inside the message!)
    const hasPositiveNews = Boolean(result.gate1?.passed);

    if (hasPositiveNews) {
      trackerState.set.add(cand.symbol);
      const alertNumberToday = trackerState.set.size;
      const msg = buildTelegramMessage(result, alertNumberToday);
      matchedQueue.push({
        queueOrder: matchedQueue.length + 1,
        slotPosition: cand.slotPosition,
        symbol: cand.symbol,
        pct: result.pctToday || cand.pct,
        alertNum: alertNumberToday,
        msg
      });
      diagnostics.push({
        posInSlot: `${cand.slotPosition}/${batch.length}`,
        symbol: cand.symbol,
        pct: result.pctToday || cand.pct,
        alertNum: alertNumberToday,
        status: "QUEUED_AND_SENT",
        newsCount: result.gate1.items.length
      });
    } else {
      diagnostics.push({
        posInSlot: `${cand.slotPosition}/${batch.length}`,
        symbol: cand.symbol,
        pct: cand.pct,
        status: "REJECTED",
        reasons: ["No positive Indian NSE news found today/yesterday"]
      });
    }
  }

  // Step 4: Send all queued positive-news matches in sequential order to Telegram
  let alertsSent = 0;
  for (const qItem of matchedQueue) {
    if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) {
      const res = await tgApi(env, "sendMessage", {
        chat_id: env.TELEGRAM_CHAT_ID,
        text: qItem.msg.slice(0, 4096),
        parse_mode: "HTML",
        disable_web_page_preview: true
      });
      if (res?.ok) alertsSent++;
    }
  }

  // Step 5: Advance to next 300-stock slot every 1 minute
  trackerState.nextSlot = (currentSlot + 1) % totalSlots;
  await saveTrackerState(env, trackerState);

  return {
    dateIst: getTodayIstStr(),
    mode: liveMarket ? "LIVE_NSE_MARKET" : "24X7_OFF_HOURS",
    filterMode: "POSITIVE_NEWS_ONLY (+1% to +10%, Skip Already Hit Today)",
    totalNseStocks: entries.length,
    slotExecuted: `${currentSlot + 1}/${totalSlots}`,
    nextSlotUp: `${trackerState.nextSlot + 1}/${totalSlots}`,
    stockRange: `${startIdx + 1} to ${startIdx + batch.length}`,
    scanned: batch.length,
    quotesFetched: quotes.length,
    alreadyHitSkippedCount: alreadyHitSkipped.length,
    alreadyHitSkipped,
    unhitInRangeCandidates: orderedCandidates.length,
    newsCheckedCount: checkedCount,
    subrequestsEstimated: subrequestsUsedEstimate,
    matchedQueueCount: matchedQueue.length,
    alertsSent,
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

      const testMsg = `✅ <b>NSE Positive News Screener Connected!</b>\nTime: ${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST`;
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
        mode: "Positive News Only Screener (1->300, +1% to +10%, Skip Already Hit)",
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
