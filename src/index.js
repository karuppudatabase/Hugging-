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

async function runMinuteBatchScan(env) {
  const entries = await getNseEntries();
  if (!entries.length) return { scanned: 0, alertsSent: 0 };

  const BATCH_SIZE = 8;
  const minuteIndex = Math.floor(Date.now() / 60000);
  const start = (minuteIndex * BATCH_SIZE) % entries.length;
  const batch = entries.slice(start, start + BATCH_SIZE);

  const { quotes } = await fetchYahooBulk(batch.map(e => e.symbol));
  const movers = quotes.filter(q => q.pct >= MIN_TODAY_GAIN_PCT);

  let alertsSent = 0;
  let alertNum = alertedCache.size + 1;

  for (const m of movers) {
    if (hasAlertedToday(m.symbol)) continue;
    const entry = batch.find(e => e.symbol === m.symbol);
    const result = await analyzeFull3Gate(m.symbol, entry?.name || "");
    if (result.all3Passed) {
      markAlertedToday(m.symbol);
      const msg = buildTelegramMessage(result, alertNum++);
      await sendTelegram(env, msg);
      alertsSent++;
    }
  }

  return { scanned: batch.length, movers: movers.length, alertsSent };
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
