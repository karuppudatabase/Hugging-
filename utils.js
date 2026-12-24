export function formatDateDmy(tsSec) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric"
  }).format(new Date(Number(tsSec) * 1000));
}

export function formatIstFull(dateObj) {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit", hour12: true
  }).format(dateObj) + " IST";
}

export function calcWilderRsi(closes, period = 14) {
  if (!Array.isArray(closes) || closes.length <= period) return null;
  let gain = 0, loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = Number(closes[i]) - Number(closes[i - 1]);
    if (d >= 0) gain += d; else loss -= d;
  }
  let ag = gain / period, al = loss / period;
  for (let i = period + 1; i < closes.length; i++) {
    const d = Number(closes[i]) - Number(closes[i - 1]);
    ag = (ag * (period - 1) + Math.max(d, 0)) / period;
    al = (al * (period - 1) + Math.max(-d, 0)) / period;
  }
  if (al === 0) return 100;
  return Number((100 - 100 / (1 + ag / al)).toFixed(1));
}

export function escapeRegExpSafe(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function hasWordMatch(text, keyword) {
  if (!text || !keyword) return false;
  const escaped = escapeRegExpSafe(String(keyword).trim());
  return escaped ? new RegExp(`(?:^|[^A-Z0-9])${escaped}(?:$|[^A-Z0-9])`, "i").test(String(text)) : false;
}

export function cleanCompanyName(rawName) {
  return String(rawName || "").toUpperCase()
    .replace(/"/g, "")
    .replace(/\b(LIMITED|LTD|INDIA|PVT|PRIVATE|INDUSTRIES|CORP|CORPORATION)\b/g, "")
    .replace(/[^A-Z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
}

export function extractXmlTag(block, tag) {
  const t = escapeRegExpSafe(tag);
  const m = String(block || "").match(new RegExp(`<${t}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${t}>`, "i"));
  return m ? m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").trim() : "";
}
