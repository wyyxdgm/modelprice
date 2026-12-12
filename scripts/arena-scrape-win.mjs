#!/usr/bin/env node
// arena-scrape-win.mjs — Windows 侧跑：借 win-chrome proxy 实例(9224, tbaaa 登录态 + CF cookie)抓 arena.ai 6+1 板
// 由 WSL wrapper(arena-scrape-win.sh)拷到 %TEMP% 用 Windows node 跑 —— WSL→Win CDP 端口 NAT 不通,
// 必须 Windows 本地连 127.0.0.1:9224(同 promo-post-win.sh 桥模式)。
// 输出: --out 目录下 <name>.json(裸 inner JSON —— gen_raw_md.py 对 {result} 包装与裸 JSON 双兼容)
// 纪律: 只读榜面 payload(fetch RSC), 不碰任何账号操作; 板间 20s + 失败退避重试(RPA 频控礼貌, 与 Mac 侧同节奏)
// 用法: node arena-scrape-win.mjs --base http://127.0.0.1:9224 --out C:\...\arena-scrape --extract C:\...\arena_extract.js
import fs from 'fs';
import path from 'path';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const BASE = arg('--base', 'http://127.0.0.1:9224');
const OUT = arg('--out') || process.cwd();
const EXTRACT = arg('--extract') || path.join(path.dirname(process.argv[1]), 'arena_extract.js');
fs.mkdirSync(OUT, { recursive: true });

// 与 refresh-data.sh BOARDS 同源（SSR 路由 : 抓名）
const BOARDS = [
  ['/leaderboard/code/webdev', 'overall'],
  ['/leaderboard/code/webdev/frontend', 'frontend'],
  ['/leaderboard/code/webdev/fullstack', 'fullstack'],
  ['/leaderboard/code/webdev/react', 'react'],
  ['/leaderboard/code/webdev/reference-based-design', 'reference'],
  ['/leaderboard/code/image-to-webdev', 'img2webdev'],
  ['/leaderboard/code/image/text-to-image', 't2i'],
];

const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString(), ...a);

const tab = await (await fetch(`${BASE}/json/new`, { method: 'PUT' })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise(ok => (ws.onopen = ok));
let id = 0; const pend = new Map();
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
const send = (method, params = {}) => new Promise(ok => { const i = ++id; pend.set(i, ok); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error('page-exception: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 300));
  return r.result?.result?.value;
};
const nav = async url => { await send('Page.enable'); await send('Page.navigate', { url }); await sleep(6000); };
const extractSrc = fs.readFileSync(EXTRACT, 'utf8');

let fail = 0;
for (const [url, name] of BOARDS) {
  let ok = false;
  for (let i = 1; i <= 3 && !ok; i++) {
    try {
      await nav(`https://arena.ai${url}`);
      const js = extractSrc.split('__BOARD_URL__').join(url);
      const raw = await ev(js);
      const inner = JSON.parse(raw);
      if (inner.error || !inner.rows) throw new Error(inner.error || 'no rows');
      fs.writeFileSync(path.join(OUT, `${name}.json`), raw);
      log(`✓ ${name} rows=${inner.rowCount} cost=${inner.costEntryCount}`);
      ok = true;
    } catch (e) {
      log(`⚠️ ${name} 第${i}次失败: ${String(e.message).slice(0, 140)} → 退避 ${i * 30}s`);
      await sleep(i * 30000);
    }
  }
  if (!ok) { fail++; log(`❌ ${name} 3 次重试仍失败`); }
  else if (name !== BOARDS[BOARDS.length - 1][1]) await sleep(20000);
}
await fetch(`${BASE}/json/close/${tab.id}`).catch(() => {});
process.exit(fail ? 1 : 0);
