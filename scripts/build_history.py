#!/usr/bin/env python3
"""build_history.py — 合并全部价格历史源 → dist/data/v1/history.json（页面运行时 fetch）。

输入：
  data/history/backfill_platforms.json   tokencanopy 回填（85 平台，09-02→tc_updated）
  data/history/or/YYYY-MM-DD.json        自建 OpenRouter 每日快照（fetch_openrouter.py 产物）

拼接逻辑：tc 末端（cur，≤tc_updated）→ 自建 or 快照（按日期升序）。
中间若无 or 快照日期早于 tc_updated 会自然去重（同值不重复画点）。

输出结构与 backfill 同构，外加 per-model "or": {date: [in,out,cache]} —— 曲线画的时候
tc 部分走 base+ev 阶跃，or 部分走每日散点，两段用不同标记区分来源。
"""
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
BACKFILL = ROOT / "data" / "history" / "backfill_platforms.json"
OR_DIR = ROOT / "data" / "history" / "or"
OUT = ROOT / "dist" / "data" / "v1" / "history.json"


def main():
    if not BACKFILL.exists():
        sys.exit(f"!! 缺 {BACKFILL} — 先跑 scripts/backfill_history.py")
    bf = json.loads(BACKFILL.read_text(encoding="utf-8"))
    models = bf["models"]

    # 自建 OR 快照：按日期升序合并
    or_files = sorted(OR_DIR.glob("*.json")) if OR_DIR.exists() else []
    or_dates = []
    n_or_pts = 0
    for f in or_files:
        snap = json.loads(f.read_text(encoding="utf-8"))
        d = snap["date"]
        or_dates.append(d)
        for r in snap["rows"]:
            oid, name, author, pin, pout, cache, ctx, img = r
            if pin is None and pout is None:
                continue
            key = "OpenRouter|" + oid
            m = models.get(key)
            if m is None:
                # tc 没见过的新模型（11-19 后上架）—— 建条目，base 从首个快照起
                m = models[key] = {"name": name, "plat": "OpenRouter",
                                   "cur": [None, None, None], "base": [None, None, None], "ev": []}
            m.setdefault("or", {})[d] = [pin, pout, cache]
            n_or_pts += 1

    out = {"generated": bf["generated"], "since": bf["since"], "tcUpdated": bf.get("tc_updated"),
           "platforms": bf["platforms"], "orDates": or_dates, "models": models}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    n_or_models = sum(1 for m in models.values() if m.get("or"))
    print(f"✓ {OUT.relative_to(ROOT)}  模型={len(models):,}  OpenRouter快照日={len(or_dates)}  "
          f"OR模型={n_or_models:,}  OR点={n_or_pts:,}  {OUT.stat().st_size:,}B")


if __name__ == "__main__":
    main()
