import { CORS_HEADERS, MIN_TODAY_GAIN_PCT } from "./config.js";
import {
  getNseEntries,
  fetchYahooBulk,
  analyzeFull3Gate,
  buildTelegramMessage
} from "./services.js";

const alertedCache = new Map();

function getTodayIstStr() {
  return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

function hasAlertedToday(sym) {
  return alertedCache.get(sym) === getTodayIstStr();
}

function markAlertedToday(sym) {
  alertedCache.set(sym, getTodayIstStr());
}

async function sendTelegram(env, text) {
  const token = env.TELEGRAM_BOT_TOKEN;
  const chatId = env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) {
    return { ok: false, error: "Missing TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID in Cloudflare Secrets" };
  }

  try {
    const tgHost = ["api", "telegram", "org"].join(".");
    const res = await fetch(`https://${tgHost}/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: text.slice(0, 4096),
        parse_mode: "HTML",
        disable_web_page_preview: true
      })
    });
    return await res.json();
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}


function isLiveNseMarketHours() {
  const istNow = new Date(Date.now() + 5.5 * 3600 * 1000);
  const day = istNow.getUTCDay(); // 0 = Sun, 6 = Sat
  if (day === 0 || day === 6) return false;
  const mins = istNow.getUTCHours() * 60 + istNow.getUTCMinutes();
  return mins >= 9 * 60 + 15 && mins <= 15 * 60 + 30;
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

  // Live hours: filter by +1.5% gain. Off-hours (24/7): include >= 0% stocks so evening/weekend news triggers alerts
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

    // During off-hours, allow Gate 1 + Gate 2 + Gate 3 to alert even if intraday gain is flat (0%)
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
        mode: "Telegram Background Screener (No Web UI)",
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
