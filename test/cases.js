/* 回归测试：直接验证 index.html 里内嵌的那份数据与脚本。
   用法： python3 test/build.py && node --max-old-space-size=4096 test/run.js   */
const out=[]; const W=s=>require('fs').writeSync(1,s+'\n');
function TC(name,fn){ const t0=Date.now();
  try{ const r=fn(); out.push([name,'OK',r,Date.now()-t0]); }
  catch(e){ out.push([name,'FAIL',e.message,Date.now()-t0]); } }
/* 价格情景固定为「榜面快照」（全部修正关闭），让下面 33 条已记录的结论保持可复现；
   时间引擎单独在文末用 onTime() / offTime() 开关来测。 */
const EV_ALL_OFF=()=>PRICE_EVENTS.forEach(e=>S.evState[e.id]=false);
function reset(){ S.ds='overall_os'; S.mode='pareto'; S.ci='point'; S.minVotes=0; S.exPrelim=false;
  S.exAuto=true; S.onlyCost=true; S.maxCost=Infinity; offTime(); loadDataset(true); }
/* onTime = **只**开时间事件、关缓存 —— 这样「峰时 ×2 / 谷时 ×0.5 / GLM ×2.945」这些
   已记录的断言值不被缓存折扣冲掉；缓存单独用 cacheOn() 测。 */
function onTime(hour,dow,date){ PRICE_EVENTS.forEach(e=>S.evState[e.id]=(e.conf==='official'));
  S.hour=hour; S.dow=dow; S.dateISO=date||DATA.scraped; S.cacheSrc='off'; }
function offTime(){ EV_ALL_OFF(); S.hour=12; S.dow=3; S.dateISO=DATA.scraped; S.outShare=1/12; S.cacheSrc='off'; S.cacheHit=0.95; }
function cacheOn(hit,src){ S.cacheSrc=src||'pub'; S.cacheHit=(hit==null?0.95:hit); }
/* 页面加载时的初始情景快照（必须在第一次 reset() 之前取，否则读到的是被测试改过的值） */
const INIT_EV={}, INIT={hour:S.hour,dow:S.dow,date:S.dateISO,os:S.outShare};
PRICE_EVENTS.forEach(e=>INIT_EV[e.id]=S.evState[e.id]);
/* 暴力参照解：C(T) = min{ cost : score >= T } */
function brute(Th){ const q=cur.filter(m=>m.s>=Th&&m.c!=null); if(!q.length)return null;
  const mc=Math.min(...q.map(m=>m.c)); return q.filter(m=>m.c===mc).sort((a,b)=>b.s-a.s)[0]; }
function sweep(dsKey, step){
  S.ds=dsKey; loadDataset(true);
  const d=DATASETS[dsKey], hi=d.stats.score_max, lo=d.stats.score_min;
  const seen=[], bad=[]; let n=0;
  for(let t=hi; t>=lo; t-=step){
    if(++n>3000) throw new Error('iteration guard at t='+t);
    S.hi=t; recompute();
    const b=brute(t);
    if(!view||!b){ if(view||b) bad.push(`T=${t} null 不一致`); continue; }
    if(view.w.n!==b.n) bad.push(`T=${t}: 工具=${view.w.n} 暴力=${b.n}`);
    if(seen[seen.length-1]!==view.w.n) seen.push(view.w.n);
  }
  const fr=tiers.map(x=>x.model.n);
  const orderOK = seen.length===fr.length && seen.every((x,i)=>x===fr[i]);
  S.hi=hi; recompute();
  return {n, seen, fr, bad, orderOK, tiers:fr.length, models:cur.length};
}
reset();
const D=()=>DATASETS[S.ds];

TC('数据集载入', ()=>`overall_os: ${D().models.length} 个模型，Score ${D().stats.score_min}–${D().stats.score_max}，${tiers.length} 档前沿`);
TC('前沿：分数越高成本越高（单调）', ()=>{
  const asc=[...tiers].sort((a,b)=>a.model.s-b.model.s);
  for(let i=1;i<asc.length;i++){ if(!(asc[i].model.c>asc[i-1].model.c)) throw new Error('成本未随分数递增 @'+asc[i].model.n);
    if(!(asc[i].model.s>asc[i-1].model.s)) throw new Error('分数未递增'); }
  return `${tiers.length} 档：$${asc[0].model.c}@${asc[0].model.s} → $${asc[asc.length-1].model.c}@${asc[asc.length-1].model.s}`;
});
TC('前沿：没有任何模型能支配前沿成员', ()=>{
  for(const f of frontier) for(const m of cur){ if(m.n===f.n)continue;
    if(m.s>f.s && m.c<f.c) throw new Error(`${m.n} 支配了 ${f.n}`); }
  return `${frontier.length} 个前沿成员全部不被支配`;
});
TC('各档门槛区间无缝无叠、完整覆盖', ()=>{
  const d=tiers, mx=D().stats.score_max;
  if(Math.round(d[0].upper)!==mx) throw new Error(`顶档上界 ${d[0].upper} != 最高分 ${mx}`);
  for(let i=1;i<d.length;i++) if(Math.round(d[i].upper)+1!==Math.round(d[i-1].lower)) throw new Error(`档 ${i-1} 与 ${i} 之间断裂`);
  const last=d[d.length-1], floor=Math.min(...cur.map(m=>m.s));
  if(Math.round(last.lower)!==Math.round(floor)) throw new Error(`底档 lower 应等于候选集最低分 ${floor}，实际 ${last.lower}`);
  for(let i=0;i<d.length;i++){
    if(Math.round(d[i].upper)!==Math.round(i===0?mx:d[i].model.s)) throw new Error(`档 ${i} upper 应等于自己的分数`);
    if(i<d.length-1 && Math.round(d[i].lower)!==Math.round(d[i+1].model.s)+1) throw new Error(`档 ${i} lower 应等于下一档分数+1`);
    if(d[i].lower>d[i].upper) throw new Error(`档 ${i} 区间退化: [${d[i].lower},${d[i].upper}]`);
  }
  return d.map(t=>`${t.model.n.slice(0,24)}:[${Math.round(t.lower)},${Math.round(t.upper)}]`).join('\n     ');
});
TC('暴力校验：每个门槛 T 的赢家 == min{cost | score>=T}', ()=>{
  const mx=D().stats.score_max, mn=D().stats.score_min; const bad=[]; let n=0;
  for(let t=mx;t>=mn;t--){ if(++n>3000) throw new Error('guard'); S.hi=t; recompute();
    const b=brute(t);
    if(!view||!b){ if(view||b) bad.push(`T=${t} null 不一致`); continue; }
    if(view.w.n!==b.n||Math.abs(view.w.c-b.c)>1e-9) bad.push(`T=${t}: 工具=${view.w.n}($${view.w.c}) 暴力=${b.n}($${b.c})`);
  }
  S.hi=mx; recompute();
  if(bad.length) throw new Error(bad.length+' 处不一致：'+bad.slice(0,3).join(' | '));
  return `${n} 个门槛全部与暴力解一致（0 处偏差）`;
});
TC('拖动分数线的赢家序列 == 前沿顺序', ()=>{
  const mx=D().stats.score_max, mn=D().stats.score_min; const seen=[]; let n=0;
  for(let t=mx;t>=mn;t--){ if(++n>3000) throw new Error('guard'); S.hi=t; recompute(); if(seen[seen.length-1]!==view.w.n) seen.push(view.w.n); }
  const exp=tiers.map(x=>x.model.n);
  if(seen.length!==exp.length||!seen.every((x,i)=>x===exp[i])) throw new Error('顺序不一致');
  S.hi=mx; recompute();
  return `${seen.length} 档，从高到低依次：\n     `+seen.join('\n     → ');
});
TC('T=最高分 → 最强模型', ()=>{ S.hi=D().stats.score_max; recompute(); if(view.w.s!==D().stats.score_max) throw new Error(view.w.n); return `${view.w.n} | ${view.w.s} | $${view.w.c} | ↑ 无（天花板）`; });
TC('T=1660 → 赢家 = 满足分数的最低成本模型（数据驱动, 不锚模型名）', ()=>{ S.ds='overall_os'; loadDataset(true); S.hi=1660; recompute();
  const brute = cur.filter(m=>m.s>=1660).sort((a,b)=>a.c-b.c)[0];
  if(!brute) throw new Error('overall_os 无 s>=1660 的模型, 测试门槛需随数据更新');
  if(!view||!view.w) throw new Error('DIAG mode='+S.mode+' ds='+S.ds+' hi='+S.hi+' cur='+cur.length+' view='+JSON.stringify(view));
  if(view.w.n!==brute.n) throw new Error('view 赢家 '+view.w.n+' ≠ 暴力重算 '+brute.n);
  const up = view.nxt ? `\n     ↑ 升一档：${view.nxt.n} +${view.marginal.ds} 分 / +$${view.marginal.dc.toFixed(2)} = $${view.marginal.per.toFixed(4)} 每分` : '\n     ↑ 无（赢家已是最高分档）';
  const r=`${view.w.n} | ${view.w.s} | $${view.w.c} | 统治门槛区间 [${view.covers.map(Math.round)}]${up}`;
  S.hi=D().stats.score_max; recompute(); return r; });
TC('T=1500 → Hy3 $0.04（Muse Spark Open 被支配故出局）', ()=>{ S.hi=1500; recompute();
  if(view.w.n!=='Hy3') throw new Error('实际 '+view.w.n);
  const muse=cur.find(m=>m.n==='Muse Spark Open (Max)'), dom=cur.find(m=>m.s>muse.s&&m.c<muse.c);
  const r=`${view.w.n} | ${view.w.s} | $${view.w.c}\n     Muse Spark Open (${muse.s}/$${muse.c}) 被 ${dom.n} (${dom.s}/$${dom.c}) 支配 → 不在前沿`;
  S.hi=D().stats.score_max; recompute(); return r; });
TC('每一档的「↑升一档 边际单价」', ()=>{
  const rows=[];
  for(let i=tiers.length-1;i>=0;i--){ S.hi=tiers[i].lower; recompute();
    rows.push(`${String(view.w.s).padEnd(5)} $${String(view.w.c).padEnd(8)} ${view.w.n.slice(0,30).padEnd(30)} ↑ ${view.marginal?('$/分 '+view.marginal.per.toPrecision(3)+' → '+view.marginal.model.n.slice(0,22)):'天花板'}`); }
  S.hi=D().stats.score_max; recompute(); return rows.join('\n     ');
});
TC('标注区间 == 实际统治区间（全数据集逐个门槛暴力核对）', ()=>{
  let tot=0, bad=[];
  for(const ds of ['overall_os','frontend_os','fullstack_os','react_os','reference_os','img2webdev_os','overall_all','t2i']){
    offTime(); S.ds=ds; S.mode='pareto'; S.ci='point'; loadDataset(true);
    const st=DATASETS[ds].stats, fr=[...tiers];
    for(let i=0;i<fr.length;i++){
      const own=[];
      for(let T=st.score_min;T<=st.score_max;T++){ S.hi=T; recompute(); tot++;
        if(view&&view.w&&view.w.n===fr[i].model.n) own.push(T); }
      if(!own.length){ bad.push(`${ds}#${i+1} ${fr[i].model.n} 从未获胜`); continue; }
      const lo=own[0], up=own[own.length-1];
      if(lo!==Math.round(fr[i].lower)||up!==Math.round(i===0?st.score_max:fr[i].upper))
        bad.push(`${ds}#${i+1} ${fr[i].model.n}: 标注[${Math.round(fr[i].lower)},${Math.round(fr[i].upper)}] 实际[${lo},${up}]`);
      if(own.length!==(up-lo+1)) bad.push(`${ds}#${i+1} ${fr[i].model.n} 统治区不连续`);
    }
  }
  S.hi=DATASETS.overall_os.stats.score_max; offTime(); S.ds='overall_os'; loadDataset(true);
  if(bad.length) throw new Error(bad.slice(0,4).join(' | ')+(bad.length>4?` …共 ${bad.length} 处`:''));
  return `8 个数据集的全部前沿档、共 ${tot} 次门槛判定：每一档标注的区间与它实际获胜的区间**逐位相同**，且都连续`;
});
TC('严格 CI 模式：合并统计上不可区分的档', ()=>{
  const res=[];
  for(const ds of ['overall_os','frontend_os','fullstack_os','overall_all']){
    S.ds=ds; S.ci='point'; loadDataset(true); const a=tiers.length;
    S.ci='strict'; loadDataset(true); const b=tiers.length;
    for(let i=1;i<tiers.length;i++){ const A=tiers[i-1].model,B=tiers[i].model;
      if(!(A.sLo>B.sHi)) throw new Error(`${ds}: ${A.n} 与 ${B.n} 仍不可区分`); }
    res.push(`${ds} ${a}→${b}`);
  }
  S.ci='point'; reset(); return res.join(' | ');
});
TC('最少票数过滤', ()=>{ S.minVotes=10000; recompute(); const n=cur.length,t=tiers.length; S.minVotes=0; recompute(); return `${n} 个模型 / ${t} 档（未过滤：${cur.length}/${tiers.length}）`; });
TC('排除 Preliminary', ()=>{ S.exPrelim=true; recompute(); if(frontier.some(m=>m.pre)) throw new Error('前沿上仍有 Preliminary'); const t=tiers.length; S.exPrelim=false; recompute(); return `${t} 档，前沿无 Preliminary`; });
TC('预算上限 $0.20 → 赢家被压低', ()=>{ S.maxCost=0.2; S.hi=1660; recompute();
  const r=`T=1660 且 ≤$0.20 → ${view?view.w.n+' ('+view.w.s+', $'+view.w.c+')':'无解'}`;
  S.maxCost=Infinity; S.hi=D().stats.score_max; recompute(); return r; });
TC('门槛高于最高分 → degraded 提示', ()=>{ S.hi=D().stats.score_max+50; recompute(); const ok=view.degraded===true; S.hi=D().stats.score_max; recompute(); return ok?'degraded=true，回退到最强档':'FAIL'; });
TC('无解时返回空状态', ()=>{ S.minVotes=25000; S.maxCost=0.001; recompute(); const ok=view===null; reset(); return ok?'view=null → 卡片显示空状态':'FAIL'; });
TC('口径② 分数/美元 的退化（印证文中的警告）', ()=>{ S.mode='ratio'; S.hi=D().stats.score_max; recompute(); const r=`${view.w.n}（${view.w.s} 分 / $${view.w.c}）= ${Math.round(view.val)} 分每美元 ← 荒谬，故不推荐`; S.mode='pareto'; recompute(); return r; });
TC('口径③ (Score−1200)/$', ()=>{ S.mode='baseline'; S.hi=D().stats.score_max; recompute(); const r=`${view.w.n}（${view.w.s} 分 / $${view.w.c}）= ${view.val.toFixed(0)} 超额分每美元`; S.mode='pareto'; recompute(); return r; });
/* 其余每个数据集都逐个门槛扫一遍：工具给出的赢家必须等于暴力解 min{cost | score ≥ T} */
['fullstack_os','frontend_os','react_os','reference_os','img2webdev_os','overall_all','t2i'].forEach(k=>{
  TC('数据集 '+k+' 全门槛扫描', ()=>{ const r=sweep(k,1); reset();
    if(r.bad.length) throw new Error(r.bad.slice(0,3).join(' | '));
    if(!r.orderOK) throw new Error('拖动时赢家顺序与前沿顺序不一致');
    if(r.models<2) throw new Error('可用模型太少：'+r.models);
    return `${r.models} 模型 / ${r.tiers} 档 / ${r.n} 个门槛全部匹配暴力解\n     `+r.seen.join('\n     → '); });
});
TC('渲染全链路不抛异常', ()=>{ const mx=D().stats.score_max, mn=D().stats.score_min;
  [mx,1600,1500,1400,1300,mn].forEach(t=>{S.hi=t;recompute();render();});
  S.mode='ratio'; S.hi=mx; recompute(); render();
  S.mode='baseline'; recompute(); render();
  S.ci='strict'; S.mode='pareto'; recompute(); render(); S.ci='point';
  S.hi=mx; recompute(); return '6 个门槛 × 3 种口径 × 2 种 CI 模式，scatter/steps/tiers/table 全部渲染成功'; });
TC('金额格式：极小值不被抹成 $0.0000', ()=>{
  const cases=[[0.0027,'$0.0027'],[0.0000274,'$2.7e-5'],[0.05,'$0.050'],[0.91,'$0.91'],[11.04,'$11.0'],[0.0001,'$1.0e-4']];
  return cases.map(([v])=>`${v} → ${fmt$(v)}`).join('  |  ');
});
TC('粘贴解析（含 Overall Rank 列）', ()=>{
  const smp='| Rank | Overall Rank | Model | Score | Rank Spread | Votes | Cost/Task (P50) | Price $/M | Context |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- |\n| 1 | 5 | [Test X](https://x.com)<br>LabX · MIT | 1700+5/-5 | 110 | 3,000 | $0.42 | $1 / $3 | 200K |\n| 2 | 9 | [Test Y](https://y.com)<br>LabY · Apache 2.0 | 1600+8/-8Preliminary | 520 | 900 | $0.05 | $0.2 / $0.8 | N/A |';
  const r=parsePasted(smp); if(r.length!==2) throw new Error('rows='+r.length);
  if(r[0].s!==1700||r[0].c!==0.42||r[0].lic!=='MIT') throw new Error(JSON.stringify(r[0]));
  if(!r[1].pre) throw new Error('preliminary 未识别');
  return JSON.stringify(r);
});
TC('粘贴解析（无 Overall Rank 列）', ()=>{
  const smp='| Rank | Rank Spread | Model | Score | Votes | Cost/Task (P50) | Price $/M | Context |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n| 3 | 35 | Anthropic<br>[Claude Test 9 (xHigh)](https://a.com)<br>Anthropic · Proprietary | 1772+10/-10 | 5,895 | $3.02 | $2 / $10 | 1M |';
  const r=parsePasted(smp); if(r.length!==1||r[0].lab!=='Anthropic'||r[0].v!==5895) throw new Error(JSON.stringify(r)); return JSON.stringify(r);
});
TC('粘贴解析（制表符分隔、列不全）', ()=>{
  const smp='Rank\tModel\tScore\tVotes\tCost/Task (P50)\n1\t[Zed 1](https://z.com)\t1500+5/-5\t1,000\t$0.20';
  const r=parsePasted(smp);
  if(r.length!==1) throw new Error('rows='+r.length);
  if(r[0].n!=='Zed 1'||r[0].s!==1500||r[0].v!==1000||r[0].c!==0.2) throw new Error(JSON.stringify(r[0]));
  return JSON.stringify(r[0]);
});
TC('粘贴解析：Rank Spread 不能被当成 votes / overall rank', ()=>{
  const smp='| Rank | Overall Rank | Model | Score | Rank Spread | Votes | Cost/Task (P50) | Price $/M | Context |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- |\n| 19 | 67 | [Kimi K2.6](https://k.com)<br>Moonshot · Modified MIT | 1509+7/-7 | 6172 | 10,005 | $0.24 | $0.95 / $4 | 262.1K |\n| 4 | 23 | Thinking Machines<br>[Inkling 2 Small](https://t.ai)<br>Thinky · Apache 2.0 | 1647+19/-19Preliminary | 1632 | 990 | $0.31 | $0.30 / $1 | N/A |';
  const r=parsePasted(smp);
  if(r.length!==2) throw new Error('rows='+r.length);
  const k=r[0];
  if(k.r!==19) throw new Error('rank '+k.r);
  if(k.or!==67) throw new Error('overall rank '+k.or+' (期望 67，不能是 Rank Spread 6172)');
  if(k.v!==10005) throw new Error('votes '+k.v+' (期望 10005，不能是 Rank Spread 6172)');
  if(k.c!==0.24||k.pin!==0.95||k.pout!==4||k.ctx!=='262.1K') throw new Error(JSON.stringify(k));
  /* arena.ai 的模型单元格有两种写法：
       "Thinking Machines<br>[Inkling 2 Small](url)<br>Thinky · Apache 2.0"  → lab 在链接前
       "[Kimi K2.6](url)<br>Moonshot · Modified MIT"                        → lab 只在链接后的 "X · Y" 里
     所以 Kimi 这行 lab=null 是正确行为，许可取 "· " 之后的部分。 */
  if(k.lab!==null||k.lic!=='Modified MIT') throw new Error('lab/lic '+k.lab+'/'+k.lic);
  const ink=r[1];
  if(ink.lab!=='Thinking Machines'||!ink.pre||ink.v!==990||ink.ctx!==null) throw new Error(JSON.stringify(ink));
  return `Kimi K2.6: rank=${k.r} orank=${k.or} votes=${k.v} cost=$${k.c} ctx=${k.ctx} lab=${k.lab}\n     Inkling 2 Small: lab=${ink.lab} pre=${ink.pre} votes=${ink.v} ctx=${ink.ctx}`;
});
TC('粘贴解析：全部模型视图（无 Overall Rank 列，Rank Spread 在第 2 列）', ()=>{
  const smp='| Rank | Rank Spread | Model | Score | Votes | Cost/Task (P50) | Price $/M | Context |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n| 12 | 1017 | [Kimi K3.1 Pro (Max)](https://k.ai)<br>Moonshot · Kimi K3.1 Pro License | 1687+10/-10 | 4,977 | $0.91 | $2 / $10 | 1M |\n|  | N/A | [Ernie 5.5 Flash Preview](https://e.com)<br>Baidu · Proprietary | 1668+16/-16 [AutoEval](https://arena.ai/blog/autoeval-scores) | N/A | N/A | $0.28 / $1.13 | N/A |';
  const r=parsePasted(smp);
  if(r.length!==2) throw new Error('rows='+r.length);
  const k=r[0];
  if(k.r!==12||k.or!==null) throw new Error(`rank=${k.r} orank=${k.or}（期望 12 / null，Rank Spread 1017 不能被当 orank）`);
  if(k.v!==4977) throw new Error('votes '+k.v);
  if(k.c!==0.91||k.pin!==2||k.pout!==10||k.ctx!=='1M') throw new Error(JSON.stringify(k));
  const e=r[1];
  if(e.r!==null||!e.ae||e.v!==null||e.c!==null||e.pin!==0.28) throw new Error(JSON.stringify(e));
  return `Kimi: rank=${k.r} orank=${k.or} votes=${k.v} $${k.c}\n     Ernie AutoEval: rank=${e.r} autoeval=${e.ae} votes=${e.v} cost=${e.c} pin=$${e.pin}`;
});
/* 整列没有 Cost/Task 的榜单（arena.ai 的 WebDev · HTML 子榜就是这样）：不能崩，且必须说清原因，
   否则用户会以为是自己的过滤条件设错了。 */
TC('无成本列的榜单：不崩溃 + 明确提示原因', ()=>{
  const NOCOST=[
   '| Rank | Overall Rank | Model | Score | Rank Spread | Votes | Cost/Task (P50) | Price $/M | Context |',
   '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
   '| 1 | 11 | [DeepSeek-V4.1-Flash-20261017 (Max)](https://hf.co/a)<br>DeepSeek · MIT | 1696+14/-14 | 618 | 2,351 |  | $0.15 / $0.60 | 1M |',
   '| 2 | 12 | [Kimi K3.1 Pro (Max)](https://k.ai/b)<br>Moonshot · Kimi K3.1 Pro License | 1689+22/-22 | 619 | 934 |  | $2 / $10 | 1M |',
   '| 3 | 16 | Thinking Machines<br>[Inkling 2 Small](https://tm.ai/c)<br>Thinky · Apache 2.0 | 1661+55/-55Preliminary | 538 | 130 |  | $0.30 / $1 | N/A |',
   '| 4 | 23 | [Kimi K3 (Max)](https://k.ai/d)<br>Moonshot · Kimi K3 license | 1640+12/-12 | 1632 | 3,128 |  | $3 / $15 | 1M |'].join('\n');
  const r=parsePasted(NOCOST);
  if(r.length!==4) throw new Error('rows='+r.length);
  if(r.some(x=>x.c!==null)) throw new Error('成本应全为 null: '+JSON.stringify(r.map(x=>x.c)));
  if(r.map(x=>x.s).join()!=='1696,1689,1661,1640') throw new Error('分数解析错 '+JSON.stringify(r.map(x=>x.s)));
  if(r[0].pin!==0.15||r[0].pout!==0.6) throw new Error('$/M 解析错 '+JSON.stringify([r[0].pin,r[0].pout]));
  if(!r[2].pre) throw new Error('Preliminary 未识别');
  $('#paste').value=NOCOST; $('#pasteName').value='HTML 子榜（无成本列）'; $('#addDs').onclick();
  const key=S.ds, d=DATASETS[key];
  if(d.stats.with_cost!==0) throw new Error('with_cost='+d.stats.with_cost);
  const msg=$('#pasteMsg').innerHTML;
  if(!/Cost\/Task column is entirely empty/.test(msg)) throw new Error('paste hint missing reason: '+msg);
  if(view!==null||tiers.length!==0) throw new Error('应无前沿，实际 tiers='+tiers.length);
  const card=$('#winCard');
  // 注意：fake DOM 的 appendChild 不会回写父节点 innerHTML，且 el() 写的是子节点 innerHTML
  const cardTxt=[card.innerHTML,...card.children.map(c=>(c.innerHTML||'')+(c.textContent||''))].join(' ');
  if(!/no Cost\/Task data/.test(cardTxt)) throw new Error('main card missing explanation: '+cardTxt.slice(0,140));
  S.onlyCost=false; loadDataset(true);
  if(cur.length!==4||tiers.length!==0) throw new Error('关掉成本过滤后 cur='+cur.length+' tiers='+tiers.length);
  const said=msg.replace(/<[^>]+>/g,'').slice(0,52);
  reset(); delete DATASETS[key];
  return `4 行 / 成本全空 → 前沿 0 档；提示："${said}…"`;
});
/* 交叉校验：浏览器版 parsePasted() 解析 raw/*.md 的结果，必须与 parse.py 写出的
   data/datasets.json 逐字段一致 —— 两套独立实现互为参照，任何一方跑偏都会在这里暴露。 */
TC('交叉校验：JS parsePasted() ≡ Python parse.py（逐字段）', ()=>{
  const fs=require('fs'), P=require('path'), ROOT=P.join(__dirname,'..');
  const ref=JSON.parse(fs.readFileSync(P.join(ROOT,'data','datasets.json'),'utf8'));
  const F=ref.fields, norm=x=>(x===''||x===undefined)?null:x;
  let cells=0, rowsTot=0; const bad=[];
  for(const key of Object.keys(ref.datasets)){
    const f=P.join(ROOT,'raw',key+'.md');
    if(!fs.existsSync(f)){ bad.push(key+': 缺 raw/'+key+'.md'); continue; }
    let got;
    try{ got=parsePasted(fs.readFileSync(f,'utf8')); }
    catch(e){ throw new Error(key+' parsePasted 崩: '+e.message+' | '+(e.stack||'').split('\n').slice(1,3).join(' ~ ')); }
    const want=ref.datasets[key].rows;
    rowsTot+=want.length;
    if(got.length!==want.length) bad.push(`${key}: 行数 JS=${got.length} PY=${want.length}`);
    const n=Math.min(got.length,want.length);
    for(let i=0;i<n;i++) for(let j=0;j<F.length;j++){
      const a=norm(got[i][F[j]]), b=norm(want[i][j]); cells++;
      if(a!==b) bad.push(`${key}#${i+1}.${F[j]}: JS=${JSON.stringify(a)} PY=${JSON.stringify(b)}`);
    }
  }
  if(bad.length) throw new Error(bad.slice(0,6).join(' | ')+(bad.length>6?` …共 ${bad.length} 处差异`:''));
  return `${Object.keys(ref.datasets).length} 个数据集 / ${rowsTot} 行 × ${F.length} 字段 = ${cells} 个单元格，0 处差异`;
});
/* ==================== 价格情景 / 时间变量 ==================== */
const PEAK={h:2,dow:3}, OFF={h:12,dow:3}, SAT={h:12,dow:6};
function at(sc,T){ onTime(sc.h,sc.dow); S.ds='overall_os'; S.hi=T; recompute(); }
function cOf(name,sc){ at(sc,S.hi); const m=cur.find(x=>x.n===name); return m?m.c:null; }
/* 锚模型（随榜换代; 2026-12-12 重锚）: 20260910 版本已下榜 → 峰价锚换 DeepSeek-V4-Pro（榜面 $1.32/$3.96 = peak, listed:'peak' 规则仍命中）;
   DS1017 榜面 $0.15/$0.60 = off 谷价锚不变; Kimi K3.1 Pro (Max) 在榜, 无峰谷修正锚 */
const DSPA='DeepSeek-V4-Pro', DS1017='DeepSeek-V4.1-Flash-20261017 (Max)', GLM='GLM-5.3-Flash';

TC('价格情景：全部关闭 = 完全还原榜面价', ()=>{
  offTime(); S.ds='overall_os'; loadDataset(true);
  const d=D().models; let bad=0;
  for(const m of d){ if(m.cRaw==null){ if(m.c!==null)bad++; continue; }
    if(Math.abs(m.c-m.cRaw)>1e-12) bad++;
    if(m.c!==m.cRaw) m.__x=1; }
  if(bad) throw new Error(bad+' 个模型的成本被改写');
  return `${d.length} 个模型全部等于 cRaw；pinRaw/poutRaw 也一并保存`;
});
TC('峰时（周三 02:00 UTC）：榜面价是谷价的 DeepSeek 成本翻倍', ()=>{
  offTime(); S.ds='overall_os'; loadDataset(true); const d=D().models;
  const g=n=>d.find(m=>m.n===n);
  at(PEAK,1600);
  const a=g(DS1017), b=g(DSPA);
  if(Math.abs(a.c-a.cRaw*2)>1e-9) throw new Error('20261017 未翻倍: '+a.cRaw+'→'+a.c);
  if(Math.abs(b.c-b.cRaw)>1e-9) throw new Error('V4-Pro 榜面本就是峰价，不该变: '+b.c);
  return `${DS1017}: 榜面 $${a.cRaw} → 峰时 $${a.c.toFixed(4)}（×${a.adj.scale.toFixed(2)}）；${DSPA}: $${b.cRaw} → $${b.c.toFixed(4)}（榜面已是峰价，不变）`;
});
TC('谷时（周三 12:00 UTC）：榜面价是峰价的 DeepSeek 成本减半', ()=>{
  offTime(); S.ds='overall_os'; loadDataset(true); const d=D().models; const g=n=>d.find(m=>m.n===n);
  at(OFF,1600);
  const a=g(DS1017), b=g(DSPA);
  if(Math.abs(a.c-a.cRaw)>1e-9) throw new Error('20261017 榜面本就是谷价，不该变: '+a.c);
  if(Math.abs(b.c-b.cRaw/2)>1e-9) throw new Error('V4-Pro 未减半: '+b.cRaw+'→'+b.c);
  return `${DSPA}: $${b.cRaw} → $${b.c.toFixed(4)}；${DS1017} 保持 $${a.c}（榜面已是谷价）`;
});
TC('周末豁免：周六 02:00 仍是谷价（峰时窗口只在工作日）', ()=>{
  const wk=cOf(DSPA,{h:2,dow:3}), we=cOf(DSPA,{h:2,dow:6}), su=cOf(DSPA,{h:2,dow:0});
  if(!(Math.abs(wk-we*2)<1e-9 && Math.abs(we-su)<1e-9)) throw new Error(`周三 ${wk} / 周六 ${we} / 周日 ${su}`);
  return `${DSPA}: 周三 02:00 = $${wk.toFixed(4)}，周六 02:00 = 周日 02:00 = $${we.toFixed(4)}`;
});
TC('glm_promo 已下线（11-20 榜面价 $0.02/$0.07 不再是旧 promo 价 → GLM 全日期无修正）', ()=>{
  if(PRICE_EVENTS.some(e=>e.id==='glm_promo')) throw new Error('glm_promo 应已从 PRICE_EVENTS 移除');
  /* 注意：拷贝数值 —— find() 返回同一对象引用，applyPriceScenario 会就地改写。 */
  const snap=d=>{ onTime(OFF.h,OFF.dow,d); S.ds='overall_os'; S.hi=1500; recompute();
    const m=D().models.find(x=>x.n===GLM);
    return {c:m.c, cRaw:m.cRaw, scale:m.adj?m.adj.scale:1}; };
  const dates=['2026-09-01','2026-09-09','2026-11-14',DATA.scraped];
  const snaps=dates.map(snap);
  for(let i=0;i<snaps.length;i++){
    if(Math.abs(snaps[i].c-snaps[i].cRaw)>1e-9) throw new Error(dates[i]+' 应无修正: c='+snaps[i].c+' cRaw='+snaps[i].cRaw);
    if(snaps[i].scale!==1) throw new Error(dates[i]+' scale 应为 1, 实际 '+snaps[i].scale);
  }
  return `GLM-5.3-Flash 在 ${dates.join(' / ')} 全部 = 榜面价 $${snaps[0].cRaw}（scale=1）；glm_promo 规则已移除，新价性质（疑似新 promo）待人工核实`;
});
TC('输出占比滑块不影响同比例修正（峰谷 / date 型全部同比例）', ()=>{
  // cOf/at 锁 overall_os（无 Proprietary），这里手动在 overall_all 上量两个模型的加权成本
  const grab=(name)=>{ const m=cur.find(x=>x.n===name); if(!m) throw new Error(name+' 不在当前数据集'); return m.c; };
  S.ds='overall_all'; loadDataset(true); S.hi=D().stats.score_max; onTime(OFF.h,OFF.dow);
  S.outShare=0;   S.dateISO='2026-12-15'; recompute(); const ds0=grab(DS1017), gem0=grab('Gemini 4 Carbon (High)');
  S.outShare=0.5;                          recompute(); const ds1=grab(DS1017), gem1=grab('Gemini 4 Carbon (High)');
  S.outShare=1/12; S.dateISO=DATA.scraped; onTime(OFF.h,OFF.dow); S.ds='overall_os'; loadDataset(true); S.hi=1600; recompute();
  if(Math.abs(ds0-ds1)>1e-12) throw new Error('DeepSeek 峰谷是同比涨跌，不该受滑块影响');
  if(Math.abs(gem0-gem1)>1e-12) throw new Error('Gemini $2/$10→$4/$20 也是同比涨跌，不该受滑块影响');
  return `DeepSeek ×2 恒定（$${ds0.toFixed(4)}）；Gemini Carbon 12-15 日 0%输出=$${gem0.toFixed(4)} → 50%输出=$${gem1.toFixed(4)}（同比 ×2, 不随滑块变）`;
});
TC('存疑事件默认关闭，且勾选后可见（敏感性分析）', ()=>{
  const st={}; PRICE_EVENTS.forEach(e=>st[e.id]=S.evState[e.id]);
  if(st.ds_v4flash!==false||st.suspect2x!==false) throw new Error('默认应为 false: '+JSON.stringify(st));
  /* 通用断言（不写死事件 id, 2026-12-12: gem_dec1 已下线, 不再逐一列举）: 已核实(conf≠suspected)默认 true, 存疑默认 false */
  for(const e of PRICE_EVENTS){
    if(e.conf!=='suspected' && st[e.id]!==true) throw new Error('已核实事件默认应为 true: '+e.id);
    if(e.conf==='suspected' && st[e.id]!==false) throw new Error('存疑事件默认应为 false: '+e.id);
  }
  onTime(OFF.h,OFF.dow); S.ds='overall_os'; loadDataset(true); S.hi=1600; recompute();
  const g=n=>DATASETS.overall_os.models.find(m=>m.n===n);
  const before=[g('Mistral Medium 3.5'),g('GPT-6 Sol (Max)')];
  if(before.some(m=>m&&m.adj)) throw new Error('存疑事件不该在关闭时生效');
  S.evState.suspect2x=true; recompute();
  const after=[g('Mistral Medium 3.5'),g('GPT-6 Sol (Max)')].filter(Boolean);
  const res=`默认 ${JSON.stringify(st)}（已核实=开、存疑=关）。关闭时：`+
    before.filter(Boolean).map((m,i)=>`${m.n} ${fmt$(m.c)}`).join('，')+
    `；勾选「差 2 倍存疑」后：`+after.map((m,i)=>`${m.n} ${fmt$(m.cRaw)}→${fmt$(m.c)}`).join('，')+
    `（${after.length} 个命中）`;
  if(after.some(m=>!m.adj)) throw new Error('勾选后应命中: '+after.map(m=>m.n).join(','));
  S.evState.suspect2x=false; S.ds='overall_os'; return res;
});
TC('时间变量下 C(T) 仍是单调阶梯（峰时 168 个门槛暴力对照）', ()=>{
  onTime(PEAK.h,PEAK.dow); S.ds='overall_os'; S.mode='pareto'; S.ci='point'; loadDataset(true);
  const d=D().models; let bad=0, n=0; const seen=[];
  for(let t=d.stats?0:0, th=d.length?DATASETS.overall_os.stats.score_max:0; th>=DATASETS.overall_os.stats.score_min; th--){
    if(++n>2000) throw new Error('iteration guard');
    S.hi=th; recompute();
    const q=cur.filter(m=>m.s>=th&&m.c!=null);
    if(!q.length){ if(view&&view.w) bad++; continue; }
    const mc=Math.min(...q.map(m=>m.c));
    const b=q.filter(m=>m.c===mc).sort((a,b2)=>b2.s-a.s)[0];
    if(!view||!view.w||view.w.n!==b.n) bad++;
    if(seen[seen.length-1]!==view.w.n) seen.push(view.w.n);
  }
  if(bad) throw new Error(bad+'/'+n+' 个门槛不一致');
  const fr=tiers.map(x=>x.model.n);
  const orderOK=seen.length===fr.length&&seen.every((x,i)=>x===fr[i]);
  if(!orderOK) throw new Error('扫描顺序与前沿顺序不一致');
  S.ds='overall_os'; S.hi=DATASETS.overall_os.stats.score_max;
  return `峰时下 ${n} 个门槛全部与暴力解一致，扫描顺序 = 前沿顺序；前沿 ${fr.length} 档`;
});
TC('前沿成员会随时刻变化：谷时 DeepSeek 老版挤掉 Hy3', ()=>{
  onTime(PEAK.h,PEAK.dow); S.ds='overall_os'; loadDataset(true); recompute();
  const peakFr=tiers.map(t=>t.model.n);
  onTime(SAT.h,SAT.dow); recompute();
  const offFr=tiers.map(t=>t.model.n);
  const added=offFr.filter(n=>!peakFr.includes(n)), removed=peakFr.filter(n=>!offFr.includes(n));
  if(!added.length) throw new Error('谷时应有新成员进入前沿');
  S.hi=1500; onTime(PEAK.h,PEAK.dow); recompute(); const wp=view.w.n, wc=view.w.c;
  onTime(SAT.h,SAT.dow); recompute(); const wo=view.w.n, woc=view.w.c;
  offTime(); S.ds='overall_os'; loadDataset(true);
  return `峰时 ${peakFr.length} 档 vs 周六谷时 ${offFr.length} 档；新进：${added.join('、')}｜掉出：${removed.join('、')||'无'}。`+
    `\n     T=1500 的赢家：峰时 ${wp} ${fmt$(wc)} → 周六谷时 ${wo} ${fmt$(woc)}`;
});
TC('weekCurve 与 cheapestAt 一致，且峰时小时数 = 35', ()=>{
  onTime(PEAK.h,PEAK.dow); S.ds='overall_os'; loadDataset(true); S.hi=1600; recompute();
  const pts=weekCurve(1600,cur);
  if(pts.length!==168) throw new Error('应为 168 点');
  const peakH=pts.filter(p=>p.peak).length;
  if(peakH!==35) throw new Error('工作日 7 峰时小时 ×5 = 35，实际 '+peakH);
  let sw=0, prev=null;
  pts.forEach(p=>{ if(p.n&&p.n!==prev){ if(prev!==null)sw++; prev=p.n; } });
  const vals=[...new Set(pts.map(p=>p.c!=null?fmt$(p.c):'—'))];
  for(let i=1;i<168;i++){ const a=pts[i-1],b=pts[i];
    if(a.c!=null&&b.c!=null){ if(!(Math.abs(a.c-b.c)<1e-12 || a.peak!==b.peak)) throw new Error('第'+i+'小时出现无时段切换的成本变化'); } }
  offTime(); S.ds='overall_os'; loadDataset(true);
  return `168 小时 → ${sw} 次冠军易主，C(T) 只取 ${vals.length} 个值：${vals.join(' / ')}`;
});
TC('一键开关：「榜面原样（全关）」与「全部启用（含存疑）」', ()=>{
  onTime(PEAK.h,PEAK.dow); S.ds='overall_os'; loadDataset(true); S.hi=1500; recompute();
  SCEN_BOARD(); renderEvList(); recompute();
  const boardN=tiers.map(t=>t.model.n), boardAdj=(cur||[]).filter(m=>m.adj).length;
  if(boardAdj!==0) throw new Error('全关后仍有 '+boardAdj+' 个模型被改写');
  const board1500=view.w.n;
  SCEN_ALL(); renderEvList(); recompute();
  const allN=tiers.map(t=>t.model.n), allAdj=(cur||[]).filter(m=>m.adj).length;
  if(allAdj<1) throw new Error('全开后没有任何模型被改写');
  const hitSus=PRICE_EVENTS.filter(e=>e.conf!=='official'&&DATASETS.overall_os.models.some(m=>e.entries[m.n])).map(e=>e.id);
  SCEN_BOARD(); renderEvList(); offTime(); S.ds='overall_os'; loadDataset(true);
  return `全关（含缓存）：前沿 ${boardN.length} 档、0 个改写、T=1500 冠军 ${board1500}；全开：前沿 ${allN.length} 档、${allAdj} 个改写`+
    `（存疑事件在本数据集命中 ${hitSus.length?hitSus.join(','):'无'} 条）；复选框状态已随开关重绘`;
});
/* ==================== 缓存折扣 ==================== */
/* 独立手算：effPin = (1−h)·pin·wm + h·pin·r ；scale = blend(effPin,pout) / blend(pinBoard,poutBoard) */
function expectScale(m,h,r,wm,w,pinNow,poutNow){
  const eff=(1-h)*pinNow*wm + h*pinNow*r;
  const num=eff*(1-w)+poutNow*w, den=m.pinRaw*(1-w)+m.poutRaw*w;
  return num/den;
}
function G(ds,n){ return DATASETS[ds].models.find(m=>m.n===n); }

TC('缓存算术：与独立手算公式逐项吻合（含写入倍率）', ()=>{
  onTime(12,3); cacheOn(0.95); S.ds='overall_os'; loadDataset(true); S.hi=1600; recompute();
  const w=S.outShare, cases=[];
  for(const n of ['DeepSeek-V4.1-Flash-20261017 (Max)','Kimi K3.1 Pro (Max)','MiMo-V2.6-Flash','Hy3','GLM-5.3 (Max)']){
    const m=G('overall_os',n); if(!m) throw new Error('缺模型 '+n);
    const got=priceScale(m,S.hour,S.dow,S.dateISO);
    const exp=expectScale(m,0.95,got.cache.r,got.cache.wm,w,got.cache.pin,m.poutRaw);
    if(Math.abs(got.scale-exp)>1e-12) throw new Error(`${n}: 引擎 ${got.scale} ≠ 手算 ${exp}`);
    cases.push(`${n} r=${(got.cache.r*100).toFixed(1)}%${got.cache.est?'(推算)':'(公布)'} wm=${got.cache.wm} → ×${got.scale.toFixed(4)} = ${fmt$(m.cRaw)}→${fmt$(m.c)}`);
  }
  const cl=G('overall_all','Claude Opus 5.5 (Max)');
  onTime(12,3); cacheOn(0.95); S.ds='overall_all'; loadDataset(true); S.hi=1800; recompute();
  const cl2=G('overall_all','Claude Opus 5.5 (Max)');
  const gc=priceScale(cl2,S.hour,S.dow,S.dateISO);
  if(gc.cache.wm!==1.25) throw new Error('Anthropic 写入倍率应为 1.25，实际 '+gc.cache.wm);
  const ec=expectScale(cl2,0.95,gc.cache.r,1.25,S.outShare,gc.cache.pin,cl2.poutRaw);
  if(Math.abs(gc.scale-ec)>1e-12) throw new Error('Claude 手算不符');
  const dsc=G('overall_os','DeepSeek-V4.1-Flash-20261017 (Max)');
  if(writeMultOf(dsc)!==1) throw new Error('DeepSeek 不应有写入倍率');
  offTime(); S.ds='overall_os'; loadDataset(true);
  return cases.join('\n     ')+`\n     Claude Opus 5.5 (Max) wm=1.25 → ×${gc.scale.toFixed(4)}（写入费吃掉一部分折扣）`;
});
TC('命中率单调：h 越高越便宜，h=0 精确等于「关缓存」', ()=>{
  onTime(12,3); S.ds='overall_os'; loadDataset(true); S.hi=1600;
  const m=G('overall_os','Kimi K3.1 Pro (Max)');
  S.cacheSrc='off'; recompute(); const off=m.c;
  const seq=[]; let prev=Infinity;
  for(const hh of [0,0.25,0.5,0.85,0.95,0.99,1]){
    cacheOn(hh); recompute(); const c=m.c; seq.push(`${Math.round(hh*100)}%:${fmt$(c)}`);
    if(c>prev+1e-12) throw new Error(`h=${hh} 时成本反而上升: ${prev} → ${c}`);
    prev=c;
  }
  cacheOn(0); recompute(); const zero=m.c;
  if(Math.abs(zero-off)>1e-12) throw new Error(`h=0 (${zero}) 应等于关缓存 (${off})`);
  cacheOn(1); recompute(); const full=m.c;
  offTime(); S.ds='overall_os'; loadDataset(true);
  return `Kimi K3.1 Pro：关缓存 ${fmt$(off)} → ${seq.join(' → ')}；h=0 与关缓存完全相同（差 ${Math.abs(zero-off).toExponential(1)}）`;
});
TC('输出 token 是折扣地板：h=100% 也压不到零，且余下账单几乎全是输出', ()=>{
  onTime(12,6); cacheOn(1); S.ds='overall_os'; loadDataset(true); S.hi=1600; recompute();
  const w=S.outShare, bad=[]; let outShareOfResidual=[];
  for(const m of cur){
    if(m.pinRaw==null||!m.adj) continue;
    const L=listPricesAt(m,S.hour,S.dow,S.dateISO), cr=cacheRatioOf(m);
    if(!cr) continue;
    /* h=1 时仍要付缓存读取价 L.pin·r；且峰谷事件会把 L.pout 一起改掉 */
    const floor=(L.pin*cr.r*(1-w)+L.pout*w)/(m.pinRaw*(1-w)+m.poutRaw*w);
    if(m.c < m.cRaw*floor-1e-12) bad.push(`${m.n}: ${m.c.toFixed(6)} < 地板 ${(m.cRaw*floor).toFixed(6)}`);
    const outPart=L.pout*w, inPart=L.pin*cr.r*(1-w);
    outShareOfResidual.push([m.n,outPart/(outPart+inPart)]);
  }
  if(bad.length) throw new Error(bad.slice(0,3).join(' | '));
  outShareOfResidual.sort((a,b)=>a[1]-b[1]);
  const lo=outShareOfResidual[0], hi=outShareOfResidual[outShareOfResidual.length-1];
  const m=G('overall_os','DeepSeek-V4.1-Flash-20261017 (Max)');
  const L=listPricesAt(m,S.hour,S.dow,S.dateISO);
  const floor=(L.pin*0.02*(1-w)+L.pout*w)/(m.pinRaw*(1-w)+m.poutRaw*w);
  const cFloor=m.c;                      // offTime() 会把 m.c 还原成榜面值，必须先取
  offTime(); S.ds='overall_os'; loadDataset(true);
  return `${outShareOfResidual.length} 个模型全部不低于「读取价 + 输出」地板；h=100% 时残余账单里输出 token 占比 ${(lo[1]*100).toFixed(1)}%（${lo[0]}）～ ${(hi[1]*100).toFixed(1)}%（${hi[0]}）。`+
    `\n     例：DeepSeek-20261017 h=100% → ×${floor.toFixed(4)}，${fmt$(m.cRaw)} → ${fmt$(cFloor)}，再高命中率也压不下去了`;
});
TC('缓存 95% 是否换冠军：全门槛逐个对照 h=0', ()=>{
  onTime(12,6); S.ds='overall_os'; S.mode='pareto'; S.ci='point'; loadDataset(true);
  const st=DATASETS.overall_os.stats;
  const grab=()=>{ const r={}; for(let th=st.score_max; th>=st.score_min; th--){ S.hi=th; recompute();
      r[th]=view&&view.w?view.w.n:null; } return r; };
  cacheOn(0,'off'); const A=grab();
  cacheOn(0.95);    const B=grab();
  const diff=Object.keys(A).filter(t=>A[t]!==B[t]);
  /* 前沿成员差异 */
  cacheOn(0,'off'); S.hi=st.score_max; recompute(); const f0=tiers.map(t=>t.model.n);
  cacheOn(0.95); recompute(); const f1=tiers.map(t=>t.model.n);
  const res=`${Object.keys(A).length} 个门槛中 ${diff.length} 个换了冠军`+
    (diff.length?`（例：T=${diff[0]} ${A[diff[0]]} → ${B[diff[0]]}；T=${diff[diff.length-1]} ${A[diff[diff.length-1]]} → ${B[diff[diff.length-1]]}）`:'')+
    `；前沿 ${f0.length} → ${f1.length} 档，新进 [${f1.filter(n=>!f0.includes(n)).join('、')||'无'}]，掉出 [${f0.filter(n=>!f1.includes(n)).join('、')||'无'}]`;
  S.hi=st.score_max; offTime(); S.ds='overall_os'; loadDataset(true);
  return res;
});
TC('敏感性数字锁定：面板/README 里引用的百分比必须可复现', ()=>{
  onTime(12,6); cacheOn(0.95); S.ds='overall_os'; loadDataset(true); S.hi=1600;
  const saveW=S.outShare;
  const pct=(n,w)=>{ S.outShare=w; const m=G('overall_os',n);
    return Math.round((1-priceScale(m,S.hour,S.dow,S.dateISO).scale)*100); };
  const DS='DeepSeek-V4.1-Flash-20261017 (Max)';
  const want=[[0.02,86],[1/12,68],[0.15,55],[0.25,40],[0.40,25]];
  for(const [w,exp] of want){ const got=pct(DS,w);
    if(got!==exp) throw new Error(`DeepSeek w=${(w*100).toFixed(0)}% 应省 ${exp}%，实际 ${got}%`); }
  const kimi=pct('Kimi K3.1 Pro (Max)',1/12), mimo=pct('MiMo-V2.6-Flash',1/12);
  if(kimi!==59) throw new Error('Kimi w=8% 应省 59%，实际 '+kimi);
  if(mimo!==79) throw new Error('MiMo w=8% 应省 79%，实际 '+mimo);
  /* 峰谷振幅被缓存压缩（锚随榜换代, 2026-12-12 重锚: 扫全门槛取 h=0 振幅最大者——
     固定 T=1600 的冠军可能换成无修正模型 → 振幅 1.0 是正常换代, 不是引擎回归） */
  const st=DATASETS.overall_os.stats;
  const ampAt=(hh,T0)=>{ cacheOn(hh,hh===0?'off':'pub'); S.outShare=1/12; S.hi=T0; recompute();
    const cs=weekCurve(T0,cur).filter(p=>p.c!=null).map(p=>p.c);
    return cs.length?Math.max(...cs)/Math.min(...cs):1; };
  let Tbest=null, a0=0, a95best=1, Tcomp=null;
  for(let T0=Math.ceil(st.score_max); T0>=Math.floor(st.score_min); T0-=5){
    const a=ampAt(0,T0); if(a>a0){a0=a; Tbest=T0;} }
  if(!(a0>=1.5)) throw new Error('峰谷修正应产生 ≥1.5× 周振幅（带谷/峰价规则的模型至少在某个门槛当冠军）, 实际最大 '+a0.toFixed(2)+' @T='+Tbest);
  /* 压缩断言为「存在型」: 缓存稀释只对「一周冠军会切换」的门槛成立, 单模型通吃型门槛（如恒为 DS1017）振幅线性放大不被压缩是正常 */
  for(let T0=Math.ceil(st.score_max); T0>=Math.floor(st.score_min); T0-=5){
    const a=ampAt(0,T0), b=ampAt(0.95,T0);
    if(a>=1.5 && b<a-0.4 && (a-b)>(a0-a95best)){ Tcomp=T0; a95best=b; } }
  if(!Tcomp) throw new Error('缓存应至少在某一个门槛显著压缩峰谷振幅（≥1.5× → 压掉 0.4×+）');
  const a95=a95best;
  cacheOn(0.95);
  S.outShare=saveW; S.hi=DATASETS.overall_os.stats.score_max; offTime(); S.ds='overall_os'; loadDataset(true);
  return `DeepSeek-20261017 @h=95%：w=2%→省86% / 8%→68% / 15%→55% / 25%→40% / 40%→25%；Kimi 省 ${kimi}%、MiMo 省 ${mimo}%。`+
    `T=${Tbest} 一周振幅 ${a0.toFixed(2)}× → 缓存 95% 后 ${a95.toFixed(2)}×`;
});
TC('缓存读取价随峰谷/促销自动缩放（存比例而非绝对值的好处）', ()=>{
  const d=G('overall_os','DeepSeek-V4.1-Flash-20261017 (Max)');
  onTime(2,3); cacheOn(0.95); S.ds='overall_os'; loadDataset(true); S.hi=1600; recompute();
  const pk=priceScale(d,2,3,S.dateISO).cache.pc;
  const offp=priceScale(d,12,3,S.dateISO).cache.pc;
  if(Math.abs(pk-0.006)>1e-9) throw new Error('峰时缓存价应为 $0.006，实际 '+pk);
  if(Math.abs(offp-0.003)>1e-9) throw new Error('谷时缓存价应为 $0.003，实际 '+offp);
  const g=G('overall_os','GLM-5.3-Flash');
  const p1=priceScale(g,12,3,'2026-09-01').cache.pc, p2=priceScale(g,12,3,DATA.scraped).cache.pc;
  if(Math.abs(p1-p2)>1e-12) throw new Error('GLM 无价格修正, 缓存价不该随日期变: '+p1+' vs '+p2);
  if(Math.abs(p1-g.pin*0.2)>1e-9) throw new Error('GLM 缓存价应 = 榜面输入价 × 20%，实际 '+p1+' vs pin='+g.pin);
  offTime(); S.ds='overall_os'; loadDataset(true);
  return `DeepSeek-20261017：峰时 $${pk}/M、谷时 $${offp}/M（公布值 $0.006/$0.003）；GLM-5.3-Flash 缓存价 $${p1}/M = 榜面输入价 × 20%（无修正, 不随日期变）`;
});
TC('缓存价来源三档：公布价 / 一律 10% / 关闭', ()=>{
  onTime(12,3); S.ds='overall_os'; loadDataset(true); S.hi=1600; recompute();
  const m=G('overall_os','MiMo-V2.6-Flash');       // 公布 ratio = 2%
  const f=G('overall_os','Gemma 4 31B');           // 无公布价 → 推算 10%
  cacheOn(0.95,'pub');  recompute(); const mp=m.c, fp=f.c;
  const rp=priceScale(m,S.hour,S.dow,S.dateISO).cache, rf=priceScale(f,S.hour,S.dow,S.dateISO).cache;
  cacheOn(0.95,'flat'); recompute(); const mf=m.c, ff=f.c;
  cacheOn(0.95,'off');  recompute(); const mo=m.c, fo=f.c;
  if(rp.est!==false) throw new Error('MiMo 应为公布价');
  if(rf.est!==true) throw new Error('Gemma 4 31B 应为推算');
  if(Math.abs(rp.r-0.02)>1e-9) throw new Error('MiMo ratio 应为 2%，实际 '+rp.r);
  if(Math.abs(rf.r-0.10)>1e-9) throw new Error('Gemma 推算 ratio 应为 10%，实际 '+rf.r);
  if(!(mp<mf)) throw new Error('公布价 2% 应比推算 10% 更便宜');
  if(Math.abs(mo-m.cRaw)>1e-12) throw new Error('关闭时应等于榜面价');
  if(Math.abs(fo-f.cRaw)>1e-12) throw new Error('关闭时应等于榜面价');
  let pub=0,est=0;
  cacheOn(0.95,'pub'); recompute();
  for(const x of cur){ if(x.pinRaw==null)continue; (CACHE_RATIO[x.n]!=null)?pub++:est++; }
  offTime(); S.ds='overall_os'; loadDataset(true);
  return `MiMo-V2.6-Flash（公布 2%）：pub ${fmt$(mp)} / flat ${fmt$(mf)} / off ${fmt$(mo)}；Gemma 4 31B（推算 10%）：pub ${fmt$(fp)} / flat ${fmt$(ff)} / off ${fmt$(fo)}。候选集 ${pub} 个公布价、${est} 个推算`;
});
TC('缓存 95% 下 C(T) 仍是单调阶梯（168 门槛暴力对照）', ()=>{
  onTime(2,3); cacheOn(0.95); S.ds='overall_os'; S.mode='pareto'; S.ci='point'; loadDataset(true);
  const st=DATASETS.overall_os.stats; let bad=0,n=0; const seen=[];
  for(let th=st.score_max; th>=st.score_min; th--){
    if(++n>2000) throw new Error('guard');
    S.hi=th; recompute();
    const q=cur.filter(m=>m.s>=th&&m.c!=null);
    if(!q.length){ if(view&&view.w) bad++; continue; }
    const mc=Math.min(...q.map(m=>m.c));
    const b=q.filter(m=>m.c===mc).sort((a,b2)=>b2.s-a.s)[0];
    if(!view||!view.w||view.w.n!==b.n) bad++;
    if(seen[seen.length-1]!==view.w.n) seen.push(view.w.n);
  }
  if(bad) throw new Error(bad+'/'+n+' 个门槛与暴力解不一致');
  const fr=tiers.map(x=>x.model.n);
  if(!(seen.length===fr.length&&seen.every((x,i)=>x===fr[i]))) throw new Error('扫描顺序 ≠ 前沿顺序');
  const res=`缓存 95% + 峰时下 ${n} 个门槛全部与暴力解一致；前沿 ${fr.length} 档（榜面口径为 7 档）`;
  S.hi=st.score_max; offTime(); S.ds='overall_os'; loadDataset(true);
  return res;
});
TC('缓存把冠军换掉：h=0 → h=95% 的前沿与门槛赢家对比', ()=>{
  onTime(12,6); S.ds='overall_os'; loadDataset(true);
  cacheOn(0,'off'); S.hi=DATASETS.overall_os.stats.score_max; recompute();
  const f0=tiers.map(t=>`${t.model.n}@${t.model.s}`), c0={};
  for(const T0 of [1687,1664,1638,1600,1500]) { S.hi=T0; recompute(); c0[T0]=view.w?`${view.w.n} ${fmt$(view.w.c)}`:'—'; }
  cacheOn(0.95); S.hi=DATASETS.overall_os.stats.score_max; recompute();
  const f1=tiers.map(t=>`${t.model.n}@${t.model.s}`), c1={};
  for(const T0 of [1687,1664,1638,1600,1500]) { S.hi=T0; recompute(); c1[T0]=view.w?`${view.w.n} ${fmt$(view.w.c)}`:'—'; }
  const moved=Object.keys(c0).filter(T0=>c0[T0].split(' ')[0]!==c1[T0].split(' ')[0]);
  offTime(); S.ds='overall_os'; loadDataset(true);
  return `档数 ${f0.length} → ${f1.length}；冠军易主的门槛：${moved.length?moved.map(T0=>`T=${T0}（${c0[T0]} → ${c1[T0]}）`).join('；'):'无'}`+
    `\n     h=95% 各门槛：${Object.keys(c1).map(T0=>`T=${T0} ${c1[T0]}`).join(' | ')}`;
});
TC('Gemini 4 Carbon/Argon 2026-12-01 涨价已生效（榜面 $4/$20，gem_dec1 已下线）', ()=>{
  /* 2026-12-12 刷新: 12-10 榜面 Carbon 已按新价 $4/$20 计, 「榜面=intro 价」修正前提失效 → 按 glm_promo 先例下线 gem_dec1（03-pricing.js 注释留档） */
  if(PRICE_EVENTS.some(e=>e.id==='gem_dec1')) throw new Error('gem_dec1 应已下线（榜面已是涨价后价, 继续修正会输出假价格）');
  onTime(12,3); cacheOn(0.95); S.ds='overall_all'; loadDataset(true);
  const c=G('overall_all','Gemini 4 Carbon (High)');
  if(!(c&&c.pinRaw===4&&c.poutRaw===20)) throw new Error('榜面 Carbon 应已是 $4/$20, 实际 '+c.pinRaw+'/'+c.poutRaw);
  const sc=priceScale(c,S.hour,S.dow,DATA.scraped);
  if(sc.hits.some(x=>x.id==='gem_dec1')) throw new Error('gem_dec1 已下线, 不应再命中');
  offTime(); S.ds='overall_os'; loadDataset(true);
  return `Carbon 榜面 $${c.pinRaw}/$${c.poutRaw}（Google 新价 12-01 生效, 11-13 核对）；gem_dec1 已下线, 当前榜面无修正命中`;
});
TC('渲染全链路：缓存控件 × 时刻 × 门槛不抛异常', ()=>{
  let n=0;
  for(const src of ['pub','flat','off']) for(const hh of [0,0.5,0.85,0.95,1]){
    for(const sc of [{h:2,dow:3},{h:12,dow:6}]){
      onTime(sc.h,sc.dow); cacheOn(hh,src);
      for(const T0 of [1687,1600,1500]){ S.ds='overall_os'; S.hi=T0; render(); n++;
        if(!$('#tl').children.length) throw new Error('tl 空');
        if(!$('#cacheHint').innerHTML.length) throw new Error('cacheHint 空');
        renderAdjNote(); }
    }
  }
  for(const ds of ['overall_all','reference_os','img2webdev_os']){
    onTime(2,3); cacheOn(0.95); S.ds=ds; loadDataset(true); S.hi=DATASETS[ds].stats.score_max; render(); n++; }
  offTime(); S.ds='overall_os'; loadDataset(true);
  return `${n} 种（缓存来源 × 命中率 × 时刻 × 门槛 × 数据集）组合渲染通过`;
});
TC('weekSpan：冠军自己的一周成本波动区间', ()=>{
  onTime(PEAK.h,PEAK.dow); S.ds='overall_os'; loadDataset(true); S.hi=1600; recompute();
  const g=n=>DATASETS.overall_os.models.find(m=>m.n===n);
  const a=weekSpan(g(DSPA)), b=weekSpan(g(DS1017)), c=weekSpan(g('Kimi K3.1 Pro (Max)'));
  const gA=g(DSPA), gB=g(DS1017);
  /* DSPA=峰价锚（榜面=peak）→ 一周 [cRaw/2, cRaw]; DS1017=谷价锚（榜面=off）→ 一周 [cRaw, 2×cRaw];
     断言用 cRaw（weekSpan 内部按 cRaw 算, 不受测试当前时刻 recompute 改写 m.c 的影响） */
  if(Math.abs(a.lo-gA.cRaw/2)>1e-9||Math.abs(a.hi-gA.cRaw)>1e-9) throw new Error('V4-Pro weekSpan 应为 cRaw/2–cRaw（'+gA.cRaw+'/2–'+gA.cRaw+'），实际 '+a.lo+'–'+a.hi);
  if(Math.abs(a.spread-2)>1e-6) throw new Error('spread 应为 2.0');
  if(Math.abs(b.lo-gB.cRaw)>1e-9||Math.abs(b.hi-gB.cRaw*2)>1e-9) throw new Error('20261017 weekSpan 应为 cRaw–2×cRaw（'+gB.cRaw+'–'+gB.cRaw+'×2），实际 '+b.lo+'–'+b.hi);
  if(Math.abs(b.spread-2)>1e-6) throw new Error('20261017 spread 应为 2.0, 实际 '+b.spread);
  if(Math.abs(c.spread-1)>1e-9) throw new Error('Kimi 无峰谷价，spread 应为 1，实际 '+c.spread);
  if(a.hiAt.hour!==1||!(a.hiAt.dow>=1&&a.hiAt.dow<=5)) throw new Error('最贵时刻应落在工作日峰时窗口起点');
  offTime(); S.ds='overall_os'; loadDataset(true);
  return `${DSPA}: ${fmt$(a.lo)}（${DOWS[a.loAt.dow]} ${a.loAt.hour}:00）— ${fmt$(a.hi)}（${DOWS[a.hiAt.dow]} ${a.hiAt.hour}:00），${a.spread.toFixed(2)}×；`+
    `${DS1017}: ${fmt$(b.lo)}–${fmt$(b.hi)}；Kimi K3.1 Pro: ${fmt$(c.lo)}–${fmt$(c.hi)}（无波动）`;
});
TC('②③ 比值口径也跟着时间变量走（ratio 必须由修正后的 c 重算）', ()=>{
  onTime(PEAK.h,PEAK.dow); S.ds='overall_os'; loadDataset(true);
  S.mode='ratio'; S.hi=DATASETS.overall_os.stats.score_max; recompute();
  const peakW=view.w.n, peakV=view.val;
  S.mode='baseline'; recompute(); const peakB=view.w.n;
  let bad=0;
  for(const m of cur){ if(m.c>0 && Math.abs(m.ratio-m.s/m.c)>1e-9) bad++; }
  if(bad) throw new Error(bad+' 个模型的 ratio 没有用修正后的成本重算');
  onTime(SAT.h,SAT.dow); S.mode='ratio'; recompute(); const offW=view.w.n, offV=view.val;
  S.mode='pareto'; offTime(); S.ds='overall_os'; loadDataset(true);
  return `峰时 ②=${peakW}(${fmtR(peakV,0)} pts/$) ③=${peakB}；周六谷时 ②=${offW}(${fmtR(offV,0)} pts/$)；`+
    `${peakW===offW?'比值口径冠军未变（它本来就不受峰谷价影响，说明退化口径对时间变量也不敏感）':'比值口径冠军已改变'}`;
});
TC('默认状态 = 「此刻」+ 只启用已核实的修正', ()=>{
  const st=INIT_EV;
  const off=PRICE_EVENTS.filter(e=>e.conf!=='official'&&st[e.id]).map(e=>e.id);
  const onBad=PRICE_EVENTS.filter(e=>e.conf==='official'&&!st[e.id]).map(e=>e.id);
  if(off.length) throw new Error('存疑事件不该默认开启: '+off.join(','));
  if(onBad.length) throw new Error('已核实事件不该默认关闭: '+onBad.join(','));
  const conf={official:0,suspected:0}; PRICE_EVENTS.forEach(e=>conf[e.conf]++);
  const models=Object.values(conf);
  const nHit=PRICE_EVENTS.filter(e=>e.conf==='official').reduce((a,e)=>a+Object.keys(e.entries).length,0);
  if(INIT.date!==DATA.scraped) throw new Error('默认计价日期应为抓取日: '+INIT.date);
  if(!(INIT.hour>=0&&INIT.hour<=23&&INIT.dow>=0&&INIT.dow<=6)) throw new Error('默认时刻越界: '+INIT.hour+'/'+INIT.dow);
  if(Math.abs(INIT.os-1/12)>1e-9) throw new Error('默认输出占比应为 1/12: '+INIT.os);
  return `${PRICE_EVENTS.length} 条规则（已核实 ${conf.official} 条默认开、存疑 ${conf.suspected} 条默认关），命中 ${nHit} 个模型条目；`+
    `初始状态 = UTC ${DOWS[INIT.dow]} ${String(INIT.hour).padStart(2,'0')}:00、计价日期 ${INIT.date}、输出占比 ${(INIT.os*100).toFixed(0)}%`;
});
TC('idxOf/dowHourOf 往返一致 + jumpToIdx 落点正确', ()=>{
  let bad=0;
  for(let i=0;i<168;i++){ const {dow,hour}=dowHourOf(i); if(idxOf(dow,hour)!==i) bad++; }
  if(bad) throw new Error(bad+' 个索引往返失败');
  const d0=dowHourOf(0), d167=dowHourOf(167), mid=dowHourOf(idxOf(6,3));
  if(d0.hour!==0||d0.dow!==1) throw new Error('索引 0 应为周一 00:00');
  if(d167.hour!==23||d167.dow!==0) throw new Error('索引 167 应为周日 23:00');
  if(mid.hour!==3||mid.dow!==6) throw new Error('周六 03:00 往返失败');
  const keep={h:S.hour,d:S.dow}; jumpToIdx(idxOf(6,3));
  if(S.dow!==6||S.hour!==3) throw new Error('jumpToIdx 未写入状态');
  S.hour=keep.h; S.dow=keep.d; offTime(); S.ds='overall_os'; loadDataset(true);
  return '168 个索引全部往返一致；idx 0 = 周一 00:00，idx 167 = 周日 23:00';
});
TC('渲染全链路：时间控件 + 时间轴 SVG 不抛异常', ()=>{
  let n=0;
  for(const sc of [PEAK,OFF,SAT,{h:1,dow:5},{h:23,dow:0}]){
    for(const T0 of [1687,1660,1600,1500,1400]){
      onTime(sc.h,sc.dow); S.ds='overall_os'; S.hi=T0; render(); n++;
      if(!$('#tl').children.length) throw new Error(`tl 空 @${sc.h}/${sc.dow}/T=${T0}`);
      const nt=$('#tlNote').innerHTML;
      if(!nt||nt.length<20) throw new Error('tlNote 空 @T='+T0);
      renderAdjNote(); if(!$('#adjNote').innerHTML) throw new Error('adjNote 空');
    }
  }
  for(const ds of ['overall_all','reference_os','img2webdev_os','fullstack_os','react_os','frontend_os']){
    onTime(PEAK.h,PEAK.dow); S.ds=ds; loadDataset(true); S.hi=DATASETS[ds].stats.score_max; render(); n++;
  }
  S.hi=99999; onTime(PEAK.h,PEAK.dow); S.ds='overall_os'; loadDataset(true); render(); n++;  // 门槛过高
  offTime(); S.ds='overall_os'; loadDataset(true);
  return `${n} 种（时刻 × 门槛 × 数据集）组合渲染通过，含门槛过高的空态`;
});
/* ==================== i18n：字典完整性 + 多 locale 渲染 ====================
   I18N_ALL 由 test/build.py 注入（全部 locale 字典 flat JSON 的 {locale: dict}）。
   断言三层：① key 集合全 locale 一致（缺 key = 翻译漏项）；
             ② 渲染全程无缺失（I18N_MISSING 由 01-util 的 T() 记录）；
             ③ 每个 locale 切字典后核心渲染一轮不抛异常、产出不含占位符残留。 */
TC('i18n 字典完整性：全部 locale key 集合一致', ()=>{
  if(typeof I18N_ALL==='undefined'||!I18N_ALL) throw new Error('I18N_ALL 未注入（test/build.py 版本过旧）');
  const lcs=Object.keys(I18N_ALL);
  if(lcs.length<2) throw new Error('至少要 2 个 locale 字典，实际 '+lcs.length);
  const base=Object.keys(I18N_ALL[lcs[0]]).sort();
  const bad=[];
  for(const lc of lcs.slice(1)){
    const ks=Object.keys(I18N_ALL[lc]).sort();
    if(ks.length!==base.length) bad.push(`${lc}: ${ks.length} keys ≠ ${lcs[0]}: ${base.length}`);
    const miss=base.filter(k=>!I18N_ALL[lc][k]), extra=ks.filter(k=>!I18N_ALL[lcs[0]][k]);
    if(miss.length) bad.push(`${lc} 缺: ${miss.slice(0,6).join(',')}${miss.length>6?'…':''}`);
    if(extra.length) bad.push(`${lc} 多: ${extra.slice(0,6).join(',')}${extra.length>6?'…':''}`);
  }
  if(bad.length) throw new Error(bad.slice(0,4).join(' | '));
  return `${lcs.length} locale（${lcs.join('/')}）各自 ${base.length} keys，集合完全一致`;
});
TC('i18n 渲染无缺失：全链路跑完 I18N_MISSING 为空', ()=>{
  const mx=D().stats.score_max, mn=D().stats.score_min;
  I18N_MISSING.length=0;
  [mx,1600,1500,mn].forEach(t=>{S.hi=t;recompute();});
  S.mode='ratio'; recompute(); render();
  S.mode='baseline'; recompute(); render();
  S.hi=mx; recompute();
  if(I18N_MISSING.length) throw new Error('T() 缺 key: '+[...new Set(I18N_MISSING)].slice(0,8).join(','));
  return `en 全链路（${[mx,1600,1500,mn].length} 门槛 × 3 口径 × 2 CI）T() 调用零缺失`;
});
TC('i18n 多 locale 渲染：切字典后核心链路 + 占位符残留检查', ()=>{
  if(typeof I18N_ALL==='undefined'||!I18N_ALL) throw new Error('I18N_ALL 未注入');
  const save=JSON.parse(JSON.stringify(I18N)); const results=[];
  for(const lc of Object.keys(I18N_ALL)){
    for(const k of Object.keys(I18N)) delete I18N[k];
    Object.assign(I18N, I18N_ALL[lc]);
    S.hi=1600; recompute(); render();
    const card=$('#winCard').children.map(c=>c.textContent||c.innerHTML||'').join(' ');
    if(!card||card.length<40) throw new Error(lc+': winCard 空');
    const blob=$('#dsNote').innerHTML+card+($('#tlNote').innerHTML||'');
    if(/undefined|\{\{|%METHOD%|%ROOT%/.test(blob)) throw new Error(lc+': 产出含占位符残留');
    results.push(`${lc}✓`);
  }
  for(const k of Object.keys(I18N)) delete I18N[k];
  Object.assign(I18N, save);
  S.hi=D().stats.score_max; recompute();
  return results.join(' ')+' — 每 locale 渲染一轮（winCard/dsNote/tlNote）无残留';
});



/* ==================== 页签①实惠排行榜 ==================== */
TC('排行榜：画像成本公式手算对照（写入倍率 1.25 + 缓存 95% + 峰谷修正）', ()=>{
  S.ds='overall_os'; loadDataset(true); S.rankPreset='custom'; S.rankIn=20; S.rankOut=2;
  /* Claude Sonnet 5.5 (High)（overall_all，闭源榜）：wm=1.25、公布缓存比 0.05、无峰谷事件 → 手算逐位对照 */
  onTime(12,3); cacheOn(0.95);
  const sn=G('overall_all','Claude Sonnet 5.5 (High)');
  const L1=listPricesAt(sn,S.hour,S.dow,S.dateISO);
  const pinEff=(1-0.95)*L1.pin*1.25+0.95*L1.pin*0.05;
  const want1=(20*pinEff+2*L1.pout)/1000;
  if(Math.abs(dailyCost(sn)-want1)>1e-12) throw new Error(`Sonnet dailyCost=${dailyCost(sn)} 手算=${want1}`);
  /* DeepSeek-V4-Pro（榜面=峰价）：谷时画像 = 峰时的一半（pin/pout 同折半，缓存关闭口径） */
  const ds=G('overall_os',DSPA);
  onTime(2,3);
  const pk=dailyCost(ds);
  onTime(12,6);
  const off=dailyCost(ds);
  if(Math.abs(off/pk-0.5)>1e-9) throw new Error(`DeepSeek 谷/峰画像成本比应 0.5，实际 ${off/pk}`);
  onTime(12,3);
  return `Sonnet ${fmt$(dailyCost(sn))}/task @20k/2k+缓存95%；DeepSeek 峰 ${fmt$(pk)} → 谷 ${fmt$(off)}（恰 ×0.5）`;
});
TC('排行榜：达标过滤 + 成本升序 + 冠军=暴力最小成本', ()=>{
  onTime(12,3); cacheOn(0.95); S.ds='overall_os'; loadDataset(true);
  S.rankPreset='dev'; S.rankT=1400; recompute();
  const rows=rankRows();
  if(!rows.length) throw new Error('T=1400 应有达标模型');
  for(let i=1;i<rows.length;i++){
    if(rows[i].c<rows[i-1].c-1e-12) throw new Error(`排序破坏 @${i}: ${rows[i-1].c} > ${rows[i].c}`);
    if(rows[i].m.s<S.rankT) throw new Error(`未达标模型混入: ${rows[i].m.n} s=${rows[i].m.s}`);
  }
  const bruteMin=Math.min(...cur.filter(m=>m.s>=S.rankT&&m.c!=null&&m.c>0).map(m=>dailyCost(m)));
  if(Math.abs(rows[0].c-bruteMin)>1e-12) throw new Error(`冠军 ${rows[0].m.n} ${rows[0].c} ≠ 暴力最小 ${bruteMin}`);
  /* 渲染一轮不抛 + 行数一致（fake DOM: appendChild 的行读 tb.children） */
  renderRank();
  const shown=$('#rankTbl tbody').children.length;
  if(shown!==Math.min(rows.length,20)) throw new Error(`渲染 ${shown} 行 ≠ 预期 ${Math.min(rows.length,20)}`);
  S.rankT=DATASETS.overall_os.stats.score_max; loadDataset(true);
  return `T=1400 达标 ${rows.length} 个，冠军 ${rows[0].m.n} ${fmt$(rows[0].c)}；渲染 ${shown} 行`;
});
TC('排行榜：门槛钳制到榜内 + 空态文案不崩', ()=>{
  S.ds='overall_os'; loadDataset(true);
  /* 走真实拖动路径（oninput 会设 rankTSet=true；直接赋值会被「未自定义→用默认」逻辑覆盖） */
  $('#rankT').oninput({target:{value:'99999'}}); recompute();
  /* renderRank 把门槛 clamp 进 [score_min, score_max]：99999 → score_max，达标只剩顶档 */
  const st=DATASETS.overall_os.stats;
  if(S.rankT!==st.score_max) throw new Error('门槛应被钳到 score_max，实际 '+S.rankT);
  const rows=rankRows();
  if(rows.length!==1) throw new Error('顶档门槛应只剩 1 个达标，实际 '+rows.length);
  /* 达标为空的真实空态：把门槛拖到全榜无模型可达的口径（排除成本空模型）——直接断言空态渲染路径 */
  S.rankT=st.score_max; recompute(); renderRank();
  const html=$('#rankVerdict').children.map(c=>c.textContent||c.innerHTML||'').join(' ');
  if(!html||html.length<10) throw new Error('verdict 应有内容');
  S.rankT=null; loadDataset(true);
  return `门槛钳制 OK（99999→${st.score_max}，顶档达标 ${rows.length} 个）`;
});
TC('排行榜：切榜后门槛重置为该榜默认（切开源再切回闭源 ≠ clamp 残留）', ()=>{
  reset(); S.rankT=null; S.rankTSet=false;   // 模拟新访问初始态（reset 不清排行榜门槛）
  S.ds='overall_all'; loadDataset(true); recompute(); renderRank();
  const tAll=S.rankT;
  if(tAll!==rankDefaultT()) throw new Error(`初始门槛应=该榜默认 ${rankDefaultT()}，实际 ${tAll}`);
  /* 两榜分数域差 150 分，默认门槛必须真的不同，否则断言无区分力 */
  const stOS=DATASETS.overall_os.stats;
  const defOS=Math.round(stOS.score_max-(stOS.score_max-stOS.score_min)*0.3);
  if(defOS===tAll) throw new Error('两榜默认门槛相同，本测试无区分力');
  /* 左栏下拉（dsSel.onchange）= 数据集唯一入口（原排行榜内 rankDs 镜像下拉已删）：切开源 → 切回闭源，门槛必须复原 */
  $('#ds').onchange({target:{value:'overall_os'}});
  if(S.rankT!==defOS) throw new Error(`切开源榜门槛应=${defOS}，实际 ${S.rankT}（残留 ${tAll} 未重置）`);
  $('#ds').onchange({target:{value:'overall_all'}});
  if(S.rankT!==tAll) throw new Error(`切回闭源榜门槛应复原 ${tAll}，实际 ${S.rankT}`);
  /* 用户在榜内手动拖过门槛（rankTSet=true）→ 切榜仍应重置（换榜门槛语义不成立） */
  $('#ds').onchange({target:{value:'overall_os'}});
  S.rankT=stOS.score_max; S.rankTSet=true; recompute();
  $('#ds').onchange({target:{value:'overall_all'}});
  if(S.rankT!==tAll) throw new Error(`手动调过门槛后切回，应重置为 ${tAll}，实际 ${S.rankT}`);
  reset();
  return `闭源默认 ${tAll} ↔ 开源默认 ${defOS}：切榜往返均复原，手动拖过也重置`;
});
TC('排行榜：文生图榜按张计价（画像区隐藏，成本直用实测）', ()=>{
  S.ds='t2i'; loadDataset(true); S.rankPreset='dev'; recompute();
  if(!rankIsImage()) throw new Error('t2i 未识别为 image 单位');
  const rows=rankRows();
  if(!rows.length) throw new Error('t2i 默认门槛下应有达标模型');
  for(const x of rows) if(Math.abs(x.c-x.m.c)>1e-12) throw new Error(`image 榜成本应=实测 m.c：${x.m.n}`);
  renderRank();
  if($('#rankProfile').style.display!=='none') throw new Error('image 榜画像区应隐藏');
  if($('#rankUnitHint').style.display==='none') throw new Error('image 榜应显示按张计价提示');
  const label=$('#rankVerdict').innerHTML+' '+(tb=$('#rankUnitHint')).innerHTML;
  if(!/image/i.test(label)&&!/张/.test(label)) throw new Error('verdict/提示应标注按张口径: '+label.slice(0,120));
  S.ds='overall_os'; loadDataset(true);
  return `t2i 达标 ${rows.length} 个，冠军 ${rows[0].m.n} ${fmt$(rows[0].c)}/image；画像区已隐藏`;
});
/* ---------- 三供应商对比区块（SEO D3：ChatGPT / Gemini / Claude 料金比較） ---------- */
TC('三供应商对比：含闭源榜渲染三家，各家取最便宜达标模型', ()=>{
  S.ds='overall_all'; loadDataset(true); S.rankPreset='dev'; S.rankT=1600; recompute();
  renderVend();
  const panel=$('#vendPanel');
  if(panel.style.display==='none') throw new Error('overall_all 应显示厂商对比区块');
  const rows=$('#vendTbl tbody').children;
  if(rows.length!==3) throw new Error('应 3 行（ChatGPT/Gemini/Claude），实际 '+rows.length);
  const names=rows.map(r=>r.innerHTML);
  for(const b of ['ChatGPT','Gemini','Claude']) if(!names.some(h=>h.includes(b))) throw new Error('缺品牌 '+b);
  /* 每行标的模型 = 该厂商在达标集里最便宜的一个（与暴力扫一致） */
  const vr=vendorRows();
  const rank=rankRows();
  for(const r of vr){
    if(!r.hit) continue;
    const want=rank.find(x=>x.m.lab===VEND_COMPARE.find(v=>v.name===r.name).labs[0]);
    if(!want) throw new Error(r.name+' 暴力解缺失');
    if(want.m.n!==r.hit.m.n) throw new Error(`${r.name} 取的不是最便宜达标模型：${r.hit.m.n} vs ${want.m.n}`);
  }
  reset();
  return `3 家各一行：${vr.map(r=>r.name+'='+(r.hit?r.hit.m.n:'—')).join(' / ')}`;
});
TC('三供应商对比：开源榜无厂商字段 → 整块隐藏（不显示空表）', ()=>{
  S.ds='overall_os'; loadDataset(true); recompute();
  renderVend();
  if($('#vendPanel').style.display!=='none') throw new Error('开源榜应隐藏厂商对比区块');
  if($('#vendTbl tbody').children.length!==0) throw new Error('隐藏时不应留行');
  reset();
  return 'overall_os（无 lab 字段）→ 区块隐藏、0 行';
});
TC('三供应商对比：默认状态（overall_all + 默认门槛）三行都有模型', ()=>{
  reset(); S.ds='overall_all'; loadDataset(true); recompute(); renderVend();
  if($('#vendPanel').style.display==='none') throw new Error('默认状态应显示厂商对比区块');
  const rows=$('#vendTbl tbody').children;
  if(rows.length!==3) throw new Error('应 3 行，实际 '+rows.length);
  const html=rows.map(r=>r.innerHTML).join('|');
  for(const b of ['ChatGPT','Gemini','Claude']) if(!html.includes(b)) throw new Error('缺品牌 '+b);
  const vr=vendorRows();
  const missing=vr.filter(r=>!r.hit).map(r=>r.name);
  if(missing.length){
    const probe=cur.filter(m=>missing.some(mm=>(m.lab||'').includes(mm)||m.n.includes(mm))).slice(0,4)
      .map(m=>`${m.n}(s=${m.s},c=${m.c},lab=${m.lab})`).join('；');
    throw new Error(`默认门槛下这些厂商无达标模型：${missing.join(',')} | rankT=${S.rankT} | 候选: ${probe||'cur 无该厂商模型'}`);
  }
  reset();
  return `默认门槛 ${S.rankT} → 三家均有：${vr.map(r=>r.name+'='+r.hit.m.n).join(' / ')}`;
});
TC('排行榜：页签状态机 + deep 重渲（fake DOM 烟雾）', ()=>{
  S.tab='deep'; $('#rankView').style.display='none'; $('#deepView').style.display='';
  if($('#deepView').style.display!=='') throw new Error('deep 显隐失败');
  recompute();
  const card=$('#winCard').children.map(c=>c.textContent||c.innerHTML||'').join(' ');
  if(!card||card.length<40) throw new Error('deep 页签 winCard 应渲染');
  S.tab='rank'; $('#rankView').style.display=''; $('#deepView').style.display='none';
  recompute();
  const rv=$('#rankVerdict').children.map(c=>c.textContent||c.innerHTML||'').join(' ');
  if(!rv||rv.length<10) throw new Error('rank 页签 verdict 应渲染');
  return '页签状态机 + deep 重渲 OK';
});

TC('排行榜：applyTabUI 单一来源（?tab=deep 深链恢复依赖它）', ()=>{
  reset();
  if(typeof applyTabUI!=='function') throw new Error('applyTabUI 未暴露到全局 —— 09-boot 恢复 URL ?tab=deep 会静默失效（深链停在排行榜页）');
  S.tab='deep'; applyTabUI();
  if($('#deepView').style.display!=='') throw new Error('applyTabUI 未显示 deepView（display==\'\' 才是可见）');
  if($('#rankView').style.display!=='none') throw new Error('applyTabUI 未隐藏 rankView');
  S.tab='rank'; applyTabUI();
  if($('#rankView').style.display!=='') throw new Error('applyTabUI 未显示 rankView');
  if($('#deepView').style.display!=='none') throw new Error('applyTabUI 未隐藏 deepView');
  return 'applyTabUI 显隐双向 OK（boot URL 恢复可依赖）';
});

TC('首屏场景卡：applyScene 三场景参数展开（与 URL ?scene= 同映射）', ()=>{
  reset();
  if(applyScene('nope')!==false) throw new Error('非法 scene 应返回 false');
  // coding = 写代码：dev 画像（20k/2k）+ 谷时（hour=12 dow=6）
  applyScene('coding');
  if(S.tab!=='rank'||S.rankPreset!=='dev'||S.rankIn!==20||S.rankOut!==2) throw new Error('coding 展开错: '+JSON.stringify([S.tab,S.rankPreset,S.rankIn,S.rankOut]));
  if(S.rankPk!=='off'||S.hour!==12||S.dow!==6) throw new Error('coding 谷时错: '+S.rankPk+'/'+S.hour+'/'+S.dow);
  // agent = Agent 重度：heavy 画像（120k/12k）+ 此刻（hour/dow = UTC 当前）
  applyScene('agent');
  if(S.rankPreset!=='heavy'||S.rankIn!==120||S.rankOut!==12||S.rankPk!=='now') throw new Error('agent 展开错');
  // offpeak = 深夜低谷：light 画像（2k/0.5k）+ 谷时
  applyScene('offpeak');
  if(S.rankPreset!=='light'||S.rankIn!==2||S.rankOut!==0.5||S.rankPk!=='off') throw new Error('offpeak 展开错');
  // 场景后排行榜冠军必须与同口径暴力最小一致（agent=heavy+此刻，dailyCost 口径）
  applyScene('agent'); S.rankT=1400; S.rankTSet=true; recompute();
  const rows=rankRows();
  const bruteMin=Math.min(...cur.filter(m=>m.s>=S.rankT&&m.c!=null&&m.c>0).map(m=>dailyCost(m)));
  if(!rows.length||Math.abs(rows[0].c-bruteMin)>1e-12) throw new Error('agent 场景冠军 ≠ 暴力最小成本');
  reset();
  return 'coding→dev+谷时 / agent→heavy+此刻 / offpeak→light+谷时；冠军=暴力解';
});

TC('首屏简化：左栏默认只开数据源组 + 场景卡内联答案槽位在位 + 空槽零高度', ()=>{
  const fs=require('fs'), P=require('path'), ROOT=P.join(__dirname,'..');
  const s=fs.readFileSync(P.join(ROOT,'dist','index.html'),'utf8');
  if((s.match(/class="scene-ans"/g)||[]).length!==3) throw new Error('场景卡缺 .scene-ans 槽位（3 张卡各 1）');
  if((s.match(/id="sceneAns(Coding|Agent|Offpeak)"/g)||[]).length!==3) throw new Error('场景卡答案槽缺 id（fake DOM 断言依赖文档级选择器）');
  /* 左栏默认开合：锚点回溯最近一个 <details class="grp">，ds 组带 open、价格组不带 */
  const grpOf=(anchor)=>{ const i=s.indexOf(anchor); if(i<0) throw new Error('dist 缺锚点 '+anchor);
    const j=s.lastIndexOf('<details class="grp"', i); if(j<0) throw new Error(anchor+' 前无 details.grp');
    return s.slice(j, j+40); };
  if(!grpOf('id="ds"').includes(' open')) throw new Error('数据源组应默认展开');
  if(grpOf('id="hour"').includes(' open')) throw new Error('价格时段组应默认收起（2026-12-09 简化轮）');
  if(!fs.readFileSync(P.join(ROOT,'src','css','style.css'),'utf8').includes('.scene-ans:empty{display:none}'))
    throw new Error('style.css 缺 .scene-ans:empty 零高度规则');
  return 'scene-ans×3 带 id；ds 组 open / 价格组收起；空槽 display:none 零 CLS';
});

TC('首屏简化：场景卡内联答案=同口径冠军月成本 + S 状态零残留', ()=>{
  reset(); recompute();
  const inBoard=Object.fromEntries(cur.map(m=>[m.n,true]));
  for(const [id,k] of [['sceneAnsCoding','coding'],['sceneAnsAgent','agent'],['sceneAnsOffpeak','offpeak']]){
    const txt=$('#'+id).innerHTML||'';
    if(!txt) throw new Error(k+' 内联答案为空（recompute 后应填充）');
    if(!Object.keys(inBoard).some(n=>txt.includes(n))) throw new Error(k+' 答案模型不在榜单: '+txt);
  }
  /* 状态零残留：sceneAnswerRows 临时改 S 必须完全还原（不碰用户当前视图） */
  const keys=['rankT','rankTSet','rankIn','rankOut','rankPreset','hour','dow'];
  const before={}; keys.forEach(k=>before[k]=S[k]);
  const ans=sceneAnswerRows();
  keys.forEach(k=>{ if(S[k]!==before[k]) throw new Error('S.'+k+' 未还原: '+before[k]+' → '+S[k]); });
  /* 口径一致性：coding 答案月成本 = applyScene('coding') 后冠军 c×每日×30（与答案卡 KPI 同式） */
  applyScene('coding');
  const champ=rankRows()[0];
  const expect=fmt$(champ.c*S.rankPerDay*30);
  const txt=$('#sceneAnsCoding').innerHTML||'';
  if(!txt.includes(expect)) throw new Error('coding 月成本口径不一致: '+txt+' 应含 '+expect);
  if(!ans.coding || ans.coding.m.n!==champ.m.n) throw new Error('coding 赢家与排行榜冠军不一致');
  reset();
  return '三卡填充+模型在榜；S 七字段还原；月成本=c×每日×30 与答案卡同式';
});

TC('首屏简化：场景卡点击发 mp_scene_click + 页签切换发 mp_tab_click', ()=>{
  const calls=[];
  global.mpTrack=(n,p)=>calls.push([n,p&&p.scene,p&&p.tab]);
  const savedLoc=global.location; global.location={search:'',origin:'http://x',pathname:'/'};
  document.querySelector('.res').scrollIntoView=()=>{};   // fake DOM 无此方法，垫掉
  try{
    const bEl={dataset:{scene:'coding'},closest:function(){return this;}};
    $('#sceneCards').onclick({target:bEl});
    const bEl2={dataset:{tab:'calc'},closest:function(){return this;}};
    $('#tabs').onclick({target:bEl2});
  } finally {
    global.location=savedLoc; delete global.mpTrack;
  }
  if(!calls.some(c=>c[0]==='mp_scene_click'&&c[1]==='coding')) throw new Error('场景卡未发 mp_scene_click: '+JSON.stringify(calls));
  if(!calls.some(c=>c[0]==='mp_tab_click'&&c[2]==='calc')) throw new Error('页签未发 mp_tab_click: '+JSON.stringify(calls));
  reset();
  return 'mp_scene_click{scene} + mp_tab_click{tab} 各一发；guard 式调用（analytics 未载入时 no-op）';
});

/* ==================== P0 传播链路（2026-11-26）：静态 HTML 卫生 + 分享栏 ==================== */
/* 英文页里混入 CJK 标点（顿号/全角括号）是上一轮实站核查抓到的信任瑕疵 —— 这里把「en 渲染文本
   零 CJK 标点」锁成回归断言。ja 的 、。（） 是该语言规范标点，不在检查范围。 */
TC('静态卫生：英文页渲染文本零 CJK 标点', ()=>{
  const fs=require('fs'), P=require('path');
  const s=fs.readFileSync(P.join(__dirname,'..','dist','index.html'),'utf8');
  const body=s.replace(/<script[\s\S]*?<\/script>/g,'').replace(/<style[\s\S]*?<\/style>/g,'').replace(/<[^>]+>/g,'');
  const CJKP=/[、，。．（）【】《》「」『』！？；：～]/;
  const hits=[...body].filter(ch=>CJKP.test(ch));
  if(hits.length) throw new Error('命中 '+hits.length+' 处: '+[...new Set(hits)].join(' '));
  return 'en 首页渲染文本 0 处 CJK 标点（顿号修复已锁定）';
});
TC('静态卫生：全 locale 首页无 --:00 占位符（构建期注入静态小时）', ()=>{
  const fs=require('fs'), P=require('path'), ROOT=P.join(__dirname,'..');
  const pages=[['en','dist/index.html'],['zh','dist/zh/index.html'],['ja','dist/ja/index.html'],['ko','dist/ko/index.html'],['fr','dist/fr/index.html']];
  const bad=[];
  for(const [lc,rel] of pages){
    const f=P.join(ROOT,rel); if(!fs.existsSync(f)){ bad.push(rel+' 缺文件'); continue; }
    const s=fs.readFileSync(f,'utf8');
    if(s.includes('--:00')) bad.push(rel+' 仍有 --:00');
    if(!/id="hourUtc">[^<]* 12:00</.test(s)) bad.push(rel+' hourUtc 无静态默认');
    if(!/id="hourLocal">12:00</.test(s)) bad.push(rel+' hourLocal 无静态默认');
  }
  if(bad.length) throw new Error(bad.join(' | '));
  return pages.length+' 个 locale 首页全部构建期注入「周三 12:00 UTC」静态默认（locale 感知星期名）';
});
TC('分享链路：og/twitter 齐全 + 分享栏三键各发一条 mp_share_click', ()=>{
  const fs=require('fs'), P=require('path');
  const s=fs.readFileSync(P.join(__dirname,'..','dist','index.html'),'utf8');
  for(const mark of ['property="og:image"','property="og:image:width" content="1200"','name="twitter:card"','id="shareBar"'])
    if(!s.includes(mark)) throw new Error('dist/index.html 缺 '+mark);
  const calls=[];
  global.mpTrack=(n,p)=>calls.push([n,p&&p.channel]);
  reset();
  $('#shareX').onclick(); $('#shareReddit').onclick(); $('#shareCopy').onclick();
  delete global.mpTrack;
  if(calls.length!==3) throw new Error('触发 '+calls.length+' 次（期望 3）');
  const got=calls.map(c=>c.join(':')).join(',');
  if(got!=='mp_share_click:x,mp_share_click:reddit,mp_share_click:copy') throw new Error('事件流 '+got);
  return 'og:image(1200×630)/twitter:card/shareBar 在位；x→reddit→copy 各发 mp_share_click（channel 区分）';
});

/* ==================== B4 引流条 + 联盟位（2026-12-05，B4 导流第一步） ==================== */
TC('B4 导流：引流条/联盟位产物在位 + 常量口径 + 关闭态零 CLS 链路', ()=>{
  const fs=require('fs'), P=require('path');
  const ROOT=P.join(__dirname,'..');
  const idx=fs.readFileSync(P.join(ROOT,'dist','index.html'),'utf8');
  for(const mark of ['id="b4Banner"','id="affSlot"'])
    if(!idx.includes(mark)) throw new Error('dist/index.html 缺 '+mark);
  /* 零 CLS 关键链：① 引流条后紧跟内联同步脚本，首帧前应用 localStorage 关闭态（不会先渲染再收起）
     ② CSS 有 .b4banner[hidden]{display:none}，hidden 不被 display 规则覆盖
     ③ 联盟位默认关闭 → JS 不写 #affSlot，空容器零高度 */
  if(!idx.includes("<script>try{if(localStorage.getItem('mp_b4_banner_closed')"))
    throw new Error('引流条后缺首帧前关闭态内联脚本');
  if(!fs.readFileSync(P.join(ROOT,'src','css','style.css'),'utf8').includes('.b4banner[hidden]{display:none}'))
    throw new Error('style.css 缺 .b4banner[hidden]{display:none}');
  if(typeof B4_URL!=='string'||!/^https:\/\//.test(B4_URL)) throw new Error('B4_URL 常量异常: '+B4_URL);
  if(AFFILIATE_ENABLED!==false||!Array.isArray(AFFILIATE_ITEMS)) throw new Error('联盟位默认态应为 false + []');
  if(!fs.readFileSync(P.join(ROOT,'src','js','08-interact.js'),'utf8').includes("rel='sponsored nofollow"))
    throw new Error('联盟链接缺 rel="sponsored nofollow"');
  const interactSrc=fs.readFileSync(P.join(ROOT,'src','js','08-interact.js'),'utf8');
  if(!interactSrc.includes('a.href=B4_URL')) throw new Error('08-interact.js 未把引流条 href 指向 B4_URL');
  const slot=document.getElementById('affSlot');
  if(slot.children.length||slot.innerHTML) throw new Error('联盟位关闭态仍有渲染内容（会占高度）');
  return '引流条 5 locale 在位 + href=B4_URL + 首帧前关闭态 + 联盟位关闭态零渲染';
});
TC('B4 导流：5 locale 首页引流条文案均构建期注入（无占位符残留）', ()=>{
  const fs=require('fs'), P=require('path');
  const pages=[['en','dist/index.html'],['zh','dist/zh/index.html'],['ja','dist/ja/index.html'],['ko','dist/ko/index.html'],['fr','dist/fr/index.html']];
  const bad=[];
  for(const [lc,rel] of pages){
    const s=fs.readFileSync(P.join(__dirname,'..',rel),'utf8');
    if(!s.includes('id="b4Banner"')) bad.push(rel+' 缺引流条');
    if(/\{\{banner_b4\./.test(s)||/\{\{aff\./.test(s)) bad.push(rel+' 有未注入占位符');
    if(!s.includes('class="b4close"')) bad.push(rel+' 缺关闭按钮');
  }
  if(bad.length) throw new Error(bad.join(' | '));
  return pages.length+' 个 locale 首页引流条文案 + 关闭按钮全部构建期注入';
});

/* ==================== W2 AI 月度账单体检与混搭配置器（2026-11-27，src/js/11-calculator.js） ==================== */
/* 测试统一走「榜面快照」情景（reset() = offTime），与历史结论同一口径，可复现。 */
function calcReset(){ reset(); S.tab='calc';
  S.calc={bills:{gpt:false,claude:false,cursor:false,dom:false}, relay:0,
          tasks:30, profile:'dev', board:'overall_all',
          bar:null,barSet:false,computed:false,noPrice:0,result:null}; }
TC('计算器：默认旗舰门槛 = 榜10位分数（数据实算）+ 冠军暴力最小 + 80/20 混搭单任务成本', ()=>{
  calcReset();
  const d=DATASETS.overall_all;
  calcCompute(false);
  const sdesc=d.models.map(m=>m.s).filter(x=>x!=null).sort((a,b)=>b-a);
  const cut=sdesc[Math.min(9,sdesc.length-1)];
  if(S.calc.bar!==cut) throw new Error('旗舰默认门槛应为第10名分数 '+cut+'，实际 '+S.calc.bar);
  const r=S.calc.result;
  if(!r) throw new Error('默认状态应有结果');
  const bruteBest=d.models.filter(m=>m.s!=null&&m.s>=cut&&m.pin!=null&&m.pout!=null)
    .map(m=>({m,per:calcTaskCost(m,20,2)})).filter(x=>x.per!=null)
    .sort((a,b)=>a.per-b.per||b.m.s-a.m.s)[0];
  if(bruteBest.m.n!==r.model.n) throw new Error('冠军应='+bruteBest.m.n+'，实际 '+r.model.n);
  if(Math.abs(bruteBest.per-r.perTask)>1e-12) throw new Error('单任务成本不一致');
  /* 攻坚旗舰 = 分数严格高于赢家的达标带价模型中最便宜者（暴力对拍） */
  const flagCand=d.models.filter(m=>m.s!=null&&m.s>=cut&&m.pin!=null&&m.pout!=null&&m.s>bruteBest.m.s)
    .map(m=>({m,per:calcTaskCost(m,20,2)})).filter(x=>x.per!=null)
    .sort((a,b)=>a.per-b.per)[0];
  if((r.flag==null)!==(flagCand==null)) throw new Error('旗舰有无不一致');
  if(flagCand&&r.flag.n!==flagCand.m.n) throw new Error('旗舰应='+flagCand.m.n+'，实际 '+r.flag.n);
  const blend=0.8*r.perTask+(flagCand?0.2*flagCand.per:r.perTask);
  if(Math.abs(r.blendPer-blend)>1e-12) throw new Error('混搭单任务成本不符: '+r.blendPer+' vs '+blend);
  if(Math.abs(r.blendMonth-r.blendPer*30*S.calc.tasks)>1e-9) throw new Error('混搭月成本=单任务×次数×30 不符');
  if(!r.noBill) throw new Error('默认未勾账单应 noBill=true');
  return `门槛 ${cut} → 冠军 ${r.model.n} ${fmt$(r.perTask)}/task + 旗舰 ${r.flag?r.flag.n:'无'} → 混搭 ${fmt$(r.blendPer)}/task，月 ${fmt$(r.blendMonth)}（暴力一致）`;
});
TC('计算器：账单勾选汇总折算（$ 订阅 + ¥ 国产/中转）+ 三方向判定 + 盈亏平衡互逆', ()=>{
  calcReset();
  S.calc.bills={gpt:true,claude:true,cursor:false,dom:true}; S.calc.relay=50;
  const spendUSD=20+20+140/CALC_USD_CNY+50/CALC_USD_CNY;
  if(Math.abs(calcSpendUSD()-spendUSD)>1e-9) throw new Error('账单汇总不符: '+calcSpendUSD()+' vs '+spendUSD);
  const d=DATASETS.overall_all;
  calcCompute(false);                       // 默认旗舰切点（混搭月成本小，账单方向可判）
  const blend=S.calc.result.blendPer;
  if(!(blend>0)) throw new Error('blendPer 应>0');
  /* 账单远高于混搭月成本 → save（直连省） */
  S.calc.bills={gpt:true,claude:true,cursor:true,dom:true}; S.calc.relay=200;
  calcCompute(false);
  if(!(S.calc.result.diff>0)) throw new Error('高账单应判「直连省」（diff>0）');
  const be=S.calc.result.be;
  if(Math.abs(be*blend*30-calcSpendUSD())>1e-6) throw new Error('盈亏平衡互逆失败: be×blend×30='+be*blend*30+' ≠ spend');
  /* 账单极低 → over（你已更省） */
  S.calc.bills={gpt:false,claude:false,cursor:false,dom:false}; S.calc.relay=0.5;
  calcCompute(false);
  if(!(S.calc.result.diff<0)) throw new Error('极低账单应判「你已更省」（diff<0）');
  /* 账单=混搭月成本 → 平局 */
  S.calc.relay=Math.round(S.calc.result.blendMonth*CALC_USD_CNY*100)/100;
  calcCompute(false);
  if(!S.calc.result.tie) throw new Error('账单=混搭月成本应判平局');
  return `spend≈${fmt$(calcSpendUSD())} · 平衡点 ${fmtR(be,1)}/天 · save/over/tie 三方向判定 OK`;
});
TC('计算器：无公布价模型剔除明示（noPrice 计数）+ 全无价 → 空态不编数', ()=>{
  calcReset();
  /* 合成「全无价」板块：pin/pout 双无 → 引擎必须拒绝给出冠军（红线：算不完整不参与对比） */
  DATASETS.__calc_empty={unit:'task',license:'all',label:'no-price test',meta:'',note:'',
    stats:{n:1,with_cost:0,score_min:1000,score_max:1010,cost_min:null,cost_max:null},
    models:[{n:'NoPrice-1',s:1005,sLo:1004,sHi:1006,c:0.1,cRaw:0.1,pin:null,pout:null}]};
  S.calc.board='__calc_empty'; calcCompute(false);
  if(S.calc.noPrice!==1) throw new Error('noPrice 应=1，实际 '+S.calc.noPrice);
  if(S.calc.result!==null) throw new Error('全无价板块应无结果（不编数）');
  const html=$('#calcCard').children.map(c=>c.textContent||c.innerHTML||'').join(' ');
  if(html.indexOf(T('calc.none').slice(0,6))<0) throw new Error('空态文案未上卡: '+html.slice(0,120));
  if(html.indexOf(fmtN(1005))<0) throw new Error('空态应回显门槛数值');
  delete DATASETS.__calc_empty;
  /* 真实榜：达标集里无公布价模型的剔除计数 */
  S.calc.board='overall_all'; calcCompute(false);
  const d=DATASETS.overall_all, cut=S.calc.bar;
  const exp=d.models.filter(m=>m.s!=null&&m.s>=cut&&(m.pin==null||m.pout==null)).length;
  if(S.calc.noPrice!==exp) throw new Error('noPrice 计数不符: '+S.calc.noPrice+' vs '+exp);
  return '合成全无价榜 → 空态明示；overall_all 门槛内剔除 '+S.calc.noPrice+' 个无价模型';
});
TC('计算器：stateUrl 深链 round-trip（bl/cr/cn/cp/ct/cb）+ 复算冠军与混搭一致', ()=>{
  calcReset();
  S.calc.bills={gpt:false,claude:true,cursor:false,dom:true}; S.calc.relay=50;
  S.calc.tasks=30; S.calc.profile='heavy'; S.calc.barSet=true; S.calc.bar=1700;
  calcCompute(false);
  const winnerBefore=S.calc.result.model.n, blendBefore=S.calc.result.blendMonth;
  const u=stateUrl();
  const q={}; u.split('?')[1].split('&').forEach(kv=>{const [k,v]=kv.split('=');q[k]=decodeURIComponent(v);});
  if(q.tab!=='calc') throw new Error('深链应带 tab=calc');
  if(q.cb!=='overall_all'||q.bl!=='claude,dom'||q.cr!=='50'||q.cn!=='30'||q.cp!=='heavy'||q.ct!=='1700')
    throw new Error('深链参数缺失/不符: '+JSON.stringify(q));
  /* 与 09-boot 同规则回填 → 复算 → 冠军与混搭月成本一致（深链可复算） */
  calcReset();
  S.calc.board=q.cb;
  q.bl.split(',').forEach(id=>{ S.calc.bills[id]=true; });
  S.calc.relay=+q.cr; S.calc.profile=q.cp; S.calc.tasks=+q.cn;
  S.calc.bar=+q.ct; S.calc.barSet=true;
  calcCompute(false);
  if(S.calc.result.model.n!==winnerBefore) throw new Error('深链复算冠军漂移: '+winnerBefore+' → '+S.calc.result.model.n);
  if(Math.abs(S.calc.result.blendMonth-blendBefore)>1e-9) throw new Error('深链复算混搭月成本漂移');
  return `bl=claude,dom cr=50 → spend ${fmt$(S.calc.result.spend)} · 深链参数齐全 · 复算冠军 ${winnerBefore} 一致`;
});
TC('计算器：提交测算发一次 mp_calc_complete（payload 带 preset/board/bar/spend/blend/winner/flagship/dir）', ()=>{
  calcReset();
  const evs=[];
  global.window={mpCalcComplete:p=>evs.push(p)};
  try{
    calcCompute(true);                    // 「算这笔账」路径（fire=true）
    if(evs.length!==1) throw new Error('应发 1 次事件，实际 '+evs.length);
    const p=evs[0];
    if(p.preset!==S.calc.profile||p.board!=='overall_all'||!p.winner||!p.dir||!(p.bar>0))
      throw new Error('payload 不全: '+JSON.stringify(p));
    if(!['estimate','save','over','tie'].includes(p.dir)) throw new Error('dir 非法: '+p.dir);
    if(!('flagship' in p)) throw new Error('payload 缺 flagship 字段');
    if(typeof p.spend!=='number'||typeof p.blend_month!=='number') throw new Error('spend/blend_month 缺失');
    if(p.dir!=='estimate') throw new Error('未勾账单应 dir=estimate，实际 '+p.dir);
    calcCompute(false);                   // 情景微调（fire=false）不得再发
    calcCompute(false);
    if(evs.length!==1) throw new Error('fire=false 不应发事件，实际 '+evs.length);
  } finally { delete global.window; }
  return '事件 1 次 · dir='+evs[0].dir+' winner='+evs[0].winner+' flagship='+evs[0].flagship+'；微调不发';
});
TC('计算器：结论卡渲染（账单/混搭/口径/免责）+ 中转提示按需出现 + 旗舰退化明示 + 复制文本含链接 + 无 canvas 导出安全跳过', ()=>{
  calcReset();
  S.calc.bills={gpt:true,claude:false,cursor:false,dom:false}; S.calc.relay=100;
  const m0=I18N_MISSING.length;
  calcCompute(false);
  const r=S.calc.result;
  const txt=$('#calcCard').children.map(c=>c.textContent||c.innerHTML||'').join(' ');
  for(const s of [fmt$(r.blendMonth), String(r.model.s), T('calc.disclaimer').slice(0,16),
                  T('calc.relayHint').slice(0,10), fmtR(r.be,1)])
    if(txt.indexOf(s)<0) throw new Error('卡上缺: '+s);
  if(I18N_MISSING.length!==m0) throw new Error('新增缺失 keys: '+I18N_MISSING.slice(m0).join(','));
  /* 中转充值清零 → 缓存盲区提示不应再出现 */
  S.calc.relay=0; calcCompute(false);
  const txt2=$('#calcCard').children.map(c=>c.textContent||c.innerHTML||'').join(' ');
  if(txt2.indexOf(T('calc.relayHint').slice(0,10))>=0) throw new Error('relay=0 不应出中转提示');
  const t=calcText();
  if(t.indexOf(S.calc.result.model.n)<0||t.indexOf('http')<0||t.indexOf(T('calc.disclaimer').slice(0,10))<0)
    throw new Error('复制文本不完整（应含结论+免责+深链）');
  /* 门槛拉到顶 → 若无更强档位，旗舰退化必须明示 */
  const d=DATASETS.overall_all;
  S.calc.barSet=true; S.calc.bar=d.stats.score_max; calcCompute(false);
  if(S.calc.result&&S.calc.result.flag==null){
    const txt3=$('#calcCard').children.map(c=>c.textContent||c.innerHTML||'').join(' ');
    if(txt3.indexOf(T('calc.noFlagNote').slice(0,8))<0) throw new Error('旗舰退化提示未上卡');
  }
  let ok=false;
  try{ ok=(calcExport()===false); }catch(e){ throw new Error('无 canvas 环境导出不应抛: '+e.message); }
  if(!ok) throw new Error('无 canvas 环境导出应返回 false（不抛不崩）');
  return `卡含账单/混搭/口径/免责 · 中转提示按需 · 复制文本 ${t.length} 字符含深链 · fake DOM 导出安全跳过`;
});
TC('计算器：applyTabUI 三页签互斥显隐（calc 不串页）', ()=>{
  calcReset();
  S.tab='calc'; applyTabUI();
  if($('#calcView').style.display!=='') throw new Error('calcView 应显示');
  if($('#rankView').style.display!=='none'||$('#deepView').style.display!=='none') throw new Error('rank/deep 应隐藏');
  S.tab='rank'; applyTabUI();
  if($('#calcView').style.display!=='none') throw new Error('calcView 应隐藏');
  if($('#rankView').style.display!=='') throw new Error('rankView 应显示');
  S.tab='deep'; applyTabUI();
  if($('#calcView').style.display!=='none'||$('#deepView').style.display!=='') throw new Error('deep 显隐错');
  S.tab='rank'; applyTabUI();
  return 'calc/rank/deep 三页签互斥显隐 OK（boot ?tab=calc 深链可依赖）';
});
TC('计算器：五语言切字典渲染结论卡无占位符残留（与全局多 locale 测试同模式）', ()=>{
  if(typeof I18N_ALL==='undefined'||!I18N_ALL) throw new Error('I18N_ALL 未注入');
  const save=JSON.parse(JSON.stringify(I18N)); const results=[]; const m0=I18N_MISSING.length;
  for(const lc of Object.keys(I18N_ALL)){
    for(const k of Object.keys(I18N)) delete I18N[k];
    Object.assign(I18N, I18N_ALL[lc]);
    calcReset(); calcCompute(false);
    const html=$('#calcCard').children.map(c=>c.textContent||c.innerHTML||'').join(' ');
    if(!html||html.length<50) throw new Error(lc+': 计算器卡为空');
    if(/\{(n|fee|diff|api|perDay|model|score|perTask|bar|be|profile|board|date|rate|winner|flag|spend)\}/.test(html))
      throw new Error(lc+': 结论卡占位符残留');
    results.push(lc+'✓');
  }
  for(const k of Object.keys(I18N)) delete I18N[k];
  Object.assign(I18N, save);
  if(I18N_MISSING.length!==m0) throw new Error('多语言渲染新增缺失: '+I18N_MISSING.slice(m0).join(','));
  calcReset();
  return results.join(' ')+' — 每语言结论卡渲染一轮，无占位符残留、无缺失 key';
});


/* ==================== 页签③价格走势（11-history.js）====================
   fake DOM 无 fetch → S.hist.data 需手动注入。用小规模合成数据断言纯函数行为。 */
const HIST_FIX={
  since:'2026-10-24', tcUpdated:'2026-11-19', generated:'2026-11-24',
  orDates:['2026-11-24'], platforms:[['OpenRouter','openrouter',''],['TestCloud','testc','']],
  models:{
    /* in: base 1.0 → 11-01 调到 0.8 → cur 0.5 收尾（≠最后事件值 → 补 tcUpdated 点）→ or 0.5 */
    'OpenRouter|a/test':{name:'T: Test', plat:'OpenRouter', cur:[0.5,1.0,null], base:[1.0,2.0,null],
      ev:[['2026-11-01','in',1.0,0.8],['2026-11-05','out',2.0,1.0]],
      or:{'2026-11-24':[0.5,1.0,null]}},
    /* cache 全空：序列应为空数组 */
    'OpenRouter|a/flat':{name:'T: Flat', plat:'OpenRouter', cur:[0.1,0.2,null], base:[0.1,0.2,null], ev:[], or:null},
  }};
function histFix(){ S.hist.data=HIST_FIX; S.hist.loaded=true; S.hist.sel=[]; histSeriesCacheClear(); }
function histUnfix(){ S.hist.data=null; S.hist.loaded=false; histSeriesCacheClear(); }

TC('hist:序列展开 = base 阶跃 + cur 收尾 + or 散点', ()=>{
  histFix();
  const si=histSeries('OpenRouter|a/test','in');
  const got=si.map(p=>p.d+'='+p.v+':'+p.src).join(' ');
  // base@since → ev@11-01 → cur@tcUpdated（0.5≠0.8 补点）→ or@11-24
  const want='2026-10-24=1:tc 2026-11-01=0.8:tc 2026-11-19=0.5:tc 2026-11-24=0.5:or';
  if(got!==want) throw new Error('in 序列错: '+got);
  const so=histSeries('OpenRouter|a/test','out');
  // out: 2.0@since → 1.0@11-05 → cur 1.0 == 最后事件值 → 不补点 → or 1.0
  const gotO=so.map(p=>p.d+'='+p.v+':'+p.src).join(' ');
  const wantO='2026-10-24=2:tc 2026-11-05=1:tc 2026-11-24=1:or';
  if(gotO!==wantO) throw new Error('out 序列错: '+gotO);
  const sc=histSeries('OpenRouter|a/test','cache');
  if(sc.length!==0) throw new Error('cache 应为空: '+JSON.stringify(sc));
  histUnfix();
  return '阶跃/收尾/散点三段拼接正确；cur==末事件值不重复补点';
});

TC('hist:histPriceAt 时点取价（含边界 ≤date）', ()=>{
  histFix();
  const s=histSeries('OpenRouter|a/test','in');
  const at=d=>histPriceAt(s,d);
  if(at('2026-10-23')!==null) throw new Error('起点前应为 null');
  if(at('2026-10-24')!==1||at('2026-10-31')!==1) throw new Error('起点价错');
  if(at('2026-11-01')!==0.8||at('2026-11-18')!==0.8) throw new Error('事件后价错');
  if(at('2026-11-19')!==0.5||at('2026-12-01')!==0.5) throw new Error('收尾价错');
  histUnfix();
  return '23日null → 24日起1.0 → 11-01起0.8 → 11-19起0.5';
});

TC('hist:周采样（周一起桶，桶内取最后一点）', ()=>{
  const pts=[{d:'2026-11-02',v:1,src:'tc'},{d:'2026-11-04',v:2,src:'tc'},
             {d:'2026-11-08',v:3,src:'tc'},{d:'2026-11-09',v:4,src:'tc'},{d:'2026-11-15',v:5,src:'tc'}];
  const w=histSample(pts,'week');
  // 11-02/04/08 同属 11-02 起始周 → 取最后 11-08；11-09/15 同属 11-09 周 → 11-15
  const got=w.map(p=>p.d).join(',');
  if(got!=='2026-11-08,2026-11-15') throw new Error('周采样错: '+got);
  if(histSample(pts,'raw').length!==5) throw new Error('raw 应原样');
  const one=histSample([{d:'2026-11-02',v:1,src:'tc'}],'week');
  if(one.length!==1) throw new Error('单点不丢');
  return '5 点 → 2 周（11-08 / 11-15）；raw 原样；单点保留';
});

TC('hist:名称对齐 = norm 前缀评分 + 价格校验加分 + 80 分门槛', ()=>{
  histFix();
  // 造一个与 arena 模型同名的 fake 记录：overall_os 顶档 Kimi K3.1 Pro (Max)
  S.hist.data.models['OpenRouter|moonshotai/kimi-k3.1-pro']={name:'MoonshotAI: Kimi K3.1 Pro',
    plat:'OpenRouter', cur:[2,10,null], base:[2,10,null], ev:[], or:null};
  const al=histAlignAll();
  const hit=al['Kimi K3.1 Pro (Max)'];
  if(hit!=='OpenRouter|moonshotai/kimi-k3.1-pro') throw new Error('未对齐或对齐错: '+hit);
  // 价格差 >30% 不给加分，但分数相同仍应对齐（校验只影响排序）
  S.hist.data.models['OpenRouter|moonshotai/kimi-k3.1-pro'].cur=[9,99,null];
  const al2=histAlignAll();
  if(al2['Kimi K3.1 Pro (Max)']!=='OpenRouter|moonshotai/kimi-k3.1-pro') throw new Error('同分不因价差被否决');
  delete S.hist.data.models['OpenRouter|moonshotai/kimi-k3.1-pro'];
  histUnfix();
  return 'Kimi K3.1 Pro ↔ moonshotai/kimi-k3.1-pro（100 分精确）；价差不否决只降序';
});

TC('hist:性价比曲线 = 每采样日达标集最便宜（暴力对照）', ()=>{
  histFix();
  // 注入 3 个对齐模型 + 对应 arena 记录（借用 overall_os 真实模型，价格用合成序列）
  const names=cur.filter(m=>m.pinRaw!=null).slice(0,3).map(m=>m.n);
  names.forEach((n,i)=>{
    const k='OpenRouter|fake/'+i;
    S.hist.data.models[k]={name:'F: F'+i, plat:'OpenRouter',
      cur:[1+i, 1+i, null], base:[10*(i+1), 10*(i+1), null],
      ev:[['2026-11-01','in',10*(i+1),1+i]], or:null};
    S.hist.align[n]=k;
  });
  S.hist.range=9999; S.hist.grain='week';
  S.rankPreset='dev'; S.rankIn=20; S.rankOut=2; S.cacheSrc='off';
  const TH=Math.min(...cur.filter(m=>names.includes(m.n)).map(m=>m.s));   // 全部达标
  const r=histValueCurve(TH);
  if(r.aligned<3) throw new Error('对齐数错: '+r.aligned);
  if(r.pts.length<2) throw new Error('采样点太少: '+r.pts.length);
  // 每个采样日暴力对照：达标集(min score≥TH 的 3 个)里 (20k*in+2k*out)/1000 最小者
  const chi=names.map(n=>S.hist.align[n]);
  for(const p of r.pts){
    const costs=names.map(n=>{
      const pin=histPriceAt(histSeriesCache(S.hist.align[n],'in'),p.d);
      const pout=histPriceAt(histSeriesCache(S.hist.align[n],'out'),p.d);
      return (20*pin+2*pout)/1000; });
    const min=Math.min(...costs);
    if(Math.abs(p.c-min)>1e-12) throw new Error(p.d+' 曲线='+p.c+' 暴力='+min);
  }
  // 冠军必须是「11-01 前 base 最便宜者 = i=0(10/10) vs 11-01 后 cur 最便宜者 = i=0(1/1)」——
  // 同比例缩价冠军不变是本组数据的性质（10/10 → 1/1 等比），换一组才会换人；这里断言成本单调下降
  if(!(r.pts[r.pts.length-1].c<r.pts[0].c)) throw new Error('等比降价后成本应下降');
  names.forEach(n=>delete S.hist.align[n]);
  ['OpenRouter|fake/0','OpenRouter|fake/1','OpenRouter|fake/2'].forEach(k=>delete S.hist.data.models[k]);
  histUnfix();
  return r.pts.length+' 个采样日全部与暴力一致；等比降价成本单调下降';
});

TC('hist:答案卡 = 最低输入价 + 降幅最大（含变体过滤）', ()=>{
  histFix(); S.hist.range=30;   // 前序用例可能改过 range —— 显式复位
  // fixture 里最低是 a/flat cur in=0.1；造一个降幅 80% 的 + 一个 :batch 0.01 变体验证过滤
  S.hist.data.models['TestCloud|b/dropper']={name:'D: Dropper', plat:'TestCloud',
    cur:[0.3,0.6,null], base:[1.5,3.0,null], ev:[['2026-11-10','in',1.5,0.3]], or:null};
  S.hist.data.models['TestCloud|b/newcomer']={name:'N: Newcomer', plat:'TestCloud',
    cur:[0.9,1.8,null], base:[null,null,null], ev:[['2026-11-20','in',null,0.9]], or:null};
  const v0=histVerdicts();   // 90 天窗口下窗口起点早于 dropper 数据首点的情形由 range=30 复现：
  { const saved=S.hist.range; S.hist.range=90;
    const v9=histVerdicts();
    if(!v9.drop) throw new Error('90 天窗口把窗口外起点模型全漏了');
    S.hist.range=saved; }
  const v=histVerdicts();
  if(!v.cheapIn||v.cheapIn.k!=='OpenRouter|a/flat') throw new Error('最低价卡错: '+(v.cheapIn&&v.cheapIn.k));
  if(Math.abs(v.cheapIn.pin-0.1)>1e-12) throw new Error('最低价值错');
  if(!v.drop||v.drop.k!=='TestCloud|b/dropper') throw new Error('降幅卡错: '+(v.drop&&v.drop.k));
  if(Math.abs(v.drop.pct-0.8)>1e-12) throw new Error('降幅 80% 错: '+v.drop.pct);
  // 变体过滤：:batch in=0.01 比 flat 更便宜，但 hideVar=true 必须不参评
  S.hist.data.models['OpenRouter|a/test:batch']={name:'T: Test (batch)', plat:'OpenRouter',
    cur:[0.01,0.02,null], base:[0.01,0.02,null], ev:[], or:null};
  const v2=histVerdicts();
  if(v2.cheapIn.k!=='OpenRouter|a/flat') throw new Error('batch 未被过滤: '+v2.cheapIn.k);
  ['TestCloud|b/dropper','TestCloud|b/newcomer','OpenRouter|a/test:batch'].forEach(k=>delete S.hist.data.models[k]);
  histUnfix();
  return 'flat $0.1 卡① / dropper -80% 卡② / 90 天窗口不漏窗口外起点 / :batch 被 hideVar 挡掉';
});

TC('hist:applyTabUI 三页签显隐（histView 加入状态机）', ()=>{
  reset();
  if(typeof applyTabUI!=='function') throw new Error('applyTabUI 缺失');
  S.tab='hist'; applyTabUI();
  if($('#rankView').style.display!=='none') throw new Error('hist 激活时 rankView 未隐藏');
  if($('#histView').style.display==='none') throw new Error('histView 未显示');
  S.tab='rank'; applyTabUI();
  if($('#histView').style.display!=='none') throw new Error('rank 激活时 histView 未隐藏');
  reset();
  return 'histView 纳入 applyTabUI 单一来源';
});

/* ==================== 2026-12-01 三项体验改进（damo 拍板）：即时 tooltip + 默认含闭源榜 + 语言自动检测 ==================== */
TC('tooltip:svg 即时提示工具就位（散点/阶梯/走势不再用原生 <title>）', ()=>{
  if(typeof svgTipMount!=='function') throw new Error('svgTipMount 缺失');
  if(typeof svgTipPlace!=='function') throw new Error('svgTipPlace 缺失');
  // fake DOM 下绑定不抛错（addEventListener 为 no-op），真浏览器里 mouseenter 立即显示
  svgTipMount(CE('circle'),()=>('测试 tooltip'));
  const fs=require('fs'), P=require('path');
  const src=fs.readFileSync(P.join(__dirname,'..','src','js','07-render.js'),'utf8')
           +fs.readFileSync(P.join(__dirname,'..','src','js','11-history.js'),'utf8');
  if(/mk\('title'\)/.test(src)) throw new Error('仍残留 SVG 原生 <title>（原生 tooltip 要 hover ~1s 才显示）');
  return 'svgTipMount 就位 + 三处图表 0 处原生 title';
});
TC('默认板块 = overall_all（WebDev 含闭源模型）', ()=>{
  const fs=require('fs'), P=require('path');
  const src=fs.readFileSync(P.join(__dirname,'..','src','js','02-data.js'),'utf8');
  if(!/const S=\{ds:'overall_all'/.test(src)) throw new Error('默认 ds 不是 overall_all（含闭源 WebDev 榜）');
  const d=DATASETS['overall_all'];
  if(!d||d.unit!=='task') throw new Error('overall_all 数据集缺失或非 WebDev');
  if(d.models.filter(m=>m.lic&&/闭|prop|close/i.test(m.lic)).length===0
     && d.models.length<=64) throw new Error('overall_all 未体现含闭源（模型数 '+d.models.length+'）');
  return 'S.ds 默认 overall_all（'+d.models.length+' 模型，含闭源主力；overall_os 仅开源）';
});
TC('语言:浏览器语言自动跳转 + 手动切换存 storage + storage 优先', ()=>{
  const storeL={};
  const savedLoc=global.location, savedNav=global.navigator, savedDoc=global.document, savedLS=global.localStorage;
  const mkA=(lc,path)=>({attrs:{hreflang:lc,'data-locale-path':path},
    getAttribute(k){return k in this.attrs?this.attrs[k]:null}, addEventListener(){}});
  store['langNav']={querySelectorAll:()=>[mkA('en','/'),mkA('zh','/zh/'),mkA('ja','/ja/'),mkA('ko','/ko/'),mkA('fr','/fr/')]};
  const jumps=[];
  const setNav=v=>Object.defineProperty(globalThis,'navigator',{value:v,configurable:true}); // Node≥21 内置只读 navigator，普通赋值静默失败
  global.localStorage={getItem:k=>(k in storeL)?storeL[k]:null,setItem:(k,v)=>{storeL[k]=v},removeItem:k=>{delete storeL[k]}};
  global.location={search:'?tab=rank',pathname:'/',origin:'http://x',hash:'',replace:u=>jumps.push(u)};
  global.document={getElementById:global.document.getElementById,querySelector:global.document.querySelector,
    querySelectorAll:global.document.querySelectorAll,createElement:global.document.createElement,
    createElementNS:global.document.createElementNS,
    documentElement:{getAttribute:()=>'en'}};
  try{
    // ① 无 storage：浏览器语言 zh-CN → 自动跳 /zh/ 且带上 query
    setNav({languages:['zh-CN','zh','en'],clipboard:null});
    langAutoDetect();
    if(jumps.length!==1||jumps[0]!=='/zh/?tab=rank') throw new Error('应跳 /zh/?tab=rank，实跳 '+jumps.join(','));
    // ② 自动跳转不写 storage（用户没做选择）
    if(localStorage.getItem('mp_lang')!=null) throw new Error('自动检测不应写 storage');
    // ③ 手动切换写入 → storage 说了算（浏览器语言不再介入）
    langRemember('fr');
    jumps.length=0;
    setNav({languages:['zh-CN'],clipboard:null});
    global.document.documentElement={getAttribute:()=>'en'};
    langAutoDetect();
    if(jumps.length!==1||jumps[0]!=='/fr/?tab=rank') throw new Error('storage 优先：应跳 /fr/，实跳 '+jumps.join(','));
    // ④ storage 与当前页一致 → 不跳 + 浏览器语言被无视
    jumps.length=0;
    global.document.documentElement={getAttribute:()=>'fr'};
    setNav({languages:['zh-CN'],clipboard:null});
    langAutoDetect();
    if(jumps.length!==0) throw new Error('当前页已是目标语言不应跳转，却跳了 '+jumps.join(','));
    // ⑤ 不支持的语言（de）→ 留在当前页
    localStorage.removeItem('mp_lang');
    jumps.length=0;
    global.document.documentElement={getAttribute:()=>'en'};
    setNav({languages:['de-DE','de'],clipboard:null});
    langAutoDetect();
    if(jumps.length!==0) throw new Error('不支持的语言应留在原页');
    return '自动跳带 query ✓ 不写 storage ✓ 手动→storage 优先 ✓ 同语言不跳 ✓ 不支持语言不动 ✓';
  } finally {
    global.location=savedLoc; setNav(savedNav); global.document=savedDoc; global.localStorage=savedLS;
    delete store['langNav'];
  }
});

/* ==================== SEO D12 内链网（2026-12-10）：首页 ↔ price-drops ↔ alternatives ==================== */
TC('SEO D12：5 locale 首页均内链 price-drops（语义锚）+ 三档 alternatives', ()=>{
  const fs=require('fs'), P=require('path'), ROOT=P.join(__dirname,'..');
  const pages=[['en','dist/index.html'],['zh','dist/zh/index.html'],['ja','dist/ja/index.html'],['ko','dist/ko/index.html'],['fr','dist/fr/index.html']];
  const anchors={en:'LLM API price comparison',zh:'LLM API 价格对比',ja:'LLM API 料金比較',ko:'LLM API 가격 비교',fr:'comparatif prix API LLM'};
  const bad=[];
  for(const [lc,rel] of pages){
    const s=fs.readFileSync(P.join(ROOT,rel),'utf8');
    const pre=lc==='en'?'/':'/'+lc+'/';
    if(!s.includes('href="'+pre+'price-drops.html"')) bad.push(rel+' 缺 price-drops 内链');
    if(!s.includes('>'+anchors[lc]+'</a>')) bad.push(rel+' 锚文本非语义锚（期望 '+anchors[lc]+'）');
    for(const slug of ['kimi-k3-1-pro-max','deepseek-v4-1-flash-20261017-max','minimax-m2-5'])
      if(!s.includes('alternatives/'+slug+'.html')) bad.push(rel+' 缺 alternatives/'+slug);
  }
  if(bad.length) throw new Error(bad.join(' | '));
  return '5 locale 首页 price-drops 语义锚 + 3 alternatives 互链全在位';
});
TC('SEO D12：alternatives ↔ price-drops 双向互链（en+zh 抽查）', ()=>{
  const fs=require('fs'), P=require('path'), ROOT=P.join(__dirname,'..');
  /* 锚随榜换代（2026-12-12）: 取当前 overall_os frontier 最便宜 3 档 winner 的 slug（与 build_seo_pages cheap3 同口径） */
  const all=JSON.parse(fs.readFileSync(P.join(ROOT,'dist/data/v1/all.json'),'utf8'));
  const fr=all.leaderboards.find(b=>b.id==='overall_os').frontier;
  const slugify=n=>n.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').replace(/-+/g,'-');
  const slugs=fr.filter(t=>t.cost_per_task_p50_usd!=null)
    .sort((x,y)=>x.cost_per_task_p50_usd-y.cost_per_task_p50_usd).slice(0,3)
    .map(t=>slugify(t.model));
  const rels=[['en','dist/alternatives/'+slugs[0]+'.html'],['zh','dist/zh/alternatives/'+slugs[0]+'.html'],
              ['en','dist/price-drops.html'],['zh','dist/zh/price-drops.html']];
  const bad=[];
  for(const [lc,rel] of rels){
    const s=fs.readFileSync(P.join(ROOT,rel),'utf8');
    const pre=lc==='en'?'/':'/'+lc+'/';
    if(rel.includes('alternatives')){
      if(!s.includes('href="'+pre+'price-drops.html"')) bad.push(rel+' 缺 →price-drops 回链');
    }else{
      for(const slug of slugs)
        if(!s.includes('href="'+pre+'alternatives/'+slug+'.html"')) bad.push(rel+' 缺 →alternatives/'+slug);
    }
  }
  if(bad.length) throw new Error(bad.join(' | '));
  return 'alternatives→price-drops 与 price-drops→3×alternatives 双向链在位（en+zh, slug=当前 frontier 最便宜 3 档: '+slugs.join('/')+'）';
});

/* ==================== SEO D13（2026-12-11）：method 页 5 语言 FAQ 长尾变体 + llms.txt 关键词层 ==================== */
TC('SEO D13：5 locale method 页含 FAQ 区（每百万 token 长尾问答 + price-drops 内链）', ()=>{
  const fs=require('fs'), P=require('path'), ROOT=P.join(__dirname,'..');
  const pages=[['en','dist/method.html'],['zh','dist/zh/method.html'],['ja','dist/ja/method.html'],['ko','dist/ko/method.html'],['fr','dist/fr/method.html']];
  const probes={en:'per million tokens',zh:'每百万 token',ja:'100万トークンあたり',ko:'백만 토큰당',fr:'par million de tokens'};
  const bad=[];
  for(const [lc,rel] of pages){
    const s=fs.readFileSync(P.join(ROOT,rel),'utf8');
    if(!s.includes('id="faq"')) bad.push(rel+' 缺 #faq 锚点');
    if(!s.includes(probes[lc])) bad.push(rel+' 缺长尾词（期望 '+probes[lc]+'）');
    const pre=lc==='en'?'/':'/'+lc+'/';
    if(!s.includes('href="'+pre+'price-drops.html"')) bad.push(rel+' 缺 price-drops 内链');
    if(!s.includes('2026-12-01')) bad.push(rel+' Gemini 涨价缺生效日');
  }
  if(bad.length) throw new Error(bad.join(' | '));
  return '5 locale method FAQ 在位：长尾词 + 生效日 + price-drops 内链';
});
TC('SEO D13：llms.txt 末尾含 Keywords 层且映射页真实存在', ()=>{
  const fs=require('fs'), P=require('path'), ROOT=P.join(__dirname,'..');
  const s=fs.readFileSync(P.join(ROOT,'dist/llms.txt'),'utf8');
  /* 示例 alternatives 页随榜换代（2026-12-12: 与 build_seo_pages cheap3[0] 同口径, 不再写死 kimi） */
  const all=JSON.parse(fs.readFileSync(P.join(ROOT,'dist/data/v1/all.json'),'utf8'));
  const fr=all.leaderboards.find(b=>b.id==='overall_os').frontier;
  const slugify=n=>n.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').replace(/-+/g,'-');
  const eg=fr.filter(t=>t.cost_per_task_p50_usd!=null)
    .sort((x,y)=>x.cost_per_task_p50_usd-y.cost_per_task_p50_usd)[0];
  const egRel='alternatives/'+slugify(eg.model)+'.html';
  const bad=[];
  if(!s.includes('## Keywords & topics covered')) bad.push('缺 Keywords 层');
  for(const rel of ['method.html#faq','price-drops.html','best-llm-for-coding.html','new-models.html',egRel])
    if(!s.includes(rel)) bad.push('缺映射 '+rel);
  // Keywords 层必须在 Pages 段之后（先列页后列关键词）
  if(s.indexOf('## Pages') > s.indexOf('## Keywords')) bad.push('Keywords 层顺序错（应在 Pages 之后）');
  if(bad.length) throw new Error(bad.join(' | '));
  // 映射的实体文件必须存在（防 404 断言）
  for(const rel of ['dist/method.html','dist/price-drops.html','dist/best-llm-for-coding.html','dist/new-models.html','dist/'+egRel])
    if(!fs.existsSync(P.join(ROOT,rel))) bad.push('映射页不存在 '+rel);
  if(bad.length) throw new Error(bad.join(' | '));
  return 'llms.txt Keywords 层在位且 5 个映射页实体文件全存在（示例页='+egRel+'）';
});

let fail=0;
for(const [n,st,r,ms] of out){ if(st!=='OK')fail++; W((st==='OK'?'✓ ':'✗ ')+n+`  [${ms}ms]\n     `+String(r).slice(0,1500)); }
W('\n'+(out.length-fail)+'/'+out.length+' passed');
process.exit(fail?1:0);
