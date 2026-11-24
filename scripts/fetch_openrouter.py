#!/usr/bin/env python3
"""fetch_openrouter.py — OpenRouter 全模型价格每日快照。

为什么是 OpenRouter：/api/v1/models 公开、免 key、无 Cloudflare、一次 ~2MB，
是唯一能「每日零成本」程序化拿到全量 input/output/cache_read 价格的源
（arena.ai 要过 CF 每周抓，tokencanopy 第三方仓库有停更风险）。
输出 data/history/or/YYYY-MM-DD.json（git 跟踪，同日重跑覆盖）。

价格单位换算：OR API 返回「每 token 美元」（字符串），×1e6 存「每 M token」。
`:batch` / `:free` 等变体各自成条 —— 套餐价（batch 半价）是独立口径，不能混进标价。
"""
import json
import pathlib
import sys
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "data" / "history" / "or"
API = "https://openrouter.ai/api/v1/models"


def fetch():
    req = urllib.request.Request(API, headers={"User-Agent": "modelprice/1.0 (price history tracker)"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode("utf-8"))


def fnum(x):
    """OR 的价格是字符串数字；无效/缺失 → None。"""
    if x is None:
        return None
    try:
        v = float(x)
    except (TypeError, ValueError):
        return None
    return v * 1e6  # per-token → per-1M


def main():
    data = fetch()
    models = data.get("data") or []
    if not models:
        sys.exit("!! OpenRouter 返回 0 模型 — API 结构变了？")

    # 精简数组：[id, name, author, in, out, cache_read, ctx]（$/M；cache 缺失 = null）
    rows = []
    for m in models:
        p = m.get("pricing") or {}
        arch = m.get("architecture") or {}
        author = (m.get("id") or "").split("/")[0]
        rows.append([
            m.get("id"),
            m.get("name"),
            author,
            fnum(p.get("prompt")),
            fnum(p.get("completion")),
            fnum(p.get("input_cache_read")),
            m.get("context_length"),
            1 if arch.get("output_modalities") and "image" in (arch.get("output_modalities") or []) else 0,
        ])
    rows.sort(key=lambda r: r[0] or "")

    import datetime
    today = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d")
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out = OUT_DIR / f"{today}.json"
    payload = {"date": today, "n": len(rows), "rows": rows}
    out.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"✓ OpenRouter 快照 {out.relative_to(ROOT)}  models={len(rows)}  {out.stat().st_size:,}B")


if __name__ == "__main__":
    main()
