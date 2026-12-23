import { CORS_HEADERS, MIN_TODAY_GAIN_PCT } from "./config.js";
import {
  getNseEntries,
  fetchYahooBulk,
  analyzeFull3Gate,
  buildTelegramMessage
} from "./services.js";

const memoryAlertCache = new Map();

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

async function getAlertedState(env) {
  const todayTag = `ALERTED_${getTodayIstStr()}`;
  const fallbackSet = memoryAlertCache.get(todayTag) || new Set();

  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
    return { todayTag, set: fallbackSet, messageId: null };
  }

  try {
    const chatInfo = await tgApi(env, "getChat", { chat_id: env.TELEGRAM_CHAT_ID });
    const pinned = chatInfo?.result?.pinned_message;
    const pinnedText = pinned?.text || "";

    if (pinnedText.startsWith(todayTag)) {
      const syms = pinnedText
        .replace(todayTag, "")
        .split(/[\s,]+/)
        .map(s => s.trim().toUpperCase())
        .filter(Boolean);
      const merged = new Set([...fallbackSet, ...syms]);
      memoryAlertCache.set(todayTag, merged);
      return { todayTag, set: merged, messageId: pinned.message_id };
    }
  } catch (e) {}

  return { todayTag, set: fallbackSet, messageId: null };
}

async function saveAlertedState(env, state) {
  memoryAlertCache.set(state.todayTag, state.set);
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return;

  const listStr = [...state.set].join(", ");
  const text = `${state.todayTag}\n${listStr || "NONE"}`.slice(0, 4000);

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

async function sendTelegram(env, text) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
    return { ok: false, error: "Missing TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID in Cloudflare Secrets" };
  }
  try {
    return await tgApi(env, "sendMessage", {
      chat_id: env.TELEGRAM_CHAT_ID,
      text: text.slice(0, 4096),
      parse_mode: "HTML",
      disable_web_page_preview: true
    });
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}

async function runMinuteBatchScan(env) {
  const entries = await getNseEntries();
  if (!entries.length) return { scanned: 0, alertsSent: 0 };

  const liveMarket = isLiveNseMarketHours();
  const BATCH_SIZE = 300;
  const totalSlices = Math.ceil(entries.length / BATCH_SIZE);
  const sliceIndex = Math.floor(Date.now() / 60000) % totalSlices;
  const start = sliceIndex * BATCH_SIZE;
  const batch = entries.slice(start, start + BATCH_SIZE);

  const { quotes, errors } = await fetchYahooBulk(batch.map(e => e.symbol));

  const minThreshold = liveMarket ? MIN_TODAY_GAIN_PCT : 0;
  const movers = quotes
    .filter(q => q.pct >= minThreshold)
    .sort((a, b) => b.pct - a.pct);

  const alertedState = await getAlertedState(env);
  let alertsSent = 0;
  let stateChanged = false;
  const moverDiagnostics = [];

  const candidates = movers.filter(m => !alertedState.set.has(m.symbol)).slice(0, 6);

  for (const m of candidates) {
    const entry = batch.find(e => e.symbol === m.symbol);
    const result = await analyzeFull3Gate(m.symbol, entry?.name || "");

    const offHoursQualified =
      !liveMarket && result.gate1?.passed && result.gate2Pass && result.gate3Pass;

    if (result.all3Passed || offHoursQualified) {
      alertedState.set.add(m.symbol);
      stateChanged = true;
      const msg = buildTelegramMessage(result, alertedState.set.size);
      await sendTelegram(env, msg);
      alertsSent++;
      moverDiagnostics.push({ symbol: m.symbol, pct: m.pct, status: "SENT" });
    } else {
      moverDiagnostics.push({
        symbol: m.symbol,
        pct: m.pct,
        status: "REJECTED",
        reasons: result.reject_reasons
      });
    }
  }

  if (stateChanged) {
    await saveAlertedState(env, alertedState);
  }

  return {
    mode: liveMarket ? "LIVE_NSE_MARKET" : "24X7_OFF_HOURS",
    slice: `${sliceIndex + 1}/${totalSlices}`,
    scanned: batch.length,
    quotesFetched: quotes.length,
    moversFound: movers.length,
    deepChecked: candidates.length,
    alertsSent,
    alertedTodayCount: alertedState.set.size,
    quoteErrors: errors.length ? errors : undefined,
    diagnostics: moverDiagnostics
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
        const tgRes = await sendTelegram(env, msg);
        return Response.json({ symbol: sym, telegram: tgRes }, { headers: CORS_HEADERS });
      }

      const testMsg = `✅ <b>NSE 3-Gate Screener Connected!</b>\nTime: ${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST`;
      const tgRes = await sendTelegram(env, testMsg);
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
      const summary = await runMinuteBatchScan(env);
      return Response.json({ status: "ok", ...summary }, { headers: CORS_HEADERS });
    }

    return Response.json(
      {
        status: "ok",
        mode: "Telegram Background Screener (300 stocks/min + 24/7 + Pinned State)",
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
