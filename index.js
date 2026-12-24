import { CORS_HEADERS, MIN_TODAY_GAIN_PCT, MAX_TODAY_GAIN_PCT, BATCH_SIZE, MAX_SUBREQUESTS_PER_RUN } from "./config.js";
import { getNseEntries, fetchYahooBulk, fetchSharedNiftyBanner, analyzeFull3Gate } from "./services.js";
import { formatIstFull } from "./utils.js";

const local = { day: "", nextIdx: 0, alerted: new Set(), results: [] };

function todayIst() {
  return new Intl.DateTimeFormat("en-CA", { timeZone:"Asia/Kolkata", year:"numeric", month:"2-digit", day:"2-digit" }).format(new Date());
}
function getSession() {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone:"Asia/Kolkata", weekday:"short", hour:"2-digit", minute:"2-digit", hourCycle:"h23" }).formatToParts(new Date());
  const v = k => parts.find(x => x.type === k)?.value;
  const mins = Number(v("hour")) * 60 + Number(v("minute"));
  if (["Sat","Sun"].includes(v("weekday"))) return { marketOpen:false, session:"WEEKEND_CLOSED" };
  if (mins >= 540 && mins < 555) return { marketOpen:true, session:"PRE_OPEN_09:00-09:15_IST" };
  if (mins >= 555 && mins <= 930) return { marketOpen:true, session:"LIVE_MARKET_09:15-15:30_IST" };
  if (mins > 930 && mins <= 960) return { marketOpen:false, session:"POST_CLOSE" };
  return { marketOpen:false, session:"AFTER_HOURS" };
}
function reply(data, status=200) {
  return Response.json(data, { status, headers:{...CORS_HEADERS,"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"} });
}
function errText(e) { return String(e?.message || e || "Unknown error").slice(0,500); }

async function readState(env, total) {
  const day = todayIst();
  let saved;
  if (env.SCREENER_KV) {
    try { saved = await env.SCREENER_KV.get(`screener:${day}`, "json"); } catch {}
  }
  if (saved?.day === day) {
    local.day = day; local.nextIdx = Number(saved.nextIdx || 0) % Math.max(1,total);
    local.alerted = new Set(saved.alerted || []); local.results = saved.results || [];
  } else if (local.day !== day) {
    local.day = day; local.nextIdx = 0; local.alerted = new Set(); local.results = [];
  }
  return { day, nextIdx:local.nextIdx % Math.max(1,total), alerted:local.alerted, results:local.results };
}
async function writeState(env, state) {
  local.day=state.day; local.nextIdx=state.nextIdx; local.alerted=state.alerted; local.results=state.results.slice(-500);
  if (env.SCREENER_KV) {
    try {
      await env.SCREENER_KV.put(`screener:${state.day}`, JSON.stringify({
        day:state.day,nextIdx:state.nextIdx,alerted:[...state.alerted],results:state.results.slice(-500)
      }), {expirationTtl:691200});
    } catch {}
  }
}

async function runBatch(env) {
  const started = Date.now();
  const entries = await getNseEntries();
  if (!entries.length) throw new Error("NSE equity list is empty.");
  const state = await readState(env, entries.length);
  const session = getSession();
  const slots = Math.ceil(entries.length / BATCH_SIZE);
  const start = state.nextIdx;
  const slot = Math.floor(start / BATCH_SIZE);
  const end = Math.min((slot+1)*BATCH_SIZE, entries.length);
  const batch = entries.slice(start,end);

  const [bulk,nifty] = await Promise.all([
    fetchYahooBulk(batch.map(x=>x.symbol)), fetchSharedNiftyBanner()
  ]);
  const quoteMap = new Map(bulk.quotes.map(q=>[q.symbol,q]));
  const candidates=[], skipped=[], missing=[];
  batch.forEach((stock,i)=>{
    const q=quoteMap.get(stock.symbol), n=start+i;
    if (!q) { missing.push(stock.symbol); return; }
    if (q.pct < MIN_TODAY_GAIN_PCT || q.pct > MAX_TODAY_GAIN_PCT) return;
    if (state.alerted.has(stock.symbol)) { skipped.push({stockNumber:n+1,symbol:stock.symbol,pct:q.pct}); return; }
    candidates.push({stockNumber:n+1,index:n,symbol:stock.symbol,name:stock.name,pct:q.pct});
  });

  let subrequests=Number(bulk.subrequestsUsed||0)+1, checked=0, gate1Count=0, gate2Count=0, gate3Count=0;
  let deferred=0;
  const diagnostics=[], qualified=[];
  for (let i=0;i<candidates.length;i++) {
    const c=candidates[i];
    if (subrequests + MAX_SUBREQUESTS_PER_RUN > 48) { deferred=candidates.length-i; state.nextIdx=c.index; break; }
    let a;
    try { a=await analyzeFull3Gate(c.symbol,c.name,nifty); }
    catch(e) { checked++; diagnostics.push({stockNumber:c.stockNumber,symbol:c.symbol,status:"ANALYSIS_ERROR",error:errText(e)}); continue; }
    subrequests += Number(a.subrequestsUsed||1); checked++;
    const g1=Boolean(a.gate1?.passed), g2=Boolean(a.gate2Pass), g3=Boolean(a.gate3Pass);
    if(g1) gate1Count++; if(g2) gate2Count++; if(g3) gate3Count++;
    if (a.all3Passed && g1 && g2 && g3) {
      const row={
        stockNumber:c.stockNumber,symbol:c.symbol,companyName:c.name,
        currentPrice:a.currentPrice,todayGainPct:a.pctToday,
        fallFromPeakPct:a.fallPct,recoveryFromLowPct:a.recoveryPct,
        peakPrice:a.peakHigh,postPeakLow:a.postHighLow,
        gates:{gate1:true,gate2:true,gate3:true},
        news:(a.gate1.items||[]).map(n=>({date:n.dayTag,source:n.channel,headline:n.headline,url:n.link,publishedAt:n.tsIst})),
        dealOrPromoterNews:Boolean(a.gate1.hasDealOrPromoter),
        technicals:{vwap:a.vwap,rsi14:a.rsi14,dma50:a.dma50,dma200:a.dma200,turnoverCr:a.turnoverCr},
        niftyBanner:nifty,qualifiedAt:formatIstFull(new Date())
      };
      state.alerted.add(c.symbol); state.results.push(row); qualified.push(row);
      diagnostics.push({stockNumber:c.stockNumber,symbol:c.symbol,pct:a.pctToday,status:"QUALIFIED_ALL_3_GATES",gate1Pass:g1,gate2Pass:g2,gate3Pass:g3,newsCount:row.news.length});
    } else {
      const status=!g1?"REJECTED_GATE_1_NEWS":!g2?"REJECTED_GATE_2":!g3?"REJECTED_GATE_3":"REJECTED";
      diagnostics.push({stockNumber:c.stockNumber,symbol:c.symbol,pct:a.pctToday??c.pct,status,gate1Pass:g1,gate2Pass:g2,gate3Pass:g3,newsCount:a.gate1?.items?.length||0,reasons:a.reject_reasons||[]});
    }
  }
  const completed=deferred===0;
  if(completed) state.nextIdx=end>=entries.length?0:end;
  await writeState(env,state);
  return {
    dateIst:todayIst(),istTime:formatIstFull(new Date()),mode:session.session,runs24x7:true,
    dataNote:session.marketOpen?"Market-session quotes; provider delays/coverage may apply.":"The worker scans off-hours, but NSE prices are not live while the exchange is closed.",
    orderFlow:"1. +1% to +10% -> 2. Skip already-qualified -> 3. Positive Indian company news -> 4. Gate 2 and Gate 3; all three required",
    totalNseStocks:entries.length,batchSize:BATCH_SIZE,slotExecuted:`${slot+1}/${slots}`,slotCompleted:completed,
    nextSlotUp:`${Math.floor(state.nextIdx/BATCH_SIZE)+1}/${slots}`,nextResumeStockNumber:state.nextIdx+1,
    stockRangeCheckedThisRun:`${start+1} to ${completed?end:state.nextIdx}`,scannedInBatch:batch.length,
    quotesFetched:bulk.quotes.length,quoteMissingCount:missing.length,quoteMissingSymbols:missing.slice(0,50),
    alreadyQualifiedSkippedCount:skipped.length,alreadyQualifiedSkipped:skipped,
    gainRangeCandidates:candidates.length,newsCheckedCount:checked,gate1PassedCount:gate1Count,gate2PassedCount:gate2Count,gate3PassedCount:gate3Count,
    allGatesPassedCount:qualified.length,qualifiedCountThisRun:qualified.length,qualifiedStocks:qualified,
    alertedTodayCount:state.alerted.size,alertedSymbolsToday:[...state.alerted],totalQualifiedToday:state.results.length,
    subrequestsUsed:subrequests,deferredCount:deferred,quoteErrors:bulk.errors?.length?bulk.errors:undefined,
    persistence:env.SCREENER_KV?"Cloudflare KV":"In-memory only; configure SCREENER_KV for durable state",
    diagnostics,durationMs:Date.now()-started
  };
}

export default {
  async fetch(request,env,ctx) {
    if(request.method==="OPTIONS") return new Response(null,{headers:CORS_HEADERS});
    const url=new URL(request.url);
    if(url.pathname==="/") return reply({status:"ok",application:"NSE 3-Gate Stock Screener",telegram:"removed",cron:"Every minute",endpoints:["/api/health","/api/scan-news","/api/analyze-3gate?sym=RELIANCE","/api/qualified-today","/api/state"],note:"Off-hours scanning does not mean live exchange prices outside market hours."});
    if(url.pathname==="/api/health") return reply({status:"ok",dateIst:todayIst(),timeIst:formatIstFull(new Date()),session:getSession(),telegram:"disabled",batchSize:BATCH_SIZE});
    if(url.pathname==="/api/scan-news") {
      try { return reply({status:"ok",...(await runBatch(env))}); }
      catch(e) { return reply({status:"error",message:errText(e),stack:e?.stack||null},500); }
    }
    if(url.pathname==="/api/analyze-3gate") {
      const sym=(url.searchParams.get("sym")||"").trim().toUpperCase();
      if(!sym) return reply({error:"Missing sym parameter"},400);
      const entries=await getNseEntries(), stock=entries.find(x=>x.symbol===sym);
      if(!stock) return reply({error:"Symbol not found in current NSE equity list",symbol:sym},404);
      try { return reply(await analyzeFull3Gate(sym,stock.name)); }
      catch(e) { return reply({error:errText(e),symbol:sym},500); }
    }
    if(url.pathname==="/api/qualified-today") {
      const state=await readState(env,(await getNseEntries()).length);
      return reply({dateIst:state.day,count:state.results.length,alertedSymbols:[...state.alerted],qualifiedStocks:state.results});
    }
    if(url.pathname==="/api/state") {
      const entries=await getNseEntries(), state=await readState(env,entries.length);
      return reply({dateIst:state.day,totalNseStocks:entries.length,nextResumeStockNumber:state.nextIdx+1,alertedTodayCount:state.alerted.size,alertedSymbolsToday:[...state.alerted],totalQualifiedToday:state.results.length,persistence:env.SCREENER_KV?"Cloudflare KV":"In-memory only"});
    }
    return reply({error:"Not found"},404);
  },
  async scheduled(event,env,ctx) {
    ctx.waitUntil(runBatch(env).catch(e=>console.error("Scheduled scan failed:",errText(e))));
  }
};
