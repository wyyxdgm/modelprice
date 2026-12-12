#!/usr/bin/env node
// promo-post.mjs — W2 推广定时发帖（确定性脚本，无 LLM 依赖）
// 用法:
//   node promo-post.mjs --channel hn     --mode inspect   # 只摸表单，不提交
//   node promo-post.mjs --channel hn     --mode post      # 真提交 + 公网核验
//   node promo-post.mjs --channel reddit --mode inspect|post
// 前置: Chrome 9336（profile-gui 登录态）在跑；不在则尝试 headless 重启同 profile
// 结果: scripts/.cache/promo-results/promo-<channel>-<ts>.json（gitignored）
// 纪律: 提交前回读断言；提交后公网可见性核验（HN 新号有 dead 风险）；失败 exit 1 交由 wrapper 通知
import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const BASE = arg('--base', 'http://127.0.0.1:9336');   // 2026-12-12 起 Windows 实例传 http://127.0.0.1:9224（win-chrome proxy）
const CHROME = '/home/damo/.cache/puppeteer/chrome/linux-121.0.6167.85/chrome-linux64/chrome'; // 仅 WSL restart 兜底用；Windows 模式下缺失无害（try/catch 包住）
const PROFILE = '/home/damo/chrome-wsl/profile-arena';
const PROXY = 'http://192.168.3.243:1087';
const SITE = 'https://modelprice.damolabs.app';
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/121 Safari/537.36';
const CHANNEL = arg('--channel');
const MODE = arg('--mode', 'inspect');
const OUT_DIR = arg('--out') || path.join(process.cwd(), 'scripts/.cache/promo-results');
fs.mkdirSync(OUT_DIR, { recursive: true });

// —— 终稿文案（与 autorev docs/modelprice-w2-promo.md §七 同源，改动需两处同步）——
const HN = {
  title: 'Show HN: Bill checkup for AI subscriptions – are your monthly plans cheaper than direct-API blending?',
  url: SITE + '/',
  comment: `I built this because comparing "$20/mo plan vs API" never made sense to me as a binary — most people hold two or three subscriptions at once. The checkup tab lets you tick what you actually pay for (ChatGPT Plus, Claude Pro, Cursor Pro, CN subscriptions, top-up credits), then computes your workload as an 80/20 direct-API blend (cheap capable model for routine work + one tier up for hard tasks) and shows whether you'd save or overpay, with a break-even point.

There's also a price-drop tracker — every change gets old->new price, effective date, source link, and an auto-computed verdict of whether the model is still Pareto-optimal at its tier after the change. Recent example: Gemini 4 input $2->$4 / output $10->$20 (effective Dec 1) drops off its tier frontier. Price snapshots are stored daily, so there are per-model price curves too.

Method notes: quality bar comes from WebDev Arena scores; tiers whose 95% CIs overlap get merged; no score-per-price ranking; subscription quota/rate-limit terms are not modeled (stated in-product). Data: ${SITE}/data/v1/all.json, ${SITE}/llms.txt`,
};
const REDDIT = {
  subreddit: 'LocalLLaMA',
  title: 'I ticked off my AI subscriptions and let a calculator tell me if direct-API blending would be cheaper',
  text: `Made a tool that does "bill checkup": tick the subscriptions you actually pay (ChatGPT Plus / Claude Pro / Cursor Pro, or CN plans), pick your main workload, and it computes the same workload as a direct-API blend (80% budget tier + 20% flagship) — monthly delta and break-even included. Verdict is copyable / exportable as an image.

Same site also tracks every LLM price change with source links, effective dates, and an auto-label of whether the model is still the cheapest at its tier after the change (recent case: Gemini 4 input price doubled to $4 on Dec 1 -> auto-flagged as off-frontier). Daily price snapshots power per-model trend curves.

Not claiming it models subscription quotas or rate limits — it's a pure price-side estimate, stated in the UI. Feedback welcome, especially "I ran my own bills and the numbers were off because X".`,
};

const log = (...a) => console.log(new Date().toISOString(), ...a);
const curl = (url) => execSync(`curl -s -x ${PROXY} -A "${UA}" --max-time 25 "${url}"`, { encoding: 'utf8', maxBuffer: 4e6 });
const tab = await (await fetch(`${BASE}/json/new`, { method: 'PUT' })).json();
const wsx = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise(ok => (wsx.onopen = ok));
let id = 0; const pend = new Map();
wsx.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
const send = (method, params = {}) => new Promise(ok => { const i = ++id; pend.set(i, ok); wsx.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error('page-exception: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 200));
  return r.result?.result?.value;
};
const nav = async url => { await send('Page.enable'); await send('Page.navigate', { url }); await new Promise(r => setTimeout(r, 5000)); };
const curUrl = async () => (await ev('location.href')) || '';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const die = async stage => { log('❌ 失败:', stage); fs.writeFileSync(path.join(OUT_DIR, `promo-${CHANNEL}-${Date.now()}.json`), JSON.stringify({ ok: false, error: stage, ts: new Date().toISOString() }, null, 1)); await fetch(`${BASE}/json/close/${tab.id}`).catch(() => {}); process.exit(1); };

async function chromeUp() { try { return (await fetch(`${BASE}/json/version`, { signal: AbortSignal.timeout(3000) })).ok; } catch { return false; } }
async function ensureChrome() {
  if (await chromeUp()) return true;
  let busy = false;
  try { busy = execSync(`pgrep -f "user-data-dir=${PROFILE}" || true`).toString().trim().length > 0; } catch {}
  if (busy) { log('Chrome 进程在但 CDP 不通（SingletonLock/异常态），不硬抢'); return false; }
  log('Chrome 不在线 → headless 重启 profile-gui');
  try { execSync(`nohup ${CHROME} --headless=new --remote-debugging-port=9336 --proxy-server=${PROXY} --user-data-dir=${PROFILE} --no-first-run >/dev/null 2>&1 & sleep 3`); } catch {}
  return chromeUp();
}

if (!await ensureChrome()) await die('chrome-unavailable');

const result = { channel: CHANNEL, mode: MODE, ts: new Date().toISOString(), steps: [] };
try {
  if (CHANNEL === 'hn') {
    await nav('https://news.ycombinator.com/');
    const me = await ev(`((document.querySelector('a[href^="logout"]')?.previousElementSibling?.textContent) || '').trim()`);
    if (!me) await die('hn-not-logged-in');
    result.user = me; result.steps.push('login:' + me); log('HN 身份:', me);
    await nav('https://news.ycombinator.com/submit');
    if (!(await curUrl()).includes('/submit')) await die('hn-submit-redirect:' + (await curUrl()).slice(0, 60));
    const dump = await ev(`JSON.stringify({title: !!document.querySelector('input[name="title"]'), url: !!document.querySelector('input[name="url"]'), text: !!document.querySelector('textarea[name="text"]'), submit: (document.querySelector('input[type="submit"]')||{}).value})`);
    if (MODE === 'inspect') { result.form = JSON.parse(dump); log('inspect:', dump); }
    else {
      await ev(`(() => {
        const s = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        const t = document.querySelector('input[name="title"]'); s.call(t, ${JSON.stringify(HN.title)}); t.dispatchEvent(new Event('input', {bubbles:true}));
        const u = document.querySelector('input[name="url"]'); s.call(u, ${JSON.stringify(HN.url)}); u.dispatchEvent(new Event('input', {bubbles:true}));
        return 'filled'; })()`);
      await sleep(1500);
      const chk = await ev(`document.querySelector('input[name="title"]').value.length`);
      if (chk < 30) await die('hn-title-assert:' + chk);
      await ev(`document.querySelector('input[type="submit"]').click()`);
      let itemUrl = '';
      for (let i = 0; i < 10; i++) { await sleep(2000); itemUrl = await curUrl(); if (/item\?id=\d+/.test(itemUrl)) break; }
      const m = itemUrl.match(/item\?id=(\d+)/);
      if (!m) await die('hn-no-item:' + itemUrl.slice(0, 80));
      result.hn_item = m[1]; result.steps.push('submitted:item' + m[1]); log('HN item:', m[1]);
      await ev(`(() => {
        const form = document.querySelector('form[action$="/comment"]');
        const ta = (form || document).querySelector('textarea[name="text"]');
        const s = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
        s.call(ta, ${JSON.stringify(HN.comment)});
        ta.dispatchEvent(new Event('input', {bubbles:true}));
        return ta.value.length; })()`);
      await sleep(1200);
      await ev(`(document.querySelector('form[action$="/comment"] input[type="submit"]') || document.querySelector('input[value="add comment"]')).click()`);
      await sleep(3000);
      if (!(await ev(`document.body.innerText.includes('I built this because')`))) await die('hn-comment-missing');
      result.steps.push('commented');
      const pub = curl(`https://news.ycombinator.com/item?id=${m[1]}`);
      result.public_ok = pub.includes(HN.title.slice(10, 50)) && !pub.includes('[dead]') && !pub.includes('>dead<');
      if (!result.public_ok) await die('hn-public-dead-or-missing');
      result.steps.push('public-verified');
      result.url = `https://news.ycombinator.com/item?id=${m[1]}`;
    }
  } else if (CHANNEL === 'reddit') {
    await nav(`https://old.reddit.com/r/${REDDIT.subreddit}/submit`);
    const user = await ev(`(document.querySelector('.user a')?.textContent || '').trim()`);
    if (!user || user.toLowerCase() === 'login') await die('reddit-not-logged-in:' + (await curUrl()).slice(0, 60));
    result.user = user; result.steps.push('login:' + user); log('Reddit 身份:', user);
    const dump = await ev(`JSON.stringify({title: !!document.querySelector('textarea[name="title"]'), text: !!(document.querySelector('#text') || document.querySelector('textarea[name="text"]')), btn: 'submit'})`);
    if (MODE === 'inspect') { result.form = JSON.parse(dump); log('inspect:', dump); }
    else {
      if (!JSON.parse(dump).title) await die('reddit-form-missing:' + dump);
      await ev(`(() => {
        const s = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
        const t = document.querySelector('textarea[name="title"]'); s.call(t, ${JSON.stringify(REDDIT.title)}); t.dispatchEvent(new Event('input', {bubbles:true}));
        const ta = document.querySelector('#text') || document.querySelector('textarea[name="text"]');
        const s2 = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
        s2.call(ta, ${JSON.stringify(REDDIT.text)}); ta.dispatchEvent(new Event('input', {bubbles:true}));
        return 'filled'; })()`);
      await sleep(1500);
      const chk = await ev(`JSON.stringify({t: document.querySelector('textarea[name="title"]').value.length, c: (document.querySelector('#text') || document.querySelector('textarea[name="text"]')).value.length})`);
      const cj = JSON.parse(chk);
      if (cj.t < 30 || cj.c < 200) await die('reddit-assert:' + chk);
      const btn = await ev(`(() => {
        const b = Array.from(document.querySelectorAll('button')).find(x => (x.textContent || '').trim().toLowerCase() === 'submit');
        b.click(); return b.textContent.trim(); })()`);
      log('点击提交按钮:', btn);
      let postUrl = '';
      for (let i = 0; i < 12; i++) { await sleep(2500); postUrl = await curUrl(); if (postUrl.includes('/comments/')) break; }
      if (!postUrl.includes('/comments/')) await die('reddit-no-permalink:' + postUrl.slice(0, 90));
      result.url = postUrl; result.steps.push('submitted'); log('Reddit permalink:', postUrl);
      const pid = postUrl.split('/comments/')[1]?.split('/')[0];
      await sleep(3000);
      const pub = curl(`https://old.reddit.com/r/${REDDIT.subreddit}/comments/${pid}.json`);
      result.public_ok = pub.includes(REDDIT.title.slice(0, 30)) && !pub.includes('"removed": true') && pub.length > 500;
      if (!result.public_ok) await die('reddit-public-missing-or-removed');
      result.steps.push('public-verified');
    }
  } else { await die('unknown-channel'); }
  result.ok = true;
  log('✅ 完成', CHANNEL, MODE, JSON.stringify(result.steps), result.url || '');
} catch (e) {
  result.ok = false; result.error = String(e?.message || e).slice(0, 200);
  log('❌ 异常:', result.error);
} finally {
  if (!result.ok) fs.writeFileSync(path.join(OUT_DIR, `promo-${CHANNEL}-${Date.now()}.json`), JSON.stringify(result, null, 1));
  else fs.writeFileSync(path.join(OUT_DIR, `promo-${CHANNEL}-${Date.now()}.json`), JSON.stringify(result, null, 1));
  await fetch(`${BASE}/json/close/${tab.id}`).catch(() => {});
  process.exit(result.ok ? 0 : 1);
}
