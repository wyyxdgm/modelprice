
/* ==================== 页签③价格走势 ====================
   三个数据源拼出「提供商 × 模型 × 时间」的价格立方体：
   · tokencanopy/price 回填（85 平台，09-02 起）：base（窗口起点价）+ ev（真调价事件阶跃）+ cur（tc 末端价）
   · 自建 OpenRouter 每日快照（fetch_openrouter.py）：or{date:[in,out,cache]} 散点
   · arena.ai 榜面价 + Arena Score（内嵌 DATA）：厂商官方口径 + 性价比分母
   性价比曲线 = 门槛 T 下达标集里画像成本最低者随时间变化（复用排行榜画像参数 S.rankIn/Out）。
   arena↔历史模型的对齐在运行时生成（norm + 前缀评分 + 价格校验加分），不维护静态映射表。 */
S.hist={loaded:false, data:null, sel:[], metric:'in', plat:'all', range:30, grain:'week',
        hideVar:true, T:null, TSet:false, align:{}, events:[]};

const HIST_METRICS=['in','out','cache'];
const HIST_MI={in:0,out:1,cache:2};

/* ---------- 名称对齐：arena 模型 → OpenRouter|id ---------- */
function histNorm(s){
  s=String(s).toLowerCase().replace(/\(.*?\)/g,'');
  s=s.replace(/20261017/g,'1017').replace(/20260910/g,'0910')
     .replace(/-flash/g,' flash').replace(/-pro/g,' pro').replace(/-max/g,' max');
  return s.replace(/[^a-z0-9]/g,'');
}
function histAlignAll(){
  const H=S.hist.data; if(!H) return {};
  const ork=Object.keys(H.models).filter(k=>k.indexOf('OpenRouter|')===0);
  const out={};
  for(const ds in DATASETS) for(const m of DATASETS[ds].models){
    if(out[m.n]) continue;
    const n=histNorm(m.n); if(!n) continue;
    let best=null;
    for(const k of ork){
      const mm=H.models[k], oid=k.slice(11);
      const cands=[histNorm(oid.split('/')[1]||'').replace(/(batch|free)$/,''),
                   histNorm((mm.name.split(':')[1]||mm.name))];
      let sc=0;
      for(const cid of cands){
        if(!cid) continue;
        if(cid===n) sc=Math.max(sc,100);
        else if((cid.indexOf(n)===0||n.indexOf(cid)===0)&&Math.min(cid.length,n.length)>=8) sc=Math.max(sc,80);
        else if(cid.indexOf(n)>=0||n.indexOf(cid)>=0) sc=Math.max(sc,60);
      }
      if(sc>0&&best&&sc<=best.sc) continue;
      const c=mm.cur;
      if(sc>0&&c[0]!=null&&m.pinRaw!=null&&Math.abs(c[0]-m.pinRaw)/m.pinRaw<0.3) sc+=10;
      if(sc>0&&(!best||sc>best.sc)) best={sc,k};
    }
    if(best&&best.sc>=80) out[m.n]=best.k;
  }
  return out;
}

/* ---------- 时间序列展开 ----------
   tc 段 = 阶跃：base 起点 → 每个 ev 跳变 → cur 收尾；
   or 段 = 每日散点（与 tc 用同一 v 轴，画图时区分线型）。
   返回 [{d:'YYYY-MM-DD', v, src}] 按 d 升序。 */
function histSeries(key,metric){
  const H=S.hist.data, m=H.models[key]; if(!m) return null;
  const mi=HIST_MI[metric], out=[];
  let v=(m.base&&m.base[mi]!=null)?m.base[mi]:null;
  if(v!=null) out.push({d:H.since, v, src:'tc'});
  for(const e of m.ev){
    if(e[1]!==metric) continue;
    v=e[3];
    out.push({d:e[0], v, src:'tc'});
  }
  if(v==null&&m.cur&&m.cur[mi]!=null){ out.push({d:H.tcUpdated, v:m.cur[mi], src:'tc'}); }
  else if(m.cur&&m.cur[mi]!=null&&(!out.length||out[out.length-1].d<H.tcUpdated)
          &&Math.abs(out[out.length-1].v-m.cur[mi])>1e-12){
    out.push({d:H.tcUpdated, v:m.cur[mi], src:'tc'});
  }
  if(m.or) for(const d in m.or){
    const val=m.or[d][mi];
    if(val!=null) out.push({d, v:val, src:'or'});
  }
  out.sort((a,b)=>a.d<b.d?-1:1);
  return out;
}
/* 时点有效价：≤date 的最后一点（缺 → null）。二分没必要，点数 <100 直接扫。 */
function histPriceAt(series,date){
  let r=null;
  for(const p of series){ if(p.d<=date) r=p.v; else break; }
  return r;
}

/* ---------- 周采样：每 ISO 周（周一起）取桶内最后一点 ---------- */
function histSample(pts,grain){
  if(grain!=='week') return pts;
  const buckets={};
  for(const p of pts){
    const d=new Date(p.d+'T00:00:00Z');
    const day=(d.getUTCDay()+6)%7;                       // Mon=0
    const mon=new Date(d); mon.setUTCDate(d.getUTCDate()-day);
    const wk=mon.toISOString().slice(0,10);
    const b=buckets[wk];
    if(!b||p.d>b.d) buckets[wk]=p;
  }
  return Object.keys(buckets).sort().map(k=>buckets[k]);
}

/* ---------- 画像成本（历史口径）：与 dailyCost 同公式，价格取自历史序列 ----------
   注意这里不走峰谷/促销引擎（那是「现在」的单时点修正），历史曲线的诚实口径 =
   当天渠道实际标价。缓存折扣沿用左栏口径（cacheSrc/cacheHit 可调，联动）。 */
function histDailyCost(m,key,date){
  if(m.pinRaw==null||m.poutRaw==null||S.rankPreset==='board') return null;
  const H=S.hist.data, k=H.models[key], mi={in:0,out:1,cache:2};
  const pin=histPriceAt(histSeriesCache(key,'in'),date);
  const pout=histPriceAt(histSeriesCache(key,'out'),date);
  if(pin==null||pout==null) return null;
  const cr=cacheRatioOf(m);
  let pinEff=pin;
  if(cr){ const h=S.cacheHit; pinEff=(1-h)*pin*writeMultOf(m)+h*pin*cr.r; }
  return (S.rankIn*pinEff+S.rankOut*pout)/1000;
}
/* 序列缓存：一次渲染里同一序列被反复取点（性价比曲线 模型数×天数 次），memo 掉 */
const _hSeriesCache={};
function histSeriesCache(key,metric){
  const k2=key+'|'+metric;
  if(!_hSeriesCache[k2]) _hSeriesCache[k2]=histSeries(key,metric);
  return _hSeriesCache[k2];
}
function histSeriesCacheClear(){ for(const k in _hSeriesCache) delete _hSeriesCache[k]; }

/* ---------- 性价比时间曲线：门槛 TH 下每个采样日的达标冠军 ----------
   返回 {pts:[{d,c,n}], aligned:N, missing:[...]} */
function histValueCurve(TH){
  const H=S.hist.data, ds=DATASETS[S.ds];
  const aligned=ds.models.filter(m=>S.hist.align[m.n]&&m.s!=null&&m.cRaw!=null);
  const dates=new Set();
  for(const m of aligned){
    const s=histSeriesCache(S.hist.align[m.n],'in')||[];
    s.forEach(p=>dates.add(p.d));
  }
  const dts=[...dates].sort().filter(d=>{
    if(S.hist.range>=9999) return true;
    const H2=S.hist.data;
    const latest=H2.orDates.length?H2.orDates[H2.orDates.length-1]:(H2.tcUpdated||H2.generated);
    return d>=addDays(latest,-S.hist.range);
  });
  const sampled=histSample(dts.map(d=>({d,v:0,src:'x'})),S.hist.grain).map(p=>p.d);
  const pts=[];
  for(const d of sampled){
    let best=null;
    for(const m of aligned){
      if(m.s<TH) continue;
      const c=histDailyCost(m,S.hist.align[m.n],d);
      if(c==null) continue;
      if(!best||c<best.c-1e-12||(Math.abs(c-best.c)<=1e-12&&m.s>best.m.s)) best={m,c};
    }
    if(best) pts.push({d,c:best.c,n:best.m.n});
  }
  return {pts, aligned:aligned.length};
}
function addDays(iso,n){ const d=new Date(iso+'T00:00:00Z'); d.setUTCDate(d.getUTCDate()+n); return d.toISOString().slice(0,10); }

/* ---------- 答案卡数据 ---------- */
function histVerdicts(){
  const H=S.hist.data, latest=H.orDates.length?H.orDates[H.orDates.length-1]:(H.tcUpdated||H.generated);
  /* 卡① 当前最低输入价（>0，免费档 :free 另算不计） */
  let cheapIn=null;
  for(const k in H.models){
    if(S.hist.hideVar&&/:(batch|free)$/.test(k)) continue;
    if(S.hist.plat!=='all'&&H.models[k].plat!==S.hist.plat) continue;
    const m=H.models[k];
    const pin=(m.cur&&m.cur[0]!=null)?m.cur[0]:histPriceAt(histSeriesCache(k,'in'),latest);
    const pout=(m.cur&&m.cur[1]!=null)?m.cur[1]:histPriceAt(histSeriesCache(k,'out'),latest);
    if(pin==null||pin<=0||pout==null) continue;
    if(!cheapIn||pin<cheapIn.pin) cheapIn={k,pin,pout,name:m.name,plat:m.plat};
  }
  /* 卡② 近 N 天降幅最大（起点=窗口起点价 or 首事件，末端=最新价；取当前仍有价的） */
  let drop=null;
  const since=addDays(latest,-Math.min(S.hist.range,90));
  for(const k in H.models){
    if(S.hist.hideVar&&/:(batch|free)$/.test(k)) continue;
    if(S.hist.plat!=='all'&&H.models[k].plat!==S.hist.plat) continue;
    const m=H.models[k];
    const s0=histSeriesCache(k,'in'); if(!s0||s0.length<2) continue;
    /* 窗口起点早于该模型数据首点（新上架）→ 用首点价当起点，否则 90 天窗口下新模型全部漏评 */
    const first=histPriceAt(s0,since)??s0[0].v, last=histPriceAt(s0,latest);
    if(first==null||last==null||first<=0||last<=0||last>=first) continue;
    const pct=1-last/first;
    if(!drop||pct>drop.pct) drop={k,name:m.name,plat:m.plat,first,last,pct};
  }
  return {cheapIn,drop,latest};
}

/* ---------- 渲染 ---------- */
const HIST_COLORS=['#4cc9f0','#3ddc97','#f5c542','#ff6b8a','#b388ff','#7ee787','#ffa657','#79c0ff','#f2a2c0','#56d4bd','#e3b341','#d2a8ff'];
function histAxisDates(pts){
  const ds=[...new Set(pts.map(p=>p.d))].sort();
  return ds.length>1?ds:[ds[0]||'',addDays(ds[0]||'2026-01-01',1)];
}
function histDateX(d,d0,d1,x0,x1){ return x0+(new Date(d)-new Date(d0))/(new Date(d1)-new Date(d0))*(x1-x0); }

function renderHistChart(){
  const svg=$('#histChart'); svg.innerHTML='';
  const note=$('#histNote');
  if(!S.hist.loaded){ note.textContent=T('hist.loading'); return; }
  const H=S.hist.data;
  const latest=H.orDates.length?H.orDates[H.orDates.length-1]:(H.tcUpdated||H.generated);
  const since=S.hist.range>=9999?null:addDays(latest,-S.hist.range);
  const series=S.hist.sel.map(k=>({k,pts:histSample(
      (histSeriesCache(k,S.hist.metric)||[]).filter(p=>!since||p.d>=since),S.hist.grain)}))
    .filter(x=>x.pts&&x.pts.length);
  if(!series.length){ note.textContent=T('hist.noSeries'); return; }
  const all=series.flatMap(x=>x.pts);
  const d0=all.reduce((a,p)=>p.d<a?p.d:a,all[0].d), d1=all.reduce((a,p)=>p.d>a?p.d:a,all[0].d);
  const vals=all.map(p=>p.v).filter(v=>v>0);
  let lo=Math.min(...vals), hi=Math.max(...vals);
  if(hi-lo<1e-9){ lo*=0.9; hi*=1.1; }
  const W=chartW(svg,900), Hh=300, g={t:16,r:20,b:44,l:64};
  svg.setAttribute('viewBox',`0 0 ${W} ${Hh}`);
  const {FS,LFS,WFS}=chartFS(W); const narrow=W<620;
  const x0=g.l,x1=W-g.r,y0=Hh-g.b,y1=g.t;
  const sx=d=>histDateX(d,d0,d1,x0,x1);
  const sy=v=>y0-logScale(clamp(v,lo,hi),lo,hi)*(y0-y1);

  niceTicks(lo,hi).forEach(t=>{
    svg.appendChild(mk('line',{x1:x0,x2:x1,y1:sy(t),y2:sy(t),stroke:'rgba(255,255,255,0.07)'}));
    svg.appendChild(tx(x0-8,sy(t)+3,fmt$(t),'lbl','end',FS));
  });
  [[d0,'start'],[addDays(d0,Math.round((new Date(d1)-new Date(d0))/86400000/2)),'middle'],[d1,'end']].forEach(([d,an])=>{
    if(!d||d<d0) return;
    svg.appendChild(tx(sx(d),y0+16,d.slice(5),an==='middle'?'lbl':'lbl',an,FS));
  });
  const metricLab=T('hist.m_'+S.hist.metric);
  svg.appendChild(tx(x0-8,y1-6,metricLab+' $/M','lbl','end',FS));

  series.forEach((x,i)=>{
    const col=HIST_COLORS[i%HIST_COLORS.length];
    /* 30 天窗口下无事件模型可能只剩 1 个 tc 点 —— 画不出线，落一枚可识别的圆点 */
    if(x.pts.length===1&&x.pts[0].v>0){
      svg.appendChild(mk('circle',{cx:sx(x.pts[0].d),cy:sy(clamp(x.pts[0].v,lo,hi)),r:4,fill:col}));
    }
    let prev=null, dstr='';
    for(const p of x.pts){
      if(p.v<=0){ prev=null; continue; }
      const X=sx(p.d), Y=sy(clamp(p.v,lo,hi));
      if(prev&&prev.src==='tc'&&p.src==='tc') dstr+=`L${X.toFixed(1)},${Y.toFixed(1)} `;
      else dstr+=(dstr?'M':'M')+X.toFixed(1)+','+Y.toFixed(1)+' ';
      prev=p;
    }
    if(dstr) svg.appendChild(mk('path',{d:dstr,fill:'none',stroke:col,'stroke-width':2,'stroke-opacity':0.9}));
    x.pts.filter(p=>p.src==='or'&&p.v>0).forEach(p=>{
      svg.appendChild(mk('circle',{cx:sx(p.d),cy:sy(clamp(p.v,lo,hi)),r:2.4,fill:col,'fill-opacity':0.85}));
    });
    const last=x.pts[x.pts.length-1];
    if(last&&last.v>0&&!narrow&&series.length<=6){
      const nm=(H.models[x.k].name||x.k).split(': ').slice(-1)[0];
      svg.appendChild(tx(sx(last.d)+5,sy(clamp(last.v,lo,hi))+3,nm.slice(0,22),'lbl','start',LFS)).setAttribute('fill',col);
    }
    const tt=mk('title'); tt.textContent=histSeriesTip(x); svg.appendChild(tt);
  });
  note.innerHTML=TF('hist.chartNote',{n:series.length,metric:metricLab,
    src:T('hist.srcMix'),d0,d1});
}
function histSeriesTip(x){
  const H=S.hist.data;
  return x.pts.map(p=>`${p.d} ${fmt$(p.v)}${p.src==='or'?' ·OR':''}`).slice(-14).join('\n');
}

function renderHistValue(){
  const svg=$('#histValue'), note=$('#histValueNote'); svg.innerHTML='';
  if(!S.hist.loaded){ note.textContent=T('hist.loading'); return; }
  const ds=DATASETS[S.ds], st=ds.stats;
  if(S.hist.T==null) S.hist.T=Math.round(st.score_max-(st.score_max-st.score_min)*0.3);
  S.hist.T=clamp(S.hist.T,st.score_min,st.score_max);
  $('#histT').min=st.score_min; $('#histT').max=st.score_max; $('#histT').value=String(S.hist.T);
  $('#histTLab').textContent=T('rank.ge')+S.hist.T;
  const r=histValueCurve(S.hist.T);
  $('#histAlign').textContent=TF('hist.aligned',{n:r.aligned,total:ds.models.length});
  if(r.pts.length<2){ note.textContent=T('hist.noValue'); return; }
  const W=chartW(svg,900), Hh=260, g={t:16,r:20,b:44,l:64};
  svg.setAttribute('viewBox',`0 0 ${W} ${Hh}`);
  const {FS,LFS,WFS}=chartFS(W); const narrow=W<620;
  const x0=g.l,x1=W-g.r,y0=Hh-g.b,y1=g.t;
  const d0=r.pts[0].d, d1=r.pts[r.pts.length-1].d;
  const sx=d=>histDateX(d,d0,d1,x0,x1);
  let lo=Math.min(...r.pts.map(p=>p.c)), hi=Math.max(...r.pts.map(p=>p.c));
  if(hi-lo<1e-9){ lo*=0.9; hi*=1.1; }
  const pad=(hi-lo)*0.15; lo=Math.max(0,lo-pad); hi+=pad;
  const sy=v=>y0-((v-lo)/(hi-lo))*(y0-y1);
  niceTicks(Math.max(lo,1e-4),hi).filter(v=>v>=lo&&v<=hi).forEach(t=>{
    svg.appendChild(mk('line',{x1:x0,x2:x1,y1:sy(t),y2:sy(t),stroke:'rgba(255,255,255,0.07)'}));
    svg.appendChild(tx(x0-8,sy(t)+3,fmt$(t),'lbl','end',FS));
  });
  svg.appendChild(tx(x0-8,y1-6,T('hist.perTask'),'lbl','end',FS));
  svg.appendChild(tx(sx(d0),y0+16,d0.slice(5),'lbl','start',FS));
  svg.appendChild(tx(sx(d1),y0+16,d1.slice(5),'lbl','end',FS));
  let dstr='';
  r.pts.forEach((p,i)=>{ dstr+=(i?'L':'M')+sx(p.d).toFixed(1)+','+sy(p.c).toFixed(1)+' '; });
  svg.appendChild(mk('path',{d:dstr,fill:'none',stroke:'var(--gold)','stroke-width':2.2}));
  /* 冠军易主标注 */
  let prev=null, sw=[];
  r.pts.forEach(p=>{ if(p.n!==prev){ if(prev!==null)sw.push(p); prev=p.n; } });
  sw.slice(0,narrow?4:8).forEach(p=>{
    svg.appendChild(mk('line',{x1:sx(p.d),y1:y1,x2:sx(p.d),y2:y0,stroke:'var(--gold)','stroke-width':1,'stroke-dasharray':'3 3','stroke-opacity':0.5}));
    const nm=p.n.length>(narrow?10:18)?p.n.slice(0,(narrow?9:17))+'…':p.n;
    svg.appendChild(tx(sx(p.d)+3,y1+11,nm,'lbl','start',LFS));
  });
  const lastP=r.pts[r.pts.length-1];
  svg.appendChild(mk('circle',{cx:sx(lastP.d),cy:sy(lastP.c),r:4,fill:'var(--gold)'}));
  /* 摘要 */
  const firstP=r.pts[0];
  const uniq={}; r.pts.forEach(p=>{ uniq[p.n]=(uniq[p.n]||0)+1; });
  const parts=Object.entries(uniq).map(([n,h])=>`${n}×${h}`).join(' · ');
  const deltaPct=firstP.c>0?Math.round((lastP.c/firstP.c-1)*100):0;
  note.innerHTML=TF('hist.valueNote',{t:S.hist.T,first:fmt$(firstP.c),firstD:firstP.d,
    last:fmt$(lastP.c),lastD:lastP.d,champ:lastP.n,delta:deltaPct,parts})+
    (S.cacheSrc!=='off'?TF('hist.cacheOn',{h:Math.round(S.cacheHit*100)}):'');
}

function renderHistVerdict(){
  const c=$('#histVerdict'); c.innerHTML='';
  if(!S.hist.loaded){ c.appendChild(el('div','empty',T('hist.loading'))); return; }
  const v=histVerdicts();
  const kpiWrap=(cards)=>{ const k=el('div','kpis'); cards.forEach(([t,val,cl,s])=>{
    const d=el('div','kpi '+(cl||'')); d.innerHTML=`<div class="t">${t}</div><div class="v">${val}${s?` <small>${s}</small>`:''}</div>`; k.appendChild(d); }); return k; };
  /* 卡① 当前最低输入价 */
  {
    const x=v.cheapIn, d=el('div','win2');
    d.appendChild(el('div','k',T('hist.vCheap')));
    if(x){ d.appendChild(el('div','nm',`${x.name}`));
      d.appendChild(el('div','by',`${x.plat} · <span class="mono">${x.k.split('|')[1]||''}</span>`));
      d.appendChild(kpiWrap([[T('hist.m_in'),fmt$(x.pin),'good','$/M'],[T('hist.m_out'),fmt$(x.pout),'','$/M']]));
    } else d.appendChild(el('div','empty',T('hist.vNone')));
    c.appendChild(d);
  }
  /* 卡② 近 N 天降幅最大 */
  {
    const x=v.drop, d=el('div','win2');
    d.appendChild(el('div','k',TF('hist.vDrop',{n:Math.min(S.hist.range,90)})));
    if(x){ d.appendChild(el('div','nm',`${x.name}`));
      d.appendChild(el('div','by',`${x.plat} · <span class="mono">${x.k.split('|')[1]||''}</span>`));
      d.appendChild(kpiWrap([[T('hist.dropPct'),'-'+Math.round(x.pct*100)+'%','good',''],
        [T('hist.dropMove'),`${fmt$(x.first)} → ${fmt$(x.last)}`,'accent','$/M']]));
    } else d.appendChild(el('div','empty',T('hist.vNone')));
    c.appendChild(d);
  }
  /* 卡③ 性价比达标冠军（当前 + 窗口起点对比） */
  {
    const ds=DATASETS[S.ds], st=ds.stats;
    if(S.hist.T==null) S.hist.T=Math.round(st.score_max-(st.score_max-st.score_min)*0.3);
    const r=histValueCurve(S.hist.T);
    const d=el('div','win2');
    d.appendChild(el('div','k',TF('hist.vValue',{t:S.hist.T,cap:ds.label})));
    if(r.pts.length){
      const lastP=r.pts[r.pts.length-1], firstP=r.pts[0];
      d.appendChild(el('div','nm',lastP.n));
      d.appendChild(kpiWrap([[T('hist.valueNow'),fmt$(lastP.c),'gold',T('hist.perTask')],
        [T('hist.valueFirst'),fmt$(firstP.c),'',firstP.d.slice(5)],
        [T('hist.valueSwing'),firstP.c>0?'×'+(lastP.c/firstP.c).toFixed(2):'—','','']]));
    } else d.appendChild(el('div','empty',T('hist.vNone')));
    c.appendChild(d);
  }
}

function renderHistEvents(){
  const tb=$('#histEvt tbody'); tb.innerHTML='';
  if(!S.hist.loaded) return;
  const H=S.hist.data;
  const latest=histVerdicts().latest, since=addDays(latest,-Math.min(S.hist.range,90));
  const rows=[];
  for(const k in H.models){
    if(S.hist.plat!=='all'&&H.models[k].plat!==S.hist.plat) continue;
    for(const e of H.models[k].ev){
      if(e[0]<since) continue;
      if(e[2]!=null&&e[3]!=null&&e[2]>0){
        rows.push({d:e[0],k,mt:e[1],o:e[2],n:e[3],pct:(e[3]/e[2]-1)*100});
      }
    }
  }
  rows.sort((a,b)=>b.d<a.d?-1:b.d>a.d?1:Math.abs(b.pct)-Math.abs(a.pct));
  const shown=rows.slice(0,30);
  $('#histEvtCount').textContent=TF('hist.evtCount',{n:rows.length,show:shown.length});
  shown.forEach(r=>{
    const m=H.models[r.k];
    const tr=el('tr','in');
    tr.innerHTML=`<td class="mono">${r.d}</td><td>${m.plat}</td>
      <td class="nm">${(m.name||r.k).split(': ').slice(-1)[0]}</td>
      <td class="num">${T('hist.m_'+r.mt)}</td>
      <td class="num" style="color:var(--dim2)">${fmt$(r.o)}</td>
      <td class="num" style="color:var(--accent)">${fmt$(r.n)}</td>
      <td class="num" style="color:${r.pct>0?'var(--bad)':'var(--good)'}">${r.pct>0?'+':''}${r.pct.toFixed(0)}%</td>`;
    tr.addEventListener('click',()=>{ histAddSel(r.k); });
    tb.appendChild(tr);
  });
}

/* ---------- 模型选择 chips ---------- */
function histAddSel(k){
  if(!S.hist.sel.includes(k)) S.hist.sel.push(k);
  renderHistSel(); renderHistChart();
}
function histRemoveSel(k){ S.hist.sel=S.hist.sel.filter(x=>x!==k); renderHistSel(); renderHistChart(); }
function renderHistSel(){
  const c=$('#histSel'); c.innerHTML='';
  const H=S.hist.data;
  S.hist.sel.forEach(k=>{
    const m=H.models[k]; if(!m) return;
    const chip=el('span','pill');
    const i=S.hist.sel.indexOf(k);
    chip.setAttribute('style','padding:1px 6px;border-color:'+HIST_COLORS[i%HIST_COLORS.length]);
    chip.innerHTML=`${(m.name||k).split(': ').slice(-1)[0].slice(0,24)} <b data-rm="${k}" style="cursor:pointer">×</b>`;
    c.appendChild(chip);
  });
  c.querySelectorAll('[data-rm]').forEach(b=>{ b.onclick=()=>histRemoveSel(b.dataset.rm); });
}
function histSuggest(q){
  const H=S.hist.data; if(!H||!q) return [];
  const nq=histNorm(q);
  const hits=[];
  for(const k in H.models){
    if(S.hist.hideVar&&/:(batch|free)$/.test(k)) continue;
    if(S.hist.plat!=='all'&&H.models[k].plat!==S.hist.plat) continue;
    const m=H.models[k];
    const n=histNorm((m.name||'')+' '+k);
    if(n.indexOf(nq)>=0) hits.push(k);
    if(hits.length>=12) break;
  }
  return hits;
}

/* ---------- 主渲染 ---------- */
function renderHistory(){
  if(!S.hist.loaded) return;
  histSeriesCacheClear();
  renderHistVerdict(); renderHistChart(); renderHistValue(); renderHistEvents(); renderHistSel();
}
function loadHistory(){
  if(typeof fetch!=='function'){ histFail('no-fetch'); return; }
  fetch('/data/v1/history.json').then(r=>{ if(!r.ok) throw new Error(r.status); return r.json(); })
    .then(H=>{
      S.hist.data=H; S.hist.loaded=true;
      S.hist.align=histAlignAll();
      /* 平台下拉（来自 history.json platforms 清单，按模型数排序） */
      const cnt={}; for(const k in H.models) cnt[H.models[k].plat]=(cnt[H.models[k].plat]||0)+1;
      const platSel=$('#histPlat');
      [...platSel.children].slice(1).forEach(o=>o.remove());
      H.platforms.map(p=>[p[0],cnt[p[0]]||0]).filter(x=>x[1]>0)
        .sort((a,b)=>b[1]-a[1]).forEach(([p,n])=>{
          const o=document.createElement('option'); o.value=p;
          o.textContent=`${p} (${n})`; platSel.appendChild(o);
        });
      platSel.value=S.hist.plat;
      /* 默认选中 = 当前数据集前沿上对齐了的模型（≤6 个，前沿 = 与阶梯同源） */
      const front=frontierOf(candidates()).filter(m=>S.hist.align[m.n]).slice(0,6);
      S.hist.sel=front.map(m=>S.hist.align[m.n]);
      syncSeg($('#histMetric'),S.hist.metric); syncSeg($('#histRange'),String(S.hist.range));
      syncSeg($('#histGrain'),S.hist.grain); $('#histVar').checked=S.hist.hideVar;
      renderHistory();
    })
    .catch(()=>histFail('offline'));
}
function histFail(why){
  const c=$('#histVerdict');
  if(c) c.innerHTML=`<div class="empty">${TF('hist.fail',{why:T('hist.fail_'+why)})}</div>`;
  const n=$('#histNote'); if(n) n.textContent='';
}

/* ---------- 控制事件 ---------- */
(function(){
  const platSel=$('#histPlat');
  $('#histMetric').onclick=e=>{ const b=e.target.closest('button'); if(!b)return;
    S.hist.metric=b.dataset.v; syncSeg($('#histMetric'),S.hist.metric); renderHistChart(); };
  $('#histRange').onclick=e=>{ const b=e.target.closest('button'); if(!b)return;
    S.hist.range=+b.dataset.v; syncSeg($('#histRange'),S.hist.range); renderHistory(); };
  $('#histGrain').onclick=e=>{ const b=e.target.closest('button'); if(!b)return;
    S.hist.grain=b.dataset.v; syncSeg($('#histGrain'),S.hist.grain); renderHistChart(); renderHistValue(); };
  $('#histVar').onchange=e=>{ S.hist.hideVar=e.target.checked; renderHistory(); };
  platSel.onchange=e=>{ S.hist.plat=e.target.value; renderHistChart(); renderHistEvents(); };
  $('#histT').oninput=e=>{ S.hist.T=+e.target.value||0; S.hist.TSet=true; renderHistValue(); };
  const inp=$('#histQ'), drop=$('#histDrop');
  inp.oninput=()=>{
    const hits=histSuggest(inp.value.trim());
    drop.innerHTML='';
    if(!hits.length){ drop.style.display='none'; return; }
    drop.style.display='';
    hits.forEach(k=>{
      const m=S.hist.data.models[k];
      const o=el('div',null,'');
      o.setAttribute('style','padding:4px 8px;cursor:pointer;font-size:12px;border-bottom:1px solid rgba(255,255,255,.06)');
      o.innerHTML=`${(m.name||k).split(': ').slice(-1)[0]} <span style="color:var(--dim2);font-size:10.5px">${m.plat}</span>`;
      o.onclick=()=>{ histAddSel(k); inp.value=''; drop.style.display='none'; };
      drop.appendChild(o);
    });
  };
  inp.onblur=()=>{ setTimeout(()=>{ drop.style.display='none'; },180); };
  /* 画像参数变动 → 性价比曲线跟随（排行榜与走势共用 S.rankIn/Out） */
  const oldRankHook=$('#rankIn').onchange;
  $('#rankIn').onchange=e=>{ if(oldRankHook)oldRankHook(e); if(S.hist.loaded)renderHistValue(); };
  const oldRankOutHook=$('#rankOut').onchange;
  $('#rankOut').onchange=e=>{ if(oldRankOutHook)oldRankOutHook(e); if(S.hist.loaded)renderHistValue(); };
})();
