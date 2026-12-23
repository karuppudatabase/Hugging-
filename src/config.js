export const NL = String.fromCharCode(10);
export const CR = String.fromCharCode(13);

export const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "*"
};

export const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "Accept": "application/json,application/rss+xml,application/xml,text/xml,*/*",
  "Accept-Language": "en-US,en;q=0.9"
};

export const MIN_FALL_PCT = 50.0;
export const MAX_FALL_PCT = 95.0;
export const MIN_RECOVERY_PCT = 2.0;
export const MAX_RECOVERY_PCT = 25.0;
export const MIN_TODAY_GAIN_PCT = 1.5;

export const GOOD_NEWS_KEYWORDS = [ /* ...paste your GOOD_NEWS_KEYWORDS array... */ ];
export const BAD_NEWS_KEYWORDS = [ /* ...paste your BAD_NEWS_KEYWORDS array... */ ];
export const NON_INDIAN_EXCHANGE_KEYWORDS = [ /* ...paste your NON_INDIAN_EXCHANGE_KEYWORDS array... */ ];
export const INDIAN_CONTEXT_KEYWORDS = [ /* ...paste your INDIAN_CONTEXT_KEYWORDS array... */ ];
export const INDIAN_NEWS_DOMAINS = [
  "ECONOMIC TIMES", "MONEYCONTROL", "LIVEMINT", "MINT", "BUSINESS STANDARD",
  "FINANCIAL EXPRESS", "CNBC", "NDTV", "ZEE BUSINESS", "HINDU BUSINESSLINE",
  "SCANX", "TRADEBRAINS", "EQUITYMASTER", "MARKETS MOJO", "GOODRETURNS",
  "REUTERS", "BLOOMBERG", "THE HINDU", "TIMES OF INDIA", "INDIA TODAY",
  "NSE", "BSE", "INDIA", "INDIAN"
];
export const FALLBACK_ENTRIES = [ /* ...paste your FALLBACK_ENTRIES array... */ ];
