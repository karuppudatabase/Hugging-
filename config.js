export const NL = String.fromCharCode(10);
export const CR = String.fromCharCode(13);

export const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "*"
};

export const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "Accept": "application/json,application/rss+xml,application/xml,text/xml,*/*",
  "Accept-Language": "en-US,en;q=0.9"
};

// Gate 2: Peak-to-Low Drawdown Range (-65% to -95%)
export const MIN_FALL_PCT = 65.0;
export const MAX_FALL_PCT = 95.0;

// Gate 3: Early Rebound from Post-High Low (+2% to +18%)
export const MIN_RECOVERY_PCT = 2.0;
export const MAX_RECOVERY_PCT = 18.0;

// Step 1: Today's Gain Range (+1.0% to +10.0% inclusive)
export const MIN_TODAY_GAIN_PCT = 1.0;
export const MAX_TODAY_GAIN_PCT = 10.0;

export const DEAL_PROMOTER_KEYWORDS = [
  "BULK DEAL", "BLOCK DEAL", "PROMOTER BUYS", "PROMOTER BUYING",
  "PROMOTER ACQUIRES", "CREEPING ACQUISITION", "STAKE HIKE", "INCREASES STAKE",
  "OPEN MARKET PURCHASE", "INSIDER BUY", "INSIDER PURCHASE",
  "FII BUYS", "DII BUYS", "INSTITUTIONAL BUYING", "PREFERENTIAL ALLOTMENT"
];

export const GOOD_NEWS_KEYWORDS = [
  ...DEAL_PROMOTER_KEYWORDS,
  "ORDER", "ORDERS", "CONTRACT", "WORK ORDER", "LETTER OF AWARD", "LOA",
  "BAG", "BAGS", "BAGGED", "WIN", "WINS", "WON", "SECURED", "SECURES",
  "PROFIT", "NET PROFIT", "PROFIT JUMPS", "PROFIT SURGES", "PROFIT RISES",
  "REVENUE GROWTH", "STRONG Q1", "STRONG Q2", "STRONG Q3", "STRONG Q4",
  "DIVIDEND", "INTERIM DIVIDEND", "FINAL DIVIDEND", "SPECIAL DIVIDEND",
  "BONUS", "BONUS ISSUE", "STOCK SPLIT", "BUYBACK",
  "APPROVAL", "APPROVED", "APPROVES", "NOD", "CLEARANCE", "LICENSE", "PATENT",
  "PARTNERSHIP", "TIE-UP", "TIE UP", "JOINT VENTURE", "JV", "MOU",
  "ACQUISITION", "ACQUIRES", "EXPANSION", "COMMISSIONED", "LAUNCH", "PLANT", "CAPACITY",
  "UPGRADE", "UPGRADED", "TARGET", "BUY RATING", "OUTPERFORM",
  "SURGE", "SURGES", "RALLY", "RALLIES", "JUMPS", "SOARS", "GAINS",
  "FII", "DII", "INVESTMENT", "FUND RAISE", "BORROWING",
  "DEBT FREE", "DEBT REDUCTION", "TURNAROUND", "RECORD HIGH", "52-WEEK HIGH",
  "BOARD MEETING", "RESULTS", "QUARTERLY", "OUTCOME", "ALLOTMENT", "RECORD DATE",
  "AGM", "EGM", "CORPORATE ACTION", "FILING", "ANNOUNCEMENT", "ASSESSMENT ORDER"
];

export const BAD_NEWS_KEYWORDS = [
  "LOSS", "NET LOSS", "PROFIT FALLS", "PROFIT DROPS", "PROFIT SLUMPS",
  "PROFIT DECLINES", "REVENUE FALLS", "WEAK Q1", "WEAK Q2", "WEAK Q3", "WEAK Q4",
  "PENALTY", "FINE", "RAID", "ED RAID", "IT RAID", "INCOME TAX",
  "FRAUD", "DEFAULT", "DEFAULTS", "INSOLVENCY", "NCLT", "BANKRUPTCY",
  "DOWNGRADE", "DOWNGRADED", "SELL RATING", "UNDERPERFORM",
  "CRASH", "CRASHES", "PLUNGES", "TANKS", "SLUMPS", "TUMBLES",
  "RESIGNS", "RESIGNATION", "TERMINATION", "CANCELLED", "CANCELED",
  "BACKS OUT", "BACKED OUT", "PULLS OUT", "PULLED OUT", "WITHDRAWS", "WITHDRAWN",
  "CALLS OFF", "CALLED OFF", "SCRAPS", "SCRAPPED",
  "FIRE", "ACCIDENT", "SHUTDOWN", "CLOSURE", "STRIKE", "LAWSUIT", "SUIT",
  "SHOW CAUSE", "INVESTIGATION", "PROBE", "SUSPENDED", "DELIST",
  "LOWER CIRCUIT", "PROMOTER SELLS", "STAKE SALE", "OFS"
];

export const NON_INDIAN_EXCHANGE_KEYWORDS = [
  "PSX", "KARACHI", "KSE-100", "KSE 100", "KSE-30", "KSE 30", "PAKISTAN",
  "ISLAMABAD", "LAHORE", "DHAKA", "DSE", "COLOMBO", "CSE",
  "NYSE", "NASDAQ", "DOW JONES", "S&P 500", "WALL STREET",
  "FTSE", "LONDON STOCK EXCHANGE", "NIKKEI", "TOKYO", "HANG SENG",
  "SHANGHAI", "KOSPI", "ASX", "TSX", "TORONTO", "EURONEXT", "DAX"
];

export const INDIAN_CONTEXT_KEYWORDS = [
  "NSE", "BSE", "INDIA", "INDIAN", "MUMBAI", "SEBI", "NIFTY", "SENSEX",
  "RS", "INR", "CRORE", "CR", "LAKH", "SHARES", "STOCK", "EQUITY",
  "LIMITED", "LTD", "BOARD", "AGM", "EGM", "DIVIDEND", "QUARTERLY",
  "Q1", "Q2", "Q3", "Q4", "FY25", "FY26", "FY27", "PROMOTER", "FILING"
];

export const INDIAN_NEWS_DOMAINS = [
  "ECONOMIC TIMES", "MONEYCONTROL", "LIVEMINT", "MINT", "BUSINESS STANDARD",
  "FINANCIAL EXPRESS", "CNBC", "CNBC-TV18", "CNBCTV18", "NDTV", "NDTV PROFIT",
  "ZEE BUSINESS", "HINDU BUSINESSLINE", "THE HINDU", "TIMES OF INDIA",
  "INDIA TODAY", "BUSINESS TODAY", "OUTLOOK BUSINESS", "FORTUNE INDIA",
  "FORBES INDIA", "BLOOMBERGQUINT", "BQ PRIME", "REUTERS", "BLOOMBERG",
  "ET NOW", "MIRROR NOW", "NEWS18", "FIRSTPOST", "DNA INDIA", "WION",
  "DECCAN HERALD", "INDIAN EXPRESS", "HINDUSTAN TIMES", "FREE PRESS JOURNAL",
  "SCANX", "TRADEBRAINS", "EQUITYMASTER", "MARKETS MOJO", "GOODRETURNS",
  "5PAISA", "ANGEL ONE", "ZERODHA", "GROWW", "UPSTOX", "NSE", "BSE", "INDIA", "INDIAN"
];

export const FALLBACK_ENTRIES = [
  { symbol: "RELIANCE", name: "RELIANCE INDUSTRIES" },
  { symbol: "TCS", name: "TATA CONSULTANCY SERVICES" },
  { symbol: "HDFCBANK", name: "HDFC BANK" },
  { symbol: "ICICIBANK", name: "ICICI BANK" },
  { symbol: "INFY", name: "INFOSYS" },
  { symbol: "SBIN", name: "STATE BANK OF INDIA" },
  { symbol: "BHARTIARTL", name: "BHARTI AIRTEL" },
  { symbol: "ITC", name: "ITC" },
  { symbol: "LT", name: "LARSEN TOUBRO" },
  { symbol: "HINDUNILVR", name: "HINDUSTAN UNILEVER" },
  { symbol: "BAJFINANCE", name: "BAJAJ FINANCE" },
  { symbol: "MARUTI", name: "MARUTI SUZUKI" },
  { symbol: "SUNPHARMA", name: "SUN PHARMACEUTICAL" },
  { symbol: "AXISBANK", name: "AXIS BANK" },
  { symbol: "TATAMOTORS", name: "TATA MOTORS" },
  { symbol: "NTPC", name: "NTPC" },
  { symbol: "KOTAKBANK", name: "KOTAK MAHINDRA BANK" },
  { symbol: "TITAN", name: "TITAN COMPANY" },
  { symbol: "ONGC", name: "OIL AND NATURAL GAS" },
  { symbol: "ADANIENT", name: "ADANI ENTERPRISES" },
  { symbol: "ADANIPORTS", name: "ADANI PORTS" },
  { symbol: "POWERGRID", name: "POWER GRID" },
  { symbol: "ULTRACEMCO", name: "ULTRATECH CEMENT" },
  { symbol: "ASIANPAINT", name: "ASIAN PAINTS" },
  { symbol: "COALINDIA", name: "COAL INDIA" },
  { symbol: "WIPRO", name: "WIPRO" },
  { symbol: "JSWSTEEL", name: "JSW STEEL" },
  { symbol: "TATASTEEL", name: "TATA STEEL" },
  { symbol: "HCLTECH", name: "HCL TECHNOLOGIES" },
  { symbol: "ZOMATO", name: "ZOMATO" },
  { symbol: "TRENT", name: "TRENT" },
  { symbol: "BEL", name: "BHARAT ELECTRONICS" },
  { symbol: "HAL", name: "HINDUSTAN AERONAUTICS" },
  { symbol: "IRFC", name: "INDIAN RAILWAY FINANCE" },
  { symbol: "RVNL", name: "RAIL VIKAS NIGAM" },
  { symbol: "SUZLON", name: "SUZLON ENERGY" },
  { symbol: "SOLARWORLD", name: "SOLARWORLD ENERGY SOLUTIONS" }
];

// Scanner execution limits
export const BATCH_SIZE = 300;
export const MAX_SUBREQUESTS_PER_RUN = 4;

// Maximum deeper news/chart analyses per Worker invocation.
// The 300-stock quote batch remains unchanged.
export const MAX_CANDIDATES_PER_RUN = 8;
