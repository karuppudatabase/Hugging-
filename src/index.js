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

    // 1. Live Telegram Hot-Check Endpoint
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

    // 2. Symbols Endpoint
    if (url.pathname === "/api/symbols") {
      const entries = await getNseEntries();
      const symbols = entries.map(e => e.symbol);
      return Response.json({ count: symbols.length, symbols, entries }, { headers: CORS_HEADERS });
    }

    // 3. Bulk Quotes Endpoint
    if (url.pathname === "/api/quotes") {
      const symsParam = url.searchParams.get("syms") || "";
      const syms = symsParam
        .split(",")
        .map(s => s.trim().toUpperCase())
        .filter(Boolean);
      const data = await fetchYahooBulk(syms);
      return Response.json(data, { headers: CORS_HEADERS });
    }

    // 4. 3-Gate Analysis Endpoint
    if (url.pathname === "/api/analyze-3gate") {
      const sym = (url.searchParams.get("sym") || "").trim().toUpperCase();
      if (!sym) {
        return Response.json({ error: "Missing sym parameter" }, { status: 400, headers: CORS_HEADERS });
      }
      const entries = await getNseEntries();
      const found = entries.find(e => e.symbol === sym);
      const result = await analyzeFull3Gate(sym, found?.name || "");

      if (result.all3Passed && !hasAlertedToday(sym)) {
        markAlertedToday(sym);
        const msg = buildTelegramMessage(result, alertedCache.size);
        ctx.waitUntil(sendTelegram(env, msg));
      }

      return Response.json(result, { headers: CORS_HEADERS });
    }

    // 5. Manual Batch Scan Endpoint
    if (url.pathname === "/api/scan-news") {
      const summary = await runMinuteBatchScan(env);
      return Response.json({ status: "ok", ...summary }, { headers: CORS_HEADERS });
    }

    // 6. RSS Proxy Endpoint
    if (url.pathname === "/api/proxy") {
      const targetUrl = url.searchParams.get("url");
      if (!targetUrl || !targetUrl.startsWith("https://")) {
        return Response.json({ error: "Invalid url parameter" }, { status: 400, headers: CORS_HEADERS });
      }
      const upstream = await fetch(targetUrl, {
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; RSSReader/1.0)",
          "Accept": "application/rss+xml, application/xml, text/xml, */*"
        }
      });
      const body = await upstream.text();
      return new Response(body, {
        status: upstream.status,
        headers: {
          ...CORS_HEADERS,
          "Content-Type": upstream.headers.get("Content-Type") || "application/xml"
        }
      });
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return Response.json(
      {
        status: "ok",
        endpoints: ["/api/test-telegram", "/api/symbols", "/api/quotes", "/api/analyze-3gate", "/api/proxy", "/api/scan-news"]
      },
      { headers: CORS_HEADERS }
    );
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(runMinuteBatchScan(env));
  }
};
