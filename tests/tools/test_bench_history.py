# SPDX-License-Identifier: GPL-3.0-or-later
"""Check that the measured history can be drawn as a PNG."""

import json
import runpy
import sys

from PIL import Image

from tools import bench_history


def test_chart_cli_reads_history_and_writes_png(tmp_path, monkeypatch):
    history = tmp_path / "history.json"
    image = tmp_path / "history.png"
    history.write_text(
        json.dumps(
            [
                {
                    "ref": "v0.10.0",
                    "median": {
                        "coldLoadMs": 140,
                        "start": {"intervalP50Ms": 17, "calls": 100},
                    },
                },
                {
                    "ref": "main",
                    "median": {
                        "coldLoadMs": 145,
                        "start": {"intervalP50Ms": 15, "calls": 96},
                    },
                },
            ]
        ),
        encoding="utf-8",
    )
    monkeypatch.setattr(sys, "argv", ["bench_history.py", str(history), str(image)])
    runpy.run_path(bench_history.__file__, run_name="__main__")
    with Image.open(image) as chart:
        assert chart.format == "PNG"
        assert chart.size == (1440, 900)
