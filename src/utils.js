export function formatDateDmy(tsSec) {
  const d = new Date(tsSec * 1000 + 5.5 * 3600 * 1000);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mmm = months[d.getUTCMonth()];
  const yyyy = d.getUTCFullYear();
  return `${dd} ${mmm} ${yyyy}`;
}

export function formatIstFull(dateObj) {
  return (
    dateObj
      .toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true
      })
      .replace(",", "") + " IST"
  );
}

export function calcWilderRsi(closes, period = 14) {
  if (closes.length <= period) return null;
  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) avgGain += diff;
    else avgLoss -= diff;
  }
  avgGain /= period;
  avgLoss /= period;
  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff >= 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
  }
  if (avgLoss === 0) return 100.0;
  const rs = avgGain / avgLoss;
  return Number((100 - 100 / (1 + rs)).toFixed(1));
}

export function escapeRegExpSafe(str) {
  const specials = ".*+?^${}()|[]\\";
  let out = "";
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    out += specials.includes(ch) ? "\\" + ch : ch;
  }
  return out;
}

export function hasWordMatch(text, keyword) {
  if (!text || !keyword) return false;
  const escaped = escapeRegExpSafe(String(keyword).trim());
  if (!escaped) return false;
  const regex = new RegExp(`(?:^|[^A-Z0-9])${escaped}(?:$|[^A-Z0-9])`, "i");
  return regex.test(String(text));
}

export function cleanCompanyName(rawName) {
  return String(rawName || "")
    .toUpperCase()
    .replace(/"/g, "")
    .replace(/\b(LIMITED|LTD|INDIA|PVT|PRIVATE|INDUSTRIES|CORP|CORPORATION)\b/g, "")
    .replace(/[^A-Z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractXmlTag(block, tag) {
  const openTag = `<${tag}`;
  const closeTag = `</${tag}>`;
  const s = block.indexOf(openTag);
  if (s === -1) return "";
  const gt = block.indexOf(">", s);
  if (gt === -1) return "";
  const e = block.indexOf(closeTag, gt + 1);
  if (e === -1) return "";
  return block
    .slice(gt + 1, e)
    .split("<![CDATA[").join("")
    .split("]]>").join("")
    .trim();
}
