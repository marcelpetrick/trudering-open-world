# SPDX-License-Identifier: GPL-3.0-or-later
"""Unit and integration tests for tools/coverage_total.py (REQ-045)."""

import json
import runpy
import sys
from fractions import Fraction

import pytest

from tools import coverage_total
from tools.coverage_total import Count

VITEST = {
    "total": {"lines": {"total": 200, "covered": 200}, "branches": {"total": 100, "covered": 90}}
}
PYTHON = {
    "totals": {
        "num_statements": 50,
        "covered_lines": 50,
        "num_branches": 20,
        "covered_branches": 20,
    }
}
LCOV = (
    "SF:a.mjs\nLF:10\nLH:10\nBRF:4\nBRH:4\nend_of_record\n"
    "SF:b.mjs\nLF:5\nLH:4\nBRF:0\nBRH:0\nend_of_record\n"
)


def write_reports(folder, lcov=LCOV):
    (folder / "coverage-summary.json").write_text(json.dumps(VITEST), encoding="utf-8")
    (folder / "python.json").write_text(json.dumps(PYTHON), encoding="utf-8")
    (folder / "mjs.lcov").write_text(lcov, encoding="utf-8")


def test_count_share_is_exact_and_empty_counts_as_full():
    assert Count(2, 3).share == Fraction(2, 3)
    assert Count(0, 0).share == 1
    assert Count(1, 2) + Count(3, 4) == Count(4, 6)


def test_readers_take_covered_and_total_from_each_report(tmp_path):
    write_reports(tmp_path)
    assert coverage_total.read_vitest(tmp_path / "coverage-summary.json") == (
        Count(200, 200),
        Count(90, 100),
    )
    assert coverage_total.read_python(tmp_path / "python.json") == (Count(50, 50), Count(20, 20))
    assert coverage_total.read_lcov(tmp_path / "mjs.lcov") == (Count(14, 15), Count(4, 4))


def test_lcov_without_records_counts_nothing(tmp_path):
    (tmp_path / "empty.lcov").write_text("TN:\n", encoding="utf-8")
    assert coverage_total.read_lcov(tmp_path / "empty.lcov") == (Count(0, 0), Count(0, 0))


@pytest.mark.parametrize(
    ("share", "text", "color"),
    [
        (Fraction(1), "100 %", "brightgreen"),
        (Fraction(99, 100), "99.00 %", "brightgreen"),
        (Fraction(9744, 10000), "97.44 %", "green"),
        (Fraction(9, 10), "90.00 %", "yellow"),
        (Fraction(5, 10), "50.00 %", "red"),
    ],
)
def test_badge_shows_the_share_rounded_down(share, text, color):
    assert coverage_total.badge("lines", share) == {
        "schemaVersion": 1,
        "label": "lines",
        "message": text,
        "color": color,
    }


def test_badge_never_rounds_up_to_a_full_score():
    assert coverage_total.badge("branches", Fraction(99999, 100000))["message"] == "99.99 %"


def test_main_sums_counts_writes_badges_and_passes_at_the_minimum(tmp_path, capsys):
    write_reports(tmp_path)
    out = tmp_path / "badges"
    code = coverage_total.main(
        [
            "--reports",
            str(tmp_path),
            "--badges",
            str(out),
            "--min-lines",
            "99",
            "--min-branches",
            "91",
        ]
    )
    # Lines 264 of 265 (99.62 %), branches 114 of 124 (91.93 %).
    assert code == 0
    assert json.loads((out / "lines.json").read_text(encoding="utf-8"))["message"] == "99.62 %"
    assert json.loads((out / "branches.json").read_text(encoding="utf-8"))["message"] == "91.93 %"
    printed = capsys.readouterr().out
    assert "lines 264/265 99.62 %" in printed
    assert "branches 114/124 91.93 %" in printed


def test_main_fails_below_either_minimum_without_rounding(tmp_path, capsys):
    write_reports(tmp_path)
    # 264/265 = 99.6226... is below 99.63 even though it prints as 99.62 %.
    assert coverage_total.main(["--reports", str(tmp_path), "--min-lines", "99.63"]) == 1
    assert "lines 99.62 % is below the minimum of 99.63 %" in capsys.readouterr().err
    assert coverage_total.main(["--reports", str(tmp_path), "--min-branches", "92"]) == 1
    assert "branches 91.93 % is below the minimum of 92 %" in capsys.readouterr().err


def test_main_reports_a_missing_report(tmp_path, capsys):
    assert coverage_total.main(["--reports", str(tmp_path)]) == 2
    assert "missing coverage report" in capsys.readouterr().err


def test_runs_as_a_script(tmp_path, monkeypatch):
    write_reports(tmp_path)
    monkeypatch.setattr(sys, "argv", ["coverage_total.py", "--reports", str(tmp_path)])
    monkeypatch.delitem(sys.modules, "tools.coverage_total", raising=False)
    with pytest.raises(SystemExit) as stop:
        runpy.run_module("tools.coverage_total", run_name="__main__")
    assert stop.value.code == 0
