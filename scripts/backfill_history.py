#!/usr/bin/env python3
"""backfill_history.py — 用 tokencanopy/price 公开仓回填多平台价格历史（一次性）。

来源（MIT/公开数据，https://github.com/tokencanopy/price）：
  · data/history/price_changes.csv（~105MB，每 6h diff 记录，09-02 起 79 快照）
      列: observed_at,source,platform,model_key,variant,region,metric,model_name,old_usd_per_1m,new_usd_per_1m,pct_change
  · data/current/prices.csv（当前全量价，85 平台）

产出 data/history/backfill_platforms.json（git 跟踪，构建期注入页面）：
  models[key] = {name, author, plat, cur:{in,out,cache}, events:[[date,metric,old,new],...]}
  key = platform + '|' + model_key。source=openrouter 的行与自建 OR 每日快照同源，
 正好补上 OR 渠道价 09-02→tc 停更日的历史，之后由 fetch_openrouter.py 每日接力。

事件窗口 --days N（默认 90）：窗口前的历史只用于「重放出窗口起点的有效价」，
窗口外行不留 —— 保证产物体积可控（~数百 KB）。
"""
import argparse
import csv
import datetime as dt
import io
import json
import pathlib
import sys
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "history" / "backfill_platforms.json"
CACHE = ROOT / "scripts" / ".cache"
URL_CHANGES = "https://raw.githubusercontent.com/tokencanopy/price/main/data/history/price_changes.csv"
URL_CURRENT = "https://raw.githubusercontent.com/tokencanopy/price/main/data/current/prices.csv"
URL_PROVIDERS = "https://raw.githubusercontent.com/tokencanopy/price/main/data/current/providers.csv"

METRIC_MAP = {"input": "in", "output": "out", "cache_read": "cache"}


def ensure_file(url, path, desc):
    if path.exists() and path.stat().st_size > 1000:
        print(f"  用本地缓存 {path.name} ({path.stat().st_size:,}B)")
        return path.read_bytes()
    print(f"  下载 {desc} …")
    path.parent.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(url, headers={"User-Agent": "modelprice/1.0"})
    with urllib.request.urlopen(req, timeout=600) as r, open(path, "wb") as f:
        while True:
            chunk = r.read(1 << 20)
            if not chunk:
                break
            f.write(chunk)
    print(f"  ✓ {path.name} ({path.stat().st_size:,}B)")
    return path.read_bytes()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--days", type=int, default=90, help="事件窗口天数（默认 90）")
    args = ap.parse_args()
    today = dt.date.today()
    win_start = (today - dt.timedelta(days=args.days)).isoformat()

    print(f"窗口起点 = {win_start}")
    raw = ensure_file(URL_CHANGES, CACHE / "price_changes.csv", "price_changes.csv (105MB)")
    cur_csv = ensure_file(URL_CURRENT, CACHE / "tc_prices.csv", "current/prices.csv (1.6MB)")
    prov_csv = ensure_file(URL_PROVIDERS, CACHE / "tc_providers.csv", "providers.csv")

    # ---- pass 1: 流式扫变动史。窗口前每 key/metric 只留最后一条 new（=窗口起点有效价）；窗口内全留。
    pre_last = {}   # (plat|key, metric) -> 窗口起点有效价
    base0 = {}      # 窗口内才首现的模型：metric -> 首现价（新上架，无「窗口前价」）
    events = {}     # key -> {name, plat, ev: [[date, metric, old, new], ...]}
    n_lines = 0
    text = io.StringIO(raw.decode("utf-8", errors="replace"))
    reader = csv.reader(text)
    header = next(reader)
    assert header[:2] == ["observed_at", "source"], f"列结构变了: {header[:4]}"
    ix = {k: i for i, k in enumerate(header)}
    for row in reader:
        n_lines += 1
        obs = row[ix["observed_at"]][:10]
        if obs > today.isoformat():
            continue
        metric = METRIC_MAP.get(row[ix["metric"]])
        if not metric:
            continue
        # source=openrouter = 通过 OR 渠道观测的上游价，plat 归一为 OpenRouter ——
        # 与 fetch_openrouter.py 自建快照同 key 命名空间，历史（tc）+ 未来（自建）无缝衔接
        plat = "OpenRouter" if row[ix["source"]] == "openrouter" else row[ix["platform"]]
        key = plat + "|" + row[ix["model_key"]]
        try:
            new = float(row[ix["new_usd_per_1m"]])
            old = row[ix["old_usd_per_1m"]]
            old = float(old) if old not in ("", None) else None
        except ValueError:
            continue
        if key not in events:
            events[key] = {"name": row[ix["model_name"]], "plat": plat, "ev": []}
        if obs < win_start:
            # 覆盖式：文件按 observed_at 升序，扫完后 slot = 窗口前最后一条 new = 起点有效价。
            # 首现行（old 空）的 new 同样落这里 = 「当时价格」，后续变动继续覆盖。
            pre_last.setdefault(key, {})[metric] = new
        elif old is None:
            # 窗口内才首现 = 新上架模型：最早一条记为该 metric 的起点价
            slot = base0.setdefault(key, {})
            if metric not in slot:
                slot[metric] = new
        elif abs(old - new) > 1e-12:
            # 真调价才留（tc 每 6h 跑一次，绝大多数行是重复观测 old==new）
            events[key]["ev"].append([obs, metric, old, new])
    print(f"  ✓ 变动史 {n_lines:,} 行 → {len(events):,} 个模型记录")

    # ---- pass 2: current/prices.csv → cur（tc 数据末端 = tc_updated）
    cur = {}
    cur_reader = csv.DictReader(io.StringIO(cur_csv.decode("utf-8", errors="replace")))
    for row in cur_reader:
        metric = METRIC_MAP.get(row["metric"])
        if not metric:
            continue
        plat = "OpenRouter" if row["source"] == "openrouter" else row["platform"]
        key = plat + "|" + row["model_key"]
        cur.setdefault(key, {})[metric] = float(row["usd_per_1m"]) if row["usd_per_1m"] else None
        ed = row.get("effective_date") or ""
        # tc 元数据里 collected_at 才是真快照日；effective_date 是厂商口径，不用
    meta_raw = ensure_file(
        "https://raw.githubusercontent.com/tokencanopy/price/main/data/current/meta.json",
        CACHE / "tc_meta.json", "meta.json")
    tc_updated = json.loads(meta_raw).get("collected_at", "")[:10]

    # ---- 组装：起点价（窗口前最后价 → 窗口内首现价兜底）+ 同日同 metric 合并（首 old 末 new）
    models = {}
    for key, e in events.items():
        c = cur.get(key, {})
        pl, b0 = pre_last.get(key, {}), base0.get(key, {})
        base = [pl.get("in") or b0.get("in"), pl.get("out") or b0.get("out"),
                pl.get("cache") or b0.get("cache")]
        merged = {}
        for d, mt, o, n in sorted(e["ev"], key=lambda x: x[0]):
            k2 = d + "|" + mt
            if k2 in merged:
                merged[k2][3] = n
            else:
                merged[k2] = [d, mt, o, n]
        evs = list(merged.values())
        if not (any(base) or evs or any(c.get(x) for x in ("in", "out", "cache"))):
            continue
        models[key] = {
            "name": e["name"], "plat": e["plat"],
            "cur": [c.get("in"), c.get("out"), c.get("cache")],
            "base": base, "ev": evs,
        }
    plats = []
    for row in csv.DictReader(io.StringIO(prov_csv.decode("utf-8", errors="replace"))):
        plats.append([row["platform"], row.get("slug", ""), row.get("url", "")])
    if not any(p[0] == "OpenRouter" for p in plats):
        plats.append(["OpenRouter", "openrouter", "https://openrouter.ai/"])

    payload = {"generated": today.isoformat(), "since": win_start, "tc_updated": tc_updated,
               "platforms": plats, "models": models}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    n_ev = sum(len(m["ev"]) for m in models.values())
    n_cur = sum(1 for m in models.values() if any(m["cur"]))
    print(f"✓ {OUT.relative_to(ROOT)}  模型={len(models):,}  事件={n_ev:,}  有当前价={n_cur:,}  "
          f"tc_updated={tc_updated}  {OUT.stat().st_size:,}B")


if __name__ == "__main__":
    main()
