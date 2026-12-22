export default {
  async fetch(request, env) {
    const reqUrl = new URL(request.url);

    // Handle CORS preflight
    if (request.method === "OPTIONS") {
      return new Response(null, {
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "*"
        }
      });
    }

    // 1. Server-side Proxy Endpoint: /api/proxy?url=...
    if (reqUrl.pathname === "/api/proxy") {
      const targetUrl = reqUrl.searchParams.get("url");
      if (!targetUrl) {
        return new Response("Missing url parameter", { status: 400 });
      }

      try {
        const res = await fetch(targetUrl, {
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
            "Accept": "*/*",
            "Accept-Language": "en-US,en;q=0.9"
          }
        });

        const body = await res.arrayBuffer();
        return new Response(body, {
          status: res.status,
          headers: {
            "Access-Control-Allow-Origin": "*",
            "Content-Type": res.headers.get("Content-Type") || "text/plain"
          }
        });
      } catch (err) {
        return new Response("Fetch failed: " + err.message, {
          status: 502,
          headers: { "Access-Control-Allow-Origin": "*" }
        });
      }
    }

    // 2. Serve Static Assets (index.html, style.css, app.js)
    if (env && env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response("Not Found", { status: 404 });
  }
};
