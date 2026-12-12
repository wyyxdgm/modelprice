// arena_extract.js — 在 arena.ai 页面上下文里跑（browse eval 注入）。
// 功能: fetch 榜单页 RSC flight payload（RSC:1 头）, 提取排名行 + 全量 per-model Cost/Task, 返回紧凑 JSON。
// 关注点: 依赖已过 Cloudflare 挑战的真浏览器会话（browse daemon 管理的 Chrome）;
//         __BOARD_URL__ 由 refresh-data.sh 注入; battleCost.entries 按 modelKey 与 rows 对齐,
//         缺 cost 的模型记 null（raw md 里落 N/A, 与旧管线一致）。

(async () => {
  const BOARD = '__BOARD_URL__';
  const r = await fetch(BOARD, { credentials: 'include', headers: { RSC: '1' } });
  const t = await r.text();
  if (!t.includes('ratingLower')) {
    return JSON.stringify({ error: 'no leaderboard payload (CF challenge or route change)', status: r.status, len: t.length });
  }
  const raw = t.replace(/\\"/g, '"').replace(/\\\\/g, '\\');

  // --- 排名行: 括号配平提取（对字段顺序/新增字段免疫; 2026-12-12 起 day-1 AutoEval 行带
  //     isDay1/day1Lambda 且 rank=0, 旧固定正则要求 releaseType 紧跟行尾 → 漏新模型行, 已弃用） ---
  const parsed = [];
  for (const m of raw.matchAll(/\{"rank":/g)) {
    const s = m.index;
    let depth = 0, inStr = false, esc = false, end = -1;
    for (let i = s; i < raw.length; i++) {
      const ch = raw[i];
      if (esc) { esc = false; continue; }
      if (ch === '\\') { esc = true; continue; }
      if (ch === '"') inStr = !inStr;
      if (inStr) continue;
      if (ch === '{') depth++;
      else if (ch === '}') { depth--; if (depth === 0) { end = i + 1; break; } }
    }
    if (end < 0) continue;
    try { const o = JSON.parse(raw.slice(s, end)); if (o.modelKey && o.rating != null) parsed.push(o); } catch { /* 非 rank 行片段, 跳过 */ }
  }

  // --- 全量 Cost/Task: initialBattleCost.entries[{modelKey, medianUsd, p25Usd, p95Usd, meanUsd, counts}] ---
  const costEntries = [...raw.matchAll(/\{"modelKey":"[^"]+","medianUsd":[^{}]+\}/g)].map(m => { try { return JSON.parse(m[0]); } catch { return null; } }).filter(Boolean);
  const costByKey = {};
  for (const e of costEntries) costEntries && (costByKey[e.modelKey] = e.medianUsd);

  // --- 榜单 meta: 日期 + 总投票（flight 里搜) ---
  const dateM = raw.match(/(\d{4}-\d{2}-\d{2})/g) || [];
  const voteM = raw.match(/"totalVotes?":(\d+)/) || raw.match(/(\d{7,})\s*votes/);

  return JSON.stringify({
    board: BOARD,
    httpStatus: r.status,
    dateCandidates: [...new Set(dateM)].slice(0, 6),
    totalVotes: voteM ? voteM[1] : null,
    rowCount: parsed.length,
    costEntryCount: costEntries.length,
    costMissing: parsed.filter(x => costByKey[x.modelKey] == null).length,
    sampleCostEntry: costEntries[0] || null,
    rows: parsed.map(x => ({ ...x, costUsd: costByKey[x.modelKey] == null ? null : costByKey[x.modelKey] })),
  });
})()
