/* ---------- model objects ---------- */
function hydrate(rows){
  return rows.map(a=>{
    const o={}; F.forEach((k,i)=>o[k]=a[i]);
    o.sLo=o.s-o.d95; o.sHi=o.s+o.u95;
    o.ratio = o.c>0 ? o.s/o.c : null;
    /* 榜面原始值：Arena 页面显示的那一版价格。所有时段/日期修正都从这里换算，
       永远不覆盖 cRaw —— 这样切换情景是无损的、可反复的。 */
    o.cRaw=o.c; o.pinRaw=o.pin; o.poutRaw=o.pout;
    return o;
  });
}
const DATASETS={};
for(const k in DATA.datasets){
  const d=DATA.datasets[k];
  DATASETS[k]={...d, models:hydrate(d.rows).filter(m=>m.s!=null)};
}

/* ---------- state ---------- */
/* 默认板块 = overall_all（WebDev Overall 含闭源模型，2026-12-01 damo 拍板）；
   旧默认 overall_os 只含开源，门槛内最便宜常被开源模型刷屏，闭源主力（GPT/Claude/Gemini）看不到 */
const S={ds:'overall_all', mode:'pareto', ci:'point', lo:0, hi:1, minVotes:0, exPrelim:false, exAuto:true, onlyCost:true,
         maxCost:Infinity, sortKey:'s', sortDir:-1, base:null, playing:false};
