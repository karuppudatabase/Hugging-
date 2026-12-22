const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "*"
};

const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "Accept": "application/json,text/plain,*/*",
  "Accept-Language": "en-US,en;q=0.9"
};

async function fetchYahooQuote(sym) {
  const hosts = [
    ["query2", "finance", "yahoo", "com"].join("."),
    ["query1", "finance", "yahoo", "com"].join(".")
  ];

  let lastErr = "no response";
  for (const host of hosts) {
    try {
      const url = `https://${host}/v8/finance/chart/${encodeURIComponent(sym)}.NS?interval=1d&range=2d`;
      const res = await fetch(url, { headers: HEADERS });
      if (!res.ok) {
        lastErr = `HTTP ${res.status}`;
        continue;
      }

      const json = await res.json();
      const result = json?.chart?.result?.[0];
      if (!result) {
        lastErr = json?.chart?.error?.description || "empty chart";
        continue;
      }

      const meta = result.meta || {};
      const quote = result.indicators?.quote?.[0] || {};
      const price = Number(meta.regularMarketPrice || 0);
      if (!price || price <= 0) {
        lastErr = "price=0";
        continue;
      }

      const prev = Number(meta.chartPreviousClose || meta.previousClose || price);
      const highs = (quote.high || []).filter(v => typeof v === "number" && v > 0);
      const lows = (quote.low || []).filter(v => typeof v === "number" && v > 0);

      const high = Math.max(highs.length ? highs[highs.length - 1] : price, Number(meta.regularMarketDayHigh || 0), price);
      const lowCandidate = lows.length ? lows[lows.length - 1] : Number(meta.regularMarketDayLow || price);
      const low = lowCandidate > 0 ? Math.min(lowCandidate, price) : price;

      const diff = price - prev;
      const pct = prev > 0 ? (diff / prev) * 100 : 0;

      return {
        data: {
          symbol: sym,
          price,
          diff,
          pct,
          high,
          low,
          highCurr: Math.max(0, high - price),
          currLow: Math.max(0, price - low)
        }
      };
    } catch (e) {
      lastErr = e.message;
    }
  }

  return { error: `${sym}: ${lastErr}` };
}

export default {
  async fetch(request, env) {
    const reqUrl = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: CORS_HEADERS });
    }

    // 1. All 2,457 NSE EQ Symbols Endpoint: /api/symbols
    if (reqUrl.pathname === "/api/symbols") {
      try {
        const nseHost = ["nsearchives", "nseindia", "com"].join(".");
        const csvUrl = `https://${nseHost}/content/equities/EQUITY_L.csv`;
        const res = await fetch(csvUrl, {
          headers: { ...HEADERS, Referer: "https://nseindia.com" }
        });
        if (!res.ok) {
          return new Response(JSON.stringify({ symbols: [], error: `NSE CSV HTTP ${res.status}` }), {
            headers: { ...CORS_HEADERS, "Content-Type": "application/json" }
          });
        }
        const text = await res.text();
        const lines = text.split(/\r?\n/);
        const symbols = [];
        for (let i = 1; i < lines.length; i++) {
          const cols = lines[i].split(",");
          const sym = (cols[0] || "").trim().toUpperCase();
          const ser = (cols[2] || "").trim().toUpperCase();
          if (sym && ser === "EQ") symbols.push(sym);
        }
        return new Response(JSON.stringify({ symbols: [...new Set(symbols)].sort(), error: null }), {
          headers: { ...CORS_HEADERS, "Content-Type": "application/json" }
        });
      } catch (err) {
        return new Response(JSON.stringify({ symbols: [], error: String(err.message || err) }), {
          headers: { ...CORS_HEADERS, "Content-Type": "application/json" }
        });
      }
    }

    // 2. Batch Live Quotes Endpoint: /api/quotes?syms=RELIANCE,TCS
    if (reqUrl.pathname === "/api/quotes") {
      try {
        const raw = reqUrl.searchParams.get("syms") || "";
        const syms = raw
          .split(",")
          .map(s => s.trim().toUpperCase())
          .filter(Boolean)
          .slice(0, 30);

        const settled = await Promise.all(syms.map(sym => fetchYahooQuote(sym)));
        const quotes = settled.filter(r => r && r.data).map(r => r.data);
        const errors = settled.filter(r => r && r.error).map(r => r.error);

        return new Response(JSON.stringify({ quotes, errors }), {
          headers: { ...CORS_HEADERS, "Content-Type": "application/json" }
        });
      } catch (err) {
        return new Response(JSON.stringify({ quotes: [], errors: [String(err.message || err)] }), {
          headers: { ...CORS_HEADERS, "Content-Type": "application/json" }
        });
      }
    }

    // 3. Generic Proxy for News RSS: /api/proxy?url=...
    if (reqUrl.pathname === "/api/proxy") {
      try {
        const targetUrl = reqUrl.searchParams.get("url");
        if (!targetUrl) return new Response("Missing url", { status: 400 });
        const res = await fetch(targetUrl, { headers: HEADERS });
        return new Response(await res.arrayBuffer(), {
          status: res.status,
          headers: {
            ...CORS_HEADERS,
            "Content-Type": res.headers.get("Content-Type") || "text/plain"
          }
        });
      } catch (err) {
        return new Response("Proxy error: " + err.message, { status: 502, headers: CORS_HEADERS });
      }
    }

    // 4. Serve Static Frontend
    if (env && env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response("Not Found", { status: 404 });
  }
};
