#!/usr/bin/env python3
"""W5 /new-models 新模型雷达回归测试（构建期 python 逻辑，不依赖 node/网络）。

覆盖验收口径：
  ① 雷达扫描算法（new_model_radar.scan）：基线快照排除（历史存量无真实上架日）、
     first_seen 取首次出现日期、变体 id（含 :）标记、img_out 标记、重复出现不重复记
  ② 确定性：同输入两次 scan 结果一致；追加无新模型的快照不改结果（无增量状态漂移）
  ③ 页面构建（build_seo_pages.build_new_models）：5 语言 rd_* key 集一致、
     表格行直出（data-nr-row）、模型页外链、canonical/og/analytics 在位、
     缺价渲染「—」不带 $、45 天窗口外折叠进 rd_more（不做静默截断）、空数据渲染空态
  ④ load_radar 容错：文件缺失 / 坏 JSON → 空数据渲染（构建不炸）

用法： python3 test/test_new_models_radar.py -v
"""
import json
import pathlib
import sys
import tempfile
import unittest
import unittest.mock as mock

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

import build_seo_pages as bsp  # noqa: E402
import new_model_radar as radar  # noqa: E402

GEN_NOW = "2026-01-10 08:00"


def snap(rows_by_date):
    """造 OR 快照文件内容（行序同 fetch_openrouter.py）。"""
    return {date: {"date": date, "n": len(rows), "rows": rows}
            for date, rows in rows_by_date.items()}


ROW_A = ["a/model-a", "Model A", "a", 1.0, 5.0, 0.1, 128000, 0]
ROW_B = ["b/model-b", "Model B", "b", 2.0, 8.0, None, 64000, 0]
ROW_C = ["c/model-c", "Model C", "c", 1.5, 6.0, 0.15, 128000, 0]
ROW_D = ["d/model-d", "Model D", "d", None, None, None, None, 0]
ROW_E = ["e/model-e", "Model E", "e", 0.5, 2.0, 0.05, 200000, 1]
ROW_VAR = ["a/model-a:tee", "Model A (tee)", "a", 0.5, 2.5, None, 128000, 0]


class TestRadarScan(unittest.TestCase):
    """① 雷达扫描算法（scan() 打桩 OR_DIR 到临时目录）。"""

    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.dir = pathlib.Path(self._tmp.name)
        self._orig_dir = radar.OR_DIR
        radar.OR_DIR = self.dir

    def tearDown(self):
        radar.OR_DIR = self._orig_dir
        self._tmp.cleanup()

    def _write(self, rows_by_date):
        for date, payload in snap(rows_by_date).items():
            (self.dir / f"{date}.json").write_text(
                json.dumps(payload, ensure_ascii=False), encoding="utf-8")

    def test_baseline_excluded_and_first_seen(self):
        self._write({"2026-01-01": [ROW_A, ROW_B],
                     "2026-01-02": [ROW_A, ROW_B, ROW_C],
                     "2026-01-03": [ROW_A, ROW_B, ROW_C, ROW_D]})
        baseline, latest, models = radar.scan()
        self.assertEqual((baseline, latest), ("2026-01-01", "2026-01-03"))
        by_id = {m["id"]: m for m in models}
        # 基线快照里的历史存量不报（无真实上架日）
        self.assertNotIn("a/model-a", by_id)
        self.assertNotIn("b/model-b", by_id)
        # first_seen = 首次出现的快照日期；重复出现不重复记
        self.assertEqual(by_id["c/model-c"]["first_seen"], "2026-01-02")
        self.assertEqual(by_id["d/model-d"]["first_seen"], "2026-01-03")

    def test_variant_imgout_flags_and_price_passthrough(self):
        self._write({"2026-01-01": [ROW_A],
                     "2026-01-02": [ROW_A, ROW_VAR, ROW_E]})
        _, _, models = radar.scan()
        by_id = {m["id"]: m for m in models}
        self.assertTrue(by_id["a/model-a:tee"]["variant"])
        self.assertFalse(by_id["e/model-e"]["variant"])
        self.assertTrue(by_id["e/model-e"]["img_out"])
        self.assertFalse(by_id["a/model-a:tee"]["img_out"])
        self.assertEqual(by_id["e/model-e"]["in"], 0.5)
        self.assertIsNone(by_id["a/model-a:tee"]["cache_read"])

    def test_scan_is_deterministic_idempotent(self):
        self._write({"2026-01-01": [ROW_A, ROW_B],
                     "2026-01-02": [ROW_A, ROW_B, ROW_C]})
        _, _, m1 = radar.scan()
        _, _, m2 = radar.scan()
        self.assertEqual(m1, m2)
        self._write({"2026-01-03": [ROW_A, ROW_B, ROW_C]})  # 无新 id → 结果不变
        _, _, m3 = radar.scan()
        self.assertEqual(m3, m1)

    def test_empty_rows_snapshot_no_crash(self):
        self._write({"2026-01-01": []})
        baseline, _, models = radar.scan()
        self.assertEqual((baseline, models), ("2026-01-01", []))


def _radar(models, baseline="2026-11-24", generated="2026-12-04"):
    return {"generated": generated, "baseline": baseline, "models": models}


def _mm():
    """三个测试模型：旗舰（img_out + cache）+ 缺价缺 ctx + 变体。"""
    return [
        {"first_seen": "2026-12-04", "id": "minimax/minimax-m4", "name": "MiniMax M4",
         "author": "minimax", "in": 0.8, "out": 3.1, "cache_read": 0.05,
         "ctx": 1000000, "img_out": True, "variant": False},
        {"first_seen": "2026-12-04", "id": "z-ai/glm-5.4", "name": "GLM 5.4",
         "author": "z-ai", "in": 1.4, "out": 4.4, "cache_read": None,
         "ctx": None, "img_out": False, "variant": False},
        {"first_seen": "2026-12-03", "id": "x/y:free", "name": "Y Free",
         "author": "x", "in": 0.0, "out": 0.0, "cache_read": None,
         "ctx": 262144, "img_out": False, "variant": True},
    ]


class TestRadarPage(unittest.TestCase):
    """③ 雷达页构建。"""

    def test_rd_keys_parity_across_locales(self):
        """5 语言 rd_* key 集必须一致（同 src/i18n 契约：改 en 必同步其余 4 语言）。"""
        keysets = {lc: {k for k in t if k.startswith("rd_")} for lc, t in bsp.L10N.items()}
        self.assertEqual(len(keysets), 5)
        ref = keysets["en"]
        self.assertTrue(ref, "en 缺 rd_* 文案")
        for lc, ks in keysets.items():
            self.assertEqual(ks, ref, f"{lc} rd_* key 集漂移")

    def test_renders_rows_links_and_meta(self):
        for lc in bsp.LOCALES:
            html, canon = bsp.build_new_models(lc, bsp.L10N[lc], _radar(_mm()), GEN_NOW)
            self.assertEqual(canon, "new-models.html")
            self.assertEqual(html.count("data-nr-row"), 3, lc)
            self.assertIn("https://openrouter.ai/minimax/minimax-m4", html)
            self.assertIn("1,000,000", html)                       # ctx 千分位
            self.assertIn("<td>—</td>", html)                      # 缺价/缺 ctx → —（不带 $）
            self.assertIn('property="og:image"', html)
            self.assertIn('src="/analytics.js"', html)
            self.assertIn(bsp.locale_url(lc, canon), html)         # canonical 本语言路径
        en, _ = bsp.build_new_models("en", bsp.L10N["en"], _radar(_mm()), GEN_NOW)
        self.assertIn("$3.10", en)                                 # out 价：3.1 → 3.10
        self.assertIn("$0.8", en)                                  # in 价：0.8 不带尾零
        self.assertIn("Data as of 2026-12-04", en)
        self.assertIn("generated 2026-01-10", en)
        zh, _ = bsp.build_new_models("zh", bsp.L10N["zh"], _radar(_mm()), GEN_NOW)
        self.assertIn("新模型雷达", zh)                            # zh title/h1 中文
        self.assertIn("数据截至 2026-12-04", zh)

    def test_variant_and_imgout_badges_rendered(self):
        models = [{"first_seen": "2026-12-04", "id": "x/y:free", "name": "Y Free",
                   "author": "x", "in": 0, "out": 0, "cache_read": None,
                   "ctx": 1, "img_out": True, "variant": True}]
        html, _ = bsp.build_new_models("en", bsp.L10N["en"], _radar(models), GEN_NOW)
        self.assertIn("variant", html)
        self.assertIn("image out", html)

    def test_window_filter_folds_older_into_more_line(self):
        """45 天窗口外 → 不出表格行，但 rd_more 折叠行必须给数（不做静默截断）。"""
        models = [
            {"first_seen": "2026-12-04", "id": "n/new", "name": "New", "author": "n",
             "in": 1, "out": 2, "cache_read": None, "ctx": 8192, "img_out": False, "variant": False},
            {"first_seen": "2026-08-01", "id": "o/old", "name": "Old", "author": "o",
             "in": 1, "out": 2, "cache_read": None, "ctx": 8192, "img_out": False, "variant": False},
        ]
        html, _ = bsp.build_new_models("en", bsp.L10N["en"], _radar(models), GEN_NOW)
        self.assertEqual(html.count("data-nr-row"), 1)
        self.assertNotIn("o/old</span>", html)
        self.assertIn("older listings", html)
        self.assertIn("and 1 older", html)

    def test_empty_radar_renders_empty_state(self):
        for lc in bsp.LOCALES:
            html, _ = bsp.build_new_models(lc, bsp.L10N[lc], _radar([]), GEN_NOW)
            self.assertNotIn("data-nr-row", html)
            self.assertTrue(html.rstrip().endswith("</html>"), lc)


class TestLoadRadar(unittest.TestCase):
    """④ load_radar 容错（打桩 ROOT 到临时目录）。"""

    def test_missing_file_yields_empty(self):
        with tempfile.TemporaryDirectory() as td, mock.patch.object(bsp, "ROOT", pathlib.Path(td)):
            self.assertEqual(bsp.load_radar(), {"generated": "", "baseline": "", "models": []})

    def test_corrupt_file_yields_empty_not_crash(self):
        with tempfile.TemporaryDirectory() as td:
            (pathlib.Path(td) / "radar.json").write_text("{not json", encoding="utf-8")
            with mock.patch.object(bsp, "ROOT", pathlib.Path(td)):
                self.assertEqual(bsp.load_radar()["models"], [])


if __name__ == "__main__":
    unittest.main(verbosity=2)
