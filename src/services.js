import {
  NL, CR, HEADERS, MIN_FALL_PCT, MAX_FALL_PCT, MIN_RECOVERY_PCT,
  MAX_RECOVERY_PCT, MIN_TODAY_GAIN_PCT, GOOD_NEWS_KEYWORDS, BAD_NEWS_KEYWORDS,
  NON_INDIAN_EXCHANGE_KEYWORDS, INDIAN_CONTEXT_KEYWORDS, INDIAN_NEWS_DOMAINS, FALLBACK_ENTRIES
} from "./config.js";
import {
  formatDateDmy, formatIstFull, calcWilderRsi,
  escapeRegExpSafe, cleanCompanyName, extractXmlTag
} from "./utils.js";

export async function getNseEntries() { /* ... */ }
export async function fetchYahooChartSingle(sym, range = "2d", interval = "1d") { /* ... */ }
export async function fetchYahooBulk(syms) { /* ... */ }
export function isStrictlyIndianNseNews(upperHeadline, upperChannel, sym, companyName) { /* ... */ }
export async function checkGate1GlobalNews(sym, companyName = "") { /* ... */ }
export async function analyzeFull3Gate(sym, companyName = "", sharedNiftyBanner = null, precomputedGate1 = null) { /* ... */ }
export function buildTelegramMessage(a, alertNum) { /* ... */ }
