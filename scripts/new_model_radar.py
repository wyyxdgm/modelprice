#!/usr/bin/env python3
"""new_model_radar.py — 新模型雷达：OR 日快照全量重扫 → data/radar.json。

原理：data/history/or/ 的日快照按日期升序扫；第一个快照里的模型 = 基线（排除，
不知道真实上架日）；之后首次出现的 id 记 first_seen + 上架时价格/上下文/模态。
每次全量重扫（无增量状态 → 确定性，同输入同输出）→ data/radar.json（git 跟踪），
build_seo_pages.py 读它渲染 /new-models 雷达页（×5 语言）。

变体 id（含 ":"，如 :free/:batch/:thinking）单独标记 variant=true，不算独立新模型类型。
输出标记行：RADAR_NEW <id>（first_seen == 最新快照日期 = 今天新上架，refresh 日志可见）。
"""
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
OR_DIR = ROOT / "data" / "history" / "or"
OUT = ROOT / "data" / "radar.json"

# 快照行序（fetch_openrouter.py）：[id, name, author, in, out, cache_read, ctx, img_out]


def scan():
    files = sorted(OR_DIR.glob("*.json"))
    if not files:
        sys.exit("!! 无 OR 快照（data/history/or/ 为空）— 先跑 scripts/fetch_openrouter.py")
    known = set()
    records = {}
    baseline = None
    for f in files:
        date = f.stem  # YYYY-MM-DD
        if baseline is None:
            baseline = date  # 第一份快照 = 基线（与行数无关；空文件也算基线日）
        payload = json.loads(f.read_text(encoding="utf-8"))
        for r in payload.get("rows") or []:
            mid = r[0]
            if not mid:
                continue
            if mid in known:
                continue
            known.add(mid)
            if date == baseline:
                continue  # 基线快照里的模型 = 历史存量，无真实上架日
            records[mid] = {
                "first_seen": date,
                "id": mid,
                "name": r[1],
                "author": r[2],
                "in": r[3],
                "out": r[4],
                "cache_read": r[5],
                "ctx": r[6],
                "img_out": bool(r[7]) if len(r) > 7 else False,
                "variant": ":" in mid,
            }
    models = sorted(records.values(), key=lambda m: (m["first_seen"], m["author"], m["id"]))
    return baseline, files[-1].stem, models


def main():
    baseline, latest, models = scan()
    OUT.write_text(
        json.dumps({"generated": latest, "baseline": baseline, "models": models},
                   ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8")
    today = [m for m in models if m["first_seen"] == latest]
    print(f"✓ 雷达 {OUT.relative_to(ROOT)}  基线={baseline}  新模型总数={len(models)}  最新快照={latest}")
    for m in today[:20]:
        print(f"  RADAR_NEW {m['id']}  ${m['in']}/${m['out']}  ctx={m['ctx']}")
    if len(today) > 20:
        print(f"  …另有 {len(today) - 20} 个今日新上架")


if __name__ == "__main__":
    main()
