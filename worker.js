const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "*"
};

const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "Accept": "text/html,application/json,*/*",
  "Accept-Language": "en-US,en;q=0.9"
};

async function fetchGoogleFinanceQuote(sym) {
  const host = ["www", "google", "com"].join(".");
  const url = `https://${host}/finance/quote/${encodeURIComponent(sym)}:NSE`;
  const res = await fetch(url, { headers: HEADERS });
  if (!res.ok) {
    return { error: `${sym}: HTTP ${res.status}` };
  }

  const html = await res.text();
  const priceMatch = html.match(/data-last-price="([0-9.,]+)"/);
  if (!priceMatch) {
    return { error: `${sym}: price tag missing (len=${html.length})` };
  }

  const price = parseFloat(priceMatch[1].replace(/,/g, ""));
  if (!price || Number.isNaN(price) || price <= 0) {
    return { error: `${sym}: invalid price "${priceMatch[1]}"` };
  }

  const prevMatch = html.match(/Previous close<\/div>[\s\S]{0,220}?>₹?([0-9.,]+)</i);
  const prev = prevMatch ? parseFloat(prevMatch[1].replace(/,/g, "")) : price;

  const rangeMatch = html.match(/Day range<\/div>[\s\S]{0,260}?>₹?([0-9.,]+)\s*-\s*₹?([0-9.,]+)</i);
  const low = rangeMatch ? Math.min(parseFloat(rangeMatch[1].replace(/,/g, "")), price) : price;
  const high = rangeMatch ? Math.max(parseFloat(rangeMatch[2].replace(/,/g, "")), price) : price;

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
}

export default {
  async fetch(request, env) {
    const reqUrl = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: CORS_HEADERS });
    }

    // 1. All NSE EQ Symbols Endpoint: /api/symbols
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
        console.log(`[SYMBOLS] Loaded ${symbols.length} symbols`);
        return new Response(JSON.stringify({ symbols: [...new Set(symbols)].sort(), error: null }), {
          headers: { ...CORS_HEADERS, "Content-Type": "application/json" }
        });
      } catch (err) {
        console.error(`[SYMBOLS_ERR] ${err.stack || err.message}`);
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

        const settled = await Promise.all(
          syms.map(sym =>
            fetchGoogleFinanceQuote(sym).catch(err => ({
              error: `${sym}: ${err.name || "Error"} - ${err.message}`
            }))
          )
        );

        const quotes = settled.filter(r => r && r.data).map(r => r.data);
        const errors = settled.filter(r => r && r.error).map(r => r.error);
        console.log(`[QUOTES] ok=${quotes.length}/${syms.length} errs=${errors.length}`);

        return new Response(JSON.stringify({ quotes, errors }), {
          headers: { ...CORS_HEADERS, "Content-Type": "application/json" }
        });
      } catch (err) {
        console.error(`[QUOTES_ERR] ${err.stack || err.message}`);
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
