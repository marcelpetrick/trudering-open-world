# SPDX-License-Identifier: GPL-3.0-or-later
"""Tests for tools/check_requirement_tests.py (REQ-044)."""

import pathlib
import runpy
import sys

import pytest

from tools import check_requirement_tests as check

ROOT = pathlib.Path(__file__).resolve().parents[2]
TEST = "../tests/unit/a.test.ts"


def row(name, verified):
    return f"| {name} | Text | Owner | M | a \\| b | {verified} |\n"


@pytest.fixture
def repo(tmp_path):
    (tmp_path / "docs").mkdir()
    (tmp_path / "tests/unit").mkdir(parents=True)
    (tmp_path / "tests/unit/a.test.ts").write_text("", encoding="utf-8")

    def build(*rows):
        (tmp_path / "docs/requirements.md").write_text(
            "| ID | Verified by |\n" + "".join(rows), encoding="utf-8"
        )
        return tmp_path

    return build


def test_reads_the_id_and_the_last_cell():
    assert check.requirements("# Title\n" + row("REQ-001", "done: Prüfung 🐈")) == [
        ("REQ-001", "done: Prüfung 🐈")
    ]


@pytest.mark.parametrize(
    ("cell", "finished"),
    [
        ("open", False),
        ("Planned: unit", False),
        ("partly: unit", False),
        ("done: unit", True),
        (f"[Curve]({TEST})", True),
    ],
)
def test_finished(cell, finished):
    assert check.Requirement("REQ-001", cell).finished is finished


def test_linked_tests_ignores_other_links_and_anchors():
    cell = f"[a]({TEST}#L3), [tool](../tools/check_spdx.py), [b](tech.md), [c](../tests/unit/)"
    assert check.linked_tests(cell) == ["tests/unit/a.test.ts", "tests/unit/"]


def test_passes_with_a_linked_test_and_counts_open_rows(repo, capsys):
    root = repo(
        row("REQ-001", f"done: [a]({TEST})"), row("REQ-002", "open"), row("REQ-011", "step")
    )
    assert check.main([str(root)]) == 0
    assert capsys.readouterr().out == (
        "Requirement tests: PASS (2 finished, 1 not finished: REQ-002)\n"
    )


@pytest.mark.parametrize(
    ("cell", "message"),
    [
        ("done: looked at it", "REQ-001: finished, but it names no automated test"),
        (
            "done: [gone](../tests/unit/gone.test.ts)",
            "REQ-001: the linked test tests/unit/gone.test.ts does not exist",
        ),
        (
            "planned: [gone](../tests/unit/gone.test.ts)",
            "REQ-001: the linked test tests/unit/gone.test.ts does not exist",
        ),
    ],
)
def test_fails_on_missing_tests(repo, capsys, cell, message):
    assert check.main([str(repo(row("REQ-001", cell)))]) == 1
    output = capsys.readouterr()
    assert output.err == f"Requirement tests: {message}\n"
    assert "FAIL" in output.out


@pytest.mark.parametrize(
    "path",
    ["tests/unit/b.spec.ts", "tests/e2e/b.test.ts", "tests/e2e/b.test.mjs", "tests/b_test.py"],
)
def test_fails_on_a_test_file_that_no_runner_collects(repo, capsys, path):
    root = repo(row("REQ-001", f"[a]({TEST})"))
    (root / path).parent.mkdir(parents=True, exist_ok=True)
    (root / path).write_text("", encoding="utf-8")
    assert check.main([str(root)]) == 1
    assert capsys.readouterr().err == (
        f"Requirement tests: {path}: no runner collects this test file\n"
    )


def test_fails_without_requirements(repo, capsys):
    assert check.main([str(repo())]) == 1
    assert "no requirement found" in capsys.readouterr().err


def test_this_repository_passes(monkeypatch, capsys):
    monkeypatch.chdir(ROOT)
    monkeypatch.setattr(sys, "argv", ["check_requirement_tests.py"])
    with pytest.raises(SystemExit) as result:
        runpy.run_path(str(ROOT / "tools/check_requirement_tests.py"), run_name="__main__")
    assert result.value.code == 0, capsys.readouterr().err


def test_the_runner_globs_match_the_runner_settings():
    for pattern, config in (
        ("tests/unit/**/*.test.ts", "vitest.config.ts"),
        ("tests/pipeline/*.test.mjs", "localPipeline.sh"),
        ('testDir: "tests/e2e"', "playwright.config.ts"),
        ('testpaths = ["tests"]', "pyproject.toml"),
    ):
        assert pattern in (ROOT / config).read_text(encoding="utf-8")
